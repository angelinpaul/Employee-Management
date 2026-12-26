import { createClient } from "@supabase/supabase-js";
import type { Activity, Approval, Department, Notification, Project, Task, User } from "@/data/mockData";

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL?.trim() ?? "";
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY?.trim() ?? "";
const isValidSupabaseUrl = (() => {
  try {
    const url = new URL(supabaseUrl);
    return url.protocol === "https:" || url.hostname === "localhost" || url.hostname === "127.0.0.1";
  } catch {
    return false;
  }
})();
function isValidPublicKey(key: string) {
  if (/^sb_publishable_[A-Za-z0-9_-]+$/.test(key)) return true;
  const parts = key.split(".");
  if (parts.length !== 3) return false;
  try {
    const encodedPayload = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const payload = JSON.parse(atob(encodedPayload.padEnd(Math.ceil(encodedPayload.length / 4) * 4, "="))) as { role?: string };
    return payload.role === "anon";
  } catch {
    return false;
  }
}
const hasPlaceholderConfig =
  !isValidSupabaseUrl ||
  !isValidPublicKey(supabaseAnonKey) ||
  /your[_-]|placeholder|example/i.test(supabaseUrl) ||
  /your[_-]|placeholder|example/i.test(supabaseAnonKey);

export const supabase = !hasPlaceholderConfig
  ? createClient(supabaseUrl, supabaseAnonKey, {
      auth: {
        autoRefreshToken: true,
        detectSessionInUrl: true,
        persistSession: true,
      },
    })
  : null;
export const isSupabaseConfigured = Boolean(supabase);
export const supabaseConfigError = hasPlaceholderConfig
  ? "Supabase is not configured. Replace VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in .env with your real Supabase project values, then restart the dev server."
  : "";

export type WorkspaceData = {
  users: User[];
  departments: Department[];
  projects: Project[];
  tasks: Task[];
  approvals: Approval[];
  activities: Activity[];
  notifications: Notification[];
};

export type WorkspaceLoadResult = {
  data: WorkspaceData;
  errors: string[];
  currentUser: User;
};

type SaveResult = { ok: true } | { ok: false; error: string };

export type MessageRecord = {
  id: string;
  sender_id: string;
  name: string;
  role: string;
  department: string;
  message: string;
  created_at: string;
};

export type HelpRequestRecord = {
  id: string;
  requestCode: string;
  category: string;
  title: string;
  description: string;
  priority: "Low" | "Medium" | "High" | "Urgent";
  status: "Pending" | "In Progress" | "Resolved" | "Rejected";
  submittedBy: string;
  submittedById?: string;
  department: string;
  assignedTo?: string;
  createdAt: string;
  updatedAt?: string;
};

export type NewHelpRequestRecord = Omit<HelpRequestRecord, "id" | "requestCode" | "createdAt" | "updatedAt">;

function helpRequestRow(request: HelpRequestRecord | NewHelpRequestRecord) {
  return clean({
    category: request.category,
    title: request.title.trim(),
    description: request.description.trim(),
    priority: request.priority,
    status: request.status,
    submitted_by: request.submittedBy,
    department: request.department,
    assigned_to: request.assignedTo ?? null,
    submitted_by_id: request.submittedById,
    created_at: "createdAt" in request ? request.createdAt : undefined,
    updated_at: "updatedAt" in request ? request.updatedAt : undefined,
  });
}

function helpRequestFromRow(row: any): HelpRequestRecord {
  return {
    id: row.id,
    requestCode: row.request_code,
    category: row.category,
    title: row.title,
    description: row.description,
    priority: row.priority,
    status: row.status,
    submittedBy: row.submitted_by,
    submittedById: row.submitted_by_id ?? undefined,
    department: row.department,
    assignedTo: row.assigned_to ?? undefined,
    createdAt: row.created_at,
    updatedAt: row.updated_at ?? undefined,
  };
}

export async function loadHelpRequestsFromSupabase(): Promise<{ data: HelpRequestRecord[]; error?: string }> {
  if (!supabase) return { data: [], error: supabaseConfigError };
  const { data, error } = await supabase.from("help_requests").select("*").order("created_at", { ascending: false });
  if (error) {
    console.error("Supabase help request load failed", error);
    return { data: [], error: error.message };
  }
  return { data: (data ?? []).map(helpRequestFromRow) };
}

async function saveHelpRequest(request: HelpRequestRecord | NewHelpRequestRecord): Promise<{ ok: true; data: HelpRequestRecord } | { ok: false, error: string }> {
  if (!supabase) return { ok: false, error: supabaseConfigError };
  const row = helpRequestRow(request);
  const query = "id" in request && request.id
    ? supabase.from("help_requests").update(row).eq("id", request.id).select().single()
    : supabase.from("help_requests").insert(row).select().single();
  const { data, error } = await query;
  if (error) {
    console.error("Supabase help request save failed", error);
    return { ok: false, error: error.message };
  }
  return { ok: true, data: helpRequestFromRow(data) };
}

