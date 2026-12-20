import { createServer } from "node:http";
import { execFileSync, spawn } from "node:child_process";
import { createServer as createSecureServer } from "node:https";
import { existsSync } from "node:fs";
import { once } from "node:events";
import {
  mkdir,
  mkdtemp,
  readFile,
  rename,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { expect, test, type Locator } from "@playwright/test";
import { archiveText } from "../../storage/test/archive-fixture.js";

test("workspace shell manages two isolated projects and preserves the active project across restart", async ({
  page,
}, info) => {
  test.setTimeout(120_000);
  const root = await mkdtemp(join(tmpdir(), "contextant-workspace-"));
  const home = join(root, ".contextant");
  const first = join(root, "service-api");
  const second = join(root, "web-client");
  const relocated = join(root, "web-client-moved");
  await Promise.all([mkdir(first), mkdir(second)]);
  await writeFile(join(first, "README.md"), "# Existing API source");
  const cli = fileURLToPath(
    new URL("../../contextant/dist/cli.js", import.meta.url),
  );
  const serverErrors: string[] = [];
  const browserErrors: string[] = [];
  page.on("pageerror", (e) => browserErrors.push(e.message));
  page.on("response", (response) => {
    if (response.status() >= 500)
      browserErrors.push(response.status() + " " + response.url());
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
  async function add(path: string, name: string, browse = false) {
    await nav.getByRole("button", { name: "Add Project", exact: true }).click();
    await page.getByRole("menuitem", { name: "Add local project" }).click();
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
    await expect(
      content.getByRole("heading", { name: "Add your first project" }),
    ).toBeVisible();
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
    expect(await readFile(join(first, ".contextant/profile.local.yaml"), "utf8")).toContain("profile: debugging");
    await expect(profilePicker).toHaveValue("debugging");
    await projectPage("Service API", "Overview");
    const openContextEditor = async (name: string) => {
      if (!(await group(name).isVisible())) await nav.getByRole("button", { name, exact: true }).click();
      await group(name).getByRole("button", { name: "Context actions", exact: true }).click();
      await page.getByRole("menuitem", { name: "Open Context Editor" }).click();
    };
    const firstGroup = group("Service API");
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
    await expect(firstGroup.getByRole("link", { name: "context/project.md", exact: true })).toBeVisible();
    await firstGroup.getByRole("button", { name: "Context", exact: true }).click();
    await expect(firstGroup.getByRole("link", { name: "context/project.md", exact: true })).toBeHidden();
    await firstGroup.getByRole("button", { name: "Context actions", exact: true }).click();
    await page.getByRole("menuitem", { name: "New Folder" }).click();
    const folderDialog = page.getByRole("dialog", { name: "New Context Folder" });
    await folderDialog.getByLabel("Folder name").fill("backend");
    await folderDialog.getByRole("button", { name: "Create Folder" }).click();
    const folder = firstGroup.getByRole("button", { name: "backend", exact: true });
    const folderOffsets = await rowOffsets(folder);
    const fileOffsets = await rowOffsets(firstGroup.getByRole("link", {
      name: "context/project.md",
      exact: true,
    }));
    expect(folderOffsets.chevron).toBeLessThan(folderOffsets.icon);
    expect(folderOffsets.icon).toBe(fileOffsets.icon);
    expect(folderOffsets.label).toBe(fileOffsets.label);
    await firstGroup.getByRole("button", { name: "backend folder actions" }).click();
    await page.getByRole("menuitem", { name: "New Document" }).click();
    const create = page.getByRole("dialog", { name: "New Context Document" });
    await create.getByLabel("Document name").fill("api-architecture");
    await create.getByRole("button", { name: "Create Document" }).click();
    await expect(
      page.getByRole("heading", { name: "api architecture", exact: true }),
    ).toBeVisible();
    await firstGroup.getByRole("link", { name: "context/project.md", exact: true }).click();
    await expect(content.getByRole("heading", { name: "Project Context", exact: true })).toBeVisible();
    await firstGroup.getByRole("link", { name: "context/backend/api-architecture.md", exact: true }).click();
    await expect(content.getByRole("heading", { name: "api architecture", exact: true })).toBeVisible();
    await add(second, "Web Client");
    await header
      .getByRole("link", { name: "Workspace", exact: true })
      .click();
    await expect(content.getByLabel("Workspace statistics")).toContainText(
      "Registered projects",
    );
    await expect(content.getByRole("article")).toHaveCount(2);
    await capture("04-workspace-overview");
    await openContextEditor("Web Client");
    await expect(
      page.getByRole("heading", { name: "Project Context", exact: true }),
    ).toBeVisible();
    await expect(
      group("Web Client").getByRole("link", {
        name: "context/backend/api-architecture.md",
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
              content: JSON.stringify({
                edits: [text],
                summary: "Copy edit",
                recommendations: ["Review the rollout checklist."],
                warnings: [],
                conflicts: [],
              }),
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
      const config = join(home, "ai", "providers.yaml");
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
          JSON.stringify({
            schema_version: 1,
            settings: {
              ai: {
                policy: external ? "ask" : "local-only",
                provider: "fixture",
                model: "fixture",
                providers: { fixture: { endpoint } },
              },
            },
          }),
        );
        await content.getByRole("button", { name: "Enhance document" }).click();
        await expect(
          content.getByText(endpoint, { exact: false }),
        ).toBeVisible();
        await expect(
          content.getByRole("heading", { name: "Review AI request" }),
        ).toBeVisible();
        await expect(
          content.getByRole("region", { name: "Outgoing messages" }),
        ).toContainText("Document excerpt");
        await content.getByRole("button", { name: "Approve and send" }).click();
        await expect(content.getByLabel("Diff for change 1")).toContainText(
          text,
        );
        await expect(
          content.getByText("Review the rollout checklist."),
        ).toBeVisible();
        if (!external) {
          await content.getByRole("button", { name: "Regenerate" }).click();
          await expect(
            content.getByRole("heading", { name: "Review AI request" }),
          ).toBeVisible();
          await content
            .getByRole("button", { name: "Approve and send" })
            .click();
          await expect(content.getByLabel("Diff for change 1")).toContainText(
            text,
          );
        }
        const include = content.getByRole("checkbox", {
          name: "Include change 1",
        });
        await include.uncheck();
        await expect(
          content.getByRole("button", { name: "Apply selected changes" }),
        ).toBeDisabled();
        await include.check();
        await expect(
          content.getByRole("button", { name: "Apply reviewed changes" }),
        ).toBeVisible();
        const target = join(second, ".contextant/context/project.md");
        expect(await readFile(target, "utf8")).not.toContain(text);
        await content
          .getByRole("button", { name: "Apply reviewed changes" })
          .click();
        await expect.poll(() => readFile(target, "utf8")).toContain(text);
        await expect(
          page.getByText("Enhanced document saved", { exact: true }).last(),
        ).toBeVisible();
        if (!external) {
          const rootPath = "context/project.md";
          const childPath = "context/backend/api-architecture.md";
          const child = join(first, ".contextant", childPath);
          const childSource = await readFile(child, "utf8");
          await writeFile(child, childSource + "\nDescribe the backend API.\n");
          const skippedPath = "context/backend/legacy/notes.md";
          const skipped = join(first, ".contextant", skippedPath);
          const skippedSource = childSource
            .replace("id: backend/api-architecture", "id: legacy-notes")
            .replace("# api architecture", "# Legacy notes");
          await mkdir(join(first, ".contextant", "context", "backend", "legacy"));
          await writeFile(skipped, skippedSource);

          await firstGroup.getByRole("button", { name: "Context actions" }).click();
          await page.getByRole("menuitem", { name: "Enhance Project Context" }).click();
          const documents = content.getByRole("region", { name: "Project Context documents" });
          await expect(documents.getByRole("listitem")).toHaveText([
            rootPath,
            childPath,
            skippedPath,
          ]);
          await documents.getByRole("button", { name: "Review project documents" }).click();

          for (const path of [rootPath, childPath]) {
            const file = join(first, ".contextant", path);
            const original = await readFile(file, "utf8");
            const progress = content.getByRole("region", { name: "Project enhancement progress" });
            await expect(progress.getByRole("heading", { name: path })).toBeVisible();
            await progress.getByRole("button", { name: "Enhance document" }).click();
            await expect(progress.getByRole("heading", { name: "Review AI request" })).toBeVisible();
            await expect(progress.getByRole("region", { name: "Outgoing messages" })).toContainText(
              path === rootPath ? "Describe project instructions here." : "Describe the backend API.",
            );
            await progress.getByRole("button", { name: "Approve and send" }).click();
            await expect(progress.getByLabel("Diff for change 1")).toContainText(text);
            expect(await readFile(file, "utf8")).toBe(original);
            await progress.getByRole("button", { name: "Apply reviewed changes" }).click();
            await expect.poll(() => readFile(file, "utf8")).toContain(text);
          }
          await expect(content.getByRole("heading", { name: skippedPath })).toBeVisible();
          await content.getByRole("button", { name: "Skip document" }).click();
          await expect(content.getByRole("heading", { name: "Project enhancement complete" })).toBeVisible();
          await expect(content.getByText("2 saved, 1 skipped.")).toBeVisible();
          expect(await readFile(skipped, "utf8")).toBe(skippedSource);
          await openContextEditor("Web Client");
        }
      } finally {
        model.closeAllConnections();
        await new Promise<void>((r) => model.close(() => r()));
        await rm(config, { force: true });
      }
    }
    await content
      .getByRole("button", { name: "Review repository evidence" })
      .click();
    await expect(
      content.getByRole("heading", { name: "Repository evidence" }),
    ).toBeVisible();
    await content
      .getByRole("button", { name: "Suggest Memory Bank update" })
      .click();
    await expect(
      content.getByRole("textbox", { name: "Isi Markdown" }),
    ).toHaveValue(/Memory Bank/);
    await content.getByRole("button", { name: "Buang draf" }).click();
    await content
      .getByRole("button", { name: "Markdown", exact: true })
      .click();
    await content
      .getByRole("textbox", { name: "Isi Markdown" })
      .fill("# Web Client instructions\n");
    const webGroup = group("Web Client");
    await webGroup.getByRole("button", { name: "Context actions", exact: true }).click();
    await page.getByRole("menuitem", { name: "New Folder" }).click();
    await folderDialog.getByLabel("Folder name").fill("notes");
    await folderDialog.getByRole("button", { name: "Create Folder" }).click();
    await expect(webGroup.getByRole("button", { name: "notes", exact: true })).toBeVisible();
    await expect(content.getByRole("textbox", { name: "Isi Markdown" })).toHaveValue("# Web Client instructions\n");
    const backendDocument = firstGroup.getByRole("link", {
      name: "context/backend/api-architecture.md",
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
        join(second, ".contextant", "context", "project.md"),
        "utf8",
      ),
    ).toContain("Web Client instructions");
    expect(
      await readFile(
        join(first, ".contextant", "context", "project.md"),
        "utf8",
      ),
    ).not.toContain("Web Client instructions");
    await content
      .getByRole("tab", { name: "Resolved Context", exact: true })
      .click();
    await expect(
      content.getByLabel("Resolved Markdown", { exact: true }),
    ).toContainText("api architecture");
    await capture("06-resolved-context");
    await firstGroup.getByRole("button", { name: "Context actions", exact: true }).click();
    await page.getByRole("menuitem", { name: "New Folder", exact: true }).click();
    await folderDialog.getByLabel("Folder name").fill("scratch");
    await folderDialog.getByRole("button", { name: "Create Folder" }).click();
    await firstGroup.getByRole("button", { name: "scratch folder actions" }).click();
    await page.getByRole("menuitem", { name: "New Document", exact: true }).click();
    await create.getByLabel("Document name").fill("temporary");
    await create.getByRole("button", { name: "Create Document" }).click();
    await expect(content.getByRole("heading", { name: "temporary", exact: true })).toBeVisible();
    const documentActions = (path: string) =>
      firstGroup.getByRole("button", { name: `Actions for ${path}`, exact: true });
    const itemAction = (name: "Rename" | "Delete") =>
      page.getByRole("menuitem", { name, exact: true });
    const originalActions = documentActions("context/scratch/temporary.md");
    await content.getByRole("button", { name: "Markdown", exact: true }).click();
    const draft = content.getByRole("textbox", { name: "Isi Markdown" });
    await draft.fill("# Unsaved scratch");
    await originalActions.press("Enter");
    await itemAction("Rename").press("Enter");
    await unsaved.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(draft).toHaveValue("# Unsaved scratch");
    await originalActions.click();
    await itemAction("Delete").click();
    await unsaved.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(draft).toHaveValue("# Unsaved scratch");
    await content.getByRole("button", { name: "Buang draf" }).click();

    await originalActions.click();
    await itemAction("Rename").click();
    const renameDocument = page.getByRole("dialog", { name: "Rename Context Document" });
    await expect(renameDocument.getByLabel("Document name")).toHaveValue("temporary");
    await renameDocument.getByLabel("Document name").fill("renamed.md");
    await expect(renameDocument.getByText(".contextant/context/scratch/renamed.md", { exact: true })).toBeVisible();
    await renameDocument.getByRole("button", { name: "Rename Document" }).click();
    await expect(page).toHaveURL(/file=context%2Fscratch%2Frenamed\.md$/);
    await expect(content.getByRole("heading", { name: "temporary", exact: true })).toBeVisible();
    await expect(originalActions).toHaveCount(0);

    await firstGroup.getByRole("button", { name: "scratch folder actions" }).click();
    await itemAction("Rename").click();
    const renameFolder = page.getByRole("dialog", { name: "Rename Context Folder" });
    await renameFolder.getByLabel("Folder name").fill("archive");
    await renameFolder.getByRole("button", { name: "Rename Folder" }).click();
    await expect(page).toHaveURL(/file=context%2Farchive%2Frenamed\.md$/);
    await expect(content.getByRole("heading", { name: "temporary", exact: true })).toBeVisible();

    const renamedActions = documentActions("context/archive/renamed.md");
    await renamedActions.click();
    await itemAction("Delete").click();
    const deleteDocument = page.getByRole("alertdialog", { name: "Delete Context document?" });
    await expect(deleteDocument).toContainText(".contextant/context/archive/renamed.md");
    await capture("06-delete-context");
    await deleteDocument.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(renamedActions).toBeVisible();
    await renamedActions.click();
    await itemAction("Delete").click();
    await deleteDocument.getByRole("button", { name: "Delete document", exact: true }).click();
    await expect(renamedActions).toHaveCount(0);
    await expect(content.getByRole("heading", { name: "Project Context", exact: true })).toBeVisible();
    const archiveActions = firstGroup.getByRole("button", { name: "archive folder actions" });
    await archiveActions.click();
    await itemAction("Delete").click();
    const deleteFolder = page.getByRole("alertdialog", { name: "Delete Context folder?" });
    await expect(deleteFolder).toContainText("all its contents");
    await deleteFolder.getByRole("button", { name: "Delete folder", exact: true }).click();
    await expect(archiveActions).toHaveCount(0);

    await documentActions("context/project.md").click();
    await itemAction("Rename").click();
    await renameDocument.getByLabel("Document name").fill("project-notes");
    await renameDocument.getByRole("button", { name: "Rename Document" }).click();
    await expect(page).toHaveURL(/file=context%2Fproject-notes\.md$/);
    await expect(content.getByRole("heading", { name: "Project Context", exact: true })).toBeVisible();
    await documentActions("context/project-notes.md").click();
    await itemAction("Rename").click();
    await renameDocument.getByLabel("Document name").fill("project");
    await renameDocument.getByRole("button", { name: "Rename Document" }).click();
    await expect(page).toHaveURL(/file=context%2Fproject\.md$/);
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
      .fill("CONTEXTANT_TEST_KEY");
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
      await readFile(join(home, "ai", "providers.yaml"), "utf8"),
    ).toContain("CONTEXTANT_TEST_KEY");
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
      readFile(join(first, ".contextant/config.yaml"), "utf8"),
    ).resolves.toContain("inherit_global: true");
    await page.getByRole("button", { name: "Back to settings" }).click();
    await expect(inherit).not.toBeChecked();
    await content.getByRole("button", { name: "Review changes" }).click();
    await page.getByRole("button", { name: "Save Configuration" }).click();
    await expect
      .poll(() => readFile(join(first, ".contextant/config.yaml"), "utf8"))
      .toContain("inherit_global: false");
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
      await readFile(join(first, ".contextant/ai.yaml"), "utf8"),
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
    await expect.poll(() => readFile(join(first, ".contextant/ai.yaml"), "utf8")).not.toContain("local-model");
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
    await content.getByRole("tab", { name: "Export", exact: true }).click();
    const download = content.getByRole("button", { name: "Download ZIP" });
    await expect(download).toBeVisible();
    const contextPath = join(first, ".contextant", "context", "project.md");
    const contextBefore = await readFile(contextPath, "utf8");
    const docs = join(first, "docs");
    await mkdir(docs);
    await writeFile(join(docs, "notes.md"), "# Notes");
    const skills = join(first, ".contextant", "skills", "fixture");
    await mkdir(skills, { recursive: true });
    await writeFile(
      join(skills, "SKILL.md"),
      "---\nname: fixture\ndescription: Download test\n---\n# Skill",
    );
    await page.setViewportSize({ width: 375, height: 812 });
    await page.getByRole("button", { name: "Use dark theme" }).click();
    await expect(download).toBeVisible();
    await expect
      .poll(() =>
        content.evaluate(
          (element) => element.scrollWidth - element.clientWidth,
        ),
      )
      .toBe(0);
    await capture("08-export-mobile-dark");
    await page.setViewportSize(viewport);
    await page.getByRole("button", { name: "Use light theme" }).click();
    const pendingDownload = page.waitForEvent("download");
    await download.focus();
    await page.keyboard.press("Enter");
    const archive = await pendingDownload;
    expect(archive.suggestedFilename()).toBe("service-api-context.zip");
    await expect(content.getByText("ZIP download started.")).toBeVisible();
    const zipContents = await readFile((await archive.path())!);
    const files = archiveText(zipContents);
    expect(files[".contextant/context/project.md"]).toBe(contextBefore);
    expect(files[".contextant/skills/fixture/SKILL.md"]).toContain("# Skill");
    expect(files["README.md"]).toBe("# Existing API source");
    expect(files["docs/notes.md"]).toBe("# Notes");
    expect(files[".contextant/config.yaml"]).toBeUndefined();
    expect(await readFile(contextPath, "utf8")).toBe(contextBefore);
    await expect(readFile(join(first, "AGENTS.md"))).rejects.toMatchObject({
      code: "ENOENT",
    });
    const blocked = join(docs, "blocked.md");
    await writeFile(
      blocked,
      'api_key = "sk-proj-abcdefghijklmnopqrstuvwxyz123456"',
    );
    const pendingSafeDownload = page.waitForEvent("download");
    await download.click();
    const safeArchive = await pendingSafeDownload;
    await expect(content.getByRole("status").filter({ hasText: "ZIP" })).toHaveText(
      "ZIP download started. Skipped 1 Markdown file with possible secrets.",
    );
    const safeFiles = archiveText(await readFile((await safeArchive.path())!));
    expect(safeFiles).toEqual(files);
    await rm(blocked);

    await projectPage("Web Client", "Overview");
    const webRoute = new URL(page.url()).pathname;
    await stop(server);
    server = await start();
    await page.goto(server.url);
    await expect(content.getByRole("heading", { name: "Overview", exact: true })).toBeVisible();
    await expect(content.getByText("Last opened", { exact: true })).toBeVisible();
    await page.goto(server.url + webRoute);
    await expect(
      content.getByRole("heading", { name: "Web Client", exact: true }),
    ).toBeVisible();
    await expect(group("Web Client")).toBeVisible();
    await webGroup.getByRole("button", { name: "Context", exact: true }).click();
    await expect(webGroup.getByRole("button", { name: "notes", exact: true })).toBeVisible();
    const menu = nav.getByRole("button", { name: "Actions for Web Client" });
    await menu.focus();
    await page.keyboard.press("Enter");
    await expect(
      page.getByRole("menuitem", { name: "Rename Project" }),
    ).toBeVisible();
    await page.getByRole("menuitem", { name: "Rename Project" }).click();
    const renamer = page.getByRole("dialog", { name: "Rename Project" });
    await renamer.getByLabel("Project name").fill("Web Workspace");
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
    await rename(second, relocated);
    await nav
      .getByRole("button", { name: "Actions for Web Workspace" })
      .click();
    await page.getByRole("menuitem", { name: "Relocate Project" }).click();
    const mover = page.getByRole("dialog", { name: "Relocate Project" });
    await mover.getByLabel("New local directory").fill(relocated);
    await mover.getByRole("button", { name: "Relocate Project" }).click();
    await expect(content.getByText(relocated, { exact: true })).toBeVisible();
    await expect(page).toHaveURL(server.url + webRoute);
    const active = await (
      await page.request.get(server.url + "/api/active-project")
    ).json();
    expect(active.projectId).toBe(stable);
    expect(active.project).toBe(relocated);
    await nav
      .getByRole("button", { name: "Actions for Web Workspace" })
      .click();
    await page
      .getByRole("menuitem", { name: "Remove from Contextant" })
      .click();
    await page
      .getByRole("dialog", { name: "Remove from Contextant" })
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
        join(relocated, ".contextant", "context", "project.md"),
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
    await nav.getByRole("link", { name: "Overview", exact: true }).hover();
    await expect(page.getByRole("tooltip", { name: "Overview" })).toBeVisible();
    await capture("12-collapsed-navigation");
    await header
      .getByRole("button", { name: "Toggle workspace sidebar" })
      .click();
    const addMenu = nav.getByRole("button", {
      name: "Add a project",
      exact: true,
    });
    await addMenu.focus();
    await page.keyboard.press("Enter");
    await page.getByRole("menuitem", { name: "Import ZIP" }).click();
    const importer = page.getByRole("dialog", { name: "Import Project" });
    await importer.getByLabel("Project ZIP").setInputFiles({
      name: "service-api-context.zip",
      mimeType: "application/zip",
      buffer: zipContents,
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
    expect(
      await readFile(join(restored.project, "docs", "notes.md"), "utf8"),
    ).toBe("# Notes");
    expect(
      await readFile(
        join(restored.project, ".contextant", "context", "project.md"),
        "utf8",
      ),
    ).toBe(contextBefore);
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
