import { once } from "node:events";
import {
  mkdir,
  mkdtemp,
  readFile,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { request } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { serve } from "@hono/node-server";
import { createDashboardAuthStore } from "@contextant/storage";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { dashboardAccess, createApp, startUiServer } from "../src/index.js";

const origin = "http://127.0.0.1:3210";
const password = "correct horse battery staple";
const replacement = "another long passphrase";
let root: string;
let home: string;
let app: ReturnType<typeof createApp>;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "contextant-dashboard-auth-"));
  home = join(root, "home");
  const ui = join(root, "ui");
  await mkdir(ui);
  await writeFile(join(ui, "index.html"), "<main>Contextant</main>");
  app = createApp(home, ui);
});

afterEach(async () => {
  vi.restoreAllMocks();
  await rm(root, { recursive: true, force: true });
});

function post(
  action: string,
  body: unknown,
  cookie = "",
  requestOrigin = origin,
) {
  return app.request(origin + "/api/auth/" + action, {
    method: "POST",
    headers: {
      origin: requestOrigin,
      cookie,
      "content-type": "application/json",
    },
    body: JSON.stringify(body),
  });
}

function session(response: Response) {
  return response.headers.get("set-cookie")!.split(";")[0]!;
}

function projects(cookie = "") {
  return app.request(origin + "/api/projects", { headers: { cookie } });
}

function login(secret = password, cookie = "") {
  return post("login", { password: secret }, cookie);
}

async function setup() {
  expect((await post("settings", { enabled: true })).status).toBe(200);
  const result = await post("setup", { password, confirmPassword: password });
  expect(result.status).toBe(200);
  return session(result);
}

it("preserves local installations and performs one-time same-origin setup", async () => {
  expect((await projects()).status).toBe(200);
  expect(
    await app.request(origin + "/api/auth/status").then((r) => r.json()),
  ).toMatchObject({ enabled: false, setupRequired: false });
  expect(
    (await post("setup", { password, confirmPassword: password })).status,
  ).toBe(404);
  expect(
    (await post("settings", { enabled: true }, "", "https://another.example"))
      .status,
  ).toBe(403);
  expect((await post("settings", { enabled: true })).status).toBe(200);
  expect((await projects()).status).toBe(401);
  const redirect = await app.request(origin + "/settings/security");
  expect(redirect.status).toBe(302);
  expect(redirect.headers.get("location")).toBe(
    "/login?next=%2Fsettings%2Fsecurity",
  );
  expect(
    (await app.request(origin + "/login", { headers: { accept: "text/html" } }))
      .status,
  ).toBe(200);
  expect(
    (await post("setup", { password, confirmPassword: replacement })).status,
  ).toBe(400);
  expect(
    (await post("setup", { password: "short", confirmPassword: "short" }))
      .status,
  ).toBe(400);
  const setup = await post("setup", { password, confirmPassword: password });
  expect(setup.status).toBe(200);
  expect(setup.headers.get("set-cookie")).toMatch(/HttpOnly.*SameSite=Strict/i);
  expect((await projects(session(setup))).status).toBe(200);
  expect(
    (
      await post("setup", {
        password: replacement,
        confirmPassword: replacement,
      })
    ).status,
  ).toBe(404);
  const file = join(home, "private", "dashboard-auth", "auth.json");
  const text = await readFile(file, "utf8");
  expect(text).not.toContain(password);
  expect(JSON.parse(text).password).toEqual({
    algorithm: "argon2id",
    salt: expect.stringMatching(/^[0-9a-f]{32}$/),
    hash: expect.stringMatching(/^[0-9a-f]{64}$/),
  });
  if (process.platform !== "win32")
    expect((await stat(file)).mode & 0o777).toBe(0o600);
  const restarted = createApp(home, root);
  expect((await restarted.request(origin + "/api/projects")).status).toBe(401);
  expect(
    (
      await restarted.request(origin + "/api/projects", {
        headers: { cookie: session(setup) },
      })
    ).status,
  ).toBe(401);
  expect(
    await restarted.request(origin + "/api/auth/status").then((r) => r.json()),
  ).not.toHaveProperty("password");
}, 20_000);

it("checks credentials, rotates logins, expires sessions and rejects CSRF", async () => {
  const initial = await setup();
  expect((await login(replacement)).status).toBe(401);
  const signedIn = session(await login(password, initial));
  expect(signedIn).not.toBe(initial);
  expect((await projects(initial)).status).toBe(401);
  expect((await projects(signedIn)).status).toBe(200);
  const missingOrigin = await app.request(origin + "/api/auth/logout", {
    method: "POST",
    headers: { cookie: signedIn },
  });
  expect(missingOrigin.status).toBe(403);
  expect(
    (await post("logout", {}, signedIn, "https://other.example")).status,
  ).toBe(403);
  expect((await post("logout", {}, signedIn)).status).toBe(200);
  expect((await projects(signedIn)).status).toBe(401);
  const store = createDashboardAuthStore(home);
  await store.update(await store.read(), { sessionMinutes: 5 });
  const now = Date.now();
  const clock = vi.spyOn(Date, "now").mockReturnValue(now);
  const fresh = await login();
  expect(fresh.headers.get("set-cookie")).toContain("Max-Age=300");
  clock.mockReturnValue(now + 300_000);
  expect((await projects(session(fresh))).status).toBe(401);
}, 20_000);

