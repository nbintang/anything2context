import {
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { strToU8, zipSync } from "fflate";
import { afterEach, beforeEach, expect, it } from "vitest";
import {
  createProjectArchive,
  discoverProject,
  importProjectArchive,
  initialize,
  loadWorkspace,
  projectRecords,
} from "../src/index.js";

let root: string;
let home: string;
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "contextant-import-"));
  home = join(root, "home");
});
afterEach(() => rm(root, { recursive: true, force: true }));

it("restores an exported project and registers separately owned copies", async () => {
  const source = join(root, "original");
  const context = join(source, ".contextant");
  await initialize(context, "project", { body: "# Archived project\n" });
  await writeFile(join(source, "README.md"), "# Original readme");
  await mkdir(join(context, "rules"));
  await writeFile(join(context, "rules", "note.markdown"), "# Old Rule");
  await mkdir(join(context, "context", "backend"));
  const nested = (
    await readFile(join(context, "context", "project.md"), "utf8")
  ).replace("project-context", "backend/api");
  await writeFile(join(context, "context", "backend", "api.md"), nested);
  const plain = "\n# Backend build plan\n";
  await writeFile(
    join(context, "context", "backend", "09-build-plan.md"),
    plain,
  );
  const { zip } = await createProjectArchive(source, { includePrivate: true });
  const first = await importProjectArchive(home, "Archive copy", zip);
  const second = await importProjectArchive(home, "Archive copy", zip);
  expect(first.id).not.toBe(second.id);
  expect(first.path).not.toBe(second.path);
  expect(await discoverProject(first.path, home)).toBe(first.path);
  expect(await projectRecords(home)).toEqual([first, second]);
  expect(await readFile(join(first.path, "README.md"), "utf8")).toBe(
    "# Original readme",
  );
  expect(
    await readFile(
      join(second.path, ".contextant", "context", "backend", "api.md"),
      "utf8",
    ),
  ).toBe(nested);
  await expect(
    readFile(join(second.path, ".contextant", "rules", "note.markdown")),
  ).rejects.toMatchObject({ code: "ENOENT" });
  expect(await readFile(join(context, "rules", "note.markdown"), "utf8")).toBe(
    "# Old Rule",
  );
  const loaded = await loadWorkspace({ home, dir: first.path });
  expect(loaded.layers.map((layer) => layer.scope)).toEqual(["project"]);
  expect(loaded.resolution.documents).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        body: expect.stringContaining("# Archived project"),
      }),
      expect.objectContaining({
        body: plain,
        frontmatter: expect.objectContaining({
          id: "backend/09-build-plan",
          visibility: "private",
        }),
      }),
    ]),
  );
});

it("rejects unsupported, unsafe, and ambiguous archive entries before writing", async () => {
  const invalid = [
    strToU8("This is not a ZIP"),
    zipSync({ "../outside.md": strToU8("Outside") }),
    zipSync({
      "docs/README.md": strToU8("First"),
      "docs/readme.md": strToU8("Second"),
    }),
    zipSync({ "readme.md": [strToU8("outside.md"), { attrs: 0xa1ff << 16 }] }),
    zipSync({
      "script.js": strToU8("// executable assets are outside this format"),
    }),
    zipSync({ "private/example.md": strToU8("Private path") }),
    zipSync({
      "note.md": strToU8(
        'api_key = "sk-proj-abcdefghijklmnopqrstuvwxyz123456"',
      ),
    }),
  ];
  for (const bytes of invalid)
    await expect(
      importProjectArchive(home, "Bad ZIP", bytes),
    ).rejects.toMatchObject({ status: 422 });
  await expect(readdir(home)).rejects.toMatchObject({ code: "ENOENT" });
  await expect(readFile(join(root, "outside.md"))).rejects.toMatchObject({
    code: "ENOENT",
  });
});

it("cleans an unregistered copy if imported Contextant metadata fails validation", async () => {
  const archive = zipSync({
    ".contextant/context/invalid.md": strToU8(
      "---\nschema_version: 99\nvisibility: private\n---\n# Invalid metadata",
    ),
  });
  await expect(
    importProjectArchive(home, "Invalid metadata", archive),
  ).rejects.toMatchObject({ status: 422 });
  expect(await readdir(join(home, "imported-projects"))).toEqual([]);
  expect(await projectRecords(home)).toEqual([]);
});
