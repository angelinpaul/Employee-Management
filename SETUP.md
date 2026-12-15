# Employee Project Management System — Setup

## 1. Supabase
1. Create a Supabase project.
2. Open the SQL Editor and run `supabase/schema.sql`.
3. Create an initial organization account in Supabase Auth (Authentication → Users → Add user).
4. Insert the matching profile in `public.pm_users`, set `auth_user_id` to the Auth user UUID, and assign `role = 'admin'`.

The SQL creates RLS policies for Admin, Department Head, and Member roles. It does not insert sample users, departments, projects, tasks, or notifications.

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

Open the URL printed by Vite. Sign in with the email and password created in Supabase Auth.

## 4. Build

```powershell
npm run build
npm run preview
```

## 5. Account creation
Admins should create Auth users and matching `pm_users` records. Passwords must be managed through Supabase Auth, not stored in PostgreSQL.
