import {
  mkdir,
  mkdtemp,
  readFile,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { createApp } from "../src/index.js";
import { initialize, registerProject } from "@contextant/storage";

const host = "http://127.0.0.1:3210";
const endpoint = `${host}/api/context?path=context.md`;
const prefix =
  "\uFEFF---\r\nid: test\r\ntype: context\r\nscope: project\r\nvisibility: private\r\nschema_version: 1\r\nupdated_at: 2026-12-07\r\ncustom: keep # comment\r\n---\r\n";
const initialBody = "\r\n# Original\r\n";
let project: string;
let document: string;
let app: ReturnType<typeof createApp>;

beforeEach(async () => {
  project = await mkdtemp(join(tmpdir(), "contextant-api-"));
  const contextRoot = join(project, ".contextant");
  await mkdir(join(contextRoot, "nested"), { recursive: true });
  document = join(contextRoot, "context.md");
  await writeFile(document, prefix + initialBody);
  await writeFile(
    join(contextRoot, "nested", "notes.md"),
    prefix + initialBody,
  );
  await writeFile(join(project, "AGENTS.md"), "Outside the editor.");
  const ui = join(project, "ui");
  await mkdir(join(ui, "assets"), { recursive: true });
  await writeFile(join(ui, "index.html"), "<main>Contextant</main>");
  await writeFile(join(ui, "assets", "app.js"), "console.log('Contextant')");
  app = createApp(contextRoot, ui);
});

afterEach(() => rm(project, { recursive: true, force: true }));

it("serves multiple registered projects with isolated context, settings and export consent", async () => {
  const home = join(project, "home");
  const first = join(project, "first");
  const second = join(project, "second");
  await initialize(home, "global");
  for (const root of [first, second]) {
    await initialize(join(root, ".contextant"), "project");
    await registerProject(home, root);
  }
  const hybrid = createApp(home, join(project, "ui"));
  const query = new URLSearchParams({ project: first });
  const get = (route: string) =>
    hybrid.request(`${host}/api/${route}?${query}`);
  expect(
    (
      await hybrid.request(
        `${host}/api/context?project=unknown&path=context.md`,
      )
    ).status,
  ).toBe(404);
  expect((await (await get("contexts")).json()).files).toEqual([
    "context/project.md",
  ]);
  const workspace = await (await get("resolved")).json();
  expect(
    workspace.resolution.entries.map((e: { scope: string }) => e.scope),
  ).toEqual(["global", "project"]);
  const settings = await (await get("settings")).json();
  const update = () =>
    hybrid.request(`${host}/api/settings?${query}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json", Origin: host },
      body: JSON.stringify({
        before: settings.source,
        source: "schema_version: 1\ninherit_global: false\n",
      }),
    });
  expect((await update()).status).toBe(200);
  expect((await update()).status).toBe(412);
  expect(
    await readFile(join(second, ".contextant", "config.yaml"), "utf8"),
  ).toContain("inherit_global: true");
  const response = await hybrid.request(`${host}/api/export?${query}`, {
    method: "POST",
    headers: { Origin: host },
  });
  expect(response.status).toBe(200);
  const preview = await response.json();
  expect(JSON.stringify(preview)).not.toContain("personal preferences");
  await expect(readFile(join(first, "AGENTS.md"))).rejects.toThrow();
  expect(
    (
      await hybrid.request(`${host}/api/export?${query}`, {
        method: "PUT",
        headers: { Origin: host, "If-Match": preview.token },
      })
    ).status,
  ).toBe(200);
  expect(await readFile(join(first, "AGENTS.md"), "utf8")).toContain(
    "Project Context",
  );
  expect(
    (
      await hybrid.request(`${host}/api/export?${query}`, {
        method: "PUT",
        headers: { Origin: host, "If-Match": preview.token },
      })
    ).status,
  ).toBe(412);
  await expect(readFile(join(second, "AGENTS.md"))).rejects.toThrow();
});

function change(
  method: "POST" | "PUT",
  revision: string,
  body: string,
  origin = host,
) {
  return app.request(endpoint, {
    method,
    headers: {
      "Content-Type": "application/json",
      "If-Match": revision,
      Origin: origin,
    },
    body: JSON.stringify({ body }),
  });
}

it("serves the frontend and lists only files inside the context home", async () => {
  const page = await app.request(host);
  expect(await page.text()).toContain("<main>Contextant</main>");
  expect(page.headers.get("content-security-policy")).toContain(
    "default-src 'self'",
  );
  expect((await app.request(`${host}/assets/app.js`)).status).toBe(200);
  expect((await app.request(`${host}/assets/missing.js`)).status).toBe(404);
  const response = await app.request(`${host}/api/contexts`);
  expect(await response.json()).toEqual({
    files: ["context.md", "nested/notes.md"],
  });
  expect(response.headers.get("cache-control")).toBe("no-store");
});

it("previews without writing and preserves frontmatter bytes on save", async () => {
  const revision = (await app.request(endpoint)).headers.get("etag")!;
  const body = "\n# Edited\n";
  const preview = await change("POST", revision, body);
  expect(await preview.json()).toEqual({
    diff: expect.stringContaining("+# Edited"),
  });
  expect(await readFile(document, "utf8")).toBe(prefix + initialBody);
  expect((await change("PUT", revision, body)).status).toBe(200);
  expect(await readFile(document, "utf8")).toBe(prefix + body);
  const reloaded = await app.request(endpoint);
  expect(await reloaded.json()).toMatchObject({ body });
  expect(reloaded.headers.get("etag")).not.toBe(revision);
});

it("protects newer edits from stale and simultaneous saves", async () => {
  const revision = (await app.request(endpoint)).headers.get("etag")!;
  const results = await Promise.all([
    change("PUT", revision, "First version"),
    change("PUT", revision, "Second version"),
  ]);
  expect(results.map((response) => response.status).sort()).toEqual([200, 412]);
  await writeFile(document, prefix + "External edit");
  expect((await change("POST", revision, "Third version")).status).toBe(412);
  expect((await change("PUT", revision, "Third version")).status).toBe(412);
  expect(await readFile(document, "utf8")).toBe(prefix + "External edit");
});

it("rejects traversal, linked directories, cross-origin access and oversized content", async () => {
  const revision = (await app.request(endpoint)).headers.get("etag")!;
  const outside = join(project, "outside");
  await mkdir(outside);
  await writeFile(join(outside, "private.md"), prefix + "Outside file");
  await symlink(outside, join(project, ".contextant", "linked"), "junction");
  expect(
    (await app.request(`${host}/api/context?path=..%2FAGENTS.md`)).status,
  ).toBe(400);
  expect(
    (await app.request(`${host}/api/context?path=linked%2Fprivate.md`)).status,
  ).toBe(404);
  expect((await app.request("http://other.example/api/contexts")).status).toBe(
    403,
  );
  expect(
    (await change("PUT", revision, "Blocked", "https://other.example")).status,
  ).toBe(403);
  expect((await change("PUT", revision, "a".repeat(1024 * 1024))).status).toBe(
    413,
  );
  expect(await readFile(document, "utf8")).toBe(prefix + initialBody);
});

it("adds a line boundary when writing after an EOF frontmatter delimiter", async () => {
  await writeFile(document, prefix.trimEnd());
  const revision = (await app.request(endpoint)).headers.get("etag")!;
  expect((await change("PUT", revision, "# New")).status).toBe(200);
  expect(await readFile(document, "utf8")).toBe(prefix.trimEnd() + "\n# New");
  expect((await app.request(endpoint)).status).toBe(200);
});
it("initializes, renames and forgets a project without removing its files", async () => {
  const path = join(project, "registered");
  await mkdir(path);
  const request = (route: string, method: string, body?: object) =>
    app.request(host + "/api/" + route, {
      method,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  expect(
    (await (await request("project-records/inspect", "POST", { path })).json())
      .initialized,
  ).toBe(false);
  expect(
    (
      await request("project-records", "POST", {
        path,
        name: "Example",
        initialize: false,
      })
    ).status,
  ).toBe(400);
  const created = await request("project-records", "POST", {
    path,
    name: "Example",
    initialize: true,
  });
  expect(created.status).toBe(201);
  const { id } = await created.json();
  expect(
    (await request("active-project", "PUT", { project: path })).status,
  ).toBe(200);
  expect(
    (await request("project-records/" + id, "PATCH", { name: "Renamed" }))
      .status,
  ).toBe(200);
  const restarted = createApp(
    join(project, ".contextant"),
    join(project, "ui"),
  );
  expect(
    await (await restarted.request(host + "/api/active-project")).json(),
  ).toEqual({ project: path, projectId: id });
  expect((await request("project-records/" + id, "DELETE")).status).toBe(204);
  expect(await (await request("active-project", "GET")).json()).toEqual({
    project: "",
    projectId: "",
  });
  expect(
    await readFile(join(path, ".contextant", "config.yaml"), "utf8"),
  ).toContain("schema_version");
});

it("creates private scope-owned documents by project ID and rejects path escapes and duplicates", async () => {
  const root = join(project, "scoped");
  await initialize(join(root, ".contextant"), "project");
  const contextHome = join(project, "scoped-home");
  await initialize(contextHome, "global");
  const scoped = createApp(contextHome, join(project, "ui"));
  await registerProject(contextHome, root);
  const registry = await (
    await scoped.request(host + "/api/project-records")
  ).json();
  const id = registry.projects[0].id;
  const query = new URLSearchParams({ projectId: id });
  const create = (name: string, search = query) =>
    scoped.request(host + "/api/contexts?" + search, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: name }),
    });
  expect((await create("../outside")).status).toBe(400);
  expect(
    (
      await create(
        "architecture",
        new URLSearchParams({ projectId: "unknown" }),
      )
    ).status,
  ).toBe(404);
  expect((await create("architecture")).status).toBe(201);
  expect((await create("architecture")).status).toBe(412);
  const context = join(root, ".contextant", "context", "architecture.md");
  const source = await readFile(context, "utf8");
  expect(source).toContain("scope: project");
  expect(source).toContain("visibility: private");
  expect(source).toContain("schema_version: 1");
  expect(
    (await scoped.request(host + "/api/context?path=context/architecture.md"))
      .status,
  ).toBe(404);
  const overview = await (await scoped.request(host + "/api/overview")).json();
  expect(overview.projects[0].summary.documents).toBe(2);
});

it("rejects an export approval when its source changes after preview", async () => {
  const root = join(project, "export-project");
  const home = join(project, "export-home");
  await initialize(home, "global");
  await initialize(join(root, ".contextant"), "project");
  await registerProject(home, root);
  const workspace = createApp(home, join(project, "ui"));
  const url = host + "/api/export?" + new URLSearchParams({ project: root });
  const response = await workspace.request(url, { method: "POST" });
  const { files, token } = await response.json();
  expect(files).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        path: "AGENTS.md",
        target: "agents-md",
        existing: false,
        status: "changed",
      }),
    ]),
  );
  const source = join(root, ".contextant", "context", "project.md");
  await writeFile(
    source,
    (await readFile(source, "utf8")) + "\nNew context after preview.\n",
  );
  expect(
    (
      await workspace.request(url, {
        method: "PUT",
        headers: { "If-Match": token },
      })
    ).status,
  ).toBe(412);
  await expect(readFile(join(root, "AGENTS.md"), "utf8")).rejects.toThrow();
});

it("binds AI approval to a project revision and writes only after diff review", async () => {
  const { createServer } = await import("node:http");
  let requests = 0;
  const server = createServer((req, res) => {
    requests++;
    expect(req.url).toBe("/v1/chat/completions");
    res.end(
      JSON.stringify({ choices: [{ message: { content: "Reviewed text" } }] }),
    );
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const address = server.address();
    if (!address || typeof address === "string")
      throw new Error("Missing fixture address");
    const home = join(project, "global");
    const root = join(project, "example");
    await initialize(home, "global");
    await initialize(join(root, ".contextant"), "project");
    await registerProject(home, root);
    const hybrid = createApp(home, join(project, "ui"));
    const records = await (
      await hybrid.request(host + "/api/project-records")
    ).json();
    const query = new URLSearchParams({
      projectId: records.projects[0].id,
      path: "context/project.md",
    });
    const url = (route: string) => host + "/api/" + route + "?" + query;
    const read = async () => (await hybrid.request(url("context"))).json();
    const original = await read();
    const call = (route: string, method = "POST") =>
      hybrid.request(url(route), {
        method,
        headers: {
          "content-type": "application/json",
          "if-match": original.revision,
        },
        body: "{}",
      });
    expect((await call("ai/preflight")).status).toBe(422);
    await writeFile(
      join(home, "config.yaml"),
      JSON.stringify({
        schema_version: 1,
        settings: {
          ai: {
            policy: "local-only",
            provider: "fixture",
            model: "local",
            providers: {
              fixture: { endpoint: "http://127.0.0.1:" + address.port + "/v1" },
            },
          },
        },
      }),
    );
    const preview = await (await call("ai/preflight")).json();
    expect(preview.payload.messages[1].content).toBe(original.body);
    const proposal = "ai/proposal/" + preview.token;
    expect((await call(proposal, "PUT")).status).toBe(412);
    const cancelled = await (await call("ai/preflight")).json();
    expect(
      (await call("ai/proposal/" + cancelled.token, "DELETE")).status,
    ).toBe(204);
    expect((await call("ai/proposal/" + cancelled.token)).status).toBe(412);
    const stale = await (await call("ai/preflight")).json();
    expect(requests).toBe(0);
    expect((await (await call(proposal)).json()).diff).toContain(
      "Reviewed text",
    );
    expect((await read()).body).toBe(original.body);
    expect((await call(proposal, "PUT")).status).toBe(200);
    expect((await read()).body).toBe("Reviewed text");
    expect((await call(proposal, "PUT")).status).toBe(412);
    expect((await call("ai/proposal/" + stale.token)).status).toBe(412);
    const history = await (await hybrid.request(url("ai/history"))).json();
    expect(history.entries).toHaveLength(1);
    expect(history.entries[0].status).toBe("applied");
    expect(JSON.stringify(history)).not.toContain("Reviewed text");
    expect(requests).toBe(1);
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
