import { execFileSync } from "node:child_process";
import { mkdtemp, mkdir, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { unzipSync, zipSync } from "fflate";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  applyManagedImport,
  applyRestore,
  collectBackup,
  inspectBackup,
  previewRestore,
  archiveSkillCandidates,
  changeMySkill,
  createMySkill,
  editMySkill,
  exportManagedSkills,
  folderSkillCandidates,
  githubSkillCandidates,
  inventoryConfiguredSkills,
  inventoryManagedSkills,
  listMySkillTrash,
  previewManagedImport,
  readMySkill,
  restoreMySkill,
} from "../src/index.js";

let home: string;
const manifest = (name: string, description = "Example") =>
  Buffer.from(
    "---\nname: " +
      name +
      "\ndescription: " +
      description +
      "\n---\n\n# Instructions\n",
  );

beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), "my-skills-"));
});
afterEach(async () => {
  await rm(home, { recursive: true, force: true });
});

it("copies and recovers managed supporting files through reviewed operations", async () => {
  await createMySkill(home, "review", "Review code", {});
  const action = (operation: "copy" | "remove", from: string, to?: string, token?: string) =>
    changeMySkill(home, "review", operation, from, to, token);
  const file = join(home, "skills", "review", "notes.txt");
  await writeFile(file, "original");
  await expect(action("copy", "SKILL.md", "manifest-copy.md")).rejects.toMatchObject({ status: 422 });
  const stale = await action("copy", "notes.txt", "notes-copy.txt");
  await writeFile(file, "updated");
  await expect(action("copy", "notes.txt", "notes-copy.txt", stale.token)).rejects.toMatchObject({ status: 412 });
  const fresh = await action("copy", "notes.txt", "notes-copy.txt");
  await action("copy", "notes.txt", "notes-copy.txt", fresh.token);
  await expect(action("copy", "notes.txt", "NOTES-COPY.txt")).rejects.toMatchObject({ status: 422 });
  const trash = await action("remove", "notes-copy.txt");
  const removed = await action("remove", "notes-copy.txt", undefined, trash.token);
  expect(await readFile(join(home, removed.backup!), "utf8")).toBe("updated");
  expect(await readFile(join(home, removed.backup!, "..", "original-path.txt"), "utf8")).toBe("review/notes-copy.txt\n");
});

it("keeps identity and nested content through reviewed edits, rename, and Trash", async () => {
  expect(await inventoryManagedSkills(home)).toEqual([]);
  await createMySkill(home, "review", "Review code", {
    category: "Engineering",
  });
  const original = (await inventoryManagedSkills(home))[0]!;
  expect(original.status).toBe("not validated");
  for (const [operation, path] of [
    ["folder", "references"],
    ["file", "references/data.json"],
  ] as const) {
    const plan = await changeMySkill(
      home,
      "review",
      operation,
      undefined,
      path,
    );
    await changeMySkill(home, "review", operation, undefined, path, plan.token);
  }
  const path = "references/data.json";
  const document = await readMySkill(home, "review", path);
  const preview = await editMySkill(
    home,
    "review",
    path,
    '{"example":true}',
    document.revision,
  );
  await writeFile(join(home, "skills", "review", path), "external");
  await expect(
    editMySkill(
      home,
      "review",
      path,
      '{"example":true}',
      document.revision,
      preview.token,
    ),
  ).rejects.toMatchObject({ status: 412 });
  const latest = await readMySkill(home, "review", path);
  const fresh = await editMySkill(
    home,
    "review",
    path,
    '{"example":true}',
    latest.revision,
  );
  await editMySkill(
    home,
    "review",
    path,
    '{"example":true}',
    latest.revision,
    fresh.token,
  );
  await expect(
    changeMySkill(home, "review", "remove", "SKILL.md"),
  ).rejects.toThrow("other than SKILL.md");
  await expect(
    changeMySkill(home, "review", "file", undefined, "../escape"),
  ).rejects.toThrow("safe path");
  const rename = await changeMySkill(
    home,
    "review",
    "rename",
    undefined,
    "code-review",
  );
  await changeMySkill(
    home,
    "review",
    "rename",
    undefined,
    "code-review",
    rename.token,
  );
  expect((await inventoryManagedSkills(home))[0]).toMatchObject({
    id: original.id,
    name: "code-review",
    category: "Engineering",
    fileCount: 2,
  });
  expect(
    await readFile(join(home, "skills", "code-review", path), "utf8"),
  ).toBe('{"example":true}');
  const trash = await changeMySkill(home, "code-review", "trash");
  await changeMySkill(
    home,
    "code-review",
    "trash",
    undefined,
    undefined,
    trash.token,
  );
  const [item] = await listMySkillTrash(home);
  const restore = await restoreMySkill(home, item!.id);
  await restoreMySkill(
    home,
    item!.id,
    "token" in restore ? restore.token : undefined,
  );
  expect((await inventoryManagedSkills(home))[0]?.id).toBe(original.id);
});

