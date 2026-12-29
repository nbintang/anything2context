import { afterEach, expect, test } from "vitest";
import {
  mkdir,
  mkdtemp,
  readFile,
  rename,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import {
  addProject,
  conversionInventory,
  createContextStore,
  findRegisteredProject,
  prepareProjectContext,
  startProjectAnalysis,
} from "../src/index";

const roots: string[] = [];
afterEach(async () => {
  for (const root of roots.splice(0))
    await rm(root, { recursive: true, force: true });
});

async function fixture() {
  const base = await mkdtemp(join(tmpdir(), "a2c-convert-"));
  roots.push(base);
  const home = join(base, "home");
  const root = join(base, "project");
  await mkdir(root);
  const put = async (path: string, text: string) => {
    const target = join(root, path);
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, text);
  };
  await put(
    "package.json",
    '{"name":"fixture","scripts":{"test":"vitest"},"dependencies":{"local-module":"workspace:*"}}',
  );
  await put("packages/other/go.mod", "module fixture/other\n\ngo 1.24");
  await put("README.md", "Fixture repository\n");
  return { home, root, put };
}

async function proposal(
  home: string,
  root: string,
  text = "The fixture declares a test script.",
) {
  const session = await startProjectAnalysis(home, root);
  const overview = session.overview(
    "",
    await conversionInventory(home, session),
  );
  if (!("evidence" in overview)) throw new Error("No overview evidence");
  const id = overview.evidence.find((e) => e.path === "package.json")!.id;
  const draft = [
    {
      name: "development",
      title: "Development",
      facts: [{ text, evidence: [id] }],
    },
  ];
  return {
    session,
    draft,
    review: await prepareProjectContext(home, session, draft),
  };
}

test("registers after review, saves canonical context, and skips unchanged documents", async () => {
  const { home, root } = await fixture();
  const { review } = await proposal(home, root);
  expect(await findRegisteredProject(home, { path: root })).toBeUndefined();
  expect(review.review).toContain("Initialize project settings");
  const saved = await review.apply(review.digest);
  expect(saved).toMatchObject({
    status: "saved",
    changed: ["generated/development.md"],
    diagnostics: [],
  });
  await expect(review.apply(review.digest)).rejects.toThrow(/expired/);
  const path = join(root, ".a2c", "generated", "development.md");
  const original = await readFile(path, "utf8");
  expect(original).toContain("package.json");
  expect(original).toContain("schema_version: 2");
  await expect(
    readFile(join(root, ".a2c", "project.md")),
  ).rejects.toMatchObject({ code: "ENOENT" });
  const second = await proposal(home, root);
  expect(second.review.noop).toMatchObject({
    status: "unchanged",
    unchanged: ["generated/development.md"],
  });
  expect(second.session.metrics().cacheHits).toBeGreaterThan(0);
  expect(second.session.metrics().reads).toBe(0);
  expect(await readFile(path, "utf8")).toBe(original);
});

test("preserves authored context, rejects unrecognized evidence and detects editor conflicts", async () => {
  const { home, root, put } = await fixture();
  await addProject(home, {
    path: root,
    name: "Fixture",
    initialize: true,
    defaultContext: false,
  });
  await put(".a2c/user.md", "# Authored Context\n");
  const { review, draft, session } = await proposal(home, root);
  await expect(
    prepareProjectContext(home, session, [
      {
        ...draft[0],
        facts: [{ text: "Invalid evidence", evidence: ["0".repeat(24)] }],
      },
    ]),
  ).rejects.toThrow(/Cite evidence/);
  await review.apply(review.digest);
  const store = createContextStore(join(root, ".a2c"));
  const newer = await proposal(
    home,
    root,
    "The fixture runs tests through a manifest script.",
  );
  const current = await store.read("generated/development.md");
  await store.write(
    "generated/development.md",
    current.revision,
    current.body + "\nUser edits.\n",
  );
  await expect(newer.review.apply(newer.review.digest)).rejects.toThrow(
    /user changes/,
  );
  expect(await readFile(join(root, ".a2c/user.md"), "utf8")).toBe(
    "# Authored Context\n",
  );
  expect((await store.read("generated/development.md")).body).toContain(
    "User edits.",
  );
});

