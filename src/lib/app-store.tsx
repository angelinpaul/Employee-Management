import { useNavigate } from "@tanstack/react-router";
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { BriefcaseBusiness, LogIn, Eye, EyeOff } from "lucide-react";
import { toast } from "sonner";
import loginBg from "@/assets/login-bg.png";
import {
  type Task,
  type Approval,
  type Activity,
  type Department,
  type Notification,
  type Role,
  type User,
  type Project,
} from "@/data/mockData";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { db, loadWorkspaceFromSupabase } from "@/lib/supabase";

interface DemoAccount {
  email: string;
  password: string;
  name: string;
  role: Role;
}

const DEMO_SESSION_KEY = "employee-management-demo-account";
// These public client-side credentials are only for portfolio demonstrations.
const DEMO_ACCOUNTS: DemoAccount[] = [
  { email: "admin@example.com", password: "admin123", name: "Admin", role: "admin" },
  { email: "priya@example.com", password: "priya123", name: "Priya", role: "head" },
  { email: "rahul@example.com", password: "rahul123", name: "Rahul", role: "member" },
];

interface AppState {
  role: Role;
  setRole: (r: Role) => void;
  currentUser: User;
  login: (email: string, password: string) => Promise<string | null>;
  logout: () => void;
  users: User[];
  departments: Department[];
  visibleUsers: User[];
  addUser: (u: Omit<User, "id" | "initials" | "email"> & { email?: string }) => void;
  projects: Project[];
  visibleProjects: Project[];
  addProject: (
      p: Omit<Project, "id" | "progress" | "status" | "teamSize"> &
        Partial<Pick<Project, "progress" | "status" | "teamSize">>
    ) => Project;

  deleteProject: (id: string) => Promise<void>;

  findProjectByName: (name: string) => Project | undefined;
  tasks: Task[];
  allTasks: Task[];
  addTask: (t: Omit<Task, "id">) => void;
  deleteTask: (id: string) => Promise<void>;
  updateTaskStatus: (id: string, status: Task["status"]) => void;
  updateTaskDetails: (id: string, updates: Partial<Pick<Task, "completionPercent" | "pendingReason" | "delayReason" | "startDate" | "due">>) => void;
  submitTaskDelayReason: (id: string, reason: string) => void;
  submitTaskPendingInfo: (id: string, info: string) => void;
  submitLeaveRequest: (data: {
  leaveType: string;
  startDate: string;
  endDate: string;
  reason: string;
}) => void;
  submitTaskForReview: (id: string) => void;
  approvals: Approval[];
  setApprovalStatus: (id: string, status: Approval["status"], reason?: string) => void;
  replyToApproval: (id: string, response: string) => void;
  activities: Activity[];
  addActivity: (a: Omit<Activity, "id" | "time">) => void;
  notifications: Notification[];
  unreadNotifications: Notification[];
  markNotificationRead: (id: string) => void;
  risks: { id: string; title: string; severity: "low" | "medium" | "high" }[];
  addRisk: (title: string, severity: "low" | "medium" | "high") => void;
  comments: { id: string; user: string; text: string; time: string }[];
  addComment: (text: string) => void;
}

const Ctx = createContext<AppState | null>(null);

function isBlockedUserName(name: string) {
  return false;
}

function sanitizeUsers(users: User[] = []) {
  return users;
}

