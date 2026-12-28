import {
  useEffect,
  useId,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import { ArrowRight, Eye, EyeOff, FileText, LogOut } from "lucide-react";
import {
  dashboardPasswordError,
  validDashboardSecret,
  type DashboardAuthStatus,
} from "@anything2context/core";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from "@/components/ui/input-group";
import { Spinner } from "@/components/ui/spinner";
import { toast } from "@/components/ui/toast";
import { ContextRequestError, contextRequest } from "@/context-api";
import {
  DashboardAuthContext,
  dashboardAuthAction,
  useDashboardAuth,
} from "@/dashboard-auth-client";

function afterSignIn() {
  if (window.location.pathname !== "/login") {
    window.location.reload();
    return;
  }
  const next = new URLSearchParams(window.location.search).get("next");
  const target =
    next && URL.canParse(next, window.location.origin)
      ? new URL(next, window.location.origin)
      : null;
  window.location.replace(
    target?.origin === window.location.origin &&
      target.pathname !== "/login" &&
      !target.pathname.startsWith("//")
      ? target.pathname + target.search
      : "/",
  );
}

function AuthFrame({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children: ReactNode;
}) {
  return (
    <main className="grid min-h-svh place-items-center bg-background px-4 py-8 sm:px-8">
      <Card className="grid w-full max-w-md gap-0 rounded-2xl py-0 shadow-xl shadow-foreground/5 md:max-w-4xl md:grid-cols-[5fr_6fr]">
        <div aria-hidden="true" className="dashboard-auth-art hidden md:grid">
          <div className="dashboard-auth-sheets">
            <span>
              <FileText strokeWidth={1.2} />
            </span>
          </div>
        </div>
        <div className="dashboard-auth-panel flex min-w-0 flex-col justify-center gap-7 p-6 sm:p-10 md:min-h-120 lg:p-14">
          <CardHeader className="gap-3 px-0">
            <div className="mb-4 flex items-center gap-3 font-semibold">
              <span
                aria-hidden="true"
                className="grid size-9 place-items-center rounded-lg bg-primary text-xs font-bold text-primary-foreground"
              >
                a2c
              </span>
              Anything2Context
            </div>
            <CardTitle>
              <h1 className="dashboard-auth-title">{title}</h1>
            </CardTitle>
            {description && <CardDescription>{description}</CardDescription>}
          </CardHeader>
          <CardContent className="px-0">{children}</CardContent>
        </div>
      </Card>
    </main>
  );
}

export function DashboardAuthGate({ children }: { children: ReactNode }) {
  const [current, setCurrent] = useState<DashboardAuthStatus>();
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    const abort = new AbortController();
    let inFlight = false;
    async function load() {
      if (inFlight) return;
      inFlight = true;
      try {
        const status = await contextRequest<DashboardAuthStatus>(
          "/api/auth/status",
          { signal: abort.signal },
        );
        if (!abort.signal.aborted) {
          setCurrent(status);
          setError("");
        }
      } catch (cause) {
        if (!abort.signal.aborted) setError((cause as Error).message);
      } finally {
        inFlight = false;
      }
    }
    const refresh = () => void load();
    refresh();
    const interval = window.setInterval(refresh, 15_000);
    const expiry = current?.expiresAt;
    const timeout = expiry
      ? window.setTimeout(refresh, Math.max(0, expiry - Date.now() + 100))
      : undefined;
    window.addEventListener("focus", refresh);
    window.addEventListener("anything2context:auth-required", refresh);
    return () => {
      abort.abort();
      window.clearInterval(interval);
      window.clearTimeout(timeout);
      window.removeEventListener("focus", refresh);
      window.removeEventListener("anything2context:auth-required", refresh);
    };
  }, [retry, current?.expiresAt]);

  if (error || !current)
    return (
      <AuthFrame title="Dashboard access">
        {error ? (
          <div className="flex flex-col gap-3">
            <Alert variant="destructive">
              <AlertDescription>{error}</AlertDescription>
            </Alert>
            <Button variant="outline" onClick={() => setRetry(retry + 1)}>
              Retry
            </Button>
          </div>
        ) : (
          <Spinner aria-label="Checking dashboard access" />
        )}
      </AuthFrame>
    );
  if (current.enabled && !current.authenticated) {
    return (
      <AuthFrame
        title={current.setupRequired ? "Set dashboard password" : "Sign in"}
        description={
          current.setupRequired
            ? "Create a password for this installation."
            : "Enter your dashboard password to open the workspace."
        }
      >
        <DashboardPasswordForm
          action={current.setupRequired ? "setup" : "login"}
          onSuccess={afterSignIn}
        />
      </AuthFrame>
    );
  }
  if (window.location.pathname === "/login")
    return (
      <AuthFrame title="Workspace">
        <Button onClick={afterSignIn}>Open workspace</Button>
      </AuthFrame>
    );
  return (
    <DashboardAuthContext.Provider value={current}>
      {children}
    </DashboardAuthContext.Provider>
  );
}