it("revokes previous sessions on change, explicit revocation and a local state change", async () => {
  const first = await setup();
  const other = session(await login());
  const update = { password: replacement, confirmPassword: replacement };
  expect(
    (await post("password", { ...update, currentPassword: replacement }, first))
      .status,
  ).toBe(401);
  const changed = await post(
    "password",
    { ...update, currentPassword: password },
    first,
  );
  expect(changed.status).toBe(200);
  expect((await projects(first)).status).toBe(401);
  expect((await projects(other)).status).toBe(401);
  expect((await login(password)).status).toBe(401);
  const changingSession = session(changed);
  expect((await post("revoke", {}, changingSession)).status).toBe(200);
  expect((await projects(changingSession)).status).toBe(401);
  const fresh = session(await login(replacement));
  const store = createDashboardAuthStore(home);
  await store.setPassword(await store.read(), password);
  expect((await projects(fresh)).status).toBe(401);
  const latest = session(await login());
  expect(
    (
      await post(
        "settings",
        { enabled: false, currentPassword: password },
        latest,
      )
    ).status,
  ).toBe(200);
  expect((await projects()).status).toBe(200);
}, 20_000);

it("temporarily cools down repeated failures and clears the cooldown after recovery", async () => {
  await setup();
  let now = Date.now();
  const clock = vi.spyOn(Date, "now").mockReturnValue(now);
  async function exhaustAttempts(seconds: number) {
    for (let n = 0; n < 4; n++) {
      const rejected = await login(replacement);
      expect(rejected.status).toBe(401);
      expect(rejected.headers.get("retry-after")).toBeNull();
    }
    const limited = await login(replacement);
    expect(limited.status).toBe(429);
    expect(limited.headers.get("retry-after")).toBe(String(seconds));
    clock.mockReturnValue(now + 1000);
    const blocked = await login();
    expect(blocked.status).toBe(429);
    expect(blocked.headers.get("retry-after")).toBe(String(seconds - 1));
    now += seconds * 1000;
    clock.mockReturnValue(now);
  }
  for (const seconds of [30, 60, 120, 120]) await exhaustAttempts(seconds);
  expect((await login()).status).toBe(200);
  await exhaustAttempts(30);
  for (let n = 0; n < 4; n++)
    expect((await login(replacement)).status).toBe(401);
  expect((await login(replacement)).headers.get("retry-after")).toBe("60");
  const store = createDashboardAuthStore(home);
  await store.setPassword(await store.read(), replacement);
  for (let n = 0; n < 4; n++) expect((await login()).status).toBe(401);
  expect((await login()).headers.get("retry-after")).toBe("30");
}, 20_000);

it("requires configured HTTPS and the configured socket peer in remote mode", async () => {
  expect(() => dashboardAccess({ CONTEXTANT_BIND: "0.0.0.0" })).toThrow(
    "HTTPS",
  );
  expect(() =>
    dashboardAccess({
      CONTEXTANT_PUBLIC_ORIGIN: "http://context.example",
      CONTEXTANT_TRUSTED_PROXY: "127.0.0.1",
    }),
  ).toThrow("HTTPS");
  const domain = "context.example";
  const access = dashboardAccess({
    CONTEXTANT_PUBLIC_ORIGIN: "https://" + domain,
    CONTEXTANT_TRUSTED_PROXY: "127.0.0.1",
  });
  await expect(startUiServer(home, root, 0, access)).rejects.toThrow(
    "set-password",
  );
  const remote = createApp(home, root, access);
  expect(
    (
      await remote.request("http://" + domain + "/api/projects", {
        headers: {
          host: domain,
          "x-forwarded-for": "127.0.0.1",
          "x-forwarded-proto": "https",
        },
      })
    ).status,
  ).toBe(403);
  const server = serve({ fetch: remote.fetch, hostname: "127.0.0.1", port: 0 });
  try {
    if (!server.listening) await once(server, "listening");
    const bound = server.address();
    if (!bound || typeof bound === "string")
      throw new Error("Expected TCP listener.");
    function send(
      path: string,
      body?: unknown,
      cookie?: string,
      host = domain,
    ) {
      return new Promise<{ status: number; cookie?: string }>(
        (resolve, reject) => {
          const outgoing = request(
            {
              port: bound!.port,
              hostname: "127.0.0.1",
              path,
              method: body ? "POST" : "GET",
              headers: {
                host,
                origin: "https://" + domain,
                "content-type": "application/json",
                cookie: cookie ?? "",
                "x-forwarded-proto": "http",
              },
            },
            (response) => {
              response.resume();
              resolve({
                status: response.statusCode!,
                cookie: response.headers["set-cookie"]?.[0],
              });
            },
          );
          outgoing
            .on("error", reject)
            .end(body ? JSON.stringify(body) : undefined);
        },
      );
    }
    expect((await send("/api/auth/status")).status).toBe(503);
    const store = createDashboardAuthStore(home);
    await store.setPassword(await store.read(), password);
    expect(
      (await send("/api/auth/status", undefined, "", "other.example")).status,
    ).toBe(403);
    expect((await send("/api/projects")).status).toBe(401);
    expect(
      (await send("/api/auth/setup", { password, confirmPassword: password }))
        .status,
    ).toBe(404);
    const entered = await send("/api/auth/login", { password });
    expect(entered.status).toBe(200);
    expect(entered.cookie).toMatch(/^__Host-contextant-session=.*Secure/i);
    expect(
      (
        await send(
          "/api/auth/settings",
          { enabled: false, currentPassword: password },
          entered.cookie!.split(";")[0],
        )
      ).status,
    ).toBe(400);
    await store.update(await store.read(), { enabled: false });
    expect((await send("/api/projects")).status).toBe(503);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}, 20_000);
