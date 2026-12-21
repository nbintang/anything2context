import { execFile, spawn } from "node:child_process";
import { once } from "node:events";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { expect, test } from "@playwright/test";

const cli = fileURLToPath(
  new URL("../../contextant/dist/cli.js", import.meta.url),
);
const run = (args: string[]) =>
  promisify(execFile)(process.execPath, [cli, ...args], { windowsHide: true });

test("downloads a CLI-readable full backup and restores it to a different repository", async ({
  page,
}, testInfo) => {
  const root = await mkdtemp(join(tmpdir(), "ctxt-browser-backup-"));
  const source = join(root, "source");
  const target = join(root, "target");
  const home = join(root, "source-home");
  const otherHome = join(root, "target-home");
  const zip = testInfo.outputPath("contextant-backup.zip");
  const content =
    "---\nid: moved\ntype: context\nscope: project\nvisibility: shared\nschema_version: 1\nupdated_at: 2026-12-01\n---\n# Portable context\n";
  let stop: (() => Promise<void>) | undefined;

  async function start(localHome: string) {
    const child = spawn(
      process.execPath,
      [cli, "ui", "--home", localHome, "--port", "0"],
      {
        stdio: ["ignore", "pipe", "pipe"],
        windowsHide: true,
      },
    );
    const lines = createInterface({ input: child.stdout });
    stop = async () => {
      lines.close();
      if (child.exitCode === null && child.signalCode === null) {
        const exit = once(child, "exit");
        child.kill();
        await exit;
      }
    };
    const [ready] = await once(lines, "line", {
      signal: AbortSignal.timeout(10_000),
    });
    const origin = /http:\/\/127\.0\.0\.1:\d+/.exec(ready)?.[0];
    expect(origin).toBeTruthy();
    return origin!;
  }

  try {
    await mkdir(join(source, ".contextant"), { recursive: true });
    await mkdir(target);
    await writeFile(join(source, ".contextant", "moved.md"), content);
    await writeFile(join(target, "README.md"), "Destination repository");
    await run(["projects", "--home", home, "--dir", source]);
    let origin = await start(home);
    await page.goto(origin + "/settings/backup");
    await expect(
      page.getByRole("tab", { name: "Backup & Restore" }),
    ).toHaveAttribute("aria-selected", "true");
    await page
      .getByRole("button", { name: "Preview backup", exact: true })
      .click();
    const download = page.waitForEvent("download");
    await page.getByRole("button", { name: "Download ZIP" }).click();
    await (await download).saveAs(zip);
    const inspected = await run(["backup", "inspect", zip]);
    expect(JSON.parse(inspected.stdout).manifest.backup_type).toBe("full");
    await stop?.();
    stop = undefined;

    origin = await start(otherHome);
    await page.goto(origin + "/settings/backup");
    await page.getByLabel("Import backup ZIP").setInputFiles(zip);
    await page.getByLabel("Restore mode").selectOption("fresh");
    await page.getByLabel("source", { exact: true }).fill(target);
    await page.getByRole("button", { name: "Review restore" }).click();
    await expect(page.getByText("Ready for confirmation")).toBeVisible();
    await expect(
      readFile(join(target, ".contextant", "moved.md"), "utf8"),
    ).rejects.toMatchObject({ code: "ENOENT" });
    await page
      .getByRole("checkbox", {
        name: "I reviewed the destinations and file changes.",
      })
      .check();
    await page.getByRole("button", { name: "Confirm restore" }).click();
    await expect(page.getByText(/Restored \d+ files/)).toBeVisible();
    expect(
      await readFile(join(target, ".contextant", "moved.md"), "utf8"),
    ).toBe(content);
    expect(await readFile(join(target, "README.md"), "utf8")).toBe(
      "Destination repository",
    );
  } finally {
    await stop?.();
    await rm(root, { recursive: true, force: true });
  }
});
