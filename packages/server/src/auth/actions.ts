import {
  validDashboardSecret,
  validSessionMinutes,
} from "@anything2context/core";
import {
  DashboardAuthError,
  verifyDashboardPassword,
} from "@anything2context/storage";
import type { AuthState, AuthStore, Sessions } from "@/auth/sessions";

type AuthInput = Record<string, unknown>;
type AuthResult =
  | { error: string; retryAfter?: number }
  | { cookie?: { token: string; maxAge: number } };

export function createAuthActions(
  store: AuthStore,
  sessions: Sessions,
  remote: boolean,
) {
  let revision: string | undefined;
  let failures = 0;
  let cooldownUntil = 0;
  let nextCooldownSeconds = 30;
  let busy = false;

  function observeRevision(current: string) {
    if (current !== revision) {
      failures = 0;
      cooldownUntil = 0;
      nextCooldownSeconds = 30;
      revision = current;
    }
  }

  async function perform(
    action: string,
    state: AuthState,
    input: AuthInput,
    previous?: string,
  ): Promise<AuthResult> {
    const retryAfter = Math.ceil((cooldownUntil - Date.now()) / 1000);
    if (retryAfter > 0)
      return {
        error: "Too many authentication attempts. Try again shortly.",
        retryAfter,
      };
    if (busy) return { error: "Authentication is busy. Try again shortly." };
    busy = true;
    try {
      const passwordCheck =
        action === "login" ||
        (Boolean(state.password) &&
          (action === "password" || input.enabled === false));
      if (passwordCheck) {
        const candidate =
          action === "login" ? input.password : input.currentPassword;
        if (
          !validDashboardSecret(candidate) ||
          !(await verifyDashboardPassword(state, candidate))
        ) {
          failures++;
          console.warn("Dashboard auth: credentials rejected.");
          if (failures === 5) {
            const retryAfter = nextCooldownSeconds;
            cooldownUntil = Date.now() + retryAfter * 1000;
            nextCooldownSeconds = Math.min(nextCooldownSeconds * 2, 120);
            failures = 0;
            console.warn("Dashboard auth: temporary authentication cooldown.");
            return {
              error: "Too many authentication attempts. Try again shortly.",
              retryAfter,
            };
          }
          throw new DashboardAuthError("Invalid password.", 401);
        }
        failures = 0;
        nextCooldownSeconds = 30;
      }
      if (action === "login") {
        if ((await store.read()).revision !== state.revision)
          throw new DashboardAuthError(
            "Authentication state changed. Try again.",
            409,
          );
        const cookie = sessions.start(state, previous);
        console.info("Dashboard auth: signed in.");
        return { cookie };
      }
      if (action === "setup" || action === "password") {
        if (
          typeof input.password !== "string" ||
          input.password !== input.confirmPassword
        )
          throw new DashboardAuthError("Passwords must match.");
        const next = await store.setPassword(state, input.password);
        sessions.clear();
        revision = next.revision;
        const cookie = sessions.start(next, previous);
        console.info(
          "Dashboard auth: dashboard password stored and previous sessions revoked.",
        );
        return { cookie };
      }
      if (action === "settings") {
        const enabled: unknown = input.enabled ?? state.enabled;
        const sessionMinutes: unknown =
          input.sessionMinutes ?? state.sessionMinutes;
        if (
          typeof enabled !== "boolean" ||
          !validSessionMinutes(sessionMinutes) ||
          (remote && !enabled)
        )
          throw new DashboardAuthError(
            "Invalid settings for this access mode.",
          );
        if (
          enabled === state.enabled &&
          sessionMinutes === state.sessionMinutes
        )
          return {};
        await store.update(state, { enabled, sessionMinutes });
      } else {
        await store.update(state, {});
      }
      sessions.clear();
      sessions.remove(previous);
      console.info("Dashboard auth: sessions revoked.");
      return { cookie: { token: "", maxAge: 0 } };
    } finally {
      busy = false;
    }
  }

  return { observeRevision, perform };
}
export type AuthActions = ReturnType<typeof createAuthActions>;
