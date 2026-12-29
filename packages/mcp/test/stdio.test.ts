import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import {
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { addProject, setProjectProfile } from "@anything2context/storage";
import { expect, test } from "vitest";
import manifest from "../../anything2context/package.json" with { type: "json" };

const cli = fileURLToPath(
  new URL("../../anything2context/dist/cli.js", import.meta.url),
);

async function put(root: string, path: string, content: string | Uint8Array) {
  const file = join(root, path);
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, content);
}

function doc(
  scope: "project" | "global",
  id: string,
  body: string,
  extra = "",
  visibility = "shared",
) {
  return `---\nschema_version: 1\ntype: context\nscope: ${scope}\nid: ${id}\nvisibility: ${visibility}\nupdated_at: 2026-01-01\n${extra}---\n${body}\n`;
}

function skill(name: string) {
  return `---\nname: ${name}\ndescription: Fixture skill\n---\n# Skill\n`;
}

async function snapshot(root: string) {
  const paths = (await readdir(root, { recursive: true, withFileTypes: true }))
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name))
    .sort();
  return Promise.all(paths.map(async (path) => [path, await readFile(path)]));
}

test("bundled CLI serves registered projects, context, skills and resources over stdio", async () => {
  const root = await mkdtemp(join(tmpdir(), "a2c-mcp-"));
  const home = join(root, "home");
  const dir = join(root, "project");
  const other = join(root, "other");
  const client = new Client({ name: "test", version: "1.0.0" });
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [cli, "mcp", "--home", home],
    stderr: "pipe",
  });
  try {
    await client.connect(transport);
    expect(client.getServerVersion()).toMatchObject({
      name: "anything2context",
      version: manifest.version,
    });
    expect(
      (await client.listTools()).tools.map((tool) => tool.name).sort(),
    ).toEqual([
      "get_project",
      "get_project_context",
      "get_project_instructions",
      "list_projects",
      "list_skills",
      "read_skill",
    ]);
    const call = (name: string, args: Record<string, unknown> = {}) =>
      client.callTool({ name, arguments: args });
    expect((await call("list_projects")).structuredContent).toEqual({
      projects: [],
      total: 0,
    });
    await mkdir(dir);
    await mkdir(other);
    const a = await addProject(home, {
      path: dir,
      name: "A",
      initialize: true,
    });
    const b = await addProject(home, {
      path: other,
      name: "B",
      initialize: true,
      inheritGlobal: false,
    });
    await put(
      home,
      "shared.md",
      doc("global", "global", "# Shared", 'includes: ["block@1.0.0"]\n'),
    );
    await put(
      home,
      "blocks/block/1.0.0.md",
      doc(
        "global",
        "block",
        "Pinned block.",
        "name: Block\nversion: 1.0.0\ntags: []\n",
      ),
    );
    await put(
      home,
      "override.md",
      doc("global", "override", "Do not fall back."),
    );
    await put(
      dir,
      ".a2c/override.md",
      doc(
        "project",
        "override",
        "Private marker.",
        "merge: replace\n",
        "private",
      ),
    );
    await put(
      dir,
      ".a2c/release.md",
      doc("project", "release", "Release profile.", "profiles: [deployment]\n"),
    );
    await put(
      dir,
      ".a2c/leak.md",
      doc("project", "leak", "password=fixture-credential"),
    );
    await put(
      dir,
      ".a2c/config.toml",
      "schema_version = 1\n[skills.review]\nenabled = true\n",
    );
    await setProjectProfile(dir, home, "deployment");
    await put(home, "skills/global-only/SKILL.md", skill("global-only"));
    await put(dir, ".agents/skills/review/SKILL.md", skill("review"));
    await put(
      dir,
      ".agents/skills/review/references/guide.md",
      "Review guide.",
    );
    await put(
      dir,
      ".agents/skills/review/references/image.bin",
      Uint8Array.from([0, 255]),
    );
    await put(
      dir,
      ".agents/skills/review/references/private.md",
      "---\nvisibility: private\n---\nHidden.",
    );
    await put(dir, ".agents/skills/inactive/SKILL.md", skill("inactive"));
    await put(dir, ".agents/skills/large/SKILL.md", skill("large"));
    await put(
      dir,
      ".agents/skills/large/reference.txt",
      "x".repeat(512 * 1024 + 1),
    );
    await put(dir, ".agents/skills/restricted/SKILL.md", skill("restricted"));
    await put(dir, ".agents/skills/restricted/.env", "Example");
    await put(dir, ".agents/skills/linked/SKILL.md", skill("linked"));
    await symlink(
      other,
      join(dir, ".agents/skills/linked/elsewhere"),
      "junction",
    );
    await put(other, ".agents/skills/other/SKILL.md", skill("other"));
    const before = await snapshot(root);

    expect((await call("list_projects")).structuredContent).toEqual({
      projects: [
        { id: a.id, name: "A", available: true },
        { id: b.id, name: "B", available: true },
      ],
      total: 2,
    });
    expect(
      (await call("get_project", { projectId: a.id })).structuredContent,
    ).toMatchObject({
      id: a.id,
      name: "A",
      contextAvailable: true,
      skillsAvailable: true,
    });
    const resolved = await call("get_project_context", { projectId: a.id });
    expect(resolved.structuredContent).toMatchObject({
      profile: "deployment",
      context: expect.arrayContaining([
        expect.objectContaining({
          id: "global",
          title: "Shared",
          content: expect.stringContaining("Pinned block."),
        }),
        expect.objectContaining({
          id: "release",
          content: expect.stringContaining("Release profile."),
        }),
      ]),
      provenance: expect.arrayContaining([
        {
          id: "global",
          sourceId: "global",
          source: "shared.md",
          scope: "global",
          blocks: ["block@1.0.0"],
        },
      ]),
      excluded: { restricted: 1 },
    });
    expect(JSON.stringify(resolved)).toContain("Private marker.");
    expect(JSON.stringify(resolved)).not.toMatch(
      /Do not fall back|fixture-credential/,
    );
    expect(JSON.stringify(resolved)).not.toContain(
      JSON.stringify(root).slice(1, -1),
    );
    expect(
      (await call("get_project_context", { projectId: b.id }))
        .structuredContent,
    ).toMatchObject({
      context: [expect.objectContaining({ id: "project-context" })],
    });
    const inventory = (await call("list_skills", { projectId: a.id }))
      .structuredContent;
    expect(inventory).toMatchObject({
      skills: expect.arrayContaining([
        expect.objectContaining({
          id: "review",
          active: true,
          source: ".agents/skills",
        }),
        expect.objectContaining({ id: "inactive", active: false }),
      ]),
    });
    expect(JSON.stringify(inventory)).not.toMatch(/global-only|linked/);
    const args = { projectId: a.id, skillId: "review" };
    const result = await call("read_skill", args);
    expect(result.structuredContent).toMatchObject({
      skill: { id: "review" },
      files: [
        { path: "SKILL.md", content: skill("review") },
        { path: "references/guide.md", content: "Review guide." },
        { path: "references/private.md", content: "---\nvisibility: private\n---\nHidden." },
      ],
      omitted: [{ path: "references/image.bin", reason: "binary" }],
    });
    expect(result.content).toEqual([
      { type: "text", text: JSON.stringify(result.structuredContent) },
    ]);
    for (const [skillId, code] of [
      ["other", "skill_not_found"],
      ["linked", "skill_not_found"],
      ["large", "response_too_large"],
      ["restricted", "access_denied"],
    ] as const) {
      expect(
        await call("read_skill", { projectId: a.id, skillId }),
      ).toMatchObject({
        isError: true,
        content: [{ text: expect.stringContaining(code) }],
      });
    }
    expect(await call("get_project", { projectId: "missing" })).toMatchObject({
      isError: true,
    });
    const invalid = await call("get_project", {
      projectId: "../outside",
    }).catch((error: unknown) => error);
    expect(
      invalid instanceof Error || (invalid as { isError?: boolean }).isError,
    ).toBeTruthy();
    expect(
      (await client.listResourceTemplates()).resourceTemplates,
    ).toHaveLength(4);
    const base = `a2c://projects/${a.id}`;
    const resources = (await client.listResources()).resources.map(
      ({ uri }) => uri,
    );
    for (const [suffix, name, input] of [
      ["overview", "get_project", { projectId: a.id }],
      ["context", "get_project_context", { projectId: a.id }],
      ["skills", "list_skills", { projectId: a.id }],
      ["skills/review", "read_skill", args],
    ] as const) {
      const uri = `${base}/${suffix}`;
      expect(resources).toContain(uri);
      expect((await client.readResource({ uri })).contents).toEqual([
        {
          uri,
          mimeType: "application/json",
          text: JSON.stringify((await call(name, input)).structuredContent),
        },
      ]);
    }
    await expect(
      client.readResource({ uri: `${base}/skills/other` }),
    ).rejects.toThrow();
    expect(await snapshot(root)).toEqual(before);
    await rm(join(other, ".a2c"), { recursive: true });
    expect(await call("get_project", { projectId: b.id })).toMatchObject({
      isError: true,
      content: [{ text: expect.stringContaining("project_unavailable") }],
    });
  } finally {
    await client.close();
    await rm(root, { recursive: true, force: true });
  }
}, 30_000);

