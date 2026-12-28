import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";

test("discovers, previews, and imports selected agent packages with a reviewed write", async ({
  page,
}) => {
  test.setTimeout(60_000);
  const root = await mkdtemp(
    join(tmpdir(), "anything2context-agent-sources-ui-"),
  );
  const userHome = join(root, "user");
  const home = join(root, "anything2context");
  const source = join(userHome, ".codex", "skills");
  const review = join(source, "review");
  const audit = join(userHome, ".agents", "skills", "audit");
  const custom = join(root, "custom");
  await mkdir(join(review, "references"), { recursive: true });
  await mkdir(custom);
  await mkdir(audit, { recursive: true });
  await writeFile(
    join(audit, "SKILL.md"),
    "---\nname: audit\ndescription: Audit workspace changes\n---\n\n# Audit notes\n",
  );
  const manifest =
    "---\nname: review\ndescription: Review code changes\n---\n\n# Review notes\n";
  await writeFile(join(review, "SKILL.md"), manifest);
  await writeFile(
    join(review, "references", "notes.txt"),
    "Review the complete diff.",
  );
  const cli = fileURLToPath(
    new URL("../../anything2context/dist/cli.js", import.meta.url),
  );
  const child = spawn(
    process.execPath,
    [cli, "ui", "--home", home, "--port", "0"],
    {
      stdio: ["ignore", "pipe", "pipe"],
      env: {
        ...process.env,
        HOME: userHome,
        USERPROFILE: userHome,
        PATH: "",
        CODEX_HOME: join(userHome, ".codex"),
        GEMINI_CLI_HOME: userHome,
        XDG_CONFIG_HOME: join(userHome, ".config"),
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
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.emulateMedia({ colorScheme: "dark" });
    await page.goto(url + "/skills");
    await page.getByRole("tab", { name: "Agent Sources" }).click();
    await expect(
      page
        .getByRole("group", { name: "Source controls", exact: true })
        .getByRole("button", { name: "Rescan", exact: true }),
    ).toBeVisible();
    const sourceToolbar = page.getByRole("group", {
      name: "Agent Sources toolbar",
    });
    await expect(
      sourceToolbar.getByRole("combobox", { name: "Agents" }),
    ).toBeVisible();
    await expect(
      sourceToolbar.getByRole("combobox", { name: "Import statuses" }),
    ).toBeVisible();
    await expect(
      sourceToolbar.getByRole("textbox", { name: "Search detected skills" }),
    ).toBeVisible();
    await expect(
      sourceToolbar.getByRole("combobox", { name: "Sort detected skills" }),
    ).toBeVisible();
    await expect(
      sourceToolbar.getByRole("button", { name: "Grid view", exact: true }),
    ).toBeVisible();
    await expect(page.getByText("Review code changes")).toBeVisible();
    await page.getByRole("button", { name: "View evidence" }).click();
    await expect(
      page.getByText("Not detected", { exact: true }).first(),
    ).toBeVisible();
    await page.getByRole("button", { name: "View evidence" }).click();
    const sourceNav = page.getByRole("navigation", { name: "Skill sources" });
    const list = page.getByRole("list", { name: "Detected skills inventory" });
    const details = page.getByRole("complementary", { name: "Skill details" });
    await expect(details.getByText("Select a skill")).toBeVisible();
    await list.getByRole("button", { name: "audit", exact: true }).click();
    await expect(details.getByRole("heading", { name: "audit" })).toBeVisible();
    await list.getByRole("button", { name: "review", exact: true }).click();
    await expect(
      details.getByRole("heading", { name: "review" }),
    ).toBeVisible();
    await expect(details.getByText(review, { exact: true })).toBeVisible();
    await list
      .getByRole("checkbox", { name: "Select audit from Shared Agent Skills" })
      .check();
    await list
      .getByRole("checkbox", { name: "Select review from Codex CLI skills" })
      .check();
    await expect(
      page.getByRole("button", { name: "Import Selected (2)" }),
    ).toBeEnabled();
    await page.getByRole("button", { name: "Clear selection" }).click();
    await sourceNav.getByRole("button", { name: /^Codex CLI/ }).click();
    await expect(
      list.getByRole("button", { name: "audit", exact: true }),
    ).toHaveCount(0);
    await sourceToolbar.getByRole("combobox", { name: "Agents" }).click();
    await page.getByRole("option", { name: "Codex CLI", exact: true }).click();
    await sourceToolbar
      .getByRole("combobox", { name: "Import statuses" })
      .click();
    await page
      .getByRole("option", { name: "Not imported", exact: true })
      .click();
    await page.getByRole("button", { name: "Grid view", exact: true }).click();
    await page
      .getByRole("textbox", { name: "Search detected skills" })
      .fill("missing");
    await expect(page.getByText("No matching skills")).toBeVisible();
    await page.getByRole("button", { name: "Clear search" }).click();
    await expect(
      list.getByRole("button", { name: "review", exact: true }),
    ).toBeVisible();
    await sourceToolbar
      .getByRole("combobox", { name: "Import statuses" })
      .click();
    await page
      .getByRole("option", { name: "All import statuses", exact: true })
      .click();
    await expect(
      page.getByRole("combobox", { name: "Validation statuses" }),
    ).toHaveCount(0);
    await details
      .getByRole("button", { name: "Review Import", exact: true })
      .click();
    await page
      .getByRole("dialog")
      .getByRole("button", { name: "Cancel", exact: true })
      .click();
    await page.setViewportSize({ width: 900, height: 850 });
    await expect(
      sourceNav.getByRole("button", { name: /^Codex CLI/ }),
    ).toBeVisible();
    await expect(details).toHaveCount(0);
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(
      sourceNav.getByRole("combobox", { name: "Sources" }),
    ).toBeVisible();
    await sourceNav.getByRole("combobox", { name: "Sources" }).click();
    const agentsOption = page.getByRole("option", { name: /^Agents/ });
    await expect(agentsOption.locator('[data-slot="badge"]')).toHaveText(/^Agents/);
    await agentsOption.click();
    await expect(
      list.getByRole("button", { name: "audit", exact: true }),
    ).toBeVisible();
    await sourceNav.getByRole("combobox", { name: "Sources" }).click();
    await page.getByRole("option", { name: /^Codex CLI/ }).click();
    await list.getByRole("button", { name: "review", exact: true }).click();
    const drawer = page.getByRole("dialog", { name: "review", exact: true });
    await expect(drawer.getByText(review, { exact: true })).toBeVisible();
    expect(
      await page
        .locator('[data-slot="workspace-content"]')
        .evaluate((element) => element.scrollWidth),
    ).toBeLessThanOrEqual(390);
    await drawer.getByRole("button", { name: "Preview", exact: true }).click();
    const preview = page
      .getByRole("dialog")
      .filter({ has: page.getByRole("tab", { name: "Files", exact: true }) });
    await expect(preview.getByRole("tab", { name: "Validation" })).toHaveCount(
      0,
    );
    await expect(
      preview.getByRole("heading", { name: "Review notes" }),
    ).toBeVisible();
    await expect(preview.locator('[contenteditable="true"]')).toHaveCount(0);
    await preview.getByText("references", { exact: true }).click();
    await preview.getByRole("button", { name: "notes.txt" }).click();
    await expect(preview.getByText("Review the complete diff.")).toBeVisible();
    await preview
      .getByRole("button", { name: "Close", exact: true })
      .last()
      .click();
    await expect(drawer).toBeVisible();
    await drawer.getByRole("button", { name: "Close", exact: true }).click();
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.getByRole("checkbox", { name: "Select all visible" }).check();
    await page
      .getByRole("button", { name: "Import Selected (1)", exact: true })
      .click();
    await page
      .getByRole("button", { name: "Review Selected Packages" })
      .click();
    await page
      .getByRole("combobox", { name: "Import decision for review" })
      .click();
    await page.getByRole("option", { name: "Import", exact: true }).click();
    await writeFile(
      join(review, "SKILL.md"),
      manifest + "\nChanged during review.\n",
    );
    await page
      .getByRole("button", { name: "Import Selected Packages" })
      .click();
    await expect(
      page.getByText("Package changed. Review the latest version.", {
        exact: true,
      }),
    ).toBeVisible();
    await writeFile(join(review, "SKILL.md"), manifest);
    await page
      .getByRole("button", { name: "Review Selected Packages" })
      .click();
    await page
      .getByRole("combobox", { name: "Import decision for review" })
      .click();
    await page.getByRole("option", { name: "Import", exact: true }).click();
    await page
      .getByRole("button", { name: "Import Selected Packages" })
      .click();
    await expect(page.getByText("completed", { exact: false })).toBeVisible();
    await page.getByRole("button", { name: "Done", exact: true }).click();
    await expect(
      page.getByRole("button", { name: "View in My Skills" }),
    ).toBeVisible();
    expect(await readFile(join(review, "SKILL.md"), "utf8")).toBe(manifest);
    expect(
      await readFile(
        join(home, "skills", "review", "references", "notes.txt"),
        "utf8",
      ),
    ).toBe("Review the complete diff.");
    const added = join(source, "rescan-check");
    await mkdir(added);
    await writeFile(
      join(added, "SKILL.md"),
      "---\nname: rescan-check\ndescription: Appears after rescan\n---\n\n# Scan notes\n",
    );
    await page.getByRole("button", { name: "Rescan", exact: true }).click();
    await expect(
      list.getByRole("button", { name: "rescan-check", exact: true }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Manage Sources" }).click();
    await page.getByRole("button", { name: "Add Local Source" }).click();
    await page.getByLabel("Source name").fill("Fixture source");
    await page.getByLabel("Directory", { exact: true }).fill(custom);
    await page.getByRole("button", { name: "Browse Folders" }).click();
    await page.getByRole("button", { name: "Parent Folder" }).click();
    await expect(page.getByLabel("Directory", { exact: true })).toHaveValue(
      root,
    );
    await page.getByRole("button", { name: "custom", exact: true }).click();
    await expect(page.getByLabel("Directory", { exact: true })).toHaveValue(
      custom,
    );
    await page.getByRole("button", { name: "Add Source", exact: true }).click();
    await expect(
      page.getByRole("dialog").getByText("Fixture source", { exact: true }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Remove Reference" }).click();
    await expect(
      page.getByRole("dialog").getByText("Fixture source", { exact: true }),
    ).toHaveCount(0);
    await page
      .getByRole("dialog")
      .getByRole("button", { name: "Close", exact: true })
      .last()
      .click();
    await page.getByRole("tab", { name: "My Skills" }).click();
    const skillsToolbar = page.getByRole("group", {
      name: "My Skills toolbar",
    });
    await expect(
      skillsToolbar.getByRole("group", { name: "Skill display options" }),
    ).toHaveAttribute("data-slot", "button-group");
    await expect(
      skillsToolbar.locator('[data-slot="button-group"]').getByRole("textbox"),
    ).toHaveCount(0);
    await expect(
      skillsToolbar.getByRole("textbox", { name: "Search skills" }),
    ).toBeVisible();
    await expect(
      skillsToolbar.getByRole("combobox", { name: "Status filter" }),
    ).toHaveCount(0);
    await expect(
      skillsToolbar.getByRole("button", { name: "Grid view" }),
    ).toBeVisible();
    await expect(
      page
        .getByRole("group", { name: "Create or import skills" })
        .getByRole("button", { name: "Import", exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "review", exact: true }),
    ).toBeVisible();

    const managed = await page.request.get(url + "/api/managed-skills");
    const [managedSkill] = await managed.json();
    const scanned = await page.request.post(
      url + "/api/managed-skills/agent-sources/scan",
      { data: {} },
    );
    const inventory = await scanned.json();
    function makeLongList(seed: object, snapshot: string) {
      return Array.from({ length: 160 }, (_, index) => {
        const name = "skill-" + String(index).padStart(3, "0");
        return { ...seed, id: name, name, snapshot };
      });
    }
    const index = {
      managed: makeLongList(managedSkill, "managed"),
      sources: makeLongList(inventory.packages[0], "sources"),
    };
    await page.route(/\/api\/managed-skills\?view=index$/, (route) =>
      route.fulfill({ json: index.managed }),
    );
    await page.route(/\/api\/managed-skills\/agent-sources\/scan\?/, (route) =>
      route.fulfill({
        json: { ...inventory, packages: index.sources },
      }),
    );
    const pause = new Set(["managed", "sources"]);
    let releasePage: (() => void) | undefined;
    await page.route(
      /\/api\/managed-skills\/inventory-page\?/,
      async (route) => {
        const entries = route.request().postDataJSON() as {
          snapshot: keyof typeof index;
          id: string;
        }[];
        const next = entries[0];
        if (next?.id === "skill-024" && pause.delete(next.snapshot)) {
          await new Promise<void>((resolve) => {
            releasePage = resolve;
          });
        }
        await route.fulfill({
          json: entries.map(({ snapshot, id }) =>
            index[snapshot].find((row) => row.id === id),
          ),
        });
      },
    );
    async function checkScrolling(label: string) {
      const list = page.getByRole("list", { name: label });
      await expect(list.getByText("skill-000", { exact: true })).toBeVisible();
      await expect(list.getByText("skill-159", { exact: true })).toHaveCount(0);
      const last = list.getByText("skill-159", { exact: true });
      const viewport = page.locator('[data-slot="workspace-content"]');
      expect(
        await list.evaluate(
          (element) =>
            element.closest('[data-slot="scroll-area-viewport"]') !== null,
        ),
      ).toBe(false);
      for (let step = 0; step < 12 && !(await last.isVisible()); step++) {
        const previousHeight = await viewport.evaluate((element) => {
          const height = element.scrollHeight;
          element.scrollTop = height;
          return height;
        });
        if (step === 0) {
          await expect(
            page
              .getByRole("status")
              .filter({ hasText: "Loading more skills…" }),
          ).toBeInViewport();
          await expect.poll(() => Boolean(releasePage)).toBe(true);
          releasePage?.();
          releasePage = undefined;
        }
        await expect
          .poll(
            async () =>
              (await last.isVisible()) ||
              (await viewport.evaluate((element) => element.scrollHeight)) >
                previousHeight,
          )
          .toBe(true);
      }
      await last.scrollIntoViewIfNeeded();
      await expect(last).toBeInViewport();
      await expect(list.getByText("skill-000", { exact: true })).toHaveCount(0);
    }
    await page.reload();
    await checkScrolling("My Skills inventory");
    await page.getByRole("tab", { name: "Agent Sources" }).click();
    await page.getByRole("button", { name: "Grid view", exact: true }).click();
    await checkScrolling("Detected skills inventory");
  } finally {
    if (child.exitCode === null && child.signalCode === null) {
      const exited = once(child, "exit");
      child.kill();
      await exited;
    }
    await rm(root, { recursive: true, force: true });
  }
});
