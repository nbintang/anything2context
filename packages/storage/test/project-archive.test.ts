import {
  mkdir,
  mkdtemp,
  rm,
  symlink,
  truncate,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { unzipSync } from "fflate";
import { afterEach, beforeEach, expect, it } from "vitest";
import { createProjectArchive } from "../src/index.js";
import { archiveText } from "./archive-fixture.js";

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
  await put(".contextant/rules/project.md", "# Rule");
  await put(".contextant/skills/inactive/SKILL.md", "# Skill");
  await put(".contextant/skills/inactive/references/detail.md", "# Reference");
  await put(".agents/skills/example/SKILL.md", "# Other skill");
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
  const zip = await createProjectArchive(project, { exclude });
  expect(Object.keys(unzipSync(zip)).sort()).toEqual([
    ".agents/skills/example/SKILL.md",
    ".contextant/context/project.md",
    ".contextant/rules/project.md",
    ".contextant/skills/inactive/SKILL.md",
    ".contextant/skills/inactive/references/detail.md",
    ".github/README.markdown",
  ]);
  expect(
    Buffer.from(unzipSync(zip)[".contextant/context/project.md"]!),
  ).toEqual(Buffer.from(context));
  const withPrivate = archiveText(
    await createProjectArchive(project, { exclude, includePrivate: true }),
  );
  expect(withPrivate["docs/private-note.md"]).toContain("Private");
  expect(withPrivate["private/hidden.md"]).toBeUndefined();
});

it("fails closed on secrets, malformed visibility, empty projects, and oversized input", async () => {
  await expect(createProjectArchive(project)).rejects.toMatchObject({
    status: 422,
    message: expect.stringContaining("No Markdown"),
  });
  await put("leak.md", 'api_key = "sk-proj-abcdefghijklmnopqrstuvwxyz123456"');
  await expect(createProjectArchive(project)).rejects.toMatchObject({
    status: 422,
    message: "Possible secret in Markdown: leak.md",
  });
  await rm(join(project, "leak.md"));
  const wideSecret = Buffer.concat([
    Buffer.from([0xff, 0xfe]),
    Buffer.from(
      'api_key = "sk-proj-abcdefghijklmnopqrstuvwxyz123456"',
      "utf16le",
    ),
  ]);
  await writeFile(join(project, "wide.md"), wideSecret);
  await expect(createProjectArchive(project)).rejects.toMatchObject({
    message: "Possible secret in Markdown: wide.md",
  });
  await rm(join(project, "wide.md"));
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
