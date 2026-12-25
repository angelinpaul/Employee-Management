-- Run after schema.sql. This preserves application records and replaces only
-- authentication/profile wiring and access policies.

do $$
declare
  auth_user_id_type text;
begin
  select format_type(a.atttypid, a.atttypmod)
  into auth_user_id_type
  from pg_attribute a
  where a.attrelid = 'public.pm_users'::regclass
    and a.attname = 'auth_user_id'
    and not a.attisdropped;

  if auth_user_id_type is null then
    alter table public.pm_users add column auth_user_id uuid;
  elsif auth_user_id_type <> 'uuid' then
    raise exception 'public.pm_users.auth_user_id must be uuid, found %; convert it manually after reviewing existing values', auth_user_id_type;
  end if;
end $$;

do $$
declare
  existing_constraint record;
  auth_user_id_attnum smallint;
begin
  select attnum into auth_user_id_attnum
  from pg_attribute
  where attrelid = 'public.pm_users'::regclass
    and attname = 'auth_user_id'
    and not attisdropped;

  for existing_constraint in
    select conname
    from pg_constraint
    where conrelid = 'public.pm_users'::regclass
      and confrelid = 'auth.users'::regclass
      and contype = 'f'
      and auth_user_id_attnum = any (conkey)
  loop
    execute format('alter table public.pm_users drop constraint %I', existing_constraint.conname);
  end loop;

  alter table public.pm_users
    add constraint pm_users_auth_user_id_fkey
    foreign key (auth_user_id) references auth.users(id) on delete set null;
end $$;

do $$
declare
  auth_user_id_attnum smallint;
begin
  select attnum into auth_user_id_attnum
  from pg_attribute
  where attrelid = 'public.pm_users'::regclass
    and attname = 'auth_user_id'
    and not attisdropped;

  if not exists (
    select 1
    from pg_constraint
    where conrelid = 'public.pm_users'::regclass
      and contype = 'u'
      and conkey = array[auth_user_id_attnum]::smallint[]
  ) and to_regclass('public.pm_users_auth_user_id_idx') is null then
    create unique index pm_users_auth_user_id_idx on public.pm_users(auth_user_id);
  end if;
end $$;

alter table public.pm_approvals add column if not exists requester_id text;
alter table public.pm_activities add column if not exists user_id text;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.pm_approvals'::regclass
      and conname = 'pm_approvals_requester_id_fkey'
  ) then
    alter table public.pm_approvals
      add constraint pm_approvals_requester_id_fkey
      foreign key (requester_id) references public.pm_users(id) on delete set null;
  end if;

  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.pm_activities'::regclass
      and conname = 'pm_activities_user_id_fkey'
  ) then
    alter table public.pm_activities
      add constraint pm_activities_user_id_fkey
      foreign key (user_id) references public.pm_users(id) on delete set null;
  end if;
end $$;

update public.pm_approvals as approval
set requester_id = employee.id
from public.pm_users as employee
where approval.requester_id is null
  and lower(approval.requester) = lower(employee.name)
  and lower(approval.department) = lower(employee.department)
  and (
    select count(*)
    from public.pm_users as matching_employee
    where lower(matching_employee.name) = lower(approval.requester)
      and lower(matching_employee.department) = lower(approval.department)
  ) = 1;

update public.pm_activities as activity
set user_id = employee.id
from public.pm_users as employee
where activity.user_id is null
  and lower(activity.user_name) = lower(employee.name)
  and activity.department is not distinct from employee.department
  and (
    select count(*)
    from public.pm_users as matching_employee
    where lower(matching_employee.name) = lower(activity.user_name)
      and matching_employee.department is not distinct from activity.department
  ) = 1;

create index if not exists pm_approvals_requester_idx on public.pm_approvals(requester_id);
create index if not exists pm_activities_user_id_idx on public.pm_activities(user_id);

create or replace function public.create_employee_profile_for_auth_user()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  profile_name text;
  profile_department text;
  profile_title text;
  profile_initials text;
