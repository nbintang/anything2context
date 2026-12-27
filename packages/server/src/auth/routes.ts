import type { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { getCookie, setCookie } from "hono/cookie";
import type { DashboardAuthStatus } from "@anything2context/core";
import { DashboardAuthError } from "@anything2context/storage";
import { statusPath } from "@/auth/access";
import type { AuthClient } from "@/auth/middleware";
import type { AuthActions } from "@/auth/actions";
import type { Sessions } from "@/auth/sessions";

export function registerAuthRoutes(
  app: Hono,
  remote: boolean,
  cookie: string,
  sessions: Sessions,
  client: AuthClient,
  { perform }: AuthActions,
) {
  const cookieOptions = {
    path: "/",
    httpOnly: true,
    sameSite: "Strict",
    secure: remote,
  } as const;
  app.get(statusPath, (c) => {
    const { state, session } = client(c);
    return c.json({
      mode: remote ? "remote" : "local",
      enabled: state.enabled,
      hasPassword: Boolean(state.password),
      authenticated: Boolean(session),
      setupRequired: !remote && state.enabled && !state.password,
      sessionMinutes: state.sessionMinutes,
      expiresAt: session?.expiresAt,
    } satisfies DashboardAuthStatus);
  });

  app.post("/api/auth/logout", (c) => {
    sessions.remove(getCookie(c, cookie));
    setCookie(c, cookie, "", { ...cookieOptions, maxAge: 0 });
    console.info("Dashboard auth: session ended.");
    return c.json({ ok: true });
  });

  app.post(
    "/api/auth/:action",
    bodyLimit({
      maxSize: 8192,
      onError: (c) =>
        c.json({ error: "Authentication request is too large." }, 413),
    }),
    async (c) => {
      const action = c.req.param("action");
      const { state } = client(c);
      if (
        !["setup", "login", "password", "settings", "revoke"].includes(action)
      )
        return c.notFound();
      if (action === "setup" && (remote || !state.enabled || state.password))
        return c.notFound();
      if (action === "login" && (!state.enabled || !state.password))
        return c.notFound();
      if (
        c.req.header("content-type")?.split(";")[0]?.trim() !==
        "application/json"
      )
        return c.json({ error: "Use application/json." }, 415);
      const input = await c.req.json().catch(() => null);
      if (!input || typeof input !== "object" || Array.isArray(input))
        return c.json({ error: "Invalid authentication request." }, 400);

      try {
        const result = await perform(
          action,
          state,
          input,
          getCookie(c, cookie),
        );
        if ("error" in result) {
          if (result.retryAfter !== undefined)
            c.header("Retry-After", String(result.retryAfter));
          return c.json({ error: result.error }, 429);
        }
        if (result.cookie) {
          const { token, maxAge } = result.cookie;
          setCookie(c, cookie, token, { ...cookieOptions, maxAge });
        }
        return c.json({ ok: true });
      } catch (error) {
        if (error instanceof DashboardAuthError)
          return c.json({ error: error.message }, error.status);
        throw error;
      }
    },
  );
}