function messageRow(message: MessageRecord) {
  return {
    id: message.id,
    sender_id: message.sender_id,
    sender_name: message.name,
    sender_role: message.role,
    department: message.department,
    message: message.message.trim(),
    created_at: message.created_at,
  };
}

function messageFromRow(row: any): MessageRecord {
  return {
    id: row.id,
    sender_id: row.sender_id ?? "",
    name: row.sender_name,
    role: row.sender_role,
    department: row.department,
    message: row.message,
    created_at: row.created_at,
  };
}

export async function loadMessagesFromSupabase(): Promise<{ data: MessageRecord[]; error?: string }> {
  if (!supabase) return { data: [], error: supabaseConfigError };
  const { data, error } = await supabase
    .from("pm_messages")
    .select("id,sender_id,sender_name,sender_role,department,message,created_at")
    .order("created_at", { ascending: false });
  if (error) {
    console.error("Supabase message load failed", error);
    return { data: [], error: error.message };
  }
  return { data: (data ?? []).map(messageFromRow) };
}

function clean<T extends Record<string, unknown>>(record: T) {
  return Object.fromEntries(Object.entries(record).filter(([, value]) => value !== undefined));
}

function userRow(user: User) {
  return clean({
    id: user.id,
    auth_user_id: user.authUserId,
    employee_id: user.employeeId,
    name: user.name,
    email: user.email,
    role: user.role,
    department: user.department,
    title: user.title,
    initials: user.initials,
    manager_id: user.managerId,
    raw_data: user,
  });
}

function userFromRow(row: any): User {
  return {
    id: row.id,
    authUserId: row.auth_user_id ?? undefined,
    employeeId: row.employee_id ?? undefined,
    name: row.name,
    email: row.email,
    role: row.role,
    department: row.department,
    title: row.title,
    initials: row.initials,
    managerId: row.manager_id ?? undefined,
  };
}

function departmentRow(department: Department) {
  return clean({
    id: department.id,
    name: department.name,
    head_id: department.headId,
    members: department.members,
    workload: department.workload,
    active_projects: department.activeProjects,
    performance: department.performance,
    raw_data: department,
  });
}

function departmentFromRow(row: any): Department {
  return {
    id: row.id,
    name: row.name,
    headId: row.head_id,
    members: row.members ?? 0,
    workload: row.workload ?? 0,
    activeProjects: row.active_projects ?? 0,
    performance: row.performance ?? "flat",
  };
}

function projectRow(project: Project) {
  return clean({
    id: project.id,
    name: project.name,
    description: project.description,
    owner_id: project.ownerId,
    owner: project.owner,
    department: project.department,
    progress: project.progress,
    due: project.due,
    status: project.status,
    priority: project.priority,
    team_size: project.teamSize,
    raw_data: project,
  });
}

function projectFromRow(row: any): Project {
  return {
    id: row.id,
    name: row.name,
    description: row.description ?? undefined,
    ownerId: row.owner_id ?? undefined,
    owner: row.owner,
    department: row.department,
    progress: row.progress ?? 0,
    due: row.due ?? "TBD",
    status: row.status ?? "on-track",
    priority: row.priority ?? "medium",
    teamSize: row.team_size ?? 1,
  };
}

function taskRow(task: Task) {
  return clean({
    id: task.id,
    title: task.title,
    description: task.description,
    project_id: task.projectId,
    project_name: task.projectName,
    assignee: task.assignee,
    assignee_id: task.assigneeId,
    created_by_id: task.createdById,
    reviewer_id: task.reviewerId,
    reviewer_name: task.reviewerName,
    approval_status: task.approvalStatus,
    registered_at: task.registeredAt,
    started_at: task.startedAt,
    start_date: task.startDate,
    updated_at: task.updatedAt,
    completed_at: task.completedAt,
    department: task.department,
    due: task.due,
    priority: task.priority,
    status: task.status,
    completion_percent: task.completionPercent,
    pending_reason: task.pendingReason,
    delay_reason: task.delayReason,
    review_reason: task.reviewReason,
    planned_today: task.plannedToday,
    checklist_done: task.checklistDone,
    checklist_total: task.checklistTotal,
    raw_data: task,
  });
}