begin
  if new.email is null then
    return new;
  end if;

  -- Existing employees must be explicitly linked by an administrator.
  if exists (
    select 1 from public.pm_users
    where lower(email) = lower(new.email)
  ) then
    return new;
  end if;

  profile_name := coalesce(nullif(trim(new.raw_user_meta_data ->> 'full_name'), ''), split_part(new.email, '@', 1));
  profile_department := 'General';
  profile_title := 'Team Member';
  profile_initials := upper(
    left(split_part(profile_name, ' ', 1), 1) ||
    left(split_part(trim(profile_name), ' ', 2), 1)
  );

  insert into public.pm_users (
    id, auth_user_id, name, email, role, department, title, initials
  )
  values (
    new.id::text, new.id, profile_name, new.email, 'member',
    profile_department, profile_title, profile_initials
  )
  on conflict (auth_user_id) do nothing;

  return new;
end;
$$;

drop trigger if exists create_employee_profile_after_auth_signup on auth.users;
create trigger create_employee_profile_after_auth_signup
after insert on auth.users
for each row execute function public.create_employee_profile_for_auth_user();

revoke all on function public.create_employee_profile_for_auth_user() from public, anon, authenticated;

alter table public.pm_users enable row level security;
alter table public.pm_departments enable row level security;
alter table public.pm_projects enable row level security;
alter table public.pm_tasks enable row level security;
alter table public.pm_approvals enable row level security;
alter table public.pm_activities enable row level security;
alter table public.pm_notifications enable row level security;
alter table public.pm_comments enable row level security;
alter table public.pm_messages enable row level security;
alter table public.help_requests enable row level security;
alter table public.pm_leave_requests enable row level security;
alter table public.pm_general_requests enable row level security;

do $$
declare
  existing_policy record;
begin
  for existing_policy in
    select policyname, tablename
    from pg_policies
    where schemaname = 'public'
      and tablename = any (array[
        'pm_users', 'pm_departments', 'pm_projects', 'pm_tasks',
        'pm_approvals', 'pm_activities', 'pm_notifications', 'pm_comments',
        'pm_messages', 'help_requests', 'pm_leave_requests', 'pm_general_requests'
      ])
  loop
    execute format('drop policy %I on public.%I', existing_policy.policyname, existing_policy.tablename);
  end loop;
end $$;

revoke all on table
  public.pm_users,
  public.pm_departments,
  public.pm_projects,
  public.pm_tasks,
  public.pm_approvals,
  public.pm_activities,
  public.pm_notifications,
  public.pm_comments,
  public.pm_messages,
  public.help_requests,
  public.pm_leave_requests,
  public.pm_general_requests
from public, anon, authenticated;

grant select, insert, update, delete on table
  public.pm_users,
  public.pm_departments,
  public.pm_projects,
  public.pm_tasks,
  public.pm_approvals,
  public.pm_activities,
  public.pm_notifications,
  public.pm_comments,
  public.pm_messages,
  public.help_requests,
  public.pm_leave_requests,
  public.pm_general_requests
to authenticated;
grant usage, select on sequence public.help_request_code_seq to authenticated;

create or replace function public.current_app_role()
returns text
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select role from public.pm_users where auth_user_id = auth.uid() limit 1
$$;

create or replace function public.current_app_department()
returns text
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select department from public.pm_users where auth_user_id = auth.uid() limit 1
$$;

create or replace function public.current_app_user_id()
returns text
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select id from public.pm_users where auth_user_id = auth.uid() limit 1
$$;

revoke all on function public.current_app_role() from public, anon;
revoke all on function public.current_app_department() from public, anon;
revoke all on function public.current_app_user_id() from public, anon;
grant execute on function public.current_app_role() to authenticated;
grant execute on function public.current_app_department() to authenticated;
grant execute on function public.current_app_user_id() to authenticated;

create policy "profile read by authorized role" on public.pm_users
for select to authenticated using (
  auth_user_id = auth.uid()
  or public.current_app_role() = 'admin'
  or (public.current_app_role() = 'head' and department = public.current_app_department())
);
create policy "admin creates profiles" on public.pm_users
for insert to authenticated with check (public.current_app_role() = 'admin');
create policy "admin updates profiles" on public.pm_users
for update to authenticated
using (public.current_app_role() = 'admin')
with check (public.current_app_role() = 'admin');
create policy "admin deletes other profiles" on public.pm_users
for delete to authenticated
using (public.current_app_role() = 'admin' and auth_user_id is distinct from auth.uid());