it("imports selected ZIP packages, detects stale previews and round-trips nested assets", async () => {
  const candidates = archiveSkillCandidates(
    zipSync({
      "first/SKILL.md": manifest("first"),
      "first/assets/a.bin": new Uint8Array([0, 255]),
      "second/SKILL.md": manifest("second"),
    }),
  );
  const review = await previewManagedImport(home, candidates);
  const first = candidates.find((item) => item.name === "first")!;
  expect(
    await applyManagedImport(
      home,
      candidates,
      [{ id: first.id, action: "import" }],
      review.token,
    ),
  ).toContainEqual({ name: "first", status: "completed" });
  await expect(
    applyManagedImport(home, candidates, [], review.token),
  ).rejects.toMatchObject({ status: 412 });
  const { zip } = await exportManagedSkills(home);
  expect(
    archiveSkillCandidates(zip)[0]?.resources.files.find(
      (file) => file.path === "assets/a.bin",
    )?.bytes,
  ).toEqual(Buffer.from([0, 255]));
  expect((await previewManagedImport(home, candidates)).rows[0]?.status).toBe(
    "duplicate",
  );
});

it("discovers local packages and imports an unauthenticated pinned GitHub archive", async () => {
  const folder = join(home, "source", "nested", "review");
  await mkdir(folder, { recursive: true });
  await writeFile(join(folder, "SKILL.md"), manifest("review"));
  expect(await folderSkillCandidates(join(home, "source"))).toMatchObject([
    { name: "review", origin: { path: "nested/review" } },
  ]);
  const sha = "a".repeat(40);
  const response = new Uint8Array(
    zipSync({
      "owner-repo-aaaaaaa/skills/review/SKILL.md": manifest("review"),
    }),
  );
  const fetcher = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json({ sha }))
    .mockResolvedValueOnce(
      new Response(null, {
        status: 302,
        headers: {
          location: "https://codeload.github.com/owner/repo/legacy.zip/" + sha,
        },
      }),
    )
    .mockResolvedValueOnce(new Response(response));
  const items = await githubSkillCandidates(
    {
      url: "https://github.com/owner/repo",
      kind: "tag",
      ref: "v1",
      directory: "skills",
    },
    fetcher,
  );
  expect(items).toMatchObject([
    {
      name: "review",
      origin: { path: "skills/review", commit: sha, ref: "v1" },
    },
  ]);
  expect(fetcher.mock.calls[0]?.[0]).toContain("tags%2Fv1");
  expect(fetcher.mock.calls[1]?.[0]).toContain(sha);
  await expect(
    githubSkillCandidates({ url: "http://127.0.0.1/owner/repo" }, fetcher),
  ).rejects.toThrow("public");
});