function taskFromRow(row: any): Task {
  return {
    id: row.id,
    title: row.title,
    description: row.description ?? undefined,
    projectId: row.project_id ?? undefined,
    projectName: row.project_name ?? undefined,
    assignee: row.assignee,
    assigneeId: row.assignee_id ?? undefined,
    createdById: row.created_by_id ?? undefined,
    reviewerId: row.reviewer_id ?? undefined,
    reviewerName: row.reviewer_name ?? undefined,
    approvalStatus: row.approval_status ?? "not-submitted",
    registeredAt: row.registered_at ?? undefined,
    startedAt: row.started_at ?? undefined,
    startDate: row.start_date ?? undefined,
    updatedAt: row.updated_at ?? undefined,
    completedAt: row.completed_at ?? undefined,
    department: row.department,
    due: row.due,
    priority: row.priority,
    status: row.status,
    completionPercent: row.completion_percent ?? undefined,
    pendingReason: row.pending_reason ?? undefined,
    delayReason: row.delay_reason ?? undefined,
    reviewReason: row.review_reason ?? undefined,
    plannedToday: row.planned_today ?? undefined,
    checklistDone: row.checklist_done ?? undefined,
    checklistTotal: row.checklist_total ?? undefined,
  };
}

function approvalRow(approval: Approval) {
  return clean({
    id: approval.id,
    type: approval.type,
    requester_id: approval.requesterId,
    requester: approval.requester,
    department: approval.department,
    priority: approval.priority,
    status: approval.status,
    submitted_at: approval.submittedAt,
    amount: approval.amount,
    purpose: approval.purpose,
    task_id: approval.taskId,
    task_title: approval.taskTitle,
    project_name: approval.projectName,
    completion_percent: approval.completionPercent,
    reason: approval.reason,
    approver_name: approval.approverName,
    response: approval.response,
    responded_by: approval.respondedBy,
    responded_at: approval.respondedAt,
    raw_data: approval,
  });
}

function approvalFromRow(row: any): Approval {
  return {
    id: row.id,
    type: row.type,
    requesterId: row.requester_id ?? undefined,
    requester: row.requester,
    department: row.department,
    priority: row.priority,
    status: row.status,
    submittedAt: row.submitted_at,
    amount: row.amount ?? undefined,
    purpose: row.purpose ?? undefined,
    taskId: row.task_id ?? undefined,
    taskTitle: row.task_title ?? undefined,
    projectName: row.project_name ?? undefined,
    completionPercent: row.completion_percent ?? undefined,
    reason: row.reason ?? undefined,
    approverName: row.approver_name ?? undefined,
    response: row.response ?? undefined,
    respondedBy: row.responded_by ?? undefined,
    respondedAt: row.responded_at ?? undefined,
  };
}

function activityRow(activity: Activity) {
  return clean({
    id: activity.id,
    user_id: activity.userId,
    user_name: activity.user,
    action: activity.action,
    time: activity.time,
    department: activity.department,
    project_id: activity.projectId,
    project_name: activity.projectName,
    task_id: activity.taskId,
    task_title: activity.taskTitle,
    type: activity.type,
    status: activity.status,
    raw_data: activity,
  });
}

function activityFromRow(row: any): Activity {
  return {
    id: row.id,
    userId: row.user_id ?? undefined,
    user: row.user_name,
    action: row.action,
    time: row.time,
    department: row.department ?? undefined,
    projectId: row.project_id ?? undefined,
    projectName: row.project_name ?? undefined,
    taskId: row.task_id ?? undefined,
    taskTitle: row.task_title ?? undefined,
    type: row.type ?? undefined,
    status: row.status ?? undefined,
  };
}

function notificationRow(notification: Notification) {
  return clean({
    id: notification.id,
    user_id: notification.userId,
    role: notification.role,
    department: notification.department,
    title: notification.title,
    body: notification.body,
    time: notification.time,
    read: notification.read,
    href: notification.href,
    raw_data: notification,
  });
}

function notificationFromRow(row: any): Notification {
  return {
    id: row.id,
    userId: row.user_id ?? undefined,
    role: row.role ?? undefined,
    department: row.department ?? undefined,
    title: row.title,
    body: row.body,
    time: row.created_at ?? row.time,
    read: row.read ?? false,
    href: row.href ?? undefined,
  };
}

async function upsert(table: string, row: Record<string, unknown>): Promise<SaveResult> {
  if (!supabase) return { ok: false, error: supabaseConfigError };
  const { error } = await supabase.from(table).upsert(row, { onConflict: "id" });
  if (error) {
    console.error(`Supabase ${table} upsert failed`, error);
    return { ok: false, error: error.message };
  }
  return { ok: true };
}

async function insert(table: string, row: Record<string, unknown>): Promise<SaveResult> {
  if (!supabase) return { ok: false, error: supabaseConfigError };
  const { error } = await supabase.from(table).insert(row);
  if (error) {
    console.error(`Supabase ${table} insert failed`, error);
    return { ok: false, error: error.message };
  }
  return { ok: true };
}