create policy "department read by role" on public.pm_departments
for select to authenticated using (
  public.current_app_role() = 'admin'
  or name = public.current_app_department()
);
create policy "admin manages departments" on public.pm_departments
for all to authenticated
using (public.current_app_role() = 'admin')
with check (public.current_app_role() = 'admin');

create policy "project read by role" on public.pm_projects
for select to authenticated using (
  public.current_app_role() = 'admin'
  or (public.current_app_role() = 'head' and department = public.current_app_department())
  or (
    public.current_app_role() = 'member'
    and (
      owner_id = public.current_app_user_id()
      or exists (
        select 1 from public.pm_tasks t
        where t.project_id = pm_projects.id
          and (
            t.assignee_id = public.current_app_user_id()
            or t.created_by_id = public.current_app_user_id()
            or t.reviewer_id = public.current_app_user_id()
          )
      )
    )
  )
);
create policy "admin and head manage projects" on public.pm_projects
for all to authenticated
using (
  public.current_app_role() = 'admin'
  or (public.current_app_role() = 'head' and department = public.current_app_department())
)
with check (
  public.current_app_role() = 'admin'
  or (public.current_app_role() = 'head' and department = public.current_app_department())
);

create policy "task read by role" on public.pm_tasks
for select to authenticated using (
  public.current_app_role() = 'admin'
  or (public.current_app_role() = 'head' and department = public.current_app_department())
  or (
    assignee_id = public.current_app_user_id()
    or (
      department = public.current_app_department()
      and (
        created_by_id = public.current_app_user_id()
        or reviewer_id = public.current_app_user_id()
      )
    )
  )
);
create policy "admin and head create tasks" on public.pm_tasks
for insert to authenticated with check (
  public.current_app_role() = 'admin'
  or (public.current_app_role() = 'head' and department = public.current_app_department())
);
create policy "authorized task update" on public.pm_tasks
for update to authenticated
using (
  public.current_app_role() = 'admin'
  or (public.current_app_role() = 'head' and department = public.current_app_department())
  or (
    assignee_id = public.current_app_user_id()
    and department = public.current_app_department()
  )
)
with check (
  public.current_app_role() = 'admin'
  or (public.current_app_role() = 'head' and department = public.current_app_department())
  or (
    assignee_id = public.current_app_user_id()
    and department = public.current_app_department()
  )
);
create policy "admin and head delete tasks" on public.pm_tasks
for delete to authenticated using (
  public.current_app_role() = 'admin'
  or (public.current_app_role() = 'head' and department = public.current_app_department())
);

create policy "approval read by role" on public.pm_approvals
for select to authenticated using (
  public.current_app_role() = 'admin'
  or (public.current_app_role() = 'head' and department = public.current_app_department())
  or requester_id = public.current_app_user_id()
);
create policy "requester creates approval" on public.pm_approvals
for insert to authenticated with check (
  (
    requester_id = public.current_app_user_id()
    and requester = (select u.name from public.pm_users u where u.auth_user_id = auth.uid())
    and department = public.current_app_department()
  )
  or public.current_app_role() = 'admin'
);
create policy "admin and head update approvals" on public.pm_approvals
for update to authenticated
using (
  public.current_app_role() = 'admin'
  or (public.current_app_role() = 'head' and department = public.current_app_department())
)
with check (
  public.current_app_role() = 'admin'
  or (public.current_app_role() = 'head' and department = public.current_app_department())
);

create policy "activity read by role" on public.pm_activities
for select to authenticated using (
  public.current_app_role() = 'admin'
  or (public.current_app_role() = 'head' and department = public.current_app_department())
  or user_id = public.current_app_user_id()
);
create policy "user creates own activity" on public.pm_activities
for insert to authenticated with check (
  (
    user_id = public.current_app_user_id()
    and user_name = (select u.name from public.pm_users u where u.auth_user_id = auth.uid())
    and department = public.current_app_department()
  )
  or public.current_app_role() = 'admin'
);

create policy "notification read by role" on public.pm_notifications
for select to authenticated using (
  public.current_app_role() = 'admin'
  or user_id = public.current_app_user_id()
  or (public.current_app_role() = 'head' and department = public.current_app_department())
);
create policy "authorized notification insert" on public.pm_notifications
for insert to authenticated with check (
  public.current_app_role() = 'admin'
  or (
    public.current_app_role() = 'head'
    and department = public.current_app_department()
  )
);
create policy "users update own notifications" on public.pm_notifications
for update to authenticated
using (user_id = public.current_app_user_id())
with check (user_id = public.current_app_user_id());

