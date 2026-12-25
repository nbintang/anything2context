import { contextEnvironment } from "@anything2context/storage";
import { randomBytes } from "node:crypto";
import { isIP, SocketAddress } from "node:net";
import { getConnInfo } from "@hono/node-server/conninfo";
import type { Context, Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { getCookie, setCookie } from "hono/cookie";
import {
  validDashboardSecret,
  validSessionMinutes,
  type DashboardAuthStatus,
} from "@anything2context/core";
import {
  createDashboardAuthStore,
  DashboardAuthError,
  verifyDashboardPassword,
} from "@anything2context/storage";

export type DashboardAccess = { bind: string; origin?: string; proxy?: string };

function address(value: string) {
  if (isIP(value) === 6) {
    const normalized = new SocketAddress({ address: value, family: "ipv6" })
      .address;
    const mapped = /^::ffff:([0-9a-f]+):([0-9a-f]+)$/.exec(normalized);
    if (mapped) {
      const high = parseInt(mapped[1]!, 16),
        low = parseInt(mapped[2]!, 16);
      return [high >> 8, high & 255, low >> 8, low & 255].join(".");
    }
    return normalized.replace(/^::ffff:(?=\d+\.)/, "");
  }
  return value;
}

export function dashboardAccess(
  env: NodeJS.ProcessEnv = process.env,
): DashboardAccess {
  const bind = contextEnvironment("BIND", env) ?? "127.0.0.1";
  const remoteOrigin = contextEnvironment("PUBLIC_ORIGIN", env);
  const proxy = contextEnvironment("TRUSTED_PROXY", env);
  if (bind === "127.0.0.1" && !remoteOrigin && !proxy) return { bind };
  const url = URL.canParse(remoteOrigin ?? "")
    ? new URL(remoteOrigin!)
    : undefined;
  if (
    !isIP(bind) ||
    !url ||
    url.protocol !== "https:" ||
    url.href !== url.origin + "/" ||
    !proxy ||
    !isIP(proxy) ||
    ["0.0.0.0", "::"].includes(address(proxy))
  ) {
    throw new Error(
      "Remote UI requires an HTTPS A2C_PUBLIC_ORIGIN and a single A2C_TRUSTED_PROXY IP.",
    );
  }
  return { bind, origin: url.origin, proxy: address(proxy) };
}

type Store = ReturnType<typeof createDashboardAuthStore>;
type State = Awaited<ReturnType<Store["read"]>>;
type Session = { revision: string; expiresAt: number };
const statusPath = "/api/auth/status";
const publicAuth = new Set([statusPath, "/api/auth/login", "/api/auth/setup"]);

function peer(c: Context) {
  if (!c.env?.incoming) return undefined;
  const ip = getConnInfo(c).remote.address;
  return ip && address(ip);
}

export function configureDashboardAuth(
  app: Hono,
  store: Store,
  access: DashboardAccess,
) {
  const publicUrl = access.origin && new URL(access.origin);
  const remote = Boolean(publicUrl);
  const cookie = remote ? "__Host-anything2context-session" : "anything2context-session";
  const cookieOptions = {
    path: "/",
    httpOnly: true,
    sameSite: "Strict",
    secure: remote,
  } as const;
  const sessions = new Map<string, Session>();
  const requestAuth = new WeakMap<
    Context,
    { state: State; session?: Session }
  >();
  let revision: string | undefined;
  let failures = 0;
  let cooldownUntil = 0;
  let nextCooldownSeconds = 30;
  let busy = false;

  function client(c: Context) {
    return requestAuth.get(c)!;
  }

  function clearSession(c: Context) {
    const token = getCookie(c, cookie);
    if (token) sessions.delete(token);
    setCookie(c, cookie, "", { ...cookieOptions, maxAge: 0 });
  }

  function startSession(c: Context, state: State) {
    const previous = getCookie(c, cookie);
    if (previous) sessions.delete(previous);
    const token = randomBytes(32).toString("base64url");
    const maxAge = state.sessionMinutes * 60;
    if (sessions.size >= 64) sessions.delete(sessions.keys().next().value!);
    sessions.set(token, {
      revision: state.revision,
      expiresAt: Date.now() + maxAge * 1000,
    });
    setCookie(c, cookie, token, { ...cookieOptions, maxAge });
  }

  app.use("*", async (c, next) => {
    const url = new URL(c.req.url);
    const host = c.req.header("host");
    if (
      publicUrl
        ? host !== publicUrl.host ||
          url.hostname !== publicUrl.hostname ||
          peer(c) !== access.proxy
        : url.hostname !== "127.0.0.1" || (host && host !== url.host)
    ) {
      return c.text("Host tidak diizinkan.", 403);
    }
    c.header("X-Content-Type-Options", "nosniff");
    c.header("Referrer-Policy", "no-referrer");
    if (remote) c.header("Strict-Transport-Security", "max-age=31536000");
    c.header(
      "Content-Security-Policy",
      "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; object-src 'none'; frame-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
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
    if (state.revision !== revision) {
      failures = 0;
      cooldownUntil = 0;
      nextCooldownSeconds = 30;
      revision = state.revision;
    }
    const now = Date.now();
    for (const [token, entry] of sessions)
      if (entry.expiresAt <= now) sessions.delete(token);
    const token = getCookie(c, cookie);
    const entry = token ? sessions.get(token) : undefined;
    const session = entry?.revision === state.revision ? entry : undefined;
    requestAuth.set(c, { state, session });

    const origin = c.req.header("origin");
    const site = c.req.header("sec-fetch-site");
    const ownOrigin = access.origin ?? url.origin;
    const mutation = !["GET", "HEAD", "OPTIONS"].includes(c.req.method);
    if (
      api &&
      ((origin && origin !== ownOrigin) ||
        (site && site !== "same-origin" && site !== "none") ||
        (mutation &&
          (state.enabled || path.startsWith("/api/auth/")) &&
          origin !== ownOrigin))
    ) {
      return c.json({ error: "Origin tidak diizinkan." }, 403);
    }
    if (!state.enabled || session || publicAuth.has(path) || path === "/login")
      return next();
    if (api) return c.json({ error: "Sign in required." }, 401);
    return c.redirect(
      "/login?" + new URLSearchParams({ next: url.pathname + url.search }),
    );
  });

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
    clearSession(c);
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

      const retryAfter = Math.ceil((cooldownUntil - Date.now()) / 1000);
      if (retryAfter > 0) {
        c.header("Retry-After", String(retryAfter));
        return c.json(
          { error: "Too many authentication attempts. Try again shortly." },
          429,
        );
      }
      if (busy)
        return c.json(
          { error: "Authentication is busy. Try again shortly." },
          429,
        );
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
              cooldownUntil = Date.now() + nextCooldownSeconds * 1000;
              c.header("Retry-After", String(nextCooldownSeconds));
              nextCooldownSeconds = Math.min(nextCooldownSeconds * 2, 120);
              failures = 0;
              console.warn(
                "Dashboard auth: temporary authentication cooldown.",
              );
              return c.json(
                {
                  error: "Too many authentication attempts. Try again shortly.",
                },
                429,
              );
            }
            return c.json({ error: "Invalid password." }, 401);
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
          startSession(c, state);
          console.info("Dashboard auth: signed in.");
          return c.json({ ok: true });
        }
        if (action === "setup" || action === "password") {
          if (
            typeof input.password !== "string" ||
            input.password !== input.confirmPassword
          )
            return c.json({ error: "Passwords must match." }, 400);
          const next = await store.setPassword(state, input.password);
          sessions.clear();
          revision = next.revision;
          startSession(c, next);
          console.info(
            "Dashboard auth: dashboard password stored and previous sessions revoked.",
          );
          return c.json({ ok: true });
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
            return c.json(
              { error: "Invalid settings for this access mode." },
              400,
            );
          if (
            enabled === state.enabled &&
            sessionMinutes === state.sessionMinutes
          )
            return c.json({ ok: true });
          await store.update(state, { enabled, sessionMinutes });
        } else {
          await store.update(state, {});
        }
        sessions.clear();
        clearSession(c);
        console.info("Dashboard auth: sessions revoked.");
        return c.json({ ok: true });
      } catch (error) {
        if (error instanceof DashboardAuthError)
          return c.json({ error: error.message }, error.status);
        throw error;
      } finally {
        busy = false;
      }
    },
  );
}
