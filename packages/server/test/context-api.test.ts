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
