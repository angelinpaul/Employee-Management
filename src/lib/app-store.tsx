import { useNavigate } from "@tanstack/react-router";
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { BriefcaseBusiness, LogIn, Eye, EyeOff } from "lucide-react";
import { toast } from "sonner";
import type { Session } from "@supabase/supabase-js";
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
import {
  db,
  isSupabaseConfigured,
  loadWorkspaceFromSupabase,
  supabase,
  supabaseConfigError,
  type WorkspaceData,
} from "@/lib/supabase";

interface AppState {
  role: Role;
  currentUser: User;
  login: (email: string, password: string) => Promise<string | null>;
  logout: () => void;
  users: User[];
  departments: Department[];
  visibleUsers: User[];
  addUser: (u: Omit<User, "id" | "initials" | "email"> & { email?: string }) => void;
  projects: Project[];
  visibleProjects: Project[];
  workspaceError: string | null;
  isWorkspaceLoading: boolean;
  isRefreshingWorkspace: boolean;
  refreshWorkspace: () => Promise<void>;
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

function persistWrite(action: string, operation: Promise<{ ok: true } | { ok: false; error: string }>) {
  void operation.then((result) => {
    if (!result.ok) toast.error(`${action} failed: ${result.error}`);
  }).catch((error: unknown) => {
    console.error(`Supabase ${action} failed`, error);
    toast.error(`${action} failed. Check your connection and permissions.`);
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
  return users.filter((member) => member.id === user.id);
}

function scopeProjects(projects: Project[], user: User) {
  if (user.role === "admin") return projects;
  if (user.role === "head") return projects.filter((project) => project.department === user.department);
  return projects;
}

type Registration = { name: string; email: string; password: string };
type RegistrationResult = { error?: string; message?: string };

function friendlyAuthError(message: string) {
  if (/invalid login credentials/i.test(message)) return "Incorrect email or password. Please try again.";
  if (/email not confirmed/i.test(message)) return "Please confirm your email first. Check your inbox and spam folder.";
  if (/already registered/i.test(message)) return "This email already has an account. Please sign in.";
  if (/rate limit|too many/i.test(message)) return "Too many attempts. Please wait a few minutes and try again.";
  if (/failed to fetch|network/i.test(message)) return "Could not reach the server. Check your internet connection and Supabase URL.";
  if (/database error saving new user/i.test(message)) return "The account could not be saved. Ask an administrator to check the database setup.";
  return message;
}

function LoginScreen({
  onLogin,
  onRegister,
  authError,
  onLogout,
}: {
  onLogin: (email: string, password: string) => Promise<string | null>;
  onRegister: (registration: Registration) => Promise<RegistrationResult>;
  authError: string | null;
  onLogout?: () => void;
}) {
  const [isRegistering, setIsRegistering] = useState(false);
  const [signIn, setSignIn] = useState({ email: "", password: "" });
  const [registration, setRegistration] = useState<Registration>({
    name: "",
    email: "",
    password: "",
  });
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [loading, setLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [confirmPassword, setConfirmPassword] = useState("");

  async function submitSignIn() {
    setError("");
    setNotice("");
    if (!signIn.email.trim() || !signIn.password) {
      setError("Email and password are required.");
      return;
    }
    setLoading(true);
    try {
      const result = await onLogin(signIn.email, signIn.password);
      if (result) setError(friendlyAuthError(result));
    } catch (error) {
      console.error("Sign-in failed", error);
      setError(error instanceof Error ? friendlyAuthError(error.message) : "Sign-in failed. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  async function submitRegistration() {
    setError("");
    setNotice("");
    if (!registration.name.trim() || !registration.email.trim() || !registration.password) {
      setError("Name, email, and password are required.");
      return;
    }
    if (registration.password.length < 6) {
      setError("Password must contain at least 6 characters.");
      return;
    }
    if (registration.password !== confirmPassword) {
      setError("Passwords do not match.");
      return;
    }
    setLoading(true);
    try {
      const result = await onRegister(registration);
      if (result.error) setError(friendlyAuthError(result.error));
      if (result.message) {
        setNotice(result.message);
        setSignIn({ email: registration.email, password: "" });
        setConfirmPassword("");
        setIsRegistering(false);
      }
    } catch (error) {
      console.error("Supabase registration failed", error);
      setError(error instanceof Error ? friendlyAuthError(error.message) : "Account registration failed. Please try again.");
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
            <p className="text-sm text-slate-500">{isRegistering ? "Create an employee account." : "Sign in with your organization account."}</p>
          </div>
        </div>
        <form
          className="space-y-4 text-slate-800"
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            if (loading) return;
            void (isRegistering ? submitRegistration() : submitSignIn());
          }}
        >
          {isRegistering && (
            <>
              <div>
                <Label className="text-sm font-medium text-slate-700">Full name</Label>
                <Input value={registration.name} onChange={(event) => setRegistration({ ...registration, name: event.target.value })} autoComplete="name" />
              </div>
            </>
          )}
          <div>
            <Label className="text-sm font-medium text-slate-700">Email</Label>
            <Input
              value={isRegistering ? registration.email : signIn.email}
              onChange={(event) => isRegistering
                ? setRegistration({ ...registration, email: event.target.value })
                : setSignIn({ ...signIn, email: event.target.value })}
              placeholder="name@organization.com"
              autoComplete="username"
              type="email"
            />
          </div>
          <div>
            <Label>Password</Label>
            <div className="relative">
              <Input
                type={showPassword ? "text" : "password"}
                value={isRegistering ? registration.password : signIn.password}
                onChange={(event) => isRegistering
                  ? setRegistration({ ...registration, password: event.target.value })
                  : setSignIn({ ...signIn, password: event.target.value })}
                placeholder={isRegistering ? "At least 6 characters" : "Enter password"}
                autoComplete={isRegistering ? "new-password" : "current-password"}
                className="pr-10"
              />
              <button type="button" onClick={() => setShowPassword(!showPassword)} className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-500" aria-label={showPassword ? "Hide password" : "Show password"}>
                {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
              </button>
            </div>
          </div>
          {isRegistering && (
            <div>
              <Label htmlFor="confirm-password" className="text-sm font-medium text-slate-700">Confirm password</Label>
              <Input id="confirm-password" type={showPassword ? "text" : "password"} value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} autoComplete="new-password" placeholder="Type the password again" />
            </div>
          )}
          {authError && <div role="alert" className="rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive">{authError}</div>}
          {notice && <div role="status" className="rounded-md bg-primary/10 px-3 py-2 text-sm text-primary">{notice}</div>}
          {error && <div className="rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive">{error}</div>}
          <Button type="submit" className="w-full" disabled={loading || !isSupabaseConfigured}>
            <LogIn className="size-4" /> {loading ? "Please wait..." : isRegistering ? "Create Account" : "Sign In"}
          </Button>
          {!isSupabaseConfigured && <p role="alert" className="text-sm text-destructive">{supabaseConfigError}</p>}
          <button
            type="button"
            className="w-full text-sm text-primary underline-offset-4 hover:underline"
            onClick={() => {
              setIsRegistering(!isRegistering);
              setError("");
              setNotice("");
              setConfirmPassword("");
            }}
          >
            {isRegistering ? "Already registered? Sign in" : "Need an account? Register"}
          </button>
          {onLogout && (
            <Button type="button" className="w-full" variant="outline" onClick={onLogout}>
              Sign out of this unlinked account
            </Button>
          )}
        </form>
      </Card>
    </div>
  );
}

export function AppProvider({ children }: { children: ReactNode }) {
  const navigate = useNavigate();
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [users, setUsers] = useState<User[]>([]);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [approvals, setApprovals] = useState<Approval[]>([]);
  const [activities, setActivities] = useState<Activity[]>([]);
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [risks, setRisks] = useState<{ id: string; title: string; severity: "low" | "medium" | "high" }[]>([]);
  const [comments, setComments] = useState<{ id: string; user: string; text: string; time: string }[]>([]);
  const [workspaceError, setWorkspaceError] = useState<string | null>(null);
  const [isWorkspaceLoading, setIsWorkspaceLoading] = useState(true);
  const [isRefreshingWorkspace, setIsRefreshingWorkspace] = useState(false);

  const applyWorkspaceData = useCallback((data: WorkspaceData) => {
    setUsers(data.users);
    setDepartments(data.departments);
    setProjects(data.projects);
    setTasks(data.tasks.map(hydrateTask));
    setApprovals(data.approvals);
    setActivities(data.activities);
    setNotifications(data.notifications);
  }, []);

  const refreshWorkspace = useCallback(async () => {
    if (!session) {
      setWorkspaceError("Sign in to load workspace records.");
      return;
    }
    setIsRefreshingWorkspace(true);
    try {
      const { data, errors, currentUser: profile } = await loadWorkspaceFromSupabase(session.user.id);
      applyWorkspaceData(data);
      setCurrentUser(profile);
      setWorkspaceError(errors.length ? `Some workspace data failed to load: ${errors.join("; ")}` : null);
    } catch (error) {
      console.error("Supabase workspace load failed", error);
      setWorkspaceError(error instanceof Error ? error.message : "Unable to load workspace data from Supabase.");
    } finally {
      setIsRefreshingWorkspace(false);
    }
  }, [applyWorkspaceData, session]);

  useEffect(() => {
    if (!supabase) {
      setWorkspaceError(supabaseConfigError);
      setIsWorkspaceLoading(false);
      setAuthReady(true);
      return;
    }

    let active = true;
    const { data: authListener } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession);
    });

    // TEMPORARY, local development only: sign in automatically so the login screen is skipped.
    // To turn it off, delete VITE_DEV_EMAIL and VITE_DEV_PASSWORD from .env.local and restart.
    const devEmail = import.meta.env.DEV ? import.meta.env.VITE_DEV_EMAIL : undefined;
    const devPassword = import.meta.env.DEV ? import.meta.env.VITE_DEV_PASSWORD : undefined;
    const client = supabase;
    const loadSession = async () => {
      const current = await client.auth.getSession();
      if (current.data.session || !devEmail || !devPassword) return current;
      const signedIn = await client.auth.signInWithPassword({ email: devEmail, password: devPassword });
      if (signedIn.error && active) window.alert(`Automatic sign-in failed: ${signedIn.error.message}`);
      return signedIn;
    };

    void loadSession().then(({ data, error }) => {
      if (!active) return;
      if (error) {
        console.error("Supabase session restore failed", error);
        setWorkspaceError(`Could not restore your Supabase session: ${error.message}`);
      }
      setSession(data.session);
      setAuthReady(true);
    }).catch((error: unknown) => {
      if (!active) return;
      console.error("Supabase session restore failed", error);
      setWorkspaceError(error instanceof Error ? error.message : "Could not restore your Supabase session.");
      setAuthReady(true);
    });

    return () => {
      active = false;
      authListener.subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (!authReady) return;
    let active = true;

    if (!session) {
      setCurrentUser(null);
      setUsers([]);
      setDepartments([]);
      setProjects([]);
      setTasks([]);
      setApprovals([]);
      setActivities([]);
      setNotifications([]);
      setWorkspaceError(null);
      setIsWorkspaceLoading(false);
      return;
    }

    setIsWorkspaceLoading(true);
    void loadWorkspaceFromSupabase(session.user.id).then(({ data, errors, currentUser: profile }) => {
      if (!active) return;
      applyWorkspaceData(data);
      setCurrentUser(profile);
      setWorkspaceError(errors.length ? `Some workspace data failed to load: ${errors.join("; ")}` : null);
    }).catch((error: unknown) => {
      if (!active) return;
      console.error("Supabase workspace load failed", error);
      setCurrentUser(null);
      setWorkspaceError(error instanceof Error ? error.message : "Unable to load workspace data from Supabase.");
    }).finally(() => {
      if (active) setIsWorkspaceLoading(false);
    });

    return () => {
      active = false;
    };
  }, [session, authReady, applyWorkspaceData]);

  useEffect(() => {
    if (!supabase || !session) return;

    const workspaceTables = [
      "pm_users",
      "pm_departments",
      "pm_projects",
      "pm_tasks",
      "pm_approvals",
      "pm_activities",
      "pm_notifications",
    ];
    let channel = supabase.channel(`workspace-${session.user.id}`);
    for (const table of workspaceTables) {
      channel = channel.on(
        "postgres_changes",
        { event: "*", schema: "public", table },
        () => { void refreshWorkspace(); },
      );
    }
    channel.subscribe((status, error) => {
      if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
        console.error("Supabase workspace realtime subscription failed", error);
        setWorkspaceError("Live workspace updates are unavailable. Use Refresh data to load the latest records.");
      }
    });

    return () => {
      if (supabase) void supabase.removeChannel(channel);
    };
  }, [refreshWorkspace, session]);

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
        return approval.department === currentUser.department || approval.requesterId === currentUser.id;
      }

      return (
        approval.department === currentUser.department ||
        approval.approverName === currentUser.name ||
        approval.requesterId === currentUser.id
      );
    });
  }

  return approvals.filter((approval) => approval.requesterId === currentUser.id);
}, [approvals, currentUser]);
  const visibleActivities = useMemo(() => {
    if (!currentUser) return [];
    if (currentUser.role === "admin") return activities;
    if (currentUser.role === "head") return activities.filter((activity) => activity.department === currentUser.department || activity.userId === currentUser.id);
    return activities.filter((activity) => activity.userId === currentUser.id);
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
    if (!currentUser) return;
    const newActivity = {
      ...activity,
      userId: currentUser.id,
      user: currentUser.name,
      department: activity.department ?? currentUser.department,
      id: `a-${Date.now()}`,
      time: "Just now",
    };
    setActivities((previous) => [newActivity, ...previous]);
    persistWrite("Activity save", db.saveActivity(newActivity));
  }

  function notify(notification: Omit<Notification, "id" | "time" | "read">) {
    if (!currentUser) return;
    const now = Date.now();
    const newNotification = {
      ...notification,
      department: notification.department ?? currentUser.department,
      id: `n-${now}`,
      time: new Date(now).toISOString(),
      read: false,
    };
    setNotifications((previous) => [newNotification, ...previous]);
    persistWrite("Notification save", db.saveNotification(newNotification));
  }

  async function login(emailInput: string, password: string) {
    const email = emailInput.trim().toLowerCase();
    if (!email || !password) return "Email and password are required.";
    if (!supabase) return supabaseConfigError;
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) {
      console.error("Supabase sign-in failed", error);
      return error.message;
    }
    await navigate({ to: "/dashboard" });
    return null;
  }

  async function register(registration: Registration): Promise<RegistrationResult> {
    if (!supabase) return { error: supabaseConfigError };
    const name = registration.name.trim();
    const { data, error } = await supabase.auth.signUp({
      email: registration.email.trim().toLowerCase(),
      password: registration.password,
      options: {
        data: {
          full_name: name,
          initials: initials(name),
        },
      },
    });
    if (error) {
      console.error("Supabase registration failed", error);
      return { error: error.message };
    }
    if (data.user && data.user.identities?.length === 0) {
      return { error: "User already registered" };
    }
    if (data.session) {
      await navigate({ to: "/dashboard" });
      return { message: "Account created. New registrations start with member access; existing employee records may need administrator linking before workspace access." };
    }
    return { message: "Account created. Check your email to confirm it, then sign in. Existing employee records may need an administrator to link the Auth account." };
  }

  function logout() {
    if (!supabase) return;
    void supabase.auth.signOut().then(({ error }) => {
      if (error) {
        console.error("Supabase sign-out failed", error);
        toast.error(`Sign out failed: ${error.message}`);
      }
    }).catch((error: unknown) => {
      console.error("Supabase sign-out failed", error);
      toast.error("Sign out failed. Please try again.");
    });
  }

  if (!authReady || (session && isWorkspaceLoading && !currentUser)) {
    return <div role="status" className="grid min-h-screen place-items-center text-sm text-muted-foreground">Connecting to your workspace...</div>;
  }
  if (!currentUser) {
    return <LoginScreen onLogin={login} onRegister={register} authError={workspaceError} onLogout={session ? logout : undefined} />;
  }

  const value: AppState = {
    role: currentUser.role,
    currentUser,
    login,
    logout,
    users,
    departments,
    visibleUsers,
    addUser: () => {
      addStoredActivity({ user: currentUser.name, action: "attempted to add a user outside the preconfigured accounts", department: currentUser.department, type: "user" });
    },
    projects,
    visibleProjects,
    workspaceError,
    isWorkspaceLoading,
    isRefreshingWorkspace,
    refreshWorkspace,
    addProject: (project) => {
      const newProject: Project = {
        ...project,
        id: `p-${Date.now()}`,
        progress: project.progress ?? 0,
        status: project.status ?? "on-track",
        teamSize: project.teamSize ?? 1,
      };
      setProjects((previous) => [newProject, ...previous]);
      persistWrite("Project save", db.saveProject(newProject));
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

          setProjects((previous) => previous.filter((item) => item.id !== id));
          const result = await db.deleteProject(id);
          if (!result.ok) {
            setProjects((previous) => [project, ...previous]);
            toast.error(`Project could not be deleted: ${result.error}`);
            return;
          }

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
      persistWrite("Task create", db.createTask(newTask));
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
        persistWrite("Task update", db.saveTask(updated));
        return updated;
      }));
    },
    updateTaskDetails: (id, updates) => {
      setTasks((previous) => previous.map((task) => {
        if (task.id !== id) return task;
        const updated = { ...task, ...updates, updatedAt: timestamp() };
        persistWrite("Task update", db.saveTask(updated));
        return updated;
      }));
    },
    submitTaskDelayReason: (id, reason) => {
      setTasks((previous) => previous.map((task) => {
        if (task.id !== id) return task;
        const updated = { ...task, delayReason: reason, status: "in-review" as const, updatedAt: timestamp() };
        persistWrite("Task update", db.saveTask(updated));
        return updated;
      }));
    },
    submitTaskPendingInfo: (id, info) => {
      setTasks((previous) => previous.map((task) => {
        if (task.id !== id) return task;
        const updated = { ...task, pendingReason: info, status: "in-review" as const, updatedAt: timestamp() };
        persistWrite("Task update", db.saveTask(updated));
        return updated;
      }));
    },
    submitLeaveRequest: (data) => {
      const newApproval: Approval = {
        id: `a-${Date.now()}`,
        type: "Leave Request",
        status: "pending",
        requesterId: currentUser.id,
        requester: currentUser.name,
        department: currentUser.department,
        priority: "medium",
        submittedAt: timestamp(),
        purpose: `${data.leaveType} from ${data.startDate} to ${data.endDate}`,
        reason: data.reason,
      };
      setApprovals((previous) => [newApproval, ...previous]);
      persistWrite("Approval save", db.createApproval(newApproval));
      notify({ role: "admin", title: "New leave request", body: `${currentUser.name} requested leave: ${data.leaveType}`, href: "/approvals" });
    },
    submitTaskForReview: (id) => {
      setTasks((previous) => previous.map((task) => {
        if (task.id !== id) return task;
        const updated = { ...task, status: "in-review" as const, updatedAt: timestamp() };
        persistWrite("Task update", db.saveTask(updated));
        return updated;
      }));
    },
    approvals: visibleApprovals,
    setApprovalStatus: (id, status, reason) => {
      setApprovals((previous) => previous.map((approval) => {
        if (approval.id !== id) return approval;
        const updated = { ...approval, status, reason };
        persistWrite("Approval update", db.saveApproval(updated));
        return updated;
      }));
    },
    replyToApproval: (id, response) => {
      setApprovals((previous) => previous.map((approval) => {
        if (approval.id !== id) return approval;
        const updated = { ...approval, response, respondedAt: timestamp(), respondedBy: currentUser.name };
        persistWrite("Approval update", db.saveApproval(updated));
        return updated;
      }));
    },
    activities: visibleActivities,
    addActivity: (activity) => {
      const newActivity = {
        ...activity,
        userId: currentUser.id,
        user: currentUser.name,
        department: activity.department ?? currentUser.department,
        id: `a-${Date.now()}`,
        time: "Just now",
      };
      setActivities((previous) => [newActivity, ...previous]);
      persistWrite("Activity save", db.saveActivity(newActivity));
    },
    notifications: visibleNotifications,
    unreadNotifications: notifications.filter((notification) => !notification.read),
    markNotificationRead: (id) => {
      setNotifications((previous) => previous.map((notification) => {
        if (notification.id !== id) return notification;
        const updated = { ...notification, read: true };
        persistWrite("Notification update", db.saveNotificationRead(updated));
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