import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import { createApp } from "../src/index.js";

it("guards source requests and requires a fresh import review after external changes", async () => {
  const root = await mkdtemp(join(tmpdir(), "anything2context-agent-source-api-"));
  const home = join(root, "home");
  const source = join(root, "external");
  const file = join(source, "fixture-review", "SKILL.md");
  const manifest =
    "---\nname: fixture-review\ndescription: Review fixture\n---\n";
  const user = join(root, "user");
  vi.stubEnv("HOME", user);
  vi.stubEnv("USERPROFILE", user);
  vi.stubEnv("PATH", "");
  vi.stubEnv("CODEX_HOME", join(user, ".codex"));
  vi.stubEnv("GEMINI_CLI_HOME", user);
  vi.stubEnv("XDG_CONFIG_HOME", join(user, ".config"));
  const app = createApp(home, root);
  const base = "http://127.0.0.1:3210/api/managed-skills";
  const request = (
    path: string,
    data: unknown,
    method = "POST",
    origin = "http://127.0.0.1:3210",
  ) =>
    app.request(base + path, {
      method,
      headers: { "Content-Type": "application/json", Origin: origin },
      body: JSON.stringify(data),
    });
  try {
    await mkdir(join(source, "fixture-review"), { recursive: true });
    await writeFile(file, manifest);
    const input = {
      source: { name: "Fixture", path: source, enabled: true, agentIds: [] },
    };
    expect(
      (
        await request(
          "/agent-sources/configuration",
          input,
          "POST",
          "http://invalid.test",
        )
      ).status,
    ).toBe(403);
    expect((await request("/agent-sources/configuration", input)).status).toBe(
      200,
    );
    const scan = await request("/agent-sources/scan", {});
    expect(scan.status).toBe(200);
    const inventory = await scan.json();
    const item = inventory.packages.find(
      (entry: { name: string }) => entry.name === "fixture-review",
    );
    expect(item.importStatus).toBe("Not imported");
    const index = await (
      await request("/agent-sources/scan?view=index", {})
    ).json();
    const indexed = index.packages.find(
      (entry: { id: string }) => entry.id === item.id,
    );
    expect(indexed).not.toHaveProperty("diagnostics");
    const page = await request("/inventory-page", [
      { id: indexed.id, snapshot: indexed.snapshot },
    ]);
    expect(page.status).toBe(200);
    expect(await page.json()).toEqual([item]);
    expect(
      (
        await request("/inventory-page", [
          { id: indexed.id, snapshot: "expired" },
        ])
      ).status,
    ).toBe(412);
    expect(
      (
        await app.request(
          base + "/agent-sources/package?" + new URLSearchParams({ id: file }),
        )
      ).status,
    ).toBe(412);
    expect(
      (
        await app.request(
          base +
            "/agent-sources/package?" +
            new URLSearchParams({ id: item.id, file: "../outside.txt" }),
        )
      ).status,
    ).toBe(422);
    const preparation = { type: "agent-sources", ids: [item.id] };
    const response = await request("/import", preparation);
    expect(response.status).toBe(200);
    const { id, token, rows } = await response.json();
    const decisions = [{ id: rows[0].id, action: "import" }];
    await writeFile(file, manifest + "\nChanged after review.");
    expect(
      (await request("/import", { id, token, decisions }, "PUT")).status,
    ).toBe(412);
    expect(await (await app.request(base)).json()).toEqual([]);
    const fresh = await (await request("/import", preparation)).json();
    const applied = await request(
      "/import",
      { id: fresh.id, token: fresh.token, decisions },
      "PUT",
    );
    expect(await applied.json()).toEqual([
      { name: "fixture-review", status: "completed" },
    ]);
    const managed = await app.request(base + "?view=index");
    expect(await managed.json()).toEqual([
      expect.objectContaining({
        name: "fixture-review",
        origin: expect.objectContaining({ type: "custom-source" }),
      }),
    ]);
    expect(await readFile(file, "utf8")).toBe(
      manifest + "\nChanged after review.",
    );
    const next = await (await request("/agent-sources/scan", {})).json();
    expect(
      next.packages.find((entry: { id: string }) => entry.id === item.id)
        .importStatus,
    ).toBe("Imported");
  } finally {
    vi.unstubAllEnvs();
    await rm(root, { recursive: true, force: true });
  }
});