function timestamp() {
  return new Date().toLocaleString([], {
    year: "numeric",
    month: "short",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function initials(name: string) {
  return name
    .trim()
    .split(/\s+/)
    .map((part) => part[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();
}

function normalizeEmployeeId(value: string) {
  return value.trim().toUpperCase();
}

function headForDepartment(department: string, users: User[] = []) {
  return users.find((user) => user.role === "head" && user.department === department);
}

function normalizeApprovalStatus(task: Task): Task["approvalStatus"] {
  if (task.approvalStatus) return task.approvalStatus;
  if (task.status === "in-review") return "pending";
  if (task.status === "approved") return "approved";
  return "not-submitted";
}

function hydrateTask(task: Task): Task {
  return {
    ...task,
    completionPercent: task.completionPercent ?? (task.status === "completed" ? 100 : task.checklistTotal ? Math.round(((task.checklistDone ?? 0) / task.checklistTotal) * 100) : 0),
    plannedToday: task.plannedToday ?? (task.status === "backlog" || task.status === "in-progress"),
    approvalStatus: normalizeApprovalStatus(task),
  };
}

function scopeTasks(tasks: Task[], user: User) {
  if (user.role === "admin") return tasks;
  if (user.role === "head") return tasks.filter((task) => task.department === user.department);
  return tasks.filter((task) => task.assigneeId === user.id || task.assignee === user.name);
}

function scopeUsers(users: User[], user: User) {
  if (user.role === "admin") return users;
  if (user.role === "head") return users.filter((member) => member.department === user.department || member.id === user.id);
  return users.filter((member) => member.department === user.department || member.id === user.id || member.id === user.managerId);
}

function scopeProjects(projects: Project[], user: User) {
  if (user.role === "admin") return projects;
  if (user.role === "head") return projects.filter((project) => project.department === user.department);
  return projects.filter((project) => project.department === user.department || project.owner === user.name);
}

function demoUser(account: DemoAccount, users: User[]): User {
  const matchingUser = users.find(
    (user) =>
      user.role === account.role &&
      user.name.trim().split(/\s+/)[0].toLowerCase() === account.name.toLowerCase(),
  );
  const roleUser = users.find((user) => user.role === account.role);
  const name = matchingUser?.name ?? account.name;

  return {
    id: matchingUser?.id ?? `demo-${account.role}`,
    employeeId: matchingUser?.employeeId,
    name,
    email: account.email,
    role: account.role,
    department: matchingUser?.department ?? roleUser?.department ?? (account.role === "admin" ? "Administration" : "General"),
    title: matchingUser?.title ?? (account.role === "admin" ? "Administrator" : account.role === "head" ? "Department Head" : "Team Member"),
    initials: matchingUser?.initials ?? initials(name),
    managerId: matchingUser?.managerId,
  };
}

function LoginScreen({ onLogin }: { onLogin: (email: string, password: string) => Promise<string | null> }) {
  const [signIn, setSignIn] = useState({ email: "", password: "" });
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);

  async function submitSignIn() {
    setError("");
    if (!signIn.email.trim() || !signIn.password) {
      setError("Email and password are required.");
      return;
    }
    setLoading(true);
    try {
      const result = await onLogin(signIn.email, signIn.password);
      if (result) setError(result);
    } catch (error) {
      console.error("Sign-in failed", error);
      setError(error instanceof Error ? error.message : "Sign-in failed. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div
      className="min-h-screen grid place-items-center p-4 bg-no-repeat"
      style={{
        backgroundImage: `url(${loginBg})`,
        backgroundSize: "cover",
        backgroundPosition: "center",
        backgroundColor: "#3387e7",
      }}
    >
      <Card className="w-full max-w-md p-8 rounded-2xl bg-white/95 shadow-2xl border border-white/40 backdrop-blur-sm">
        <div className="flex items-center gap-3 mb-6">
          <div className="size-11 rounded-lg bg-primary grid place-items-center text-primary-foreground">
            <BriefcaseBusiness className="size-5" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-slate-800">Employee Project Management System</h1>
            <p className="text-sm text-slate-500">Sign in with a demo account.</p>
          </div>
        </div>
        <div className="space-y-4">
          <div>
            <Label className="text-sm font-medium text-slate-700">Email</Label>
            <Input value={signIn.email} onChange={(event) => setSignIn({ ...signIn, email: event.target.value })} placeholder="name@organization.com" autoComplete="username" />
          </div>
          <div>
            <Label>Password</Label>
            <div className="relative">
              <Input
                type={showPassword ? "text" : "password"}
                value={signIn.password}
                onChange={(event) => setSignIn({ ...signIn, password: event.target.value })}
                placeholder="Enter password"
                autoComplete="current-password"
                className="pr-10"
              />
              <button type="button" onClick={() => setShowPassword(!showPassword)} className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-500" aria-label={showPassword ? "Hide password" : "Show password"}>
                {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
              </button>
            </div>
          </div>
          {error && <div className="rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive">{error}</div>}
          <Button className="w-full" onClick={submitSignIn} disabled={loading}>
            <LogIn className="size-4" /> {loading ? "Signing in..." : "Sign In"}
          </Button>
        </div>
      </Card>
    </div>
  );
}

export function AppProvider({ children }: { children: ReactNode }) {
  const navigate = useNavigate();
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [users, setUsers] = useState<User[]>([]);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [approvals, setApprovals] = useState<Approval[]>([]);
  const [activities, setActivities] = useState<Activity[]>([]);
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [risks, setRisks] = useState<{ id: string; title: string; severity: "low" | "medium" | "high" }[]>([]);
  const [comments, setComments] = useState<{ id: string; user: string; text: string; time: string }[]>([]);

  useEffect(() => {
    let cancelled = false;

    async function initializeDemoSession() {
      let data = null;
      try {
        data = await loadWorkspaceFromSupabase();
      } catch (error) {
        console.error("Supabase workspace load failed", error);
      }

      if (cancelled) return;
      if (data) {
        setUsers(data.users);
        setDepartments(data.departments);
        setProjects(data.projects);
        setTasks(data.tasks.map(hydrateTask));
        setApprovals(data.approvals);
        setActivities(data.activities);
        setNotifications(data.notifications);
      }

      const savedEmail = window.localStorage.getItem(DEMO_SESSION_KEY);
      const savedAccount = DEMO_ACCOUNTS.find((account) => account.email === savedEmail);
      if (savedAccount) {
        setCurrentUser(demoUser(savedAccount, data?.users ?? []));
      }
    }

    void initializeDemoSession().catch((error: unknown) => {
      console.error("Demo session restore failed", error);
    });

    return () => {
      cancelled = true;
    };
  }, []);

  const visibleTasks = useMemo(() => (currentUser ? scopeTasks(tasks, currentUser) : []), [tasks, currentUser]);
  const visibleUsers = useMemo(() => (currentUser ? scopeUsers(users, currentUser) : []), [users, currentUser]);
  const visibleProjects = useMemo(() => (currentUser ? scopeProjects(projects, currentUser) : []), [projects, currentUser]);
  const visibleApprovals = useMemo(() => {
  if (!currentUser) return [];

  if (currentUser.role === "admin") {
    return approvals;
  }

  if (currentUser.role === "head") {
    return approvals.filter((approval) => {
      if (approval.type === "Leave Request") {
        return approval.department === currentUser.department || approval.requester === currentUser.name;
      }

      return (
        approval.department === currentUser.department ||
        approval.approverName === currentUser.name ||
        approval.requester === currentUser.name
      );
    });
  }

  return approvals.filter((approval) => approval.requester === currentUser.name);
}, [approvals, currentUser]);
  const visibleActivities = useMemo(() => {
    if (!currentUser) return [];
    if (currentUser.role === "admin") return activities;
    if (currentUser.role === "head") return activities.filter((activity) => activity.department === currentUser.department || activity.user === currentUser.name);
    return activities.filter((activity) => activity.user === currentUser.name);
  }, [activities, currentUser]);
  const visibleNotifications = useMemo(() => {
    if (!currentUser) return [];
    return notifications.filter((notification) =>
      notification.userId === currentUser.id ||
      notification.role === currentUser.role ||
      (notification.department === currentUser.department && (currentUser.role === "head" || notification.role !== "head"))
    );
  }, [notifications, currentUser]);

  function addStoredActivity(activity: Omit<Activity, "id" | "time">) {
    const newActivity = { ...activity, id: `a-${Date.now()}`, time: "Just now" };
    setActivities((previous) => [newActivity, ...previous]);
    void db.saveActivity(newActivity);
  }

  function notify(notification: Omit<Notification, "id" | "time" | "read">) {
    const now = Date.now();
    const newNotification = { ...notification, id: `n-${now}`, time: new Date(now).toISOString(), read: false };
    setNotifications((previous) => [newNotification, ...previous]);
    void db.saveNotification(newNotification);
  }

  async function login(emailInput: string, password: string) {
    const email = emailInput.trim().toLowerCase();
    if (!email || !password) return "Email and password are required.";

    const account = DEMO_ACCOUNTS.find(
      (demoAccount) => demoAccount.email === email && demoAccount.password === password,
    );
    if (!account) return "Email or password is incorrect.";

    try {
      window.localStorage.setItem(DEMO_SESSION_KEY, account.email);
    } catch (error) {
      console.error("Demo session could not be saved", error);
      return "Unable to save the demo session in this browser.";
    }

    setCurrentUser(demoUser(account, users));
    await navigate({ to: "/dashboard" });
    return null;
  }

  if (!currentUser) return <LoginScreen onLogin={login} />;

  const value: AppState = {
    role: currentUser.role,
    setRole: (role) => setCurrentUser((user) => user ? { ...user, role } : user),
    currentUser,
    login,
    logout: () => {
      try {
        window.localStorage.removeItem(DEMO_SESSION_KEY);
      } catch (error) {
        console.error("Demo session could not be cleared", error);
      }
      setCurrentUser(null);
    },
    users,
    departments,
    visibleUsers,
    addUser: () => {
      addStoredActivity({ user: currentUser.name, action: "attempted to add a user outside the preconfigured accounts", department: currentUser.department, type: "user" });
    },
    projects,
    visibleProjects,
    addProject: (project) => {
      const newProject: Project = {
        ...project,
        id: `p-${Date.now()}`,
        progress: project.progress ?? 0,
        status: project.status ?? "on-track",
        teamSize: project.teamSize ?? 1,
      };
      setProjects((previous) => [newProject, ...previous]);
      void db.saveProject(newProject);
      addStoredActivity({ user: currentUser.name, action: `created project "${newProject.name}"`, department: newProject.department, projectId: newProject.id, projectName: newProject.name, type: "project" });
      return newProject;
    },
       deleteProject: async (id: string) => {
          if (!currentUser) return;

          if (
            currentUser.role !== "admin" &&
            currentUser.role !== "head"
          ) {
            toast.error("Only admins and department heads can delete projects.");
            return;
          }

          const project = projects.find((item) => item.id === id);

          if (!project) {
            toast.error("Project not found.");
            return;
          }

          if (
            currentUser.role === "head" &&
            project.department !== currentUser.department
          ) {
            toast.error("You can only delete projects from your department.");
            return;
          }

          setProjects((previous) =>
            previous.filter((item) => item.id !== id)
          );

          addStoredActivity({
            user: currentUser.name,
            action: `deleted project "${project.name}"`,
            department: project.department,
            projectId: project.id,
            projectName: project.name,
            type: "project",
          });

          toast.success("Project deleted.");
        },
    findProjectByName: (name) => projects.find((project) => project.name.trim().toLowerCase() === name.trim().toLowerCase()),
    tasks: visibleTasks,
    allTasks: tasks,
    addTask: (task) => {
      const assignee = users.find((user) => user.id === task.assigneeId || user.name === task.assignee);
      const project = projects.find((item) => item.id === task.projectId || item.name.trim().toLowerCase() === task.projectName?.trim().toLowerCase());
      if (!project) throw new Error("Create or select a project before adding a task.");
      const reviewer = task.reviewerId
        ? users.find((user) => user.id === task.reviewerId)
        : headForDepartment(project.department, users);
      const newTask: Task = {
        ...task,
        id: `t-${Date.now()}`,
        projectId: project.id,
        projectName: project.name,
        assignee: assignee?.name ?? task.assignee,
        assigneeId: assignee?.id ?? task.assigneeId,
        department: project.department,
        createdById: currentUser.id,
        reviewerId: reviewer?.id,
        reviewerName: reviewer?.name,
        approvalStatus: task.approvalStatus ?? "not-submitted",
        registeredAt: task.registeredAt ?? timestamp(),
        startDate: task.startDate ?? new Date().toISOString().slice(0, 10),
        startedAt: task.status === "in-progress" || task.status === "in-review" ? (task.startedAt ?? timestamp()) : task.startedAt,
        updatedAt: timestamp(),
        completedAt: task.status === "completed" ? (task.completedAt ?? timestamp()) : task.completedAt,
        completionPercent: task.status === "completed" ? 100 : (task.completionPercent ?? 0),
      };
      setTasks((previous) => [newTask, ...previous]);
      void db.saveTask(newTask);
      addStoredActivity({ user: currentUser.name, action: `created task "${task.title}"`, department: project.department, projectId: project.id, projectName: project.name, taskId: newTask.id, taskTitle: newTask.title, type: "task", status: newTask.status });
      if (assignee?.id && assignee.id !== currentUser.id) {
        notify({ userId: assignee.id, title: "New task assigned", body: `${currentUser.name} assigned "${newTask.title}"`, href: "/tasks" });
      }
      if (reviewer?.id) {
        notify({ userId: reviewer.id, role: "head", department: project.department, title: "Task created", body: `${newTask.title} was created in ${project.name}`, href: "/tasks" });
      }
      notify({ role: "admin", title: "Task created", body: `${currentUser.name} created "${newTask.title}"`, href: "/tasks" });
    },
    deleteTask: async (id: string) => {
      if (!currentUser) return;
      if (currentUser.role !== "head") {
        toast.error("Only department heads can delete tasks.");
        return;
      }
      const task = tasks.find((t) => t.id === id);
      // optimistic remove
      setTasks((previous) => previous.filter((t) => t.id !== id));
      const res = await db.deleteTask(id);
      if (!res.ok) {
        toast.error(res.error ?? "Failed to delete task");
        // revert
        if (task) setTasks((prev) => [task, ...prev]);
        return;
      }
      addStoredActivity({ user: currentUser.name, action: `deleted task "${task?.title ?? id}"`, department: task?.department, projectId: task?.projectId, projectName: task?.projectName, taskId: id, taskTitle: task?.title, type: "task" });
      toast.success("Task deleted");
    },
    updateTaskStatus: (id, status) => {
      setTasks((previous) => previous.map((task) => {
        if (task.id !== id) return task;
        const updated = { ...task, status, updatedAt: timestamp() };
        void db.saveTask(updated);
        return updated;
      }));
    },
    updateTaskDetails: (id, updates) => {
      setTasks((previous) => previous.map((task) => {
        if (task.id !== id) return task;
        const updated = { ...task, ...updates, updatedAt: timestamp() };
        void db.saveTask(updated);
        return updated;
      }));
    },
    submitTaskDelayReason: (id, reason) => {
      setTasks((previous) => previous.map((task) => {
        if (task.id !== id) return task;
        const updated = { ...task, delayReason: reason, status: "in-review" as const, updatedAt: timestamp() };
        void db.saveTask(updated);
        return updated;
      }));
    },
    submitTaskPendingInfo: (id, info) => {
      setTasks((previous) => previous.map((task) => {
        if (task.id !== id) return task;
        const updated = { ...task, pendingReason: info, status: "in-review" as const, updatedAt: timestamp() };
        void db.saveTask(updated);
        return updated;
      }));
    },
    submitLeaveRequest: (data) => {
      const newApproval: Approval = {
        id: `a-${Date.now()}`,
        type: "Leave Request",
        status: "pending",
        requester: currentUser.name,
        department: currentUser.department,
        priority: "medium",
        submittedAt: timestamp(),
        purpose: `${data.leaveType} from ${data.startDate} to ${data.endDate}`,
        reason: data.reason,
      };
      setApprovals((previous) => [newApproval, ...previous]);
      void db.saveApproval(newApproval);
      notify({ role: "admin", title: "New leave request", body: `${currentUser.name} requested leave: ${data.leaveType}`, href: "/approvals" });
    },
    submitTaskForReview: (id) => {
      setTasks((previous) => previous.map((task) => {
        if (task.id !== id) return task;
        const updated = { ...task, status: "in-review" as const, updatedAt: timestamp() };
        void db.saveTask(updated);
        return updated;
      }));
    },
    approvals: visibleApprovals,
    setApprovalStatus: (id, status, reason) => {
      setApprovals((previous) => previous.map((approval) => {
        if (approval.id !== id) return approval;
        const updated = { ...approval, status, reason };
        void db.saveApproval(updated);
        return updated;
      }));
    },
    replyToApproval: (id, response) => {
      setApprovals((previous) => previous.map((approval) => {
        if (approval.id !== id) return approval;
        const updated = { ...approval, response, respondedAt: timestamp(), respondedBy: currentUser.name };
        void db.saveApproval(updated);
        return updated;
      }));
    },
    activities: visibleActivities,
    addActivity: (activity) => {
      const newActivity = { ...activity, id: `a-${Date.now()}`, time: "Just now" };
      setActivities((previous) => [newActivity, ...previous]);
      void db.saveActivity(newActivity);
    },
    notifications: visibleNotifications,
    unreadNotifications: notifications.filter((notification) => !notification.read),
    markNotificationRead: (id) => {
      setNotifications((previous) => previous.map((notification) => {
        if (notification.id !== id) return notification;
        const updated = { ...notification, read: true };
        void db.saveNotificationRead(updated);
        return updated;
      }));
    },
    risks,
    addRisk: (title, severity) => {
      setRisks((previous) => [...previous, { id: `r-${Date.now()}`, title, severity }]);
    },
    comments,
    addComment: (text) => {
      setComments((previous) => [{ id: `c-${Date.now()}`, user: currentUser.name, text, time: timestamp() }, ...previous]);
    },
  };

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useApp(): AppState {
  const context = useContext(Ctx);
  if (!context) throw new Error("useApp must be used within AppProvider");
  return context;
}