it("backs up managed identity and external packages separately without resolving the recovered copy", async () => {
  const external = join(home, "external");
  const managed = join(home, "managed");
  await createMySkill(managed, "review", "Managed review", {
    category: "Engineering",
  });
  const original = (await inventoryManagedSkills(managed))[0]!;
  await mkdir(join(external, "review"), { recursive: true });
  await writeFile(
    join(external, "review", "SKILL.md"),
    manifest("review", "External review"),
  );
  await writeFile(
    join(managed, "config.toml"),
    "schema_version = 1\n[settings]\nskill_source = " +
      JSON.stringify(external) +
      "\n",
  );
  const { archive } = await collectBackup(managed, { type: "full" }, "test");
  const zip = archive();
  expect([...inspectBackup(zip).files.keys()]).toEqual(
    expect.arrayContaining([
      "global/skills/review/SKILL.md",
      "global/managed-skill-metadata/review.toml",
      "global/external-skills/review/SKILL.md",
    ]),
  );
  const target = join(home, "restored");
  const options = { mode: "fresh", destinations: {} } as const;
  const review = await previewRestore(target, zip, options);
  await applyRestore(target, zip, options, review.token);
  expect((await inventoryManagedSkills(target))[0]).toMatchObject({
    id: original.id,
    category: "Engineering",
    description: "Managed review",
  });
  expect(
    await readFile(
      join(
        target,
        "managed-skill-recovery",
        "external-skills",
        "review",
        "SKILL.md",
      ),
      "utf8",
    ),
  ).toContain("External review");
  await writeFile(
    join(managed, "config.toml"),
    "schema_version = 1\n[settings]\nskill_source = " +
      JSON.stringify(home) +
      "\n",
  );
  await expect(
    createMySkill(managed, "blocked", "Overlapping root", {}),
  ).rejects.toThrow("overlaps");
});

it.skipIf(process.platform !== "win32")("deduplicates a configured skill root registered with its short path", async () => {
  const source = join(home, "Project Skills");
  const packagePath = join(source, "review");
  await mkdir(packagePath, { recursive: true });
  await writeFile(join(packagePath, "SKILL.md"), manifest("review"));
  const canonical = await realpath(source);
  const alias = execFileSync("powershell.exe", [
    "-NoProfile", "-NonInteractive", "-Command",
    "(New-Object -ComObject Scripting.FileSystemObject).GetFolder($env:A2C_TEST_SOURCE).ShortPath",
  ], { encoding: "utf8", env: { ...process.env, A2C_TEST_SOURCE: canonical } }).trim();
  if (alias.toLowerCase() === canonical.toLowerCase()) return;

  const managed = join(home, "managed");
  await mkdir(managed);
  await writeFile(join(managed, "config.toml"),
    "schema_version = 1\n[settings]\nskill_source = " + JSON.stringify(alias) + "\n");
  expect(await inventoryConfiguredSkills(managed)).toMatchObject([{ name: "review" }]);
  expect(await inventoryConfiguredSkills(managed, [await realpath(packagePath)])).toEqual([]);
});

it("exports skills with legacy visibility and rejects secrets and traversal", async () => {
  await createMySkill(home, "private-review", "A private review", {});
  await writeFile(
    join(home, "skills", "private-review", "SKILL.md"),
    manifest("private-review")
      .toString()
      .replace(
        "description: Example",
        "description: Example\nvisibility: private",
      ),
  );
  await createMySkill(home, "unsafe-review", "A review with credentials", {});
  await writeFile(
    join(home, "skills", "unsafe-review", "secret.md"),
    'api_key: "fixture-credential"',
  );
  const exported = await exportManagedSkills(home);
  expect(exported.omitted).toEqual(["unsafe-review"]);
  expect(unzipSync(exported.zip)["private-review/SKILL.md"]).toBeDefined();
  expect(() =>
    archiveSkillCandidates(
      zipSync({ "../review/SKILL.md": manifest("review") }),
    ),
  ).toThrow("unsafe path");
});

it("reports public GitHub rate limits and rejects an untrusted archive redirect", async () => {
  const input = {
    url: "https://github.com/owner/repo",
    kind: "branch",
    ref: "main",
  } as const;
  const rateLimited = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(new Response(null, { status: 429 }));
  await expect(githubSkillCandidates(input, rateLimited)).rejects.toThrow(
    "rate-limited",
  );
  const sha = "a".repeat(40);
  const redirected = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json({ sha }))
    .mockResolvedValueOnce(
      new Response(null, {
        status: 302,
        headers: { location: "https://example.com/archive.zip" },
      }),
    );
  await expect(githubSkillCandidates(input, redirected)).rejects.toThrow(
    "redirect is unsupported",
  );
  expect(redirected).toHaveBeenCalledTimes(2);
});
