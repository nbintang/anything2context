import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it, expect } from "vitest";
import { aiHistory, type AiEvent } from "../src/index.js";
it("bounds persisted project history and supports disabling and deletion", async () => {
  const home = await mkdtemp(join(tmpdir(), "ai-history-"));
  try {
    const event: AiEvent = {
      requestId: "latest",
      projectId: "test",
      provider: "local",
      model: "fixture",
      timestamp: Date.now(),
      status: "review",
      mode: "document",
    };
    const path = join(home, "ai-history-test.json");
    await writeFile(
      path,
      JSON.stringify({
        schema_version: 1,
        enabled: true,
        entries: [
          { ...event, requestId: "expired", timestamp: 0 },
          ...Array.from({ length: 500 }, (_, i) => ({
            ...event,
            requestId: String(i),
          })),
        ],
      }),
    );
    expect((await aiHistory(home, "test", { event })).entries).toHaveLength(
      500,
    );
    expect((await aiHistory(home, "test")).entries[0]?.requestId).toBe("1");
    await aiHistory(home, "test", { enabled: false });
    await aiHistory(home, "test", { remove: "latest" });
    await aiHistory(home, "test", { event });
    expect(await readFile(path, "utf8")).not.toContain("latest");
    expect((await aiHistory(home, "test", { remove: null })).entries).toEqual(
      [],
    );
  } finally {
    await rm(home, { recursive: true, force: true });
  }
});
