import { useState, type FormEvent } from "react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Field,
  FieldDescription,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { DashboardPasswordField, DashboardPasswordForm } from "./DashboardAuth";
import { dashboardAuthAction, useDashboardAuth } from "./dashboard-auth-client";
import { SettingsPanel } from "./SettingsFields";

export function DashboardSecurity() {
  const auth = useDashboardAuth();
  const [disabling, setDisabling] = useState(false);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  if (!auth) return null;

  async function save(action: string, body = {}) {
    setBusy(action);
    setError("");
    try {
      await dashboardAuthAction(action, body);
      window.location.reload();
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setBusy("");
    }
  }

  function disable(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    void save("settings", {
      enabled: false,
      currentPassword: fields.get("currentPassword"),
    });
  }

  return (
    <>
      <SettingsPanel
        title="Dashboard access"
        description="Manage password protection for this installation."
      >
        <dl className="grid grid-cols-[1fr_auto] items-center gap-3">
          <dt>Access mode</dt>
          <dd>
            <Badge variant="outline">
              {auth.mode === "local" ? "Local" : "Remote"}
            </Badge>
          </dd>
          <dt>Password protection</dt>
          <dd>
            <Badge variant={auth.enabled ? "secondary" : "outline"}>
              {auth.enabled ? "Enabled" : "Disabled"}
            </Badge>
          </dd>
        </dl>
        {!auth.enabled && (
          <Button
            disabled={Boolean(busy)}
            onClick={() => void save("settings", { enabled: true })}
          >
            {busy === "settings" && <Spinner data-icon="inline-start" />}
            Enable password protection
          </Button>
        )}
        {auth.enabled &&
          auth.mode === "local" &&
          (disabling ? (
            <form onSubmit={disable}>
              <FieldGroup>
                <DashboardPasswordField
                  name="currentPassword"
                  label="Current password"
                  current
                  disabled={Boolean(busy)}
                />
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="submit"
                    variant="destructive"
                    disabled={Boolean(busy)}
                  >
                    {busy === "settings" && (
                      <Spinner data-icon="inline-start" />
                    )}
                    Disable password protection
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    disabled={Boolean(busy)}
                    onClick={() => {
                      setDisabling(false);
                      setError("");
                    }}
                  >
                    Cancel
                  </Button>
                </div>
              </FieldGroup>
            </form>
          ) : (
            <Button variant="outline" onClick={() => setDisabling(true)}>
              Disable password protection
            </Button>
          ))}
        {error && (
          <Alert variant="destructive">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}
      </SettingsPanel>
      {auth.enabled && (
        <SettingsPanel
          title="Dashboard password"
          description="Changing the password signs out every other session."
        >
          <DashboardPasswordForm
            action="password"
            hasPassword={auth.hasPassword}
            onSuccess={() => window.location.reload()}
          />
        </SettingsPanel>
      )}
      <SettingsPanel
        title="Sessions"
        description="Set how long each sign-in stays valid. Saving a new duration signs out all sessions."
      >
        <form
          onSubmit={(event) => {
            event.preventDefault();
            const fields = new FormData(event.currentTarget);
            void save("settings", {
              sessionMinutes: Number(fields.get("sessionMinutes")),
            });
          }}
        >
          <FieldGroup>
            <Field>
              <FieldLabel htmlFor="session-duration">
                Session duration in minutes
              </FieldLabel>
              <Input
                id="session-duration"
                name="sessionMinutes"
                type="number"
                min={5}
                max={1440}
                step={1}
                defaultValue={auth.sessionMinutes}
                required
                disabled={Boolean(busy)}
              />
              <FieldDescription>5 to 1,440 minutes.</FieldDescription>
            </Field>
            <div className="flex flex-wrap gap-2">
              <Button type="submit" disabled={Boolean(busy)}>
                Save duration
              </Button>
              {auth.authenticated && (
                <Button
                  type="button"
                  variant="outline"
                  disabled={Boolean(busy)}
                  onClick={() => void save("revoke")}
                >
                  Revoke all sessions
                </Button>
              )}
            </div>
          </FieldGroup>
        </form>
      </SettingsPanel>
      <SettingsPanel
        title="Password recovery"
        description="On the computer running Anything2Context, use the same Anything2Context home and set a new password in the terminal."
      >
        <code className="text-sm">a2c auth reset-password</code>
      </SettingsPanel>
    </>
  );
}