export function DashboardPasswordField({
  label,
  name,
  current,
  invalid,
  disabled,
}: {
  label: string;
  name: string;
  current?: boolean;
  invalid?: boolean;
  disabled?: boolean;
}) {
  const id = useId();
  const [visible, setVisible] = useState(false);
  return (
    <Field
      data-invalid={invalid || undefined}
      data-disabled={disabled || undefined}
    >
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <InputGroup>
        <InputGroupInput
          id={id}
          name={name}
          type={visible ? "text" : "password"}
          autoComplete={current ? "current-password" : "new-password"}
          required
          maxLength={256}
          spellCheck={false}
          autoCapitalize="none"
          aria-invalid={invalid || undefined}
          disabled={disabled}
        />
        <InputGroupAddon align="inline-end">
          <InputGroupButton
            size="icon-xs"
            aria-label={
              visible
                ? "Hide " + label.toLowerCase()
                : "Show " + label.toLowerCase()
            }
            onClick={() => setVisible(!visible)}
            disabled={disabled}
          >
            {visible ? (
              <EyeOff data-icon="inline-start" />
            ) : (
              <Eye data-icon="inline-start" />
            )}
          </InputGroupButton>
        </InputGroupAddon>
      </InputGroup>
    </Field>
  );
}

export function DashboardPasswordForm({
  action,
  hasPassword,
  onSuccess,
}: {
  action: "login" | "setup" | "password";
  hasPassword?: boolean;
  onSuccess: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [lockout, setLockout] = useState<{ until: number; seconds: number }>();
  const [retrySeconds, setRetrySeconds] = useState(0);
  const login = action === "login";
  useEffect(() => {
    if (!lockout) return;
    const timer = window.setInterval(() => {
      const remaining = Math.max(
        0,
        Math.ceil((lockout.until - performance.now()) / 1000),
      );
      setRetrySeconds(remaining);
      if (!remaining) window.clearInterval(timer);
    }, 250);
    return () => window.clearInterval(timer);
  }, [lockout]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || retrySeconds > 0) return;
    const form = event.currentTarget;
    const fields = new FormData(form);
    const password = fields.get("password");
    const confirmPassword = fields.get("confirmPassword");
    const invalid = login
      ? !validDashboardSecret(password) && "Enter your password."
      : (dashboardPasswordError(password) ??
        (password !== confirmPassword ? "Passwords must match." : undefined));
    if (invalid) {
      setError(invalid);
      return;
    }
    setBusy(true);
    setError("");
    try {
      await dashboardAuthAction(action, {
        password,
        confirmPassword,
        currentPassword: fields.get("currentPassword"),
      });
      form.reset();
      onSuccess();
    } catch (cause) {
      if (login && cause instanceof ContextRequestError && cause.retryAfter) {
        setLockout({
          until: performance.now() + cause.retryAfter * 1000,
          seconds: cause.retryAfter,
        });
        setRetrySeconds(cause.retryAfter);
      } else {
        setError((cause as Error).message);
      }
    } finally {
      setBusy(false);
    }
  }
  return (
    <form onSubmit={(event) => void submit(event)}>
      <FieldGroup>
        {action === "password" && hasPassword && (
          <DashboardPasswordField
            name="currentPassword"
            label="Current password"
            current
            disabled={busy}
          />
        )}
        <DashboardPasswordField
          name="password"
          label={login ? "Password" : "New password"}
          current={login}
          invalid={Boolean(error)}
          disabled={busy}
        />
        {!login && (
          <DashboardPasswordField
            name="confirmPassword"
            label="Confirm new password"
            disabled={busy}
          />
        )}
        {error && (
          <Alert variant="destructive">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}
        {retrySeconds > 0 && (
          <Alert variant="destructive">
            <AlertDescription>
              <p aria-live="off">
                {retrySeconds === lockout?.seconds
                  ? `Too many failed attempts. Try again in ${retrySeconds}s.`
                  : `Locked. Retry in ${retrySeconds}s.`}
              </p>
              <p>
                Forgot password? Run <code>a2c auth reset-password</code> on the
                Anything2Context host or container.
              </p>
              <p>
                Use the same Anything2Context home as the server with{" "}
                <code>--home &lt;path&gt;</code> or <code>A2C_HOME</code>.
                If you lack terminal access, ask the server operator.
              </p>
            </AlertDescription>
          </Alert>
        )}
        <Button type="submit" disabled={busy || retrySeconds > 0}>
          {busy && <Spinner data-icon="inline-start" />}
          {login ? "Sign in" : hasPassword ? "Change password" : "Set password"}
          {login && !busy && (
            <ArrowRight data-icon="inline-end" aria-hidden="true" />
          )}
        </Button>
      </FieldGroup>
    </form>
  );
}

export function DashboardSignOut() {
  const auth = useDashboardAuth();
  const [busy, setBusy] = useState(false);
  if (!auth?.authenticated) return null;
  return (
    <Button
      variant="ghost"
      size="icon-sm"
      aria-label="Sign out"
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        try {
          await dashboardAuthAction("logout");
          window.location.reload();
        } catch (error) {
          toast.add({ title: (error as Error).message, type: "error" });
        } finally {
          setBusy(false);
        }
      }}
    >
      {busy ? (
        <Spinner data-icon="inline-start" />
      ) : (
        <LogOut data-icon="inline-start" />
      )}
    </Button>
  );
}
