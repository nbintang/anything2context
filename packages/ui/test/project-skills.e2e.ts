import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";

test("manages project skill folders and keeps the editor header and desktop sidebars visible", async ({
  page,
}) => {
  const root = await mkdtemp(join(tmpdir(), "anything2context-project-skills-"));
  const project = join(root, "project");
  const skill = join(project, ".agents", "skills", "api-guide");
  await mkdir(skill, { recursive: true });
  await writeFile(
    join(skill, "SKILL.md"),
    "---\nname: api-guide\ndescription: Draft API guides\n---\n\n" +
      "## Guide\n\n" +
      "Review the API guide.\n\n".repeat(80),
  );
  const cli = fileURLToPath(
    new URL("../../anything2context/dist/cli.js", import.meta.url),
  );
  const child = spawn(
    process.execPath,
    [cli, "ui", "--home", join(root, "home"), "--port", "0"],
    {
      stdio: ["ignore", "pipe", "pipe"],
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
    const registered = await page.request.post(url + "/api/project-records", {
      data: { name: "Skill Fixture", path: project, initialize: true },
    });
    expect(registered.status()).toBe(201);
    const { id } = await registered.json();
    let usedLegacyResponse = false;
    await page.route(
      /\/api\/projects\/skills\?/,
      async (route) => {
        const response = await route.fetch();
        const inventory = await response.json();
        delete inventory.unavailable;
        usedLegacyResponse = true;
        await route.fulfill({ response, json: inventory });
      },
      { times: 1 },
    );
    await page.goto(url + "/projects/" + id + "/skills");
    const openSkill = page.getByRole("button", {
      name: "Open Api Guide",
      exact: true,
    });
    const inventoryCrash = page.getByText(
      "Cannot read properties of undefined (reading 'length')",
      { exact: true },
    );
    const showError = page.getByRole("button", { name: "Show Error" });
    await expect(openSkill.or(showError)).toBeVisible();
    expect(usedLegacyResponse).toBe(true);
    if (await showError.isVisible()) await showError.click();
    await expect(inventoryCrash).not.toBeVisible();
    await page.getByRole("combobox", { name: "Activation filter" }).press("ArrowDown");
    await expect(page.getByRole("option", { name: "Inactive", exact: true })).toBeVisible();
    await expect(page.getByRole("option", { name: /valid manifest/i })).toHaveCount(0);
    await page.keyboard.press("Escape");
    await openSkill.click();
    const skillEditor = page.getByRole("region", { name: "Skill editor" });
    const skillHeader = skillEditor.locator("[data-skill-header]");
    await expect(skillHeader.getByRole("heading", { name: "api-guide" })).toBeVisible();
    await expect(
      skillHeader.getByText(".agents/skills/api-guide/SKILL.md", { exact: true }),
    ).toHaveCount(0);
    const modes = skillEditor.getByLabel("Skill editor mode");
    await expect(modes).toHaveAttribute("data-spacing", "0");
    await expect(modes).toHaveAttribute("data-variant", "outline");
    const explorer = skillEditor.getByRole("complementary", {
      name: "Explorer",
    });
    const properties = skillEditor.locator("details").filter({
      has: page.getByRole("group", { name: "Properties", exact: true }),
    });
    await expect(properties.getByText("Validation", { exact: true })).toHaveCount(0);
    const expectExplorerBackground = async () => {
      await expect(explorer).toHaveCSS(
        "background-color",
        await properties.evaluate(
          (panel) => getComputedStyle(panel).backgroundColor,
        ),
      );
    };
    await expectExplorerBackground();
    await expect(explorer).toHaveCSS(
      "border-top-left-radius",
      await properties.evaluate(
        (panel) => getComputedStyle(panel).borderTopLeftRadius,
      ),
    );
    const row = (name: string) =>
      explorer.getByRole("treeitem", { name, exact: true });
    const openMenu = page.getByRole("menu").and(page.locator("[data-open]"));
    const resourceMenu = (name: string) =>
      openMenu.and(page.getByRole("menu", { name: `Actions for ${name}`, exact: true }));
    async function closeResourceMenu(name: string) {
      await page.keyboard.press("Escape");
      await expect(resourceMenu(name)).toBeHidden();
      await expect(row(name)).toBeFocused();
    }
    await expect(
      explorer.getByText("Manage folder", { exact: true }),
    ).toHaveCount(0);
    await explorer.getByRole("button", { name: "New File", exact: true }).click();
    const newFile = page.getByRole("dialog", { name: "New File" });
    await newFile.getByLabel("Name").fill("supporting-notes.md");
    await newFile.getByRole("button", { name: "Review Changes" }).click();
    await expect(newFile.getByText("supporting-notes.md", { exact: true })).toBeVisible();
    await newFile.getByRole("button", { name: "New File", exact: true }).click();
    await expect(row("supporting-notes.md")).toBeVisible();
    expect(await readFile(join(skill, "supporting-notes.md"), "utf8")).toBe("");
    await explorer
      .getByRole("button", { name: "New Folder", exact: true })
      .click();
    const newFolder = page.getByRole("dialog", { name: "New Folder" });
    await newFolder.getByLabel("Name").fill("examples");
    await newFolder.getByRole("button", { name: "Review Changes" }).click();
    await newFolder.getByRole("button", { name: "New Folder" }).click();
    await expect(row("examples")).toBeVisible();
    await expect(row("examples")).not.toHaveAttribute("aria-expanded");
    await mkdir(join(skill, "examples", "snippets"));
    await mkdir(join(skill, "samples"));
    await writeFile(join(skill, "examples", "snippets", "notes.md"), "# Notes");
    await writeFile(join(skill, "logo.png"), Buffer.from([0, 255, 0]));
    await explorer.getByRole("button", { name: "More Explorer actions" }).click();
    const refreshExplorer = page.getByRole("menuitem", { name: "Refresh Explorer" });
    await refreshExplorer.click();
    await expect(refreshExplorer).toBeHidden();
    await expect(row("examples")).toHaveAttribute("aria-expanded", "false");
    await row("api-guide").press("ArrowRight");
    await expect(row("examples")).toBeFocused();
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("ArrowRight");
    await expect(row("snippets")).toBeFocused();
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("ArrowRight");
    await expect(row("notes.md")).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(skillEditor.getByLabel("Skill Markdown")).toHaveValue(
      "# Notes",
    );
    await expect(row("notes.md")).toHaveAttribute("aria-current", "page");
    await explorer.getByRole("button", { name: "More Explorer actions" }).click();
    await openMenu.getByRole("menuitem", { name: "Sort by", exact: true }).press("ArrowRight");
    const descending = openMenu.getByRole("menuitemradio", { name: /Name \(Z/ });
    await descending.press("Enter");
    await expect(descending).toHaveAttribute("aria-checked", "true");
    await descending.press("Escape");
    await expect(descending).toBeHidden();
    const explorerMenuButton = explorer.getByRole("button", { name: "More Explorer actions" });
    if ((await explorerMenuButton.getAttribute("aria-expanded")) === "true")
      await page.keyboard.press("Escape");
    await expect(explorerMenuButton).toHaveAttribute("aria-expanded", "false");
    await expect(row("samples")).toHaveAttribute("aria-posinset", "1");
    await expect(row("examples")).toHaveAttribute("aria-expanded", "true");
    await expect(row("notes.md")).toHaveAttribute("aria-current", "page");

    await skillEditor.getByLabel("Skill Markdown").fill("# Draft notes");
    await writeFile(
      join(skill, "examples", "snippets", "notes.md"),
      "# Disk notes",
    );
    await explorer.getByRole("button", { name: "More Explorer actions" }).click();
    await openMenu.getByRole("menuitem", { name: "Refresh Explorer" }).click();
    await expect(skillEditor.getByLabel("Disk changes")).toContainText(
      "# Disk notes",
    );
    await expect(skillEditor.getByLabel("Skill Markdown")).toHaveValue(
      "# Draft notes",
    );
    await expect(row("examples")).toHaveAttribute("aria-expanded", "true");
    await row("examples").click({ button: "right" });
    await expect(
      resourceMenu("examples").getByRole("menuitem", { name: "Move to Trash" }),
    ).toBeDisabled();
    await closeResourceMenu("examples");
    await row("logo.png").click({ button: "right" });
    const logoMenu = resourceMenu("logo.png");
    await expect(logoMenu).toBeVisible();
    await expect(logoMenu.getByRole("menuitem", { name: "Open", exact: true })).toBeEnabled();
    await closeResourceMenu("logo.png");
    await row("logo.png").click();
    await page.getByRole("alertdialog", { name: "Unsaved Changes" }).getByRole("button", { name: "Cancel" }).click();
    await expect(row("notes.md")).toHaveAttribute("aria-current", "page");
    await expect(skillEditor.getByLabel("Skill Markdown")).toHaveValue(
      "# Draft notes",
    );
    await skillEditor
      .getByRole("button", { name: "Reload from disk", exact: true })
      .click();
    await expect(skillEditor.getByLabel("Skill Markdown")).toHaveValue(
      "# Disk notes",
    );
    await row("SKILL.md").press("Shift+F10");
    const entryMenu = resourceMenu("SKILL.md");
    await expect(entryMenu.getByRole("menuitem")).toHaveText(["Open", "Copy Path"]);
    await expect(entryMenu.getByText("Required entry point", { exact: true })).toBeVisible();
    await closeResourceMenu("SKILL.md");
    await row("examples").press("F2");
    await expect(
      explorer.getByRole("textbox", { name: "Rename examples" }),
    ).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(row("examples")).toBeFocused();
    await row("examples").click({ button: "right" });
    await resourceMenu("examples").getByRole("menuitem", { name: "Rename", exact: true }).click();
    const inlineRename = explorer.getByRole("textbox", {
      name: "Rename examples",
    });
    await inlineRename.fill("bad/path");
    await inlineRename.press("Enter");
    await expect(
      explorer.getByText("Enter a file or folder name."),
    ).toBeVisible();
    await inlineRename.fill("references");
    await inlineRename.press("Enter");
    const renameSkillFolder = page.getByRole("dialog", {
      name: "Rename Folder",
    });
    await expect(
      renameSkillFolder.getByLabel("Package-relative path"),
    ).toHaveValue("references");
    await renameSkillFolder
      .getByRole("button", { name: "Review Changes" })
      .click();
    await expect(
      renameSkillFolder.getByText("examples/snippets/notes.md", {
        exact: true,
      }),
    ).toBeVisible();
    await renameSkillFolder
      .getByRole("button", { name: "Rename Folder" })
      .click();
    await expect(row("references")).toHaveAttribute("aria-expanded", "true");
    await expect(row("notes.md")).toBeVisible();
    await row("logo.png").click();
    await expect(skillEditor.getByText("Inline preview is unavailable for this file type.")).toBeVisible();
    await expect(row("logo.png")).toHaveAttribute("aria-current", "page");
    await rm(join(skill, "logo.png"));
    await explorer.getByRole("button", { name: "More Explorer actions" }).click();
    await openMenu.getByRole("menuitem", { name: "Refresh Explorer" }).click();
    await expect(row("logo.png")).toHaveCount(0);
    await expect(skillEditor.getByText("Package file not found.")).toBeVisible();
    await row("notes.md").click();
    await expect(skillEditor.getByLabel("Skill Markdown")).toHaveValue(
      "# Disk notes",
    );
    await row("references").focus();
    await row("references")
      .getByRole("button", { name: "Actions for references" })
      .click();
    await resourceMenu("references").getByRole("menuitem", { name: "Move to Trash" }).click();
    const removeFolder = page.getByRole("dialog", { name: "Move to Trash" });
    await removeFolder.getByRole("button", { name: "Review Changes" }).click();
    await removeFolder.getByRole("button", { name: "Move to Trash" }).click();
    await expect(row("SKILL.md")).toHaveAttribute("aria-current", "page");
    await expect(row("references")).toHaveCount(0);
    await skillEditor.getByRole("button", { name: "Hide Explorer" }).click();
    await expect(explorer).toHaveCount(0);
    await skillEditor.getByRole("button", { name: "Show Explorer" }).click();
    await expect(row("SKILL.md")).toBeVisible();
    await page.setViewportSize({ width: 1440, height: 900 });
    const resize = skillEditor.getByRole("separator", {
      name: "Resize skill explorer",
    });
    await expect(resize).toBeVisible();
    const initialWidth = (await explorer.boundingBox())!.width;
    expect(initialWidth).toBeGreaterThanOrEqual(199);
    await resize.focus();
    await page.keyboard.press("ArrowRight");
    await expect
      .poll(async () => (await explorer.boundingBox())!.width)
      .toBeGreaterThan(initialWidth);
    await explorer
      .getByRole("button", { name: "More Explorer actions" })
      .click();
    await openMenu.getByRole("menuitem", { name: "Collapse All" }).click();
    await expect(row("SKILL.md")).toHaveCount(0);
    await explorer
      .getByRole("button", { name: "More Explorer actions" })
      .click();
    await openMenu.getByRole("menuitem", { name: "Expand All" }).click();
    await expect(row("SKILL.md")).toBeVisible();
    await page.getByRole("button", { name: "Use dark theme" }).click();
    await expect(
      page.getByRole("button", { name: "Use light theme" }),
    ).toBeVisible();
    await expectExplorerBackground();
    await expect(row("SKILL.md")).toBeVisible();
    for (const width of [1280, 390]) {
      await page.setViewportSize({ width, height: 720 });
      await skillEditor
        .getByLabel("Skill editor mode")
        .getByText("Visual", { exact: true })
        .click();
      const scrollArea = page.locator('[data-slot="workspace-content"]');
      const scrolled = await scrollArea.evaluate((element) => {
        element.scrollTop = 560;
        return element.scrollTop;
      });
      expect(scrolled).toBeGreaterThan(100);
      const header = skillEditor.locator("header").filter({
        has: page.getByLabel("Skill editor mode"),
      });
      const save = header.getByRole("button", { name: "Save Changes" });
      await expect(save).toBeInViewport();
      await expect(modes).toBeInViewport();
      const toolbar = skillEditor.locator(".full-editor-toolbar");
      await expect(toolbar).toHaveAttribute("data-docked", "header");
      await expect(toolbar).toHaveCSS("border-top-left-radius", "0px");
      await expect(toolbar).toHaveCSS("border-top-right-radius", "0px");
      await expect(toolbar).toHaveCSS("border-bottom-left-radius", "8px");
      await expect(toolbar).toHaveCSS("border-bottom-right-radius", "8px");
      const [headerBox, toolbarBox] = await Promise.all([
        header.boundingBox(),
        toolbar.boundingBox(),
      ]);
      if (width === 1280) {
        await expect(
          explorer.getByRole("heading", { name: "Explorer" }),
        ).toBeInViewport();
        const summary = properties.locator("summary");
        await expect(summary).toBeInViewport();
        for (const panel of [explorer, properties]) {
          const box = (await panel.boundingBox())!;
          expect(
            Math.abs(box.y - headerBox!.y - headerBox!.height),
          ).toBeLessThan(2);
          expect(box.y + box.height).toBeLessThanOrEqual(720);
        }
      }
      expect(
        Math.abs(toolbarBox!.y - headerBox!.y - headerBox!.height),
      ).toBeLessThan(2);
      expect(
        await header.evaluate((element) => {
          const viewport = element.closest('[data-slot="workspace-content"]')!;
          return Math.abs(
            element.getBoundingClientRect().top -
              viewport.getBoundingClientRect().top,
          );
        }),
      ).toBeLessThan(2);
      expect(
        await header
          .getByRole("button", { name: "Back to Skills" })
          .evaluate((button) => {
            const rect = button.getBoundingClientRect();
            return button.contains(
              document.elementFromPoint(
                rect.x + rect.width / 2,
                rect.y + rect.height / 2,
              ),
            );
          }),
      ).toBe(true);
      await scrollArea.evaluate((element) => {
        element.scrollTop = 0;
      });
    }
    await Promise.all(
      Array.from({ length: 24 }, (_, index) =>
        writeFile(join(skill, `resource-${index}.txt`), ""),
      ),
    );
    await explorer.getByRole("button", { name: "More Explorer actions" }).click();
    await openMenu.getByRole("menuitem", { name: "Refresh Explorer" }).click();
    await expect(row("resource-23.txt")).toHaveCount(1);
    const treeScroller = explorer.getByRole("tree").locator("..");
    expect(
      await treeScroller.evaluate((element) => {
        const workspace = element.closest('[data-slot="workspace-content"]')!;
        const before = workspace.scrollTop;
        element.scrollTop = 150;
        return element.scrollTop > 0 && workspace.scrollTop === before;
      }),
    ).toBe(true);
    await expect(
      explorer.getByRole("heading", { name: "Explorer" }),
    ).toBeInViewport();
  } finally {
    if (child.exitCode === null) {
      const exited = once(child, "exit");
      child.kill();
      await exited;
    }
    await rm(root, { recursive: true, force: true });
  }
});

test("previews supporting files with local syntax highlighting in the packaged dashboard", async ({ page }) => {
  const root = await mkdtemp(join(tmpdir(), "anything2context-skill-preview-"));
  const project = join(root, "project");
  const skill = join(project, ".agents", "skills", "api-guide");
  await mkdir(skill, { recursive: true });
  await writeFile(join(skill, "SKILL.md"), "---\nname: api-guide\ndescription: Draft API guides\n---\n\n# Guide\n");
  const claudeSkill = join(project, ".claude", "skills", "claude-guide");
  await mkdir(claudeSkill, { recursive: true });
  await writeFile(join(claudeSkill, "SKILL.md"), "---\nname: claude-guide\ndescription: Draft Claude guides\n---\n");
    const python = "# café\nprint('" + "x".repeat(190) + "')\n";
    const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+XHioAAAAASUVORK5CYII=", "base64");
    await Promise.all([
      writeFile(join(skill, "process.py"), python),
      writeFile(join(skill, "settings.yaml"), "enabled: true\n"),
      writeFile(join(skill, "schema.json"), '{"type":"object"}\n'),
      writeFile(join(skill, "image.png"), png),
      writeFile(join(skill, "artifact.bin"), Buffer.from([0, 255, 1])),
    ]);
  const cli = fileURLToPath(new URL("../../anything2context/dist/cli.js", import.meta.url));
  const child = spawn(process.execPath, [cli, "ui", "--home", join(root, "home"), "--port", "0"], {
    stdio: ["ignore", "pipe", "pipe"],
  });
  try {
    const lines = createInterface({ input: child.stdout });
    const [line] = await once(lines, "line", { signal: AbortSignal.timeout(10_000) });
    lines.close();
    const url = /http:\/\/127\.0\.0\.1:\d+/.exec(line)?.[0];
    expect(url).toBeTruthy();
    const registered = await page.request.post(url + "/api/project-records", {
      data: { name: "Skill Fixture", path: project, initialize: true },
    });
    expect(registered.status()).toBe(201);
    const { id } = await registered.json();
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
    await page.route("**/*", (route) => new URL(route.request().url()).origin === url ? route.continue() : route.abort());
    await page.goto(url + "/projects/" + id + "/skills");
    const source = page.getByRole("combobox", { name: "Source", exact: true });
    const badge = '[data-slot="badge"]';
    await expect(page.getByText("Active source", { exact: true }).locator("..").locator(badge)).toHaveText("Agents");
    await source.click();
    const claude = page.getByRole("option", { name: "Claude", exact: true });
    await expect(claude.locator(badge)).toHaveText("Claude");
    await claude.click();
    await expect(source.locator(badge)).toHaveText("Claude");
    await expect(page.getByRole("button", { name: "Open Claude Guide", exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Open Api Guide", exact: true })).toHaveCount(0);
    await source.click();
    await page.getByRole("option", { name: "Agents", exact: true }).click();
    await expect(source.locator(badge)).toHaveText("Agents");
    await page.getByRole("button", { name: "Open Api Guide", exact: true }).click();
    await page.getByRole("button", { name: "Use dark theme" }).click();
    const skillEditor = page.getByRole("region", { name: "Skill editor" });
    const explorer = skillEditor.getByRole("complementary", { name: "Explorer" });
    const row = (name: string) => explorer.getByRole("treeitem", { name, exact: true });
    await row("process.py").focus();
    await page.keyboard.press("Enter");
    const code = skillEditor.getByLabel("process.py contents");
    await expect(code).toHaveAttribute("data-numbered", "true");
    const tokens = code.locator('span[style*="--shiki-light"]');
    await expect(tokens.first()).toBeVisible();
    const themedIndex = await tokens.evaluateAll((nodes) => nodes.findIndex((node) => {
      const style = (node as HTMLElement).style;
      return style.getPropertyValue("--shiki-light") !== style.getPropertyValue("--shiki-dark");
    }));
    expect(themedIndex).toBeGreaterThanOrEqual(0);
    const token = tokens.nth(themedIndex);
    const darkColor = await token.evaluate((element) => getComputedStyle(element).color);
    await page.getByRole("button", { name: "Use light theme" }).click();
    await expect.poll(() => token.evaluate((element) => getComputedStyle(element).color)).not.toBe(darkColor);
    await skillEditor.getByRole("button", { name: "Wrap lines" }).click();
    await expect(code).toHaveAttribute("data-wrap", "true");
    await skillEditor.getByRole("button", { name: "Copy", exact: true }).click();
    await expect.poll(() => page.evaluate(async () => (await navigator.clipboard.readText()).replaceAll("\r\n", "\n"))).toBe(python);
    const download = page.waitForEvent("download");
    await skillEditor.getByRole("button", { name: "Download original file" }).click();
    expect(await readFile((await (await download).path())!, "utf8")).toBe(python);
    const delayed = /\/api\/projects\/skill\/resource\?.*file=settings\.yaml/;
    let release: (() => void) | undefined;
    const pending = new Promise<void>((resolve) => { release = resolve; });
    await page.route(delayed, async (route) => {
      await pending;
      await route.fallback().catch(() => {});
    });
    try {
      await row("settings.yaml").click();
      await expect(skillEditor.getByRole("status", { name: "Loading file preview" })).toBeVisible();
      await row("schema.json").click();
      await expect(skillEditor.getByLabel("schema.json contents").locator('span[style*="--shiki-light"]').first()).toBeVisible();
    } finally {
      release?.();
    }
    await page.unroute(delayed);
    await row("settings.yaml").click();
    await expect(skillEditor.getByLabel("settings.yaml contents").locator('span[style*="--shiki-light"]').first()).toBeVisible();
    await row("image.png").click();
    await expect.poll(() => skillEditor.getByRole("img", { name: "image.png" }).evaluate((element: HTMLImageElement) => element.naturalWidth)).toBe(1);
    await row("artifact.bin").click();
    await expect(skillEditor.getByText("Inline preview is unavailable for this file type.")).toBeVisible();
    await expect(skillEditor.getByLabel("Skill editor mode")).toHaveCount(0);
  } finally {
    if (child.exitCode === null) {
      const exited = once(child, "exit");
      child.kill();
      await exited;
    }
    await rm(root, { recursive: true, force: true });
  }
});
