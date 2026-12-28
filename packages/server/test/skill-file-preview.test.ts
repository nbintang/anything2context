import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { maxFilePreviewBytes } from "@anything2context/core/file-preview";
import { readSkillZip } from "@anything2context/core/skill-zip";
import { createApp } from "../src/index.js";
import { archiveBytes } from "../../storage/test/archive-fixture.js";

const host = "http://127.0.0.1:3210";
const manifest =
  "---\nname: inspect\ndescription: Inspect files\n---\n\n# Files\n";
const png = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+XHioAAAAASUVORK5CYII=",
  "base64",
);

it("previews the selected resource across local scopes and guards the original bytes", async () => {
  const root = await mkdtemp(join(tmpdir(), "a2c-file-preview-"));
  const home = join(root, "home");
  const project = join(root, "project");
  const path = ".agents/skills/inspect";
  const packages = [join(project, path), join(home, "skills", "inspect")];
  const utf16 = Buffer.from("\uFEFFname: café\r\n", "utf16le");
  const binary = Buffer.from([0xff, 0, 0x9f, 0x80]);
  const oversized = Buffer.alloc(maxFilePreviewBytes + 1, "a");
  const files = {
    "SKILL.md": manifest,
    "src/run.py": "print('café')\n",
    "src/app.mjs": "export const answer = 42;\n",
    "config.YAML": utf16,
    "schema.json": '{"enabled": true}',
    LICENSE: "MIT License\n",
    ".env.example": "FEATURE_ENABLED=false\n",
    "empty.custom": "",
    "assets/data.custom": binary,
    "assets/invalid.txt": binary,
    "assets/icon.png": png,
    "assets/spoof.png": '<svg onload="alert(1)"></svg>',
    "assets/logo.svg": '<svg xmlns="http://www.w3.org/2000/svg"></svg>',
    "large.txt": oversized,
  };
  try {
    for (const folder of packages) {
      await Promise.all(
        ["src", "assets"].map((name) =>
          mkdir(join(folder, name), { recursive: true }),
        ),
      );
      await Promise.all(
        Object.entries(files).map(([name, bytes]) =>
          writeFile(join(folder, name), bytes),
        ),
      );
    }
    await writeFile(join(packages[0]!, ".env"), "PRIVATE_VALUE=hidden\n");
    const app = createApp(home, root);
    const registration = await app.request(host + "/api/project-records", {
      method: "POST",
      headers: { Origin: host, "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "Preview fixture",
        path: project,
        initialize: true,
      }),
    });
    expect(registration.status).toBe(201);
    const projectQuery = {
      projectId: (await registration.json()).id as string,
      path,
    };
    const scoped = (
      scope: string,
      file: string,
      params: Record<string, string> = {},
    ) =>
      app.request(
        `${host}/api/${scope === "project" ? "projects/skill" : "managed-skills/package"}/resource?` +
          new URLSearchParams({
            ...(scope === "project" ? projectQuery : { name: "inspect" }),
            file,
            ...params,
          }),
      );
    for (const scope of ["project", "managed"]) {
      for (const [file, language, content] of [
        ["SKILL.md", "markdown", manifest],
        ["src/run.py", "python", files["src/run.py"]],
        ["src/app.mjs", "javascript", files["src/app.mjs"]],
        ["config.YAML", "yaml", "name: café\r\n"],
        ["schema.json", "json", files["schema.json"]],
        ["LICENSE", null, files.LICENSE],
        [".env.example", "dotenv", files[".env.example"]],
        ["empty.custom", null, ""],
        ["assets/logo.svg", "xml", files["assets/logo.svg"]],
      ] as const) {
        const response = await scoped(scope, file);
        expect(response.status, file).toBe(200);
        expect(await response.json()).toMatchObject({
          files: expect.arrayContaining(["src/run.py", "assets/data.custom"]),
          resource: {
            file: { relativePath: file, language },
            preview: { kind: "text", content },
          },
        });
      }
      const encoded = (await (await scoped(scope, "config.YAML")).json())
        .resource;
      expect(encoded.file.encoding).toBe("UTF-16 LE");
      const original = await scoped(scope, "config.YAML", {
        mode: "download",
        revision: encoded.file.revision,
      });
      expect(original.headers.get("content-disposition")).toContain(
        "attachment",
      );
      expect(original.headers.get("x-content-type-options")).toBe("nosniff");
      expect(Buffer.from(await original.arrayBuffer())).toEqual(utf16);
      const image = await scoped(scope, "assets/icon.png", { mode: "image" });
      expect(image.headers.get("content-type")).toBe("image/png");
      expect(Buffer.from(await image.arrayBuffer())).toEqual(png);
      expect(
        (await scoped(scope, "assets/spoof.png", { mode: "image" })).status,
      ).toBe(415);
      expect(
        (await scoped(scope, "assets/logo.svg", { mode: "image" })).status,
      ).toBe(415);
      for (const [file, reason] of [
        ["assets/data.custom", "binary"],
        ["assets/invalid.txt", "encoding"],
        ["large.txt", "oversized"],
      ]) {
        expect(
          (await (await scoped(scope, file!)).json()).resource.preview,
        ).toEqual({ kind: "metadata", reason });
      }
      const large = await scoped(scope, "large.txt", { mode: "download" });
      expect(Buffer.from(await large.arrayBuffer())).toEqual(oversized);
      expect((await scoped(scope, "../outside")).status).toBe(422);
      expect((await scoped(scope, "C:/outside")).status).toBe(422);
      expect((await scoped(scope, "missing.py")).status).toBe(404);
    }
    expect(
      (await (await scoped("project", ".env")).json()).resource,
    ).toMatchObject({
      file: { downloadable: false },
      preview: { kind: "metadata", reason: "restricted" },
    });
    expect((await scoped("project", ".env", { mode: "download" })).status).toBe(
      403,
    );
    const old = (await (await scoped("project", "src/run.py")).json()).resource
      .file.revision;
    await writeFile(join(packages[0]!, "src/run.py"), "print('changed')\n");
    expect(
      (
        await scoped("project", "src/run.py", {
          mode: "download",
          revision: old,
        })
      ).status,
    ).toBe(412);
    const outside = join(root, "outside");
    await mkdir(outside);
    await writeFile(join(outside, "private.txt"), "outside");
    await symlink(outside, join(packages[0]!, "linked"), "junction");
    expect((await scoped("project", "linked/private.txt")).status).toBe(422);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

it("inspects staged import bytes and preserves mixed resource files on reviewed import", async () => {
  const root = await mkdtemp(join(tmpdir(), "a2c-file-import-preview-"));
  try {
    const app = createApp(root, root);
    const base = host + "/api/managed-skills/import";
    const archive = archiveBytes({
      "inspect/SKILL.md": manifest,
      "inspect/scripts/run.py": "print(1)\n",
      "inspect/agents/openai.yaml": "interface: {}\n",
      "inspect/assets/icon.png": png,
    });
    const result = await app.request(base, {
      method: "POST",
      headers: { Origin: host, "Content-Type": "application/zip" },
      body: new Uint8Array(archive),
    });
    expect(result.status).toBe(200);
    const { id, token, rows } = await result.json();
    const resource =
      base +
      "/resource?" +
      new URLSearchParams({
        id,
        candidate: rows[0].id,
        file: "scripts/run.py",
      });
    expect(
      (await (await app.request(resource)).json()).resource.preview,
    ).toEqual({ kind: "text", content: "print(1)\n" });
    const installed = await app.request(base, {
      method: "PUT",
      headers: { Origin: host, "Content-Type": "application/json" },
      body: JSON.stringify({
        id,
        token,
        decisions: [{ id: rows[0].id, action: "import" }],
      }),
    });
    expect(await installed.json()).toMatchObject([{ status: "completed" }]);
    const exported = await app.request(host + "/api/managed-skills/export", {
      method: "POST",
      headers: { Origin: host, "Content-Type": "application/json" },
      body: JSON.stringify({ names: ["inspect"] }),
    });
    expect(exported.status).toBe(200);
    const { files, contents } = readSkillZip(
      new Uint8Array(await exported.arrayBuffer()),
      { skipExcluded: false },
    );
    expect([...files.keys()]).toEqual(
      expect.arrayContaining([
        "inspect/SKILL.md",
        "inspect/scripts/run.py",
        "inspect/agents/openai.yaml",
        "inspect/assets/icon.png",
      ]),
    );
    expect(Buffer.from(contents.get("inspect/assets/icon.png")!)).toEqual(png);
    expect((await app.request(resource)).status).toBe(412);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
