# Employee Project Management System — Setup

## 1. Supabase
1. Create a Supabase project.
2. For a new project, run `supabase/schema.sql`, followed by `supabase/auth_rls_migration.sql`. For an existing project whose tables already exist, run only `supabase/auth_rls_migration.sql` to avoid replaying the table setup script.
3. Keep email confirmation enabled in Supabase Auth so only verified email addresses can use registered accounts.
4. The migration adds `pm_users.auth_user_id uuid` if missing, adds stable requester/actor IDs to approval and activity records, safely backfills only unambiguous matches, installs a trigger that creates new registrations as members, and replaces the table policies with role-scoped RLS. It preserves existing employee/project/task records. Existing employee records are not automatically linked by email; an administrator must explicitly link them.

The SQL does not insert sample users, departments, projects, tasks, or notifications. Anonymous access is not granted to the application tables.

## 2. Environment
Copy `.env.example` to `.env` and set:

```text
VITE_SUPABASE_URL=YOUR_SUPABASE_PROJECT_URL
VITE_SUPABASE_ANON_KEY=YOUR_SUPABASE_PUBLISHABLE_KEY
```

Never place a Supabase secret/service-role key in this frontend project.

## 3. Run locally

```powershell
npm install
npm run dev
```

Open the URL printed by Vite. Use the registration link to create an employee account, then confirm the email if requested and sign in. Self-registration always receives the `member` role; an administrator must link pre-existing employee records and assign department/title.

## 4. Build

```powershell
npm run build
npm run preview
```

## 5. First administrator
1. Register the intended administrator's email in the application and confirm it. If a `pm_users` record already uses that email, the account will remain unlinked until the next step.
2. In the Supabase SQL Editor, link the Auth account to the intended employee row and assign the admin role. Replace both values with the exact employee record ID and Auth email:

```sql
update public.pm_users as employee
set auth_user_id = auth_user.id,
    role = 'admin'
from auth.users as auth_user
where employee.id = 'EXISTING_EMPLOYEE_RECORD_ID'
  and lower(employee.email) = lower(auth_user.email)
  and lower(auth_user.email) = lower('admin@organization.com')
  and employee.auth_user_id is null;
```

For a new employee profile created by registration, link and promote that profile instead:

```sql
update public.pm_users
set role = 'admin',
    department = 'Administration',
    title = 'Administrator'
where auth_user_id = (
  select id from auth.users where lower(email) = lower('admin@organization.com')
);
```

Do not grant admin role through registration metadata. Auth passwords remain managed by Supabase Auth and are never stored in `pm_users`.

## 6. Test accounts
1. Sign in with the first admin account and verify the admin dashboard shows all records permitted by RLS.
2. Register a separate employee account. If it corresponds to an existing `pm_users` record, link it from the SQL Editor using the employee record ID and matching Auth email; the employee's existing role is preserved:

```sql
update public.pm_users as employee
set auth_user_id = auth_user.id
from auth.users as auth_user
where employee.id = 'EXISTING_EMPLOYEE_RECORD_ID'
  and lower(employee.email) = lower(auth_user.email)
  and lower(auth_user.email) = lower('employee@organization.com')
  and employee.auth_user_id is null;
```

For a newly registered employee profile, an admin can assign its department and title without changing its member role:

```sql
update public.pm_users
set department = 'Tech',
    title = 'Software Engineer'
where auth_user_id = (
  select id from auth.users where lower(email) = lower('employee@organization.com')
)
and role = 'member';
```

3. Sign in as that employee. The employee should see only their own profile/tasks and projects linked to their authorized tasks; the admin should continue to see organization-wide data.
4. Change a permitted record in another session or Supabase Table Editor and confirm the dashboard refreshes through Supabase Realtime.
