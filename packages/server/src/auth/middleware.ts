import { getConnInfo } from "@hono/node-server/conninfo";
import type { Context, Hono } from "hono";
import { getCookie } from "hono/cookie";
import {
  address,
  allowsHost,
  allowsOrigin,
  allowsAnonymous,
  type DashboardAccess,
} from "@/auth/access";
import type { AuthStore, AuthState, Sessions } from "@/auth/sessions";

function peer(c: Context) {
  if (!c.env?.incoming) return undefined;
  const ip = getConnInfo(c).remote.address;
  return ip && address(ip);
}

export function registerAuthMiddleware(
  app: Hono,
  store: AuthStore,
  access: DashboardAccess,
  publicUrl: URL | "" | undefined,
  cookie: string,
  sessions: Sessions,
  observeRevision: (revision: string) => void,
) {
  const remote = Boolean(publicUrl);
  const requestAuth = new WeakMap<
    Context,
    { state: AuthState; session?: ReturnType<Sessions["read"]> }
  >();
  app.use("*", async (c, next) => {
    const url = new URL(c.req.url);
    const host = c.req.header("host");
    if (
      !allowsHost(
        url,
        host,
        publicUrl ? peer(c) : undefined,
        publicUrl,
        access.proxy,
      )
    ) {
      return c.text("Host tidak diizinkan.", 403);
    }
    c.header("X-Content-Type-Options", "nosniff");
    c.header("Referrer-Policy", "no-referrer");
    if (remote) c.header("Strict-Transport-Security", "max-age=31536000");
    c.header(
      "Content-Security-Policy",
      "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; object-src 'none'; frame-src 'self' https://www.youtube-nocookie.com; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
    );
    const path = c.req.path;
    const api = path === "/api" || path.startsWith("/api/");
    const asset = path.startsWith("/assets/");
    if (!asset) c.header("Cache-Control", "no-store");
    if (asset) return next();

    const state = await store.read();
    if (remote && (!state.enabled || !state.password))
      return c.json(
        { error: "Remote access requires local CLI password setup." },
        503,
      );
    observeRevision(state.revision);
    const session = sessions.read(state, getCookie(c, cookie));
    requestAuth.set(c, { state, session });

    const origin = c.req.header("origin");
    const site = c.req.header("sec-fetch-site");
    const ownOrigin = access.origin ?? url.origin;
    if (
      api &&
      !allowsOrigin(origin, site, ownOrigin, c.req.method, path, state.enabled)
    ) {
      return c.json({ error: "Origin tidak diizinkan." }, 403);
    }
    if (!state.enabled || session || allowsAnonymous(path)) return next();
    if (api) return c.json({ error: "Sign in required." }, 401);
    return c.redirect(
      "/login?" + new URLSearchParams({ next: url.pathname + url.search }),
    );
  });

  return (c: Context) => requestAuth.get(c)!;
}
export type AuthClient = ReturnType<typeof registerAuthMiddleware>;
