import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  createDashboardAuthStore,
  verifyDashboardPassword,
} from "@anything2context/storage";
import { expect, it, vi } from "vitest";
import { runDashboardAuth } from "../src/cli/auth.js";

it("resets through local private state, prompts twice, and revokes prior sessions", async () => {
  const home = await mkdtemp(join(tmpdir(), "anything2context-cli-auth-"));
  const io = { stdout: vi.fn() };
  const recover = vi.fn(async () => "new terminal passphrase");
  try {
    const store = createDashboardAuthStore(home);
    const previous = await store.setPassword(
      await store.read(),
      "previous terminal passphrase",
    );
    expect(
      await runDashboardAuth("reset-password", home, true, io, recover),
    ).toBe(0);
    expect(recover.mock.calls).toHaveLength(2);
    const state = await store.read();
    expect(state.revision).not.toBe(previous.revision);
    expect(
      await verifyDashboardPassword(state, "previous terminal passphrase"),
    ).toBe(false);
    expect(
      await verifyDashboardPassword(state, "new terminal passphrase"),
    ).toBe(true);
    expect(JSON.stringify(io.stdout.mock.calls)).not.toContain(
      "new terminal passphrase",
    );
    await expect(
      runDashboardAuth("disable", home, true, io, recover),
    ).rejects.toThrow("Remote access requires");
  } finally {
    await rm(home, { recursive: true, force: true });
  }
}, 20_000);
