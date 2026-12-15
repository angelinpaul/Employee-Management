create extension if not exists pgcrypto;

create table if not exists public.pm_users (
  id text primary key,
  employee_id text unique,
  name text not null,
  email text not null,
  role text not null check (role in ('admin', 'head', 'member')),
  department text not null,
  title text not null,
  initials text not null,
  manager_id text,
  raw_data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.pm_users add column if not exists employee_id text unique;
alter table public.pm_users add column if not exists auth_user_id uuid unique references auth.users(id) on delete cascade;
alter table public.pm_users drop column if exists password_hash;
create index if not exists pm_users_employee_id_idx on public.pm_users(employee_id);
create index if not exists pm_users_auth_user_idx on public.pm_users(auth_user_id);

create table if not exists public.pm_departments (
  id text primary key,
  name text not null unique,
  head_id text references public.pm_users(id) on delete set null,
  members integer not null default 0,
  workload integer not null default 0,
  active_projects integer not null default 0,
  performance text not null default 'flat',
  raw_data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.pm_projects (
  id text primary key,
  name text not null,
  description text,
  owner_id text references public.pm_users(id) on delete set null,
  owner text not null,
  department text not null,
  progress integer not null default 0,
  due text not null default 'TBD',
  status text not null default 'on-track',
  priority text not null default 'medium',
  team_size integer not null default 1,
  raw_data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.pm_tasks (
  id text primary key,
  title text not null,
  description text,
  project_id text references public.pm_projects(id) on delete set null,
  project_name text,
  assignee text not null,
  assignee_id text references public.pm_users(id) on delete set null,
  created_by_id text references public.pm_users(id) on delete set null,
  reviewer_id text references public.pm_users(id) on delete set null,
  reviewer_name text,
  approval_status text not null default 'not-submitted',
  registered_at text,
  started_at text,
  start_date text,
  updated_at text,
  completed_at text,
  department text not null,
  due text not null,
  priority text not null default 'medium',
  status text not null default 'backlog',
  completion_percent integer not null default 0,
  pending_reason text,
  delay_reason text,
  review_reason text,
  planned_today boolean not null default false,
  checklist_done integer not null default 0,
  checklist_total integer not null default 0,
  raw_data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at_db timestamptz not null default now()
);

create table if not exists public.pm_approvals (
  id text primary key,
  type text not null,
  requester text not null,
  department text not null,
  priority text not null default 'medium',
  status text not null default 'pending',
  submitted_at text not null,
  amount numeric,
  purpose text,
  task_id text references public.pm_tasks(id) on delete set null,
  task_title text,
  project_name text,
  completion_percent integer,
  reason text,
  approver_name text,
  response text,
  responded_by text,
  responded_at text,
  raw_data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.pm_activities (
  id text primary key,
  user_name text not null,
  action text not null,
  time text not null,
  department text,
  project_id text references public.pm_projects(id) on delete set null,
  project_name text,
  task_id text references public.pm_tasks(id) on delete set null,
  task_title text,
  type text,
  status text,
  raw_data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists public.pm_notifications (
  id text primary key,
  user_id text references public.pm_users(id) on delete cascade,
  role text,
  department text,
  title text not null,
  body text not null,
  time text not null,
  read boolean not null default false,
  href text,
  raw_data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists public.pm_comments (
  id text primary key,
  task_id text references public.pm_tasks(id) on delete cascade,
  project_id text references public.pm_projects(id) on delete cascade,
  user_id text references public.pm_users(id) on delete set null,
  user_name text not null,
  text text not null,
  time text not null,
  raw_data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists public.pm_messages (
  id text primary key,
  sender_id text references public.pm_users(id) on delete set null,
  sender_name text not null,
  sender_role text not null check (sender_role in ('admin', 'head', 'member')),
  department text not null,
  message text not null check (char_length(trim(message)) > 0),
  created_at timestamptz not null default now()
);

create extension if not exists pgcrypto;
create sequence if not exists public.help_request_code_seq start 1000;

create table if not exists public.help_requests (
  id uuid primary key default gen_random_uuid(),
  request_code text not null unique default ('REQ-' || lpad(nextval('public.help_request_code_seq')::text, 4, '0')),
  category text not null,
  title text not null check (char_length(trim(title)) > 0),
  description text not null check (char_length(trim(description)) > 0),
  priority text not null check (priority in ('Low', 'Medium', 'High', 'Urgent')),
  status text not null default 'Pending' check (status in ('Pending', 'In Progress', 'Resolved', 'Rejected')),
  submitted_by text not null,
  submitted_by_id text references public.pm_users(id) on delete set null,
  department text not null,
  assigned_to text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.help_requests add column if not exists request_code text;
alter table public.help_requests alter column id set default gen_random_uuid();
alter table public.help_requests alter column request_code set default ('REQ-' || lpad(nextval('public.help_request_code_seq')::text, 4, '0'));
update public.help_requests set request_code = 'REQ-' || lpad(nextval('public.help_request_code_seq')::text, 4, '0') where request_code is null;
alter table public.help_requests alter column request_code set not null;
create unique index if not exists help_requests_request_code_idx on public.help_requests(request_code);
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
    and not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'help_requests'
    ) then
    alter publication supabase_realtime add table public.help_requests;
  end if;
end $$;

create table if not exists public.pm_leave_requests (
  id text primary key,
  requester_id text references public.pm_users(id) on delete set null,
  requester_name text not null,
  department text not null,
  from_date date not null,
  to_date date not null,
  leave_type text not null,
  reason text not null,
  status text not null default 'pending',
  approver_id text references public.pm_users(id) on delete set null,
  approver_name text,
  response text,
  raw_data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.pm_general_requests (
  id text primary key,
  requester_id text references public.pm_users(id) on delete set null,
  requester_name text not null,
  department text not null,
  request_type text not null,
  related_project_id text references public.pm_projects(id) on delete set null,
  related_task_id text references public.pm_tasks(id) on delete set null,
  reason text not null,
  priority text not null default 'medium',
  status text not null default 'pending',
  approver_id text references public.pm_users(id) on delete set null,
  approver_name text,
  response text,
  raw_data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists pm_tasks_project_idx on public.pm_tasks(project_id);
create index if not exists pm_tasks_assignee_idx on public.pm_tasks(assignee_id);
create index if not exists pm_tasks_department_idx on public.pm_tasks(department);
create index if not exists pm_approvals_status_idx on public.pm_approvals(status);
create index if not exists pm_activities_department_idx on public.pm_activities(department);
create index if not exists pm_notifications_user_idx on public.pm_notifications(user_id);
create index if not exists pm_messages_created_idx on public.pm_messages(created_at desc);
create index if not exists pm_messages_department_idx on public.pm_messages(department, created_at desc);
create index if not exists pm_messages_sender_idx on public.pm_messages(sender_id);
create index if not exists help_requests_submitter_idx on public.help_requests(submitted_by_id);
create index if not exists help_requests_department_idx on public.help_requests(department, created_at desc);
create index if not exists help_requests_status_idx on public.help_requests(status, priority);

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

-- Remove legacy unrestricted policies from earlier schema versions.
/* Legacy unrestricted policies intentionally disabled:
drop policy if exists "public pm users read" on public.pm_users;
drop policy if exists "public pm users write" on public.pm_users;
drop policy if exists "public pm departments read" on public.pm_departments;
drop policy if exists "public pm departments write" on public.pm_departments;
drop policy if exists "public pm projects read" on public.pm_projects;
drop policy if exists "public pm projects write" on public.pm_projects;
drop policy if exists "public pm tasks read" on public.pm_tasks;
drop policy if exists "public pm tasks write" on public.pm_tasks;
drop policy if exists "public pm approvals read" on public.pm_approvals;
drop policy if exists "public pm approvals write" on public.pm_approvals;
drop policy if exists "public pm activities read" on public.pm_activities;
drop policy if exists "public pm activities write" on public.pm_activities;
drop policy if exists "public pm notifications read" on public.pm_notifications;
drop policy if exists "public pm notifications write" on public.pm_notifications;
drop policy if exists "public pm comments read" on public.pm_comments;
drop policy if exists "public pm comments write" on public.pm_comments;
drop policy if exists "public pm messages read" on public.pm_messages;
drop policy if exists "public pm messages write" on public.pm_messages;
drop policy if exists "public help requests read" on public.help_requests;
drop policy if exists "public help requests write" on public.help_requests;
drop policy if exists "public pm leave read" on public.pm_leave_requests;
drop policy if exists "public pm leave write" on public.pm_leave_requests;
drop policy if exists "public pm requests read" on public.pm_general_requests;
drop policy if exists "public pm requests write" on public.pm_general_requests;
*/

create policy "public pm users read" on public.pm_users for select using (true);
create policy "public pm users write" on public.pm_users for all using (true) with check (true);
create policy "public pm departments read" on public.pm_departments for select using (true);
create policy "public pm departments write" on public.pm_departments for all using (true) with check (true);
create policy "public pm projects read" on public.pm_projects for select using (true);
create policy "public pm projects write" on public.pm_projects for all using (true) with check (true);
create policy "public pm tasks read" on public.pm_tasks for select using (true);
create policy "public pm tasks write" on public.pm_tasks for all using (true) with check (true);
create policy "public pm approvals read" on public.pm_approvals for select using (true);
create policy "public pm approvals write" on public.pm_approvals for all using (true) with check (true);
create policy "public pm activities read" on public.pm_activities for select using (true);
create policy "public pm activities write" on public.pm_activities for all using (true) with check (true);
create policy "public pm notifications read" on public.pm_notifications for select using (true);
create policy "public pm notifications write" on public.pm_notifications for all using (true) with check (true);
create policy "public pm comments read" on public.pm_comments for select using (true);
create policy "public pm comments write" on public.pm_comments for all using (true) with check (true);
create policy "public pm messages read" on public.pm_messages for select using (true);
create policy "public pm messages write" on public.pm_messages for insert with check (
  sender_role in ('admin', 'head', 'member') and char_length(trim(message)) > 0
);
create policy "public help requests read" on public.help_requests for select using (true);
create policy "public help requests write" on public.help_requests for all using (true) with check (
  priority in ('Low', 'Medium', 'High', 'Urgent') and
  status in ('Pending', 'In Progress', 'Resolved', 'Rejected')
);
create policy "public pm leave read" on public.pm_leave_requests for select using (true);
create policy "public pm leave write" on public.pm_leave_requests for all using (true) with check (true);
create policy "public pm requests read" on public.pm_general_requests for select using (true);
create policy "public pm requests write" on public.pm_general_requests for all using (true) with check (true);

-- Secure the tables for authenticated users. No unrestricted public policies.
create or replace function public.current_app_role()
returns text language sql stable security definer set search_path = public as $$
  select role from public.pm_users where auth_user_id = auth.uid() limit 1
$$;

create or replace function public.current_app_department()
returns text language sql stable security definer set search_path = public as $$
  select department from public.pm_users where auth_user_id = auth.uid() limit 1
$$;

create or replace function public.current_app_user_id()
returns text language sql stable security definer set search_path = public as $$
  select id::text from public.pm_users where auth_user_id = auth.uid() limit 1
$$;

-- pm_users
create policy "authenticated users read permitted profiles" on public.pm_users for select to authenticated using (
  auth_user_id = auth.uid()
  or public.current_app_role() = 'admin'
  or (public.current_app_role() = 'head' and department = public.current_app_department())
);
create policy "admins create profiles" on public.pm_users for insert to authenticated
with check (public.current_app_role() = 'admin');
create policy "admins update profiles" on public.pm_users for update to authenticated using (
  public.current_app_role() = 'admin'
) with check (
  public.current_app_role() = 'admin'
);
create policy "admins delete profiles" on public.pm_users for delete to authenticated using (
  public.current_app_role() = 'admin' and auth_user_id <> auth.uid()
);

-- departments
create policy "department read" on public.pm_departments for select to authenticated using (
  public.current_app_role() = 'admin'
  or name = public.current_app_department()
);
create policy "department admin manage" on public.pm_departments for all to authenticated using (
  public.current_app_role() = 'admin'
) with check (public.current_app_role() = 'admin');

-- projects
create policy "project read" on public.pm_projects for select to authenticated using (
  public.current_app_role() = 'admin'
  or department = public.current_app_department()
);
create policy "project manage" on public.pm_projects for all to authenticated using (
  public.current_app_role() = 'admin'
  or (public.current_app_role() = 'head' and department = public.current_app_department())
) with check (
  public.current_app_role() = 'admin'
  or (public.current_app_role() = 'head' and department = public.current_app_department())
);

-- tasks
create policy "task read" on public.pm_tasks for select to authenticated using (
  public.current_app_role() = 'admin'
  or (public.current_app_role() = 'head' and department = public.current_app_department())
  or assignee_id = public.current_app_user_id()
);
create policy "task insert" on public.pm_tasks for insert to authenticated with check (
  public.current_app_role() = 'admin'
  or (public.current_app_role() = 'head' and department = public.current_app_department())
);
create policy "task update" on public.pm_tasks for update to authenticated using (
  public.current_app_role() = 'admin'
  or (public.current_app_role() = 'head' and department = public.current_app_department())
  or assignee_id = public.current_app_user_id()
) with check (
  public.current_app_role() = 'admin'
  or (public.current_app_role() = 'head' and department = public.current_app_department())
  or assignee_id = public.current_app_user_id()
);
create policy "task delete" on public.pm_tasks for delete to authenticated using (
  public.current_app_role() = 'admin'
  or (public.current_app_role() = 'head' and department = public.current_app_department())
);

-- approvals
create policy "approval read" on public.pm_approvals for select to authenticated using (
  public.current_app_role() = 'admin'
  or department = public.current_app_department()
);
create policy "approval create" on public.pm_approvals for insert to authenticated with check (
  requester = (select name from public.pm_users where auth_user_id = auth.uid())
  or public.current_app_role() = 'admin'
);
create policy "approval update" on public.pm_approvals for update to authenticated using (
  public.current_app_role() = 'admin'
  or (public.current_app_role() = 'head' and department = public.current_app_department())
) with check (
  public.current_app_role() = 'admin'
  or (public.current_app_role() = 'head' and department = public.current_app_department())
);

-- activities
create policy "activity read" on public.pm_activities for select to authenticated using (
  public.current_app_role() = 'admin'
  or department = public.current_app_department()
  or user_name = (select name from public.pm_users where auth_user_id = auth.uid())
);
create policy "activity create" on public.pm_activities for insert to authenticated with check (
  user_name = (select name from public.pm_users where auth_user_id = auth.uid())
);

-- notifications
create policy "notification read" on public.pm_notifications for select to authenticated using (
  user_id = public.current_app_user_id()
  or role = public.current_app_role()
  or (department = public.current_app_department() and public.current_app_role() = 'head')
);
create policy "notification update" on public.pm_notifications for update to authenticated using (
  user_id = public.current_app_user_id()
) with check (user_id = public.current_app_user_id());
create policy "notification insert" on public.pm_notifications for insert to authenticated with check (
  public.current_app_role() = 'admin'
  or public.current_app_role() = 'head'
);

-- comments
create policy "comment read" on public.pm_comments for select to authenticated using (
  public.current_app_role() = 'admin'
  or user_id = public.current_app_user_id()
);
create policy "comment manage" on public.pm_comments for all to authenticated using (
  public.current_app_role() = 'admin'
  or user_id = public.current_app_user_id()
) with check (
  public.current_app_role() = 'admin'
  or user_id = public.current_app_user_id()
);

-- messages
create policy "message read" on public.pm_messages for select to authenticated using (
  public.current_app_role() = 'admin'
  or department = public.current_app_department()
);
create policy "message insert" on public.pm_messages for insert to authenticated with check (
  sender_id = public.current_app_user_id()
);

-- help requests
create policy "help read" on public.help_requests for select to authenticated using (
  public.current_app_role() = 'admin'
  or submitted_by_id = public.current_app_user_id()
  or (public.current_app_role() = 'head' and department = public.current_app_department())
);
create policy "help insert" on public.help_requests for insert to authenticated with check (
  submitted_by_id = public.current_app_user_id()
);
create policy "help update" on public.help_requests for update to authenticated using (
  public.current_app_role() = 'admin'
  or (public.current_app_role() = 'head' and department = public.current_app_department())
) with check (
  public.current_app_role() = 'admin'
  or (public.current_app_role() = 'head' and department = public.current_app_department())
);

-- leave and general requests
create policy "leave read" on public.pm_leave_requests for select to authenticated using (
  public.current_app_role() = 'admin'
  or requester_id = public.current_app_user_id()
  or (public.current_app_role() = 'head' and department = public.current_app_department())
);
create policy "leave insert" on public.pm_leave_requests for insert to authenticated with check (
  requester_id = public.current_app_user_id()
);
create policy "leave update" on public.pm_leave_requests for update to authenticated using (
  public.current_app_role() = 'admin'
  or (public.current_app_role() = 'head' and department = public.current_app_department())
) with check (
  public.current_app_role() = 'admin'
  or (public.current_app_role() = 'head' and department = public.current_app_department())
);

create policy "general read" on public.pm_general_requests for select to authenticated using (
  public.current_app_role() = 'admin'
  or requester_id = public.current_app_user_id()
  or (public.current_app_role() = 'head' and department = public.current_app_department())
);
create policy "general insert" on public.pm_general_requests for insert to authenticated with check (
  requester_id = public.current_app_user_id()
);
create policy "general update" on public.pm_general_requests for update to authenticated using (
  public.current_app_role() = 'admin'
  or (public.current_app_role() = 'head' and department = public.current_app_department())
) with check (
  public.current_app_role() = 'admin'
  or (public.current_app_role() = 'head' and department = public.current_app_department())
);

drop policy if exists "public pm users read" on public.pm_users;
drop policy if exists "public pm users write" on public.pm_users;
drop policy if exists "public pm departments read" on public.pm_departments;
drop policy if exists "public pm departments write" on public.pm_departments;
drop policy if exists "public pm projects read" on public.pm_projects;
drop policy if exists "public pm projects write" on public.pm_projects;
drop policy if exists "public pm tasks read" on public.pm_tasks;
drop policy if exists "public pm tasks write" on public.pm_tasks;
drop policy if exists "public pm approvals read" on public.pm_approvals;
drop policy if exists "public pm approvals write" on public.pm_approvals;
drop policy if exists "public pm activities read" on public.pm_activities;
drop policy if exists "public pm activities write" on public.pm_activities;
drop policy if exists "public pm notifications read" on public.pm_notifications;
drop policy if exists "public pm notifications write" on public.pm_notifications;
drop policy if exists "public pm comments read" on public.pm_comments;
drop policy if exists "public pm comments write" on public.pm_comments;
drop policy if exists "public pm messages read" on public.pm_messages;
drop policy if exists "public pm messages write" on public.pm_messages;
drop policy if exists "public help requests read" on public.help_requests;
drop policy if exists "public help requests write" on public.help_requests;
drop policy if exists "public pm leave read" on public.pm_leave_requests;
drop policy if exists "public pm leave write" on public.pm_leave_requests;
drop policy if exists "public pm requests read" on public.pm_general_requests;
drop policy if exists "public pm requests write" on public.pm_general_requests;
