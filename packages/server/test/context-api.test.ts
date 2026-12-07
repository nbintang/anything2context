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
  app = createApp(project, ui);
});

afterEach(() => rm(project, { recursive: true, force: true }));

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

it("serves the frontend and lists only project context files", async () => {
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