test("stdio recovers from malformed input and exits on EOF with clean stdout", async () => {
  const child = spawn(process.execPath, [cli, "mcp"], {
    stdio: ["pipe", "pipe", "pipe"],
  });
  const closed = once(child, "close");
  const output: string[] = [];
  const read = async () => {
    for await (const chunk of child.stdout) {
      output.push(chunk.toString());
      if (output.join("").includes('"anything2context"')) {
        child.stdin.end();
        return;
      }
    }
  };
  const received = read();
  child.stderr.resume();
  child.stdin.write("bad JSON\n");
  child.stdin.write(
    JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: {
        protocolVersion: "2025-11-25",
        capabilities: {},
        clientInfo: { name: "test", version: "1.0.0" },
      },
    }) + "\n",
  );
  const deadline = setTimeout(() => child.kill(), 20_000);
  try {
    await received;
    expect(await closed).toEqual([0, null]);
    const messages = output
      .join("")
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line));
    expect(messages).toContainEqual(
      expect.objectContaining({
        id: 1,
        result: expect.objectContaining({
          serverInfo: { name: "anything2context", version: manifest.version },
        }),
      }),
    );
  } finally {
    clearTimeout(deadline);
    if (child.exitCode === null) child.kill();
  }
}, 25_000);

test("rejects CLI flags that imply a different MCP access scope", () => {
  const result = spawnSync(process.execPath, [cli, "mcp", "--project-only"], {
    encoding: "utf8",
    timeout: 15_000,
  });
  expect(result.status).toBe(1);
  expect(result.stdout).toBe("");
  expect(result.stderr).toContain("uses the selected home registry");
});