async function update(table: string, row: Record<string, unknown>): Promise<SaveResult> {
  if (!supabase) return { ok: false, error: supabaseConfigError };
  const { id, ...values } = row;
  const { data, error } = await supabase.from(table).update(values).eq("id", id).select("id").maybeSingle();
  if (error) {
    console.error(`Supabase ${table} update failed`, error);
    return { ok: false, error: error.message };
  }
  if (!data) return { ok: false, error: "Record not found or you do not have permission to update it." };
  return { ok: true };
}

async function deleteFrom(table: string, id: string): Promise<SaveResult> {
  if (!supabase) return { ok: false, error: supabaseConfigError };
  const { data, error } = await supabase.from(table).delete().eq("id", id).select("id").maybeSingle();
  if (error) {
    console.error(`Supabase ${table} delete failed`, error);
    return { ok: false, error: error.message };
  }
  if (!data) return { ok: false, error: "Record not found or you do not have permission to delete it." };
  return { ok: true };
}

async function insertMessage(message: MessageRecord): Promise<SaveResult> {
  return insert("pm_messages", messageRow(message));
}

export async function loadWorkspaceFromSupabase(authUserId: string): Promise<WorkspaceLoadResult> {
  if (!supabase) throw new Error(supabaseConfigError);
  const { data: profile, error: profileError } = await supabase
    .from("pm_users")
    .select("*")
    .eq("auth_user_id", authUserId)
    .maybeSingle();
  if (profileError) {
    console.error("Supabase authenticated profile load failed", profileError);
    throw new Error(`Could not load your employee profile: ${profileError.message}`);
  }
  if (!profile) {
    throw new Error(
      "Your Supabase account is not linked to an employee record. Ask an administrator to link your Auth user to the matching pm_users.auth_user_id.",
    );
  }

  const [usersRes, departmentsRes, projectsRes, tasksRes, approvalsRes, activitiesRes, notificationsRes] = await Promise.all([
    supabase.from("pm_users").select("*").order("created_at", { ascending: true }),
    supabase.from("pm_departments").select("*").order("created_at", { ascending: true }),
    supabase.from("pm_projects").select("*").order("created_at", { ascending: true }),
    supabase.from("pm_tasks").select("*").order("created_at", { ascending: false }),
    supabase.from("pm_approvals").select("*").order("created_at", { ascending: false }),
    supabase.from("pm_activities").select("*").order("created_at", { ascending: false }),
    supabase.from("pm_notifications").select("*").order("created_at", { ascending: false }),
  ]);

  const queryResults = [
    ["pm_users", usersRes],
    ["pm_departments", departmentsRes],
    ["pm_projects", projectsRes],
    ["pm_tasks", tasksRes],
    ["pm_approvals", approvalsRes],
    ["pm_activities", activitiesRes],
    ["pm_notifications", notificationsRes],
  ] as const;
  const errors = queryResults.flatMap(([table, result]) => {
    if (!result.error) return [];
    console.error(`Supabase ${table} load failed`, result.error);
    return [`${table}: ${result.error.message}`];
  });

  return {
    currentUser: userFromRow(profile),
    data: {
      users: (usersRes.data ?? []).map(userFromRow),
      departments: (departmentsRes.data ?? []).map(departmentFromRow),
      projects: (projectsRes.data ?? []).map(projectFromRow),
      tasks: (tasksRes.data ?? []).map(taskFromRow),
      approvals: (approvalsRes.data ?? []).map(approvalFromRow),
      activities: (activitiesRes.data ?? []).map(activityFromRow),
      notifications: (notificationsRes.data ?? []).map(notificationFromRow),
    },
    errors,
  };
}

export async function bootstrapSupabaseWorkspace(users: User[], departments: Department[], projects: Project[]) {
  if (!supabase) return;
  await Promise.all([
    ...users.map((user) => upsert("pm_users", userRow(user))),
    ...departments.map((department) => upsert("pm_departments", departmentRow(department))),
    ...projects.map((project) => upsert("pm_projects", projectRow(project))),
  ]);
}

export const db = {
  saveUser: (user: User) => upsert("pm_users", userRow(user)),
  saveProject: (project: Project) => upsert("pm_projects", projectRow(project)),
  createTask: (task: Task) => insert("pm_tasks", taskRow(task)),
  saveTask: (task: Task) => update("pm_tasks", taskRow(task)),
  deleteProject: (id: string) => deleteFrom("pm_projects", id),
  deleteTask: (id: string) => deleteFrom("pm_tasks", id),
  createApproval: (approval: Approval) => insert("pm_approvals", approvalRow(approval)),
  saveApproval: (approval: Approval) => update("pm_approvals", approvalRow(approval)),
  saveActivity: (activity: Activity) => insert("pm_activities", activityRow(activity)),
  saveNotification: (notification: Notification) => insert("pm_notifications", notificationRow(notification)),
  saveNotificationRead: (notification: Notification) => update("pm_notifications", notificationRow(notification)),
  saveMessage: insertMessage,
  saveHelpRequest,
};
