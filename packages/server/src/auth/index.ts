import type { Hono } from "hono";
import type { DashboardAccess } from "@/auth/access";
import { createSessions, type AuthStore } from "@/auth/sessions";
import { createAuthActions } from "@/auth/actions";
import { registerAuthMiddleware } from "@/auth/middleware";
import { registerAuthRoutes } from "@/auth/routes";

export function configureDashboardAuth(
  app: Hono,
  store: AuthStore,
  access: DashboardAccess,
) {
  const publicUrl = access.origin && new URL(access.origin);
  const remote = Boolean(publicUrl);
  const cookie = remote
    ? "__Host-anything2context-session"
    : "anything2context-session";
  const sessions = createSessions();
  const actions = createAuthActions(store, sessions, remote);
  const client = registerAuthMiddleware(
    app,
    store,
    access,
    publicUrl,
    cookie,
    sessions,
    actions.observeRevision,
  );
  registerAuthRoutes(app, remote, cookie, sessions, client, actions);
}