test("discloses only authorized evidence, deduplicates windows, and tracks changes", async () => {
  const { home, root, put } = await fixture();
  await put(".gitignore", "ignored.md\npackages/other/private.ts\n");
  await put("ignored.md", "IGNORED");
  await put("packages/other/.gitignore", "hidden.ts\n");
  await put("packages/other/private.ts", "PRIVATE");
  await put("packages/other/hidden.ts", "HIDDEN");
  await put(".env", "UNSAFE");
  await put("settings.json", '{"api_key":"PrivateToken0123456789"}');
  await put("docs/notes.md", "---\nvisibility: private\n---\nUnpublished.");
  await symlink(
    tmpdir(),
    join(root, "external"),
    process.platform === "win32" ? "junction" : "dir",
  );
  const { session, draft } = await proposal(home, root);
  const discovery = JSON.stringify(session.structure("", ""));
  expect(discovery).not.toMatch(
    /ignored\.md|hidden\.ts|private\.ts|external|\.env/,
  );
  // Catalog IDs already shown in the overview can be reused for focused requests.
  const overview = session.overview("", {});
  const initial = await startProjectAnalysis(home, root);
  const paths = initial.overview("", {});
  expect(JSON.stringify(overview)).not.toContain("PrivateToken");
  if (!("candidates" in paths)) throw new Error("No candidate catalog");
  const candidates = (paths as { candidates: { id: string; path: string }[] })
    .candidates;
  const request = candidates.filter(({ path }) =>
    ["README.md", "settings.json", "docs/notes.md"].includes(path),
  );
  const evidence = await initial.evidence(request.map(({ id }) => ({ id })));
  expect(JSON.stringify(evidence)).toContain("Fixture repository");
  expect(JSON.stringify(evidence)).not.toMatch(
    /Unpublished|PrivateToken|api_key/,
  );
  expect(
    JSON.stringify(await initial.evidence(request.map(({ id }) => ({ id })))),
  ).toContain("already_delivered");
  await put("package.json", '{"name":"fixture","scripts":{"test":"other"}}');
  await expect(prepareProjectContext(home, session, draft)).rejects.toThrow(
    /evidence changed/,
  );
});

test("finds renamed and changed evidence after a successful conversion", async () => {
  const { home, root, put } = await fixture();
  const { review } = await proposal(home, root);
  await review.apply(review.digest);
  await rename(join(root, "package.json"), join(root, "package-copy.json"));
  await put("packages/other/go.mod", "module fixture/renamed");
  const next = await startProjectAnalysis(home, root);
  expect(
    next.overview("", await conversionInventory(home, next)),
  ).toMatchObject({
    changes: { renamed: 1, modified: 1 },
    context: { affected: 1 },
  });
});

test("reviews interrupted recovery and rejects a concurrent user edit", async () => {
  const { home, root, put } = await fixture();
  const { review } = await proposal(home, root);
  await review.apply(review.digest);
  const target = ".a2c/generated/development.md";
  const original = await readFile(join(root, target), "utf8");
  const changed = original.replace(
    "The fixture declares a test script.",
    "Interrupted context write.",
  );
  const journal = {
    schema_version: 1,
    changes: [
      {
        name: "generated/development.md",
        before: original,
        after: changed,
        mode: 384,
      },
    ],
  };
  await put(target, changed);
  await put(
    ".a2c/private/project-context-pending.json",
    JSON.stringify(journal),
  );
  const store = createContextStore(join(root, ".a2c"));
  const preview = await store.previewBatchRecovery();
  expect(preview.diff).toContain("+The fixture declares a test script.");
  await put(target, changed + "Concurrent user edit.\n");
  await expect(store.recoverBatch(preview.revision)).rejects.toThrow(
    /Context changed/,
  );
  expect(await readFile(join(root, target), "utf8")).toContain(
    "Concurrent user edit.",
  );
  await put(target, changed);
  await store.recoverBatch(preview.revision);
  expect(await readFile(join(root, target), "utf8")).toBe(original);
  expect(await store.hasInterruptedBatch()).toBe(false);
});

test("stops evidence disclosure at the cumulative session budget", async () => {
  const { home, root, put } = await fixture();
  const lines = Array.from(
    { length: 720 },
    (_, index) => "data " + index + " " + "{}[]()=/.".repeat(10),
  );
  await put("src/main.ts", lines.join("\n"));
  const session = await startProjectAnalysis(home, root);
  const overview = session.overview("", {});
  const candidates = (
    overview as { candidates: { id: string; path: string }[] }
  ).candidates;
  const id = candidates.find(({ path }) => path === "src/main.ts")!.id;
  let exhausted = false;
  for (let i = 0; i < 60; i++) {
    const answer = await session.evidence([{ id, line: i * 12 + 1 }]);
    if ("status" in answer) {
      exhausted = true;
      break;
    }
  }
  expect(exhausted).toBe(true);
  expect(session.metrics().estimatedTokens).toBeLessThanOrEqual(12_000);
});