create policy "comment read by role" on public.pm_comments
for select to authenticated using (
  public.current_app_role() = 'admin'
  or user_id = public.current_app_user_id()
  or exists (
    select 1 from public.pm_tasks t
    where t.id = pm_comments.task_id
      and (
        (public.current_app_role() = 'head' and t.department = public.current_app_department())
        or t.assignee_id = public.current_app_user_id()
      )
  )
  or exists (
    select 1 from public.pm_projects p
    where p.id = pm_comments.project_id
      and (
        (public.current_app_role() = 'head' and p.department = public.current_app_department())
        or p.owner_id = public.current_app_user_id()
      )
  )
);
create policy "users manage own comments" on public.pm_comments
for all to authenticated
using (public.current_app_role() = 'admin' or user_id = public.current_app_user_id())
with check (
  public.current_app_role() = 'admin'
  or (
    user_id = public.current_app_user_id()
    and (task_id is null or exists (select 1 from public.pm_tasks t where t.id = pm_comments.task_id))
    and (project_id is null or exists (select 1 from public.pm_projects p where p.id = pm_comments.project_id))
  )
);

create policy "department message read" on public.pm_messages
for select to authenticated using (
  public.current_app_role() = 'admin'
  or department = public.current_app_department()
);
create policy "user sends own messages" on public.pm_messages
for insert to authenticated with check (
  sender_id = public.current_app_user_id()
  and sender_role = public.current_app_role()
  and department = public.current_app_department()
);

create policy "help request read by role" on public.help_requests
for select to authenticated using (
  public.current_app_role() = 'admin'
  or submitted_by_id = public.current_app_user_id()
  or (public.current_app_role() = 'head' and department = public.current_app_department())
);
create policy "user creates own help request" on public.help_requests
for insert to authenticated with check (submitted_by_id = public.current_app_user_id());
create policy "admin and head update help requests" on public.help_requests
for update to authenticated
using (
  public.current_app_role() = 'admin'
  or (public.current_app_role() = 'head' and department = public.current_app_department())
)
with check (
  public.current_app_role() = 'admin'
  or (public.current_app_role() = 'head' and department = public.current_app_department())
);

create policy "leave request read by role" on public.pm_leave_requests
for select to authenticated using (
  public.current_app_role() = 'admin'
  or requester_id = public.current_app_user_id()
  or (public.current_app_role() = 'head' and department = public.current_app_department())
);
create policy "user creates own leave request" on public.pm_leave_requests
for insert to authenticated with check (requester_id = public.current_app_user_id());
create policy "admin and head update leave requests" on public.pm_leave_requests
for update to authenticated
using (
  public.current_app_role() = 'admin'
  or (public.current_app_role() = 'head' and department = public.current_app_department())
)
with check (
  public.current_app_role() = 'admin'
  or (public.current_app_role() = 'head' and department = public.current_app_department())
);

create policy "general request read by role" on public.pm_general_requests
for select to authenticated using (
  public.current_app_role() = 'admin'
  or requester_id = public.current_app_user_id()
  or (public.current_app_role() = 'head' and department = public.current_app_department())
);
create policy "user creates own general request" on public.pm_general_requests
for insert to authenticated with check (requester_id = public.current_app_user_id());
create policy "admin and head update general requests" on public.pm_general_requests
for update to authenticated
using (
  public.current_app_role() = 'admin'
  or (public.current_app_role() = 'head' and department = public.current_app_department())
)
with check (
  public.current_app_role() = 'admin'
  or (public.current_app_role() = 'head' and department = public.current_app_department())
);

do $$
declare
  realtime_table text;
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    foreach realtime_table in array array[
      'pm_users', 'pm_departments', 'pm_projects', 'pm_tasks',
      'pm_approvals', 'pm_activities', 'pm_notifications',
      'pm_messages', 'help_requests'
    ]
    loop
      if to_regclass(format('public.%I', realtime_table)) is not null
        and not exists (
          select 1 from pg_publication_tables
          where pubname = 'supabase_realtime'
            and schemaname = 'public'
            and tablename = realtime_table
        ) then
        execute format('alter publication supabase_realtime add table public.%I', realtime_table);
      end if;
    end loop;
  end if;
end $$;
