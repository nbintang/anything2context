import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath, pathToFileURL } from "node:url";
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
  const root = await mkdtemp(join(tmpdir(), "anything2context-discover-ui-"));
  const registry = join(root, "registry");
  const home = join(root, "home");
  const snapshot = await writeRegistryFixture(
    registry,
    Array.from({ length: 27 }, (_, i) => fixtureSkill(i)),
  );
  const cli = fileURLToPath(
    new URL("../../anything2context/dist/cli.js", import.meta.url),
  );
  const offlineFlag = join(root, "offline");
  const preloadPath = join(root, "upstream.mjs");
  const preload = [
    'import { existsSync } from "node:fs";',
    "const offline = " + JSON.stringify(offlineFlag) + ";",
    "const upstream = globalThis.fetch;",
    "globalThis.fetch = (input, options) => {",
    "  const url = new URL(String(input));",
    "  if (url.hostname.endsWith('.github.io') && existsSync(offline)) return Promise.reject(new Error('Offline'));",
    "  if (url.href === 'https://nbintang.github.io/anything2context/registry/manifest.json') return Promise.resolve(Response.json(" +
      JSON.stringify(snapshot.manifest) +
      "));",
    "  if (url.href === 'https://nbintang.github.io/anything2context/registry/" +
      snapshot.manifest.artifacts[0].path +
      "') return Promise.resolve(new Response(" +
      JSON.stringify(snapshot.catalog) +
      "));",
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
  await writeFile(preloadPath, preload);
  const child = spawn(
    process.execPath,
    [
      "--import",
      pathToFileURL(preloadPath).href,
      cli,
      "ui",
      "--home",
      home,
      "--port",
      "0",
    ],
    {
      stdio: ["ignore", "pipe", "pipe"],
      env: {
        ...process.env,
        A2C_DEV_REGISTRY_DIR: "",
        A2C_DEV_REGISTRY_URL: "",
      },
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
          sourceConfigured: true,
          indexVersion: 1,
          diagnostic: "Registry HTTP 503.",
        },
      }),
    );
    await page.goto(url + "/skills");
    await page.getByRole("tab", { name: "Discover" }).click();
    await expect(page.getByText(/Check your connection/)).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Retry Sync" }),
    ).toBeEnabled();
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
    await writeFile(offlineFlag, "");
    await page.getByRole("button", { name: "Sync", exact: true }).click();
    await expect(
      page
        .getByRole("status")
        .filter({ hasText: "Offline · Searching cached catalog" }),
    ).toBeVisible();
    await page
      .getByRole("textbox", { name: "Search registry skills" })
      .fill("frontend");
    await expect(
      page.getByRole("status").filter({ hasText: "1 skill" }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Preview", exact: true }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByText("Unreviewed", { exact: true })).toBeVisible();
    await dialog.getByRole("tab", { name: "Source", exact: true }).click();
    await expect(
      dialog.getByText(snapshot.manifest.catalogVersion, { exact: true }),
    ).toBeVisible();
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
    await expect(dialog.getByRole("heading", { name: "Frontend notes" })).toBeVisible();
    await expect(dialog.locator("iframe")).toHaveCount(0);
    await dialog.getByRole("button", { name: "Show Raw Markdown" }).click();
    await expect(dialog.getByLabel("SKILL.md contents")).toContainText(
      "<script>window.fixtureExecuted",
    );
    await expect(dialog.getByText("Package validation", { exact: true })).toHaveCount(0);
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

    await page.setViewportSize({ width: 1440, height: 900 });
    await page
      .getByRole("button", { name: "Actions for frontend-design" })
      .click();
    await page.getByRole("menuitem", { name: "Preview", exact: true }).click();
    const editor = page.getByRole("region", { name: "Skill editor" });
    const header = editor.locator("[data-skill-header]");
    await expect(header).toHaveCSS("position", "sticky");
    await expect(editor.getByRole("heading", { name: "Frontend notes" })).toBeVisible();
    await expect(
      editor.getByRole("complementary", { name: "Explorer" }),
    ).toBeVisible();
    await expect(editor.getByRole("group", { name: "Properties" })).toContainText(
      "owner/skills",
    );
    await expect(editor.getByRole("button", { name: "Save Changes" })).toHaveCount(0);
    await editor.getByRole("button", { name: "Show Raw Markdown" }).click();
    await expect(editor.getByLabel("SKILL.md contents")).toContainText("Frontend notes");
  } finally {
    if (child.exitCode === null && child.signalCode === null) {
      const exit = once(child, "exit").catch(() => undefined);
      child.kill();
      await exit;
    }
    await rm(root, { recursive: true, force: true });
  }
});
