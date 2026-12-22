import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";
import {
  fixtureArchive,
  fixtureCommit,
  fixtureSkill,
  writeRegistryFixture,
} from "../../storage/test/registry-fixture";

test("browses the registry and imports reviewed files through Skills Library", async ({
  page,
}) => {
  const root = await mkdtemp(join(tmpdir(), "contextant-discover-ui-"));
  const registry = join(root, "registry");
  const home = join(root, "home");
  await writeRegistryFixture(
    registry,
    Array.from({ length: 27 }, (_, i) => fixtureSkill(i)),
  );
  const cli = fileURLToPath(
    new URL("../../contextant/dist/cli.js", import.meta.url),
  );
  const preload = [
    "const upstream = globalThis.fetch;",
    "globalThis.fetch = (input, options) => {",
    "  const url = new URL(String(input));",
    '  if (url.origin !== "https://api.github.com") return upstream(input, options);',
    "  if (url.pathname === '/repos/owner/skills/commits/" +
      fixtureCommit +
      "') return Promise.resolve(Response.json({sha: '" +
      fixtureCommit +
      "'}));",
    "  if (url.pathname === '/repos/owner/skills/zipball/" +
      fixtureCommit +
      "') return Promise.resolve(new Response(Buffer.from('" +
      Buffer.from(fixtureArchive).toString("base64") +
      "', 'base64')));",
    '  throw new Error("Unexpected upstream request");',
    "};",
  ].join("\n");
  const child = spawn(
    process.execPath,
    [
      "--import",
      "data:text/javascript," + encodeURIComponent(preload),
      cli,
      "ui",
      "--home",
      home,
      "--port",
      "0",
    ],
    {
      stdio: ["ignore", "pipe", "pipe"],
      env: { ...process.env, CONTEXTANT_DEV_REGISTRY_DIR: registry },
    },
  );
  try {
    const lines = createInterface({ input: child.stdout });
    const [line] = await once(lines, "line", {
      signal: AbortSignal.timeout(10_000),
    });
    lines.close();
    const url = /http:\/\/127\.0\.0\.1:\d+/.exec(line)?.[0];
    expect(url).toBeTruthy();
    const statusRequest = (url: URL) =>
      url.pathname === "/api/managed-skills/discover/status";
    await page.route(statusRequest, (route) =>
      route.fulfill({
        json: {
          state: "Registry unavailable",
          sourceConfigured: false,
          indexVersion: 1,
          diagnostic: "The public registry endpoint is awaiting publication.",
        },
      }),
    );
    await page.goto(url + "/skills");
    await page.getByRole("tab", { name: "Discover" }).click();
    await page.getByText("Use a local catalog", { exact: true }).click();
    await expect(
      page.getByText(/\$env:CONTEXTANT_DEV_REGISTRY_DIR/),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Sync", exact: true }),
    ).toBeDisabled();
    await page.unroute(statusRequest);
    await page.goto(url + "/skills");
    await page.getByRole("tab", { name: "Discover" }).click();
    await expect(
      page.getByRole("status").filter({ hasText: "Local index ready" }),
    ).toBeVisible();
    await expect(
      page.getByRole("status").filter({ hasText: "27 skills" }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Next", exact: true }).click();
    await expect(page.getByText("Page 2 of 2")).toBeVisible();
    await page.getByRole("button", { name: "Grid", exact: true }).click();
    await expect(
      page.getByRole("button", { name: "Grid", exact: true }),
    ).toHaveAttribute("aria-pressed", "true");
    await page
      .getByRole("textbox", { name: "Search registry skills" })
      .fill("frontnd");
    await expect(
      page.getByRole("status").filter({ hasText: "1 skill" }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Preview", exact: true }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("tab", { name: "Source", exact: true }).click();
    await expect(
      dialog.getByRole("link", { name: "Package at indexed revision" }),
    ).toHaveAttribute(
      "href",
      "https://github.com/owner/skills/tree/" +
        fixtureCommit +
        "/skills/frontend-design",
    );
    await dialog.getByRole("tab", { name: "Files", exact: true }).click();
    await dialog.getByRole("button", { name: "Load Package Files" }).click();
    await expect(dialog.getByLabel("SKILL.md contents")).toContainText(
      "<script>window.fixtureExecuted",
    );
    expect(await page.evaluate(() => "fixtureExecuted" in window)).toBe(false);
    await dialog
      .getByRole("button", { name: "references", exact: true })
      .click();
    await dialog
      .getByRole("button", { name: "notes.txt", exact: true })
      .click();
    await expect(
      dialog.getByLabel("references/notes.txt contents"),
    ).toContainText("Review component accessibility.");
    await dialog.getByRole("button", { name: "Review Import" }).click();
    await page.getByRole("button", { name: "Download and Review" }).click();
    await page
      .getByRole("combobox", { name: "Import decision for frontend-design" })
      .click();
    await page.getByRole("option", { name: "Import", exact: true }).click();
    await page
      .getByRole("button", { name: "Import Selected Packages" })
      .click();
    await expect(page.getByRole("dialog")).toContainText("completed");
    await page.getByRole("button", { name: "Done", exact: true }).click();
    await expect(
      page.getByRole("button", { name: "View in My Skills" }),
    ).toBeVisible();
    await page.getByRole("tab", { name: "My Skills" }).click();
    await expect(
      page.getByText("frontend-design", { exact: true }),
    ).toBeVisible();
    expect(
      await readFile(
        join(home, "skills", "frontend-design", "references", "notes.txt"),
        "utf8",
      ),
    ).toBe("Review component accessibility.");
  } finally {
    if (child.exitCode === null && child.signalCode === null) {
      const exit = once(child, "exit").catch(() => undefined);
      child.kill();
      await exit;
    }
    await rm(root, { recursive: true, force: true });
  }
});
