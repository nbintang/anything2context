import { createServer } from "node:http";
import { execFileSync, spawn } from "node:child_process";
import { createServer as createSecureServer } from "node:https";
import { existsSync } from "node:fs";
import { once } from "node:events";
import {
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rename,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { expect, test, type Locator } from "@playwright/test";
import { archiveBytes, archiveText } from "../../storage/test/archive-fixture.js";

test("workspace shell manages two isolated projects and preserves the active project across restart", async ({
  page,
}, info) => {
  test.setTimeout(120_000);
  const root = await mkdtemp(join(tmpdir(), "anything2context-workspace-"));
  const home = join(root, ".a2c");
  const first = join(root, "service-api");
  const second = join(root, "web-client");
  const relocated = join(root, "web-client-moved");
  await Promise.all([mkdir(first), mkdir(second)]);
  await writeFile(join(first, "README.md"), "# Existing API source");
  const cli = fileURLToPath(
    new URL("../../anything2context/dist/cli.js", import.meta.url),
  );
  const serverErrors: string[] = [];
  const browserErrors: string[] = [];
  page.on("pageerror", (e) => browserErrors.push(e.message));
  page.on("response", (response) => {
    if (response.status() >= 500)
      browserErrors.push(response.status() + " " + response.url() + " while on " + page.url());
  });
  async function start() {
    const child = spawn(
      process.execPath,
      [cli, "ui", "--home", home, "--port", "0"],
      {
        stdio: ["ignore", "pipe", "pipe"],
        env: { ...process.env, NODE_EXTRA_CA_CERTS: cert },
      },
    );
    child.stderr
      .setEncoding("utf8")
      .on("data", (chunk) => serverErrors.push(chunk));
    const lines = createInterface({ input: child.stdout });
    const [line] = await once(lines, "line", {
      signal: AbortSignal.timeout(10_000),
    });
    lines.close();
    return { child, url: /http:\/\/127\.0\.0\.1:\d+/.exec(line)?.[0] ?? "" };
  }
  async function stop(server: Awaited<ReturnType<typeof start>>) {
    if (server.child.exitCode !== null || server.child.signalCode !== null)
      return;
    const exited = once(server.child, "exit");
    server.child.kill();
    await exited;
  }
  async function capture(name: string) {
    await page.screenshot({
      path: info.outputPath(name + ".png"),
      animations: "disabled",
    });
  }
  async function noOverflow() {
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
    expect(
      await page
        .locator("main")
        .evaluate((element) => element.scrollWidth <= element.clientWidth),
    ).toBe(true);
  }
  const nav = page.getByRole("navigation", { name: "Workspace navigation" });
  const header = page.locator("main > header");
  const content = page.locator("main");
  const openMenu = page.getByRole("menu").and(page.locator("[data-open]"));
  async function expectMenuBelow(trigger: Locator, pointer?: { x: number; y: number }) {
    await expect.poll(async () => {
      const [menuBox, triggerBox] = await Promise.all([
        openMenu.boundingBox(),
        trigger.boundingBox(),
      ]);
      if (!menuBox || !triggerBox) return false;
      const x = triggerBox.x + (pointer?.x ?? 0);
      const y = triggerBox.y + (pointer?.y ?? triggerBox.height);
      return Math.abs(menuBox.x - x) <= 2 &&
        menuBox.y >= y && menuBox.y <= y + 8;
    }).toBe(true);
  }
  async function add(path: string, name: string, browse = false) {
    if (browse) {
      await content
        .getByRole("button", { name: "Add project", exact: true })
        .click();
    } else {
      const addProject = nav.getByRole("button", {
        name: "Add Project",
        exact: true,
      });
      await addProject.click();
      await expectMenuBelow(addProject);
      await openMenu
        .getByRole("menuitem", { name: "Add local project" })
        .click();
    }
    const dialog = page.getByRole("dialog", { name: "Add Project" });
    await expect(dialog).toBeVisible();
    if (browse) {
      expect(
        await dialog.evaluate((el) => el.contains(document.activeElement)),
      ).toBe(true);
      await capture("02-add-project");
      await dialog.getByRole("button", { name: "Browse Folder" }).click();
      await dialog
        .getByRole("button", { name: path.split(/[\\/]/).at(-1), exact: true })
        .click();
      await dialog.getByRole("button", { name: "Use this folder" }).click();
    } else await dialog.getByLabel("Local directory").fill(path);
    await dialog.getByLabel("Project name").fill(name);
    await dialog.getByRole("button", { name: "Check Directory" }).click();
    await expect(dialog.getByText("Ready to initialize")).toBeVisible();
    await dialog.getByRole("button", { name: "Initialize & Register" }).click();
    await expect(
      content.getByRole("heading", { name, exact: true }),
    ).toBeVisible();
  }
  function group(name: string) {
    return nav.getByRole("list", { name: name + " pages" });
  }
  async function projectPage(name: string, target: string) {
    if (!(await group(name).isVisible()))
      await nav.getByRole("button", { name, exact: true }).click();
    await group(name)
      .getByRole("link", { name: target, exact: true })
      .click();
  }
  const cert = join(root, "fixture.pem"),
    key = join(root, "fixture-key.pem");
  const bundled = join(
    process.env.ProgramFiles ?? "C:/Program Files",
    "Git/usr/bin/openssl.exe",
  );
  execFileSync(
    process.platform === "win32" && existsSync(bundled) ? bundled : "openssl",
    [
      "req",
      "-x509",
      "-newkey",
      "rsa:2048",
      "-nodes",
      "-days",
      "1",
      "-subj",
      "/CN=localhost",
      "-addext",
      "subjectAltName=DNS:localhost",
      "-keyout",
      key,
      "-out",
      cert,
    ],
    { stdio: "ignore", windowsHide: true },
  );
  let server = await start();
  try {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(server.url);
    await expect(header).toHaveCSS("border-bottom-width", "0px");
    await expect(header).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
    await expect(
      content.getByRole("heading", { name: "No projects registered" }),
    ).toBeVisible({ timeout: 15_000 });
    await capture("01-empty-overview");
    await add(first, "Service API", true);
    await expect(group("Service API")).toBeVisible();
    await expect(
      content.getByText("Active profile", { exact: true }),
    ).toBeVisible();
    await capture("03-project-overview");
    await expect(group("Service API").getByRole("button", { name: "Profiles", exact: true })).toHaveCount(0);
    await projectPage("Service API", "Settings");
    await expect(content.getByRole("tab", { name: "General" })).toHaveAttribute("aria-selected", "true");
    const profilePicker = content.getByRole("combobox", { name: "Context profile", exact: true });
    await profilePicker.selectOption("debugging");
    await expect(page.getByText("Active profile updated", { exact: true })).toBeVisible();
    expect(await readFile(join(first, ".a2c/profile.local.toml"), "utf8")).toContain('profile = "debugging"');
    await expect(profilePicker).toHaveValue("debugging");
    await projectPage("Service API", "Overview");
    const openContextEditor = async (name: string) => {
      if (!(await group(name).isVisible())) await nav.getByRole("button", { name, exact: true }).click();
      const tree = group(name).getByRole("button", { name: "Context", exact: true });
      if ((await tree.getAttribute("aria-expanded")) === "false") await tree.click();
      await group(name).getByRole("link", { name: "project.md", exact: true }).click();
    };
    const firstGroup = group("Service API");
    const projectRow = nav.getByRole("button", { name: "Service API", exact: true });
    const projectActions = nav.getByRole("button", { name: "Actions for Service API", exact: true });
    const projectMenu = page.getByRole("menu", { name: "Actions for Service API" });
    const labels = ["Open Overview", "Project Settings", "Rename", "Copy Path", "Export Project", "Remove from Workspace"];
    async function checkProjectMenu() {
      await expect(projectMenu.getByRole("menuitem")).toHaveText(labels);
      await expect(projectMenu.getByRole("separator")).toHaveCount(3);
      await expect(projectMenu.locator("[data-resource-action] > svg")).toHaveCount(labels.length);
      await expect(projectMenu.locator('[data-variant="destructive"]')).toHaveText("Remove from Workspace");
    }
    await projectActions.click();
    await expectMenuBelow(projectActions);
    await checkProjectMenu();
    await capture("project-actions-light");
    await page.keyboard.press("Escape");
    const contextClick = { x: 12, y: 12 };
    await projectRow.click({ button: "right", position: contextClick });
    await expectMenuBelow(projectRow, contextClick);
    await checkProjectMenu();
    await page.keyboard.press("Escape");
    await projectRow.press("Shift+F10");
    await expectMenuBelow(projectActions);
    await page.keyboard.press("ArrowDown");
    await expect(projectMenu.getByRole("menuitem", { name: "Open Overview" })).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(projectRow).toBeFocused();
    await header.getByRole("button", { name: "Use dark theme" }).click();
    await expect(page.locator("html")).toHaveClass(/dark/);
    await projectActions.click();
    await expectMenuBelow(projectActions);
    await checkProjectMenu();
    await capture("project-actions-dark");
    await page.keyboard.press("Escape");
    await header.getByRole("button", { name: "Use light theme" }).click();
    const rootMenu = firstGroup.getByRole("button", { name: "Actions for Context", exact: true });
    await rootMenu.click();
    await expectMenuBelow(rootMenu);
    await expect(openMenu.getByRole("menuitem")).toHaveText([
      "New File", "New Folder", "Expand All", "Collapse All", "Refresh", "Copy Path", "Export Context",
    ]);
    await page.keyboard.press("Escape");

    await expect(firstGroup.getByRole("button", { name: "Rules", exact: true })).toHaveCount(0);
    const projectItems = ["Overview", "Context", "Skills", "Settings"].map(
      (name) => firstGroup.getByRole(name === "Context" ? "button" : "link", { name, exact: true }),
    );
    function rowOffsets(item: Locator) {
      return item.evaluate((button) => {
        const label = button.querySelector(":scope > span")!;
        return {
          label: label.getBoundingClientRect().left,
          icon: label.previousElementSibling!.getBoundingClientRect().left,
          chevron: button.querySelector(":scope > .lucide-chevron-right")
            ?.getBoundingClientRect().left,
        };
      });
    }
    const [overview, context, skillsRow, settings] = await Promise.all(
      projectItems.map(rowOffsets),
    );
    expect(context!.chevron).toBeLessThan(context!.icon);
    for (const item of [overview!, skillsRow!, settings!]) {
      expect(item.icon).toBe(context!.icon);
      expect(item.label).toBe(context!.label);
    }
    const project = await rowOffsets(nav.getByRole("button", { name: "Service API", exact: true }));
    expect(project.chevron).toBeLessThan(project.icon);
    await firstGroup.getByRole("button", { name: "Context", exact: true }).click();
    await expect(firstGroup.getByRole("link", { name: "project.md", exact: true })).toBeVisible();
    await firstGroup.getByRole("button", { name: "Context", exact: true }).click();
    await expect(firstGroup.getByRole("link", { name: "project.md", exact: true })).toBeHidden();
    await firstGroup.getByRole("button", { name: "Actions for Context", exact: true }).click();
    await openMenu.getByRole("menuitem", { name: "New Folder" }).click();
    const folderDialog = page.getByRole("dialog", { name: "New Context Folder" });
    await folderDialog.getByLabel("Folder name").fill("Backend!");
    await folderDialog.getByRole("button", { name: "Create Folder" }).click();
    const folder = firstGroup.locator('[data-sidebar="menu-button"]').filter({ hasText: /^backend$/ });
    const folderOffsets = await rowOffsets(folder);
    const fileOffsets = await rowOffsets(firstGroup.getByRole("link", {
      name: "project.md",
      exact: true,
    }));
    expect(folderOffsets.chevron).toBeUndefined();
    await expect(firstGroup.getByRole("button", { name: "backend", exact: true })).toHaveCount(0);
    expect(folderOffsets.icon).toBe(fileOffsets.icon);
    expect(folderOffsets.label).toBe(fileOffsets.label);
    const backendMenu = firstGroup.getByRole("button", { name: "Actions for backend", exact: true });
    await backendMenu.click();
    await expectMenuBelow(backendMenu);
    await openMenu.getByRole("menuitem", { name: "New File" }).click();
    const create = page.getByRole("dialog", { name: "New Context Document" });
    await create.getByLabel("Document name").fill("API Architecture.MD");
    await create.getByRole("button", { name: "Create Document" }).click();
    await expect(
      page.getByRole("heading", { name: "api architecture", exact: true }),
    ).toBeVisible();
    await expect(firstGroup.getByRole("button", { name: "backend", exact: true })).toHaveAttribute("aria-expanded", "true");
    await firstGroup.getByRole("link", { name: "project.md", exact: true }).click();
    await expect(content.getByRole("heading", { name: "Project Context", exact: true })).toBeVisible();
    await firstGroup.getByRole("link", { name: "backend/api-architecture.md", exact: true }).click();
    await expect(content.getByRole("heading", { name: "api architecture", exact: true })).toBeVisible();
    await add(second, "Web Client");
    await header
      .getByRole("link", { name: "Workspace", exact: true })
      .click();
    await expect(
      content.getByRole("group", { name: "Workspace statistics" }).getByText("Projects", { exact: true }),
    ).toBeVisible();
    await expect(content.getByRole("article")).toHaveCount(2);
    await capture("04-workspace-overview");
    await openContextEditor("Web Client");
    await expect(
      page.getByRole("heading", { name: "Project Context", exact: true }),
    ).toBeVisible();
    await expect(
      group("Web Client").getByRole("link", {
        name: "backend/api-architecture.md",
        exact: true,
      }),
    ).toHaveCount(0);
    await capture("05-context-editor");
    for (const external of [false, true]) {
      const text = external
        ? "Reviewed HTTPS fixture"
        : "Reviewed local fixture";
      const responseBody = JSON.stringify({
        choices: [
          {
            message: {
              content: text,
            },
            finish_reason: "stop",
          },
        ],
      });
      const model = external
        ? createSecureServer(
            { cert: await readFile(cert), key: await readFile(key) },
            (_req, res) => res.end(responseBody),
          )
        : createServer((_req, res) => res.end(responseBody));
      await new Promise<void>((r) => model.listen(0, "127.0.0.1", r));
      const config = join(home, "ai", "providers.toml");
      await mkdir(join(home, "ai"), { recursive: true });
      try {
        const addr = model.address();
        if (!addr || typeof addr === "string")
          throw new Error("Missing fixture address");
        const endpoint =
          (external ? "https://localhost:" : "http://127.0.0.1:") +
          addr.port +
          "/v1";
        await writeFile(
          config,
          [
            "schema_version = 1",
            "[settings.ai]",
            'policy = "' + (external ? "ask" : "local-only") + '"',
            'provider = "fixture"',
            'model = "fixture"',
            "[settings.ai.providers.fixture]",
            "endpoint = " + JSON.stringify(endpoint),
            "",
          ].join("\n"),
        );
        const surface = content.getByRole("textbox", {
          name: "Visual editor",
        });
        await surface.click();
        await surface.press("ControlOrMeta+a");
        const toolbar = content.getByRole("toolbar", {
          name: "Editor toolbar",
        });
        await toolbar.getByRole("button", { name: "Insert" }).click();
        await page
          .getByRole("menu", { name: "Insert", exact: true })
          .getByRole("menuitem", { name: "Ask AI" })
          .click();
        const ask = page.getByRole("dialog", { name: "Ask AI" });
        await ask
          .getByRole("menuitem", { name: "Improve writing", exact: true })
          .click();
        const approval = page.getByRole("alertdialog", {
          name: "Review AI request",
        });
        await expect(
          approval.getByText(endpoint, { exact: false }),
        ).toBeVisible();
        const messages = approval.getByRole("region", {
          name: "Outgoing messages",
        });
        await expect(messages).toContainText("<selection>");
        await expect(messages).toContainText(
          external ? "Reviewed local fixture" : "Project Context",
        );
        await approval.getByRole("button", { name: "Approve and send" }).click();
        await expect(surface.locator(".ext-ai-preview")).toContainText(text);
        const target = join(second, ".a2c/project.md");
        const before = await readFile(target, "utf8");
        await ask.getByRole("menuitem", { name: /^Accept/ }).click();
        await expect(surface).toHaveText(text);
        expect(await readFile(target, "utf8")).toBe(before);
        await content.getByRole("button", { name: "Tinjau & simpan" }).click();
        const review = page.getByRole("alertdialog", {
          name: "Tinjau perubahan",
        });
        await expect(review.getByLabel("Diff Markdown")).toContainText(text);
        expect(await readFile(target, "utf8")).toBe(before);
        await review.getByRole("button", { name: "Simpan ke disk" }).click();
        await expect.poll(() => readFile(target, "utf8")).toContain(text);
        await expect(content.getByRole("status")).toContainText(
          "Tersimpan di disk.",
        );
      } finally {
        model.closeAllConnections();
        await new Promise<void>((r) => model.close(() => r()));
        await rm(config, { force: true });
      }
    }
    await content
      .getByRole("button", { name: "Markdown", exact: true })
      .click();
    await content
      .getByRole("textbox", { name: "Isi Markdown" })
      .fill("# Web Client instructions\n");
    const webGroup = group("Web Client");
    await webGroup.getByRole("button", { name: "Actions for Context", exact: true }).click();
    await openMenu.getByRole("menuitem", { name: "New Folder" }).click();
    await folderDialog.getByLabel("Folder name").fill("notes");
    await folderDialog.getByRole("button", { name: "Create Folder" }).click();
    await expect(webGroup.getByText("notes", { exact: true })).toBeVisible();
    await expect(content.getByRole("textbox", { name: "Isi Markdown" })).toHaveValue("# Web Client instructions\n");
    const backendDocument = firstGroup.getByRole("link", {
      name: "backend/api-architecture.md",
      exact: true,
    });
    await backendDocument.click();
    let unsaved = page.getByRole("alertdialog", { name: "Unsaved Changes" });
    await expect(unsaved).toBeVisible();
    await unsaved.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(content.getByRole("textbox", { name: "Isi Markdown" })).toHaveValue("# Web Client instructions\n");
    await backendDocument.click();
    await unsaved.getByRole("button", { name: "Save", exact: true }).click();
    await page
      .getByRole("button", { name: "Simpan ke disk", exact: true })
      .click();
    await expect(backendDocument).toHaveAttribute("aria-current", "page");
    await expect(content.getByRole("heading", { name: "api architecture", exact: true })).toBeVisible();
    expect(
      await readFile(
        join(second, ".a2c", "project.md"),
        "utf8",
      ),
    ).toContain("Web Client instructions");
    expect(
      await readFile(
        join(first, ".a2c", "project.md"),
        "utf8",
      ),
    ).not.toContain("Web Client instructions");
    await firstGroup.getByRole("button", { name: "Actions for Context", exact: true }).click();
    await openMenu.getByRole("menuitem", { name: "New Folder", exact: true }).click();
    await folderDialog.getByLabel("Folder name").fill("scratch");
    await folderDialog.getByRole("button", { name: "Create Folder" }).click();
    await firstGroup.getByRole("button", { name: "Actions for scratch", exact: true }).click();
    await openMenu.getByRole("menuitem", { name: "New File", exact: true }).click();
    await create.getByLabel("Document name").fill("temporary");
    await create.getByRole("button", { name: "Create Document" }).click();
    await expect(content.getByRole("heading", { name: "temporary", exact: true })).toBeVisible();
    const documentActions = (path: string) =>
      firstGroup.getByRole("button", { name: `Actions for ${path}`, exact: true });
    const itemAction = (name: "Rename" | "Move to Trash") =>
      openMenu.getByRole("menuitem", { name, exact: true });
    const originalActions = documentActions("scratch/temporary.md");
    await content.getByRole("button", { name: "Markdown", exact: true }).click();
    const draft = content.getByRole("textbox", { name: "Isi Markdown" });
    await draft.fill("# Unsaved scratch");
    await originalActions.press("Enter");
    await itemAction("Rename").press("Enter");
    await unsaved.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(draft).toHaveValue("# Unsaved scratch");
    await originalActions.click();
    await itemAction("Move to Trash").click();
    await unsaved.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(draft).toHaveValue("# Unsaved scratch");
    await content.getByRole("button", { name: "Buang draf" }).click();

    await originalActions.click();
    await itemAction("Rename").click();
    const renameDocument = page.getByRole("dialog", { name: "Rename Context Document" });
    await expect(renameDocument.getByLabel("Document name")).toHaveValue("temporary");
    await renameDocument.getByLabel("Document name").fill("renamed.md");
    await expect(renameDocument.getByText(".a2c/scratch/renamed.md", { exact: true })).toBeVisible();
    await renameDocument.getByRole("button", { name: "Rename Document" }).click();
    await expect(page).toHaveURL(/file=scratch%2Frenamed\.md$/);
    await expect(content.getByRole("heading", { name: "temporary", exact: true })).toBeVisible();
    await expect(originalActions).toHaveCount(0);

    await firstGroup.getByRole("button", { name: "Actions for scratch", exact: true }).click();
    await itemAction("Rename").click();
    const renameFolder = page.getByRole("dialog", { name: "Rename Context Folder" });
    await renameFolder.getByLabel("Folder name").fill("Archive");
    await expect(
      renameFolder.getByText(".a2c/archive", { exact: true }),
    ).toBeVisible();
    await renameFolder.getByRole("button", { name: "Rename Folder" }).click();
    await expect(page).toHaveURL(/file=archive%2Frenamed\.md$/);
    await expect(content.getByRole("heading", { name: "temporary", exact: true })).toBeVisible();

    const archiveDocument = firstGroup.getByRole("link", { name: "archive/renamed.md", exact: true });
    await archiveDocument.click({ button: "right", position: contextClick });
    await expectMenuBelow(archiveDocument, contextClick);
    await expect(openMenu.getByRole("menuitem")).toHaveText(["Open", "RenameF2", "Duplicate", "Copy Path", "Move to...", "Move to Trash"]);
    await openMenu.getByRole("menuitem", { name: "Duplicate", exact: true }).click();
    await expect(page).toHaveURL(/file=archive%2Frenamed-copy\.md$/);
    await expect(content.getByRole("heading", { name: "temporary", exact: true })).toBeVisible();
    const duplicate = firstGroup.getByRole("link", { name: "archive/renamed-copy.md", exact: true });
    await duplicate.press("Shift+F10");
    await openMenu
      .and(page.getByRole("menu", { name: "Actions for archive/renamed-copy.md", exact: true }))
      .getByRole("menuitem", { name: "Move to...", exact: true })
      .click();
    const moveContext = page.getByRole("dialog", { name: "Move renamed-copy.md to..." });
    await moveContext.getByLabel("Destination folder").selectOption({ label: "Context root" });
    await moveContext.getByRole("button", { name: "Review Changes" }).click();
    await moveContext.getByRole("button", { name: "Move", exact: true }).click();
    await expect(page).toHaveURL(/file=renamed-copy\.md$/);
    await documentActions("renamed-copy.md").click();
    await itemAction("Move to Trash").click();
    await page.getByRole("alertdialog", { name: "Delete Context document?" }).getByRole("button", { name: "Delete document", exact: true }).click();
    await archiveDocument.click();

    const renamedActions = documentActions("archive/renamed.md");
    await renamedActions.click();
    await itemAction("Move to Trash").click();
    const deleteDocument = page.getByRole("alertdialog", { name: "Delete Context document?" });
    await expect(deleteDocument).toContainText(".a2c/archive/renamed.md");
    await capture("06-delete-context");
    await deleteDocument.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(renamedActions).toBeVisible();
    await renamedActions.click();
    await itemAction("Move to Trash").click();
    await deleteDocument.getByRole("button", { name: "Delete document", exact: true }).click();
    await expect(renamedActions).toHaveCount(0);
    await expect(content.getByRole("heading", { name: "Project Context", exact: true })).toBeVisible();
    const archiveActions = firstGroup.getByRole("button", { name: "Actions for archive", exact: true });
    await archiveActions.click();
    await itemAction("Move to Trash").click();
    const deleteFolder = page.getByRole("alertdialog", { name: "Delete Context folder?" });
    await expect(deleteFolder).toContainText("all its contents");
    await deleteFolder.getByRole("button", { name: "Delete folder", exact: true }).click();
    await expect(archiveActions).toHaveCount(0);

    await documentActions("project.md").click();
    await itemAction("Rename").click();
    await renameDocument.getByLabel("Document name").fill("Project Notes.MD");
    await expect(
      renameDocument.getByText(".a2c/project-notes.md", { exact: true }),
    ).toBeVisible();
    await renameDocument.getByRole("button", { name: "Rename Document" }).click();
    await expect(page).toHaveURL(/file=project-notes\.md$/);
    await expect(content.getByRole("heading", { name: "Project Context", exact: true })).toBeVisible();
    await documentActions("project-notes.md").click();
    await itemAction("Rename").click();
    await renameDocument.getByLabel("Document name").fill("project");
    await renameDocument.getByRole("button", { name: "Rename Document" }).click();
    await expect(page).toHaveURL(/file=project\.md$/);
    await page
      .getByRole("link", { name: "Settings", exact: true })
      .last()
      .click();
    await content.getByRole("tab", { name: "AI Providers" }).click();
    await content.getByLabel("Provider ID").fill("local");
    await content.getByRole("button", { name: "Add provider" }).click();
    await content
      .getByLabel("Endpoint", { exact: true })
      .fill("http://127.0.0.1:11434/v1");
    await content
      .getByLabel("Credential environment variable")
      .fill("A2C_TEST_KEY");
    await content.getByLabel("Provider", { exact: true }).selectOption("local");
    await content.getByLabel("Privacy policy").selectOption("local-only");
    await content.getByLabel("Default model").fill("global-model");
    await content.getByRole("button", { name: "Review changes" }).click();
    await expect(page.getByLabel("Configuration diff")).toContainText(
      "Provider local · Endpoint",
    );
    await page.getByRole("button", { name: "Save Configuration" }).click();
    await expect(
      page.getByRole("alertdialog", { name: "Review configuration" }),
    ).toBeHidden();
    expect(
      await readFile(join(home, "ai", "providers.toml"), "utf8"),
    ).toContain("A2C_TEST_KEY");
    await expect(content.getByLabel("API key provider")).toHaveValue("local");
    const globalKey = content.getByLabel("API key", { exact: true });
    await globalKey.fill("fixture-global-value");
    await content.getByRole("button", { name: "Save API key" }).click();
    await expect(content.getByText("Global API key saved.", { exact: true })).toBeVisible();
    await expect(globalKey).toHaveValue("");
    await projectPage("Service API", "Settings");
    const inherit = content.getByRole("switch", {
      name: "Inherit shared settings and skills",
    });
    await expect(inherit).toBeChecked();
    await inherit.focus();
    await page.keyboard.press("Space");
    await expect(inherit).not.toBeChecked();
    await content.getByRole("tab", { name: "AI Providers" }).click();
    const settingsUnsaved = page.getByRole("alertdialog", {
      name: "Unsaved Changes",
    });
    await expect(settingsUnsaved).toBeVisible();
    await settingsUnsaved.getByRole("button", { name: "Cancel" }).click();
    await expect(inherit).not.toBeChecked();
    const projectSettingsUrl = page.url();
    await page.evaluate(() => history.back());
    await expect(settingsUnsaved).toBeVisible();
    await settingsUnsaved.getByRole("button", { name: "Cancel" }).click();
    await expect(page).toHaveURL(projectSettingsUrl);
    await expect(inherit).not.toBeChecked();
    await content.getByRole("button", { name: "Review changes" }).click();
    await expect(page.getByLabel("Configuration diff")).toContainText(
      "Inherit shared settings and skills",
    );
    await expect(
      readFile(join(first, ".a2c/config.toml"), "utf8"),
    ).resolves.toContain("inherit_global = true");
    await page.getByRole("button", { name: "Back to settings" }).click();
    await expect(inherit).not.toBeChecked();
    await content.getByRole("button", { name: "Review changes" }).click();
    await page.getByRole("button", { name: "Save Configuration" }).click();
    await expect
      .poll(() => readFile(join(first, ".a2c/config.toml"), "utf8"))
      .toContain("inherit_global = false");
    await capture("07-settings");
    await content.getByRole("tab", { name: "AI Providers" }).click();
    await expect(page).toHaveURL(projectSettingsUrl + "/ai");
    await page.reload();
    await expect(content.getByText("Inherited from Global", { exact: true })).toHaveCount(3);
    await expect(content.getByLabel("Provider", { exact: true }).locator("option:checked")).toHaveText("Use global provider (local)");
    await expect(content.getByLabel("Model override")).toHaveAccessibleDescription("Global model global-model");
    await content.getByLabel("Provider", { exact: true }).selectOption("local");
    await content.getByLabel("Model override").fill("local-model");
    await expect(content.getByText("Project override", { exact: true })).toHaveCount(2);
    await content.getByRole("button", { name: "Review changes" }).click();
    await expect(page.getByLabel("Configuration diff")).toContainText(
      "local-model",
    );
    await page.getByRole("button", { name: "Save Configuration" }).click();
    await expect(
      page.getByRole("alertdialog", { name: "Review configuration" }),
    ).toBeHidden();
    expect(
      await readFile(join(first, ".a2c/ai.toml"), "utf8"),
    ).toContain("local-model");
    await expect(
      content.getByText("AI enabled", { exact: true }),
    ).toBeVisible();
    const projectKey = content.getByLabel("API key", { exact: true });
    await expect(projectKey).toHaveAttribute("type", "password");
    await expect(projectKey).toHaveAccessibleDescription("Inheriting the Global API key.");
    await projectKey.fill("fixture-project-value");
    await content.getByRole("button", { name: "Save API key" }).click();
    await expect(
      content.getByText("Project API key saved.", { exact: true }),
    ).toBeVisible();
    await expect(projectKey).toHaveValue("");
    await expect(projectKey).toHaveAccessibleDescription("Using project API key override.");
    await content.getByRole("button", { name: "Remove API key override", exact: true }).click();
    await expect(
      content.getByText("Project API key removed.", { exact: true }),
    ).toBeVisible();
    await expect(projectKey).toHaveAccessibleDescription("Inheriting the Global API key.");
    await content.getByRole("button", { name: "Use global defaults" }).click();
    await expect(content.getByText("Inherited from Global", { exact: true })).toHaveCount(3);
    await content.getByRole("button", { name: "Review changes" }).click();
    await expect(page.getByLabel("Configuration diff")).toContainText("Use global setting");
    await page.getByRole("button", { name: "Save Configuration" }).click();
    await expect.poll(() => readFile(join(first, ".a2c/ai.toml"), "utf8")).not.toContain("local-model");
    await expect(content.getByLabel("Model override")).toHaveValue("");
    const viewport = page.viewportSize()!;
    await page.setViewportSize({ width: 375, height: 812 });
    await page.getByRole("button", { name: "Use dark theme" }).click();
    await expect(page.locator("html")).toHaveClass(/dark/);
    await expect(
      content.getByRole("tab", { name: "AI Providers" }),
    ).toBeVisible();
    await expect
      .poll(() =>
        content.evaluate(
          (element) => element.scrollWidth - element.clientWidth,
        ),
      )
      .toBe(0);
    await capture("07-settings-mobile-dark");
    await page.setViewportSize(viewport);
    await page.getByRole("button", { name: "Use light theme" }).click();
    await expect(content.getByRole("tab", { name: "Download", exact: true })).toHaveCount(0);
    await content.getByRole("tab", { name: "General", exact: true }).click();
    await expect(content.getByText("Import Context", { exact: true })).toHaveCount(0);
    await expect(content.getByRole("button", { name: "Find Agent Instructions" })).toHaveCount(0);
    await expect(content.getByRole("button", { name: "Preview Legacy Migration" })).toHaveCount(0);
    await content.getByRole("tab", { name: "Backup & Restore" }).click();
    await expect(page).toHaveURL(/\/settings\/backup$/);
    const backupPath = new URL(page.url()).pathname;
    const previewBackup = content.getByRole("button", { name: "Preview backup" });
    const download = content.getByRole("button", { name: "Download ZIP" });
    const contextPath = join(first, ".a2c", "project.md");
    const contextBefore = await readFile(contextPath, "utf8");
    const docs = join(first, "docs");
    await mkdir(docs);
    await writeFile(join(docs, "notes.md"), "# Notes");
    const skills = join(first, ".agents", "skills", "fixture");
    await mkdir(skills, { recursive: true });
    await writeFile(
      join(skills, "SKILL.md"),
      "---\nname: fixture\ndescription: Download test\n---\n# Skill",
    );
    await page.setViewportSize({ width: 375, height: 812 });
    await page.getByRole("button", { name: "Use dark theme" }).click();
    await previewBackup.click();
    await expect(download).toBeVisible();
    await expect(download.locator("svg.lucide-download")).toBeVisible();
    await expect
      .poll(() =>
        content.evaluate(
          (element) => element.scrollWidth - element.clientWidth,
        ),
      )
      .toBe(0);
    await capture("08-backup-mobile-dark");
    await page.setViewportSize(viewport);
    await page.getByRole("button", { name: "Use light theme" }).click();
    const pendingDownload = page.waitForEvent("download");
    await download.focus();
    await page.keyboard.press("Enter");
    const archive = await pendingDownload;
    const projectId = backupPath.split("/")[2]!;
    expect(archive.suggestedFilename()).toBe(projectId + ".a2c.zip");
    const { "manifest.json": manifest, ...files } = archiveText(await readFile((await archive.path())!));
    expect(JSON.parse(manifest!).backup_type).toBe("project");
    const prefix = "projects/" + projectId + "/";
    expect(files[prefix + "project.md"]).toBe(contextBefore);
    expect(files[prefix + "skills/fixture/SKILL.md"]).toContain("# Skill");
    expect(files[prefix + "README.md"]).toBeUndefined();
    expect(files[prefix + "docs/notes.md"]).toBeUndefined();
    expect(files[prefix + "config.toml"]).toContain("schema_version");
    expect(await readFile(contextPath, "utf8")).toBe(contextBefore);
    await expect(readFile(join(first, "AGENTS.md"))).rejects.toMatchObject({
      code: "ENOENT",
    });
    const blocked = join(first, ".a2c", "blocked.md");
    await writeFile(
      blocked,
      '---\nvisibility: shared\n---\napi_key = "sk-proj-abcdefghijklmnopqrstuvwxyz123456"',
    );
    await previewBackup.click();
    await content.getByText(/Review exclusions and warnings/).click();
    await expect(content.getByText(/Possible credential.*blocked\.md/)).toBeVisible();
    const pendingSafeDownload = page.waitForEvent("download");
    await download.click();
    const safeArchive = await pendingSafeDownload;
    const { "manifest.json": safeManifest, ...safeFiles } = archiveText(await readFile((await safeArchive.path())!));
    expect(safeFiles).toEqual(files);
    expect(JSON.parse(safeManifest!).omitted_paths).toContain(prefix + "blocked.md");
    await rm(blocked);

    const zipSkill = (name: string, ...otherNames: string[]) => ({
      name: `${name}.zip`,
      mimeType: "application/zip",
      buffer: Buffer.from(archiveBytes(Object.fromEntries(
        [name, ...otherNames].map((skill) => [
          `.agents/skills/${skill}/SKILL.md`,
          `---\nname: ${skill}\ndescription: Imported example from .agents/skills. More import details.\n---\n# ${skill}\n`,
        ]),
      ))),
    });
    await projectPage("Web Client", "Skills");
    const inlineSkillDrop = content.getByRole("group", { name: "Skills ZIP" });
    await expect(inlineSkillDrop).toHaveClass(/\bborder-dashed\b/);
    await expect(inlineSkillDrop.getByRole("heading", { name: "No skills detected" })).toBeVisible();
    await expect(inlineSkillDrop.getByRole("button", { name: "Browse files" })).toBeVisible();
    await expect(inlineSkillDrop.getByRole("button", { name: "Create New Skill" })).toBeVisible();
    await expect(inlineSkillDrop.getByRole("button", { name: "Detect Existing Skills" })).toBeVisible();
    await capture("08-skills-empty");
    await inlineSkillDrop.drop({ files: zipSkill("empty-fixture", "second-fixture") });
    const importedSkill = content.getByRole("button", {
      name: "Open Empty Fixture",
      exact: true,
    });
    await expect(importedSkill).toBeVisible();
    await expect(importedSkill).toContainText("Imported example from .agents/skills.");
    await expect(importedSkill).not.toContainText("More import details.");
    await expect(importedSkill.getByText("Agents", { exact: true })).toBeVisible();
    await expect(importedSkill.getByText("Inactive", { exact: true })).toBeVisible();
    await expect(importedSkill.locator("svg")).toHaveCount(0);
    const [title, description, badge] = await Promise.all([
      importedSkill.getByText("Empty Fixture", { exact: true }).boundingBox(),
      importedSkill.getByText("Imported example from .agents/skills.", { exact: true }).boundingBox(),
      importedSkill.getByText("Agents", { exact: true }).boundingBox(),
    ]);
    expect(description!.y - title!.y - title!.height).toBeGreaterThanOrEqual(7);
    expect(badge!.y - description!.y - description!.height).toBeGreaterThanOrEqual(7);
    await expect(inlineSkillDrop).toHaveCount(0);
    const notifications = page.locator('[data-slot="toast"]');
    await expect(notifications.filter({ hasText: "Imported 2 skill packages." })).toBeVisible();

    const incomingSkill = join(first, ".claude", "skills", "review");
    await mkdir(incomingSkill, { recursive: true });
    await writeFile(
      join(incomingSkill, "SKILL.md"),
      "---\nname: review\ndescription: Review code\n---\n# Review",
    );
    await projectPage("Service API", "Skills");
    await expect(
      content.getByRole("button", { name: "Open Review", exact: true })
        .getByText("Claude", { exact: true }),
    ).toBeVisible();
    await content.getByRole("button", { name: "Detect Sources" }).click();
    const sources = page.getByRole("dialog", { name: "Manage Skill Sources" });
    await sources.getByRole("button", { name: "Scan Project Skills" }).click();
    await expect(sources.getByText(".claude/skills", { exact: true }).first()).toBeVisible();
    await sources.getByLabel("Source mode").selectOption("merge");
    await sources.getByRole("button", { name: "Preview Changes" }).click();
    await expect(sources.getByText(".claude/skills/review → .agents/skills/review · 1 files")).toBeVisible();
    await expect(readFile(join(first, ".agents", "skills", "review", "SKILL.md"))).rejects.toMatchObject({ code: "ENOENT" });
    await sources.getByRole("button", { name: "Apply Changes" }).click();
    await expect(sources.getByText("Skill selection saved.")).toBeVisible();
    expect(await readFile(join(first, ".agents", "skills", "review", "SKILL.md"), "utf8")).toContain("# Review");
    expect(await readFile(join(incomingSkill, "SKILL.md"), "utf8")).toContain("# Review");
    await sources.getByRole("button", { name: "Close" }).click();
    const dropped = zipSkill("drop-fixture");
    const chosen = zipSkill("browse-fixture");
    const addSkills = content.getByRole("button", { name: "Add Skills", exact: true });
    const importDialog = page.getByRole("dialog", { name: "Import Skills" });
    const skillDrop = importDialog.getByRole("group", { name: "Skills ZIP" });
    async function openSkillImport() {
      await addSkills.click();
      await openMenu.getByRole("menuitem", { name: "Import ZIP", exact: true }).click();
      await expect(importDialog).toBeVisible();
    }
    await expect(inlineSkillDrop).toHaveCount(0);
    await openSkillImport();
    await skillDrop.drop({ files: [dropped, chosen] });
    await expect(importDialog.getByRole("alert")).toContainText("Choose one file at a time.");
    await expect(readFile(join(first, ".agents/skills/drop-fixture/SKILL.md"))).rejects.toMatchObject({ code: "ENOENT" });
    await skillDrop.drop({
      files: { name: "not-a-zip.txt", mimeType: "text/plain", buffer: Buffer.from("text") },
    });
    await expect(importDialog.getByRole("alert")).toContainText("is not an accepted file type");
    await skillDrop.drop({
      files: { name: "broken.zip", mimeType: "application/zip", buffer: Buffer.from("invalid ZIP") },
    });
    await expect(importDialog.getByRole("alert")).toContainText("Could not read the ZIP archive");
    await skillDrop.drop({ files: dropped });
    await expect(notifications.filter({ hasText: "Imported 1 skill package." })).toBeVisible();
    await expect(content.getByRole("button", { name: "Open Drop Fixture", exact: true })).toBeVisible();
    await expect(importDialog).toBeHidden();
    await openSkillImport();
    const [skillChooser] = await Promise.all([
      page.waitForEvent("filechooser"),
      skillDrop.getByRole("button", { name: "Browse files" }).press("Enter"),
    ]);
    await skillChooser.setFiles(chosen);
    await expect(content.getByRole("button", { name: "Open Browse Fixture", exact: true })).toBeVisible();
    const droppedManifest = join(first, ".agents/skills/drop-fixture/SKILL.md");
    const existingSkill = await readFile(droppedManifest, "utf8");
    const duplicates = page.getByRole("alertdialog", { name: "Duplicate skills found" });
    const mixed = zipSkill("drop-fixture", "new-with-conflict");
    await openSkillImport();
    await skillDrop.drop({ files: mixed });
    await expect(duplicates).toBeVisible();
    await expect(duplicates.getByText(".agents/skills/drop-fixture-copy", { exact: true })).toBeVisible();
    await duplicates.getByRole("button", { name: "Cancel" }).click();
    await expect(duplicates).toBeHidden();
    expect(await readFile(droppedManifest, "utf8")).toBe(existingSkill);
    await expect(readFile(join(first, ".agents/skills/drop-fixture-copy/SKILL.md"))).rejects.toMatchObject({ code: "ENOENT" });
    const newManifest = join(first, ".agents/skills/new-with-conflict/SKILL.md");
    await expect(readFile(newManifest)).rejects.toMatchObject({ code: "ENOENT" });
    await skillDrop.drop({ files: mixed });
    await expect(duplicates).toBeVisible();
    const externalEdit = existingSkill + "\nExternal edit.";
    await writeFile(droppedManifest, externalEdit);
    await duplicates.getByRole("button", { name: "Add Duplicate" }).click();
    await expect(importDialog.getByRole("alert")).toContainText("Choose the ZIP again");
    await expect(duplicates).toBeHidden();
    expect(await readFile(droppedManifest, "utf8")).toBe(externalEdit);
    await expect(readFile(newManifest)).rejects.toMatchObject({ code: "ENOENT" });
    await skillDrop.drop({ files: mixed });
    await duplicates.getByRole("button", { name: "Add Duplicate" }).click();
    await expect(content.getByRole("button", { name: "Open Drop Fixture Copy", exact: true })).toBeVisible();
    await expect(content.getByRole("button", { name: "Open New With Conflict", exact: true })).toBeVisible();
    expect(await readFile(droppedManifest, "utf8")).toBe(externalEdit);

    const updatedSkill = existingSkill.replace("Imported example", "Overwrite example");
    await openSkillImport();
    await skillDrop.drop({
      files: { ...dropped, buffer: Buffer.from(archiveBytes({ ".agents/skills/drop-fixture/SKILL.md": updatedSkill })) },
    });
    await expect(duplicates.getByText("+description: Overwrite example", { exact: false })).toBeVisible();
    await duplicates.getByRole("button", { name: "Overwrite", exact: true }).click();
    await expect(duplicates).toBeHidden();
    await expect(content.getByRole("button", { name: "Open Drop Fixture", exact: true })).toContainText("Overwrite example");
    expect(await readFile(droppedManifest, "utf8")).toBe(updatedSkill);
    await content.getByLabel("Search skills").fill("missing");
    await expect(content.getByText("No matching skills")).toBeVisible();
    await content.getByLabel("Search skills").fill("drop-fixture");
    const activation = content.getByRole("combobox", {
      name: "Activation filter",
    });
    await activation.press("Enter");
    await page.getByRole("option", { name: "Inactive", exact: true }).click();
    await expect(activation.locator('[data-slot="select-value"]')).toHaveText(
      "Inactive",
    );
    await expect(
      content.getByRole("button", { name: "Open Drop Fixture", exact: true }),
    ).toBeVisible();
    const sourceFilter = content.getByRole("combobox", {
      name: "Source",
      exact: true,
    });
    const sourceValue = sourceFilter.locator('[data-slot="select-value"]');
    await expect(sourceValue).toHaveText("All sources");
    await sourceFilter.click();
    await page
      .getByRole("option", { name: ".agents/skills", exact: true })
      .click();
    await expect(sourceValue).toHaveText(".agents/skills");
    const sortOrder = content.getByRole("combobox", { name: "Sort by" });
    await sortOrder.click();
    await page.getByRole("option", { name: "Last modified" }).click();
    await expect(sortOrder.locator('[data-slot="select-value"]')).toHaveText(
      "Last modified",
    );
    const skillsViewport = page.viewportSize()!;
    await page.setViewportSize({ width: 390, height: 844 });
    await noOverflow();
    await page.setViewportSize(skillsViewport);
    await addSkills.click();
    await openMenu.getByRole("menuitem", { name: "New Skill", exact: true }).click();
    const newSkill = page.getByRole("dialog", { name: "New Skill" });
    await newSkill.getByLabel("Skill name").fill("api-guide");
    await newSkill.getByLabel("Description").fill("Draft API guides");
    await newSkill.getByRole("button", { name: "Create Skill" }).click();
    const skillEditor = content.getByRole("region", { name: "Skill editor" });
    await expect(skillEditor.getByRole("heading", { name: "api-guide" })).toBeVisible();
    const properties = skillEditor.getByRole("group", { name: "Properties" });
    await expect(properties.getByText("Anything2Context", { exact: true })).toBeVisible();
    await expect(properties.getByText("Inactive", { exact: true })).toBeVisible();
    await expect(properties.getByRole("button", { name: "Rename", exact: true })).toBeEnabled();
    await expect(properties.getByLabel("Description")).toHaveValue("Draft API guides");
    await expect(properties.locator("dl dt")).toHaveText(["Scope", "Source", "Modified"]);
    await expect(properties.getByText("Validation", { exact: true })).toHaveCount(0);
    const modes = skillEditor.getByRole("group", { name: "Skill editor mode" });
    await modes.getByRole("button", { name: "Markdown", exact: true }).click();
    await skillEditor.getByLabel("Skill Markdown").fill("---\nname: api-guide\ndescription: Draft API guides\ncustom: keep\n---\n\n# API guides\n");
    await properties.getByLabel("Description").fill("Review API guides");
    await expect(skillEditor.getByLabel("Skill Markdown")).toHaveValue(
      /description: Review API guides/,
    );
    await expect(
      properties.getByRole("button", { name: "Activate", exact: true }),
    ).toBeDisabled();
    await skillEditor.getByText("Visual", { exact: true }).click();
    await expect(skillEditor.getByRole("heading", { name: "API guides", exact: true })).toBeVisible();
    await skillEditor.getByRole("textbox", { name: "Visual skill Markdown" }).click();
    await page.keyboard.press("Control+End");
    await page.keyboard.press("Enter");
    await page.keyboard.type("Visual skill edit");
    await skillEditor.getByText("Preview", { exact: true }).click();
    await expect(skillEditor.getByRole("heading", { name: "API guides", exact: true })).toBeVisible();
    await modes.getByRole("button", { name: "Markdown", exact: true }).click();
    await expect(skillEditor.getByLabel("Skill Markdown")).toHaveValue(/custom: keep/);
    await expect(skillEditor.getByLabel("Skill Markdown")).toHaveValue(/Visual skill edit/);
    await skillEditor.getByRole("button", { name: "Save Changes" }).click();
    await page.getByRole("dialog", { name: "Review Skill Changes" }).getByRole("button", { name: "Save to Disk" }).click();
    await expect(skillEditor.getByText("Saved to disk.")).toBeVisible();
    await page.reload();
    await expect(skillEditor.getByLabel("Description")).toHaveValue("Review API guides");
    await properties.getByRole("button", { name: "Activate", exact: true }).click();
    await page.getByRole("dialog", { name: "Review skill activation" })
      .getByRole("button", { name: "Apply Activation" }).click();
    await expect(properties.getByText("Active", { exact: true })).toBeVisible();
    await expect(properties.getByRole("button", { name: "Deactivate", exact: true })).toBeEnabled();
    await page.setViewportSize({ width: 390, height: 844 });
    await noOverflow();
    await page.setViewportSize({ width: 1280, height: 720 });
    await expect(page.getByLabel("Workspace sidebar", { exact: true })).toBeVisible();

    await projectPage("Web Client", "Overview");
    const webRoute = new URL(page.url()).pathname;
    const getActiveProject = async () =>
      (await page.request.get(server.url + "/api/active-project")).json();
    const selectionBeforeRestart = await getActiveProject();
    expect(selectionBeforeRestart.projectId).toBeTruthy();
    await stop(server);
    server = await start();
    await page.goto(server.url);
    await expect(content.getByRole("heading", { name: "Overview", exact: true })).toBeVisible();
    expect(await getActiveProject()).toEqual(selectionBeforeRestart);
    await page.goto(server.url + webRoute);
    await expect(
      content.getByRole("heading", { name: "Web Client", exact: true }),
    ).toBeVisible();
    await expect(group("Web Client")).toBeVisible();
    await webGroup.getByRole("button", { name: "Context", exact: true }).click();
    await expect(webGroup.getByText("notes", { exact: true })).toBeVisible();
    const menu = nav.getByRole("button", { name: "Actions for Web Client" });
    await menu.focus();
    await page.keyboard.press("Enter");
    await expect(
      openMenu.getByRole("menuitem", { name: "Rename", exact: true }),
    ).toBeVisible();
    await openMenu.getByRole("menuitem", { name: "Rename", exact: true }).click();
    const renamer = page.getByRole("dialog", { name: "Rename Project" });
    await renamer.getByLabel("Project name").fill("Web Workspace");
    const waitForWebResolution = () => page.waitForResponse((response) =>
      response.url() === server.url + "/api/resolved?projectId=" + webRoute.split("/")[2],
    );
    const renamedResolution = waitForWebResolution();
    await renamer.getByRole("button", { name: "Rename Project" }).click();
    await expect(
      content.getByRole("heading", { name: "Web Workspace", exact: true }),
    ).toBeVisible();
    await expect(page).toHaveURL(server.url + webRoute);
    const { projects } = await (
      await page.request.get(server.url + "/api/project-records")
    ).json();
    const stable = projects.find(
      (project: { name: string }) => project.name === "Web Workspace",
    ).id;
    expect((await renamedResolution).ok()).toBe(true);
    await rename(second, relocated);
    const canonicalRelocated = await realpath(relocated);
    await content.getByRole("button", { name: "Refresh Project" }).click();
    await expect(content.getByText("Unavailable", { exact: true })).toBeVisible();
    await content.getByRole("button", { name: "Relocate Project" }).click();
    const mover = page.getByRole("dialog", { name: "Relocate Project" });
    await mover.getByLabel("New local directory").fill(relocated);
    await mover.getByRole("button", { name: "Relocate Project" }).click();
    await expect(
      content.getByText(canonicalRelocated, { exact: true }),
    ).toBeVisible();
    await expect(page).toHaveURL(server.url + webRoute);
    const active = await (
      await page.request.get(server.url + "/api/active-project")
    ).json();
    expect(active.projectId).toBe(stable);
    expect(active.project).toBe(canonicalRelocated);

    const webContext = join(relocated, ".a2c");
    const projectDocument = join(webContext, "project.md");
    const nested = join(webContext, "notes", "nested");
    const parkedDocument = join(nested, "project.txt");
    await mkdir(nested);
    await rename(projectDocument, parkedDocument);
    await page.reload();
    const renamedGroup = group("Web Workspace");
    const contextActions = renamedGroup.getByRole("button", { name: "Actions for Context" });
    await contextActions.click();
    await openMenu.getByRole("menuitem", { name: "Expand All" }).click();
    await expect(renamedGroup.getByRole("button", { name: "Actions for nested", exact: true })).toBeVisible();
    await contextActions.click();
    await openMenu.getByRole("menuitem", { name: "Collapse All" }).click();
    await expect(renamedGroup.getByRole("button", { name: "Actions for nested", exact: true })).toBeHidden();
    const nestedDocument = join(nested, "project.md");
    await rename(parkedDocument, nestedDocument);
    const nestedResolution = waitForWebResolution();
    await page.reload();
    for (const name of ["Context", "notes", "nested"]) {
      const toggle = renamedGroup.getByRole("button", { name, exact: true });
      await expect(toggle.locator(".lucide-chevron-right")).toBeVisible();
      await toggle.click();
    }
    await expect(renamedGroup.getByRole("link", { name: "notes/nested/project.md" })).toBeVisible();
    expect((await nestedResolution).ok()).toBe(true);
    await rename(nestedDocument, projectDocument);

    await nav
      .getByRole("button", { name: "Actions for Web Workspace" })
      .click();
    await openMenu.getByRole("menuitem", { name: "Remove from Workspace" })
      .click();
    await page
      .getByRole("dialog", { name: "Remove from Anything2Context" })
      .getByRole("button", { name: "Remove Project" })
      .click();
    await expect(content.getByRole("article")).toHaveCount(1);
    await expect(page).toHaveURL(server.url + "/");
    await page.goto(server.url + webRoute);
    await expect(content.getByRole("heading", { name: "Project unavailable" })).toBeVisible();
    await page.goto(server.url + "/unrecognized-page");
    await expect(content.getByRole("heading", { name: "Page not found" })).toBeVisible();
    await page.goto(server.url);
    expect(
      await readFile(
        join(relocated, ".a2c", "project.md"),
        "utf8",
      ),
    ).toContain("Web Client instructions");
    expect(await readFile(join(first, "README.md"), "utf8")).toBe(
      "# Existing API source",
    );

    await header.getByRole("button", { name: "Use dark theme" }).click();
    await expect(page.locator("html")).toHaveClass(/dark/);
    await capture("09-dark-overview");
    for (const [width, height] of [
      [1920, 1080],
      [1440, 900],
      [1280, 720],
      [1024, 768],
      [390, 844],
    ] as const) {
      await page.setViewportSize({ width, height });
      await noOverflow();
    }
    await capture("10-mobile-overview");
    await header
      .getByRole("button", { name: "Toggle workspace sidebar" })
      .click();
    const drawer = page.getByRole("dialog", { name: "Sidebar" });
    await expect(drawer).toBeVisible();
    await capture("11-mobile-navigation");
    await drawer
      .getByRole("link", { name: "Skills Library", exact: true })
      .click();
    await expect(drawer).toBeHidden();
    await expect(content.locator("h1").first()).toHaveText("Skills Library");
    await noOverflow();
    await page.setViewportSize({ width: 1280, height: 720 });
    await header
      .getByRole("button", { name: "Toggle workspace sidebar" })
      .click();
    await expect(
      page.locator('[data-slot="sidebar"][data-state="collapsed"]'),
    ).toBeVisible();
    const brand = page.getByRole("link", { name: "Anything2Context Overview" });
    await expect(brand.locator(".workspace-mark")).toHaveText("a2c");
    await expect
      .poll(() =>
        brand.evaluate((link) => {
          const rail = link
            .closest('[data-slot="sidebar-inner"]')
            ?.getBoundingClientRect();
          const icon = link.querySelector(".workspace-mark")?.getBoundingClientRect();
          if (!rail || !icon) throw new Error("Sidebar logo or rail is missing");
          return Math.abs(icon.x + icon.width / 2 - (rail.x + rail.width / 2));
        }),
      )
      .toBeLessThan(1);
    await nav.getByRole("link", { name: "Overview", exact: true }).hover();
    await expect(page.getByRole("tooltip", { name: "Overview" })).toBeVisible();
    await capture("12-collapsed-navigation");
    await header
      .getByRole("button", { name: "Toggle workspace sidebar" })
      .click();
    await nav.getByRole("link", { name: "Overview", exact: true }).click();
    const importZip = nav.getByRole("button", { name: "Import ZIP", exact: true });
    await importZip.focus();
    await page.keyboard.press("Enter");
    const importer = page.getByRole("dialog", { name: "Import Project" });
    await importer.getByLabel("Project ZIP").setInputFiles({
      name: "service-api-context.zip",
      mimeType: "application/zip",
      buffer: Buffer.from(archiveBytes({ ".a2c/project.md": contextBefore })),
    });
    await importer.getByLabel("Project name").fill("Restored Service API");
    await capture("13-import-project");
    await importer.getByRole("button", { name: "Import and open" }).click();
    await expect(importer).toBeHidden();
    await expect(
      content.getByRole("navigation", { name: "breadcrumb" }),
    ).toContainText("Restored Service API");
    await expect(
      content.getByRole("heading", { name: "project.md" }),
    ).toBeVisible();
    const restoredId = new URL(page.url()).pathname.split("/")[2];
    await expect(page).toHaveURL(server.url + "/projects/" + restoredId + "/context");
    const readActive = async () => (
      await page.request.get(server.url + "/api/active-project")
    ).json();
    await expect.poll(async () => (await readActive()).projectId).toBe(restoredId);
    const restored = await readActive();
    await expect(readFile(join(restored.project, "docs", "notes.md"), "utf8"))
      .rejects.toMatchObject({ code: "ENOENT" });
    expect(
      await readFile(
        join(restored.project, ".a2c", "project.md"),
        "utf8",
      ),
    ).toBe(contextBefore);
    await page.goto(server.url + backupPath.replace(/backup$/, "download"));
    await expect(content.getByRole("tab", { name: "Backup & Restore" })).toHaveAttribute("aria-selected", "true");
    expect(browserErrors).toEqual([]);
  } catch (error) {
    throw new Error(
      `Workspace scenario failed (server exit: ${server.child.exitCode ?? "running"}). ${serverErrors.join("")}`,
      { cause: error },
    );
  } finally {
    await stop(server);
    await rm(root, { recursive: true, force: true });
  }
});
