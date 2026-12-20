import {
  mkdir,
  mkdtemp,
  open,
  rename,
  rm,
  symlink,
  truncate,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { unzipSync } from "fflate";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createProjectArchive } from "../src/index.js";
import { archiveText } from "./archive-fixture.js";

vi.mock(import("node:fs/promises"), async (importOriginal) => {
  const fs = await importOriginal();
  return { ...fs, open: vi.fn(fs.open) };
});

let project: string;

beforeEach(async () => {
  project = await mkdtemp(join(tmpdir(), "contextant-zip-"));
});
afterEach(() => rm(project, { recursive: true, force: true }));

async function put(path: string, source: string) {
  const absolute = join(project, path);
  await mkdir(join(absolute, ".."), { recursive: true });
  await writeFile(absolute, source);
}

it("archives project Markdown byte for byte across scopes and skips excluded paths", async () => {
  const context = "\uFEFF---\r\nvisibility: shared\r\n---\r\n# Context\r\n";
  await put(".contextant/context/project.md", context);
  const plainContext = "\r\n# Build plan\r\n";
  await put(".contextant/context/planning/09-build-plan.md", plainContext);
  await put(".contextant/rules/project.md", "# Rule");
  await put(".contextant/skills/inactive/SKILL.md", "# Skill");
  await put(".contextant/skills/inactive/references/detail.md", "# Reference");
  await put(".agents/skills/example/SKILL.md", "# Other skill");
  await put(".agents/skills/example/README.md", "# Skill documentation");
  await put(".github/README.markdown", "# Workflow docs");
  await put("docs/private-note.md", "---\nvisibility: private\n---\nPrivate");
  await put("private/hidden.md", "never export");
  await put(".contextant/ai.yaml", "not markdown");
  await put("global-home/context/preferences.md", "# Global defaults");
  await put("other-project/docs/notes.md", "different project");
  await put("node_modules/module/README.md", "dependency");
  await put(".git/notes.md", "repository metadata");
  await symlink(
    join(project, "global-home"),
    join(project, "linked"),
    "junction",
  );
  const exclude = [
    join(project, "global-home"),
    join(project, "other-project"),
  ];
  const { zip } = await createProjectArchive(project, { exclude });
  expect(Object.keys(unzipSync(zip)).sort()).toEqual([
    ".agents/skills/example/README.md",
    ".agents/skills/example/SKILL.md",
    ".contextant/context/project.md",
    ".contextant/skills/inactive/SKILL.md",
    ".contextant/skills/inactive/references/detail.md",
    ".github/README.markdown",
  ]);
  expect(
    Buffer.from(unzipSync(zip)[".contextant/context/project.md"]!),
  ).toEqual(Buffer.from(context));
  const withPrivate = archiveText(
    (await createProjectArchive(project, { exclude, includePrivate: true }))
      .zip,
  );
  expect(withPrivate["docs/private-note.md"]).toContain("Private");
  expect(withPrivate[".contextant/context/planning/09-build-plan.md"]).toBe(
    plainContext,
  );
  expect(withPrivate["private/hidden.md"]).toBeUndefined();
});

it("rejects Markdown replaced between the path check and open", async () => {
  await put("README.md", "# First");
  await put("replacement.txt", "# Other");
  const readme = join(project, "README.md");
  const fs =
    await vi.importActual<typeof import("node:fs/promises")>(
      "node:fs/promises",
    );
  const mockedOpen = vi.mocked(open).mockImplementationOnce(async (...args) => {
    await rename(join(project, "replacement.txt"), readme);
    return fs.open(...args);
  });
  try {
    await expect(createProjectArchive(project)).rejects.toMatchObject({
      status: 412,
      message: "File changed while preparing download: README.md",
    });
    expect(mockedOpen).toHaveBeenCalledWith(readme, "r");
  } finally {
    mockedOpen.mockReset();
  }
});

it("includes Markdown containing TypeScript configuration examples", async () => {
  const path = ".agents/skills/example/rules/devops-use-config-module.md";
  const source = [
    "# Validate environment configuration",
    "```typescript",
    "  DB_PASSWORD: Joi.string().required(),",
    "  password: config.get('database.password'),",
    "  password: string;",
    "```",
  ].join("\n");
  await put(path, source);

  const { zip, skippedSecrets } = await createProjectArchive(project);
  expect(archiveText(zip)[path]).toBe(source);
  expect(skippedSecrets).toBe(0);
});

it("skips flagged Markdown including UTF-16 when other files can be exported", async () => {
  await put("leak.md", 'api_key = "sk-proj-abcdefghijklmnopqrstuvwxyz123456"');
  await expect(createProjectArchive(project)).rejects.toMatchObject({
    status: 422,
    message:
      "No Markdown files are eligible for download. 1 may contain secrets.",
  });
  const wideSecret = Buffer.concat([
    Buffer.from([0xff, 0xfe]),
    Buffer.from(
      'api_key = "sk-proj-abcdefghijklmnopqrstuvwxyz123456"',
      "utf16le",
    ),
  ]);
  await writeFile(join(project, "wide.md"), wideSecret);
  await put("notes.md", "# Notes");
  const { zip, skippedSecrets } = await createProjectArchive(project, {
    includePrivate: true,
  });
  expect(skippedSecrets).toBe(2);
  expect(archiveText(zip)).toEqual({ "notes.md": "# Notes" });
});

it("fails closed on malformed visibility, empty projects, and oversized input", async () => {
  await expect(createProjectArchive(project)).rejects.toMatchObject({
    status: 422,
    message: expect.stringContaining("No Markdown"),
  });
  await put("draft.md", "---\nvisibility: invalid\n---\n# Draft");
  await expect(createProjectArchive(project)).rejects.toMatchObject({
    status: 422,
    message: expect.stringContaining("visibility metadata"),
  });
  await rm(join(project, "draft.md"));
  await put("large.md", "");
  await truncate(join(project, "large.md"), 64 * 1024 * 1024 + 1);
  await expect(createProjectArchive(project)).rejects.toMatchObject({
    status: 413,
  });
});
