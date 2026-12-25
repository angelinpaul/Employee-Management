export type Role = "admin" | "head" | "member";

export interface User {
  id: string;
  authUserId?: string;
  employeeId?: string;
  name: string;
  email: string;
  role: Role;
  department: string;
  title: string;
  initials: string;
  managerId?: string;
}

export interface Department {
  id: string;
  name: string;
  headId: string;
  members: number;
  workload: number;
  activeProjects: number;
  performance: "up" | "down" | "flat";
}

export interface Project {
  id: string;
  name: string;
  description?: string;
  ownerId?: string;
  owner: string;
  department: string;
  progress: number;
  due: string;
  status: "on-track" | "at-risk" | "delayed" | "completed";
  priority: "low" | "medium" | "high" | "critical";
  teamSize: number;
}

export interface Task {
  id: string;
  title: string;
  description?: string;
  projectId?: string;
  projectName?: string;
  assignee: string;
  assigneeId?: string;
  createdById?: string;
  reviewerId?: string;
  reviewerName?: string;
  approvalStatus?: "not-submitted" | "pending" | "approved" | "rejected" | "changes";
  registeredAt?: string;
  startedAt?: string;
  startDate?: string;
  updatedAt?: string;
  completedAt?: string;
  department: string;
  due: string;
  priority: "low" | "medium" | "high" | "critical";
  status: "backlog" | "in-progress" | "in-review" | "blocked" | "changes" | "completed" | "approved";
  completionPercent?: number;
  pendingReason?: string;
  delayReason?: string;
  reviewReason?: string;
  plannedToday?: boolean;
  checklistDone?: number;
  checklistTotal?: number;
}

export interface Approval {
  id: string;
  type: string;
  requesterId?: string;
  requester: string;
  department: string;
  priority: "low" | "medium" | "high" | "critical";
  status: "pending" | "approved" | "rejected" | "changes" | "escalated";
  submittedAt: string;
  amount?: number;
  purpose?: string;
  taskId?: string;
  taskTitle?: string;
  projectName?: string;
  completionPercent?: number;
  reason?: string;
  approverName?: string;
  response?: string;
  respondedBy?: string;
  respondedAt?: string;
}

export interface Activity {
  id: string;
  userId?: string;
  user: string;
  action: string;
  time: string;
  department?: string;
  projectId?: string;
  projectName?: string;
  taskId?: string;
  taskTitle?: string;
  type?: string;
  status?: string;
}

export interface Notification {
  id: string;
  userId?: string;
  role?: Role;
  department?: string;
  title: string;
  body: string;
  time: string;
  read: boolean;
  href?: string;
}

export const departmentRoleOptions: Record<string, string[]> = {
  "Sales & Marketing": ["Sales Executive", "Marketing Executive", "Digital Marketer", "Designer", "Content Specialist", "Campaign Coordinator"],
  Tech: ["Junior Developer", "Senior Developer", "Testing Engineer", "UI/UX Designer", "Full Stack Developer", "DevOps Engineer"],
  "Electronics & R&D": ["Embedded Engineer", "R&D Engineer", "Hardware Technician", "Firmware Developer", "Electronics Testing Engineer"],
  Operations: ["Operations Executive", "Operations Manager", "Process Coordinator", "Logistics Coordinator", "Admin Coordinator"],
};

export const users: User[] = [];

export const departments: Department[] = [];

export const projects: Project[] = [];

export const initialTasks: Task[] = [];

export const initialApprovals: Approval[] = [];

export const activities: Activity[] = [];

export const upcomingDeadlines: any[] = [];

export const departmentProgress: any[] = [];

export const projectTrend: any[] = [];

export const tasksByDept: any[] = [];

export const reportSnapshot: any[] = [];

export type MyTaskStatus = "not-started" | "in-progress" | "completed";
export interface MyTask { id: string; title: string; due: string; department: string; status: MyTaskStatus; }
export const myTasks: MyTask[] = [];

export const messages: any[] = [];

export const projectDetail = null;
