import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";

test("edits in both modes and only writes after diff confirmation", async ({
  page,
}) => {
  test.setTimeout(90_000);
  const project = await mkdtemp(join(tmpdir(), "anything2context-ui-"));
  const folder = join(project, ".a2c");
  const path = join(folder, "context.md");
  const nestedFile = "context/guides/team/catatan tim é.md";
  const prefix =
    "---\nid: demo\ntype: context\nscope: project\nvisibility: private\nschema_version: 1\nupdated_at: 2026-12-07\n---\n";
  const original = prefix + "# Original heading\n\n**Bold text**\n";
  await mkdir(folder);
  await writeFile(path, original);
  await mkdir(join(folder, "generated"));
  await writeFile(
    join(folder, "generated", "overview.md"),
    "---\nschema_version: 2\nid: generated/overview\ntype: context\nscope: project\nupdated_at: 2026-12-07\n---\n# Generated project overview\n",
  );
  await writeFile(
    join(folder, "notes.md"),
    prefix.replace("id: demo", "id: notes") + "# Notes heading\n",
  );
  await mkdir(join(folder, "context", "guides", "team"), { recursive: true });
  await writeFile(
    join(folder, nestedFile),
    prefix.replace("id: demo", "id: team-notes") +
      "# Team notes\n\n- [ ] Review\n\n| Role | Owner |\n| --- | --- |\n| UI | Team |\n" +
      "\n```javascript\nconst note = 'local';\n```\n\n```mermaid\nflowchart TD\n  A --> B\n```\n",
  );
  const entry = fileURLToPath(
    new URL("../../anything2context/dist/cli.js", import.meta.url),
  );
  const home = join(project, "app-home");
  const registered = spawnSync(process.execPath, [entry, "projects", "--home", home, "--dir", project], { encoding: "utf8", windowsHide: true });
  expect(registered.status, registered.stderr).toBe(0);
  const projectName = basename(project);
  const child = spawn(process.execPath, [entry, "ui", "--port", "0"], {
    stdio: ["ignore", "pipe", "pipe"],
    env: {
      ...process.env,
      A2C_HOME: home,
      HOME: project,
      USERPROFILE: project,
    },
  });
  const lines = createInterface({ input: child.stdout });
  let serverErrors = "";
  child.stderr.setEncoding("utf8").on("data", (chunk: string) => {
    serverErrors += chunk;
  });
  const pageErrors: string[] = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error" && !message.location().url.endsWith("/favicon.svg"))
      pageErrors.push(message.text() + " " + message.location().url);
  });

  try {
    const [line] = await once(lines, "line", {
      signal: AbortSignal.timeout(5_000),
    });
    const url = /http:\/\/127\.0\.0\.1:\d+/.exec(line)?.[0];
    expect(url).toBeDefined();
    await page.goto(url!);
    const files = page.getByRole("list", { name: "Context files", exact: true });
    const context = files.getByRole("link", { name: "context.md", exact: true });
    const openContext = async () => {
      const projectButton = page
        .getByRole("navigation", { name: "Workspace navigation" })
        .getByRole("button", { name: projectName, exact: true });
      if ((await projectButton.getAttribute("aria-expanded")) !== "true") await projectButton.click();
      const section = page.getByRole("button", { name: "Context", exact: true });
      if ((await section.getAttribute("aria-expanded")) !== "true") await section.click();
      await context.click();
    };
    await openContext();
    await files.getByRole("button", { name: "generated", exact: true }).click();
    await files.getByRole("link", { name: "generated/overview.md", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Generated project overview" })).toBeVisible();
    await context.click();
    await expect(
      page.getByRole("heading", { name: "Original heading" }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Review repository evidence" }),
    ).toHaveCount(0);
    await expect(
      page.getByRole("tab", { name: "Resolved Context" }),
    ).toHaveCount(0);
    await expect(
      page.getByRole("tab", { name: "Enhance Project" }),
    ).toHaveCount(0);
    const enhance = page.getByRole("button", {
      name: "Enhance document",
      exact: true,
    });
    const editor = page.getByRole("region", { name: "Editor konteks" });
    const header = editor.locator("header");
    await expect(page.getByText("Edit instructions owned by this project.")).toHaveCount(0);
    await expect(header.getByRole("heading", { name: "context.md" })).toBeVisible();
    await expect(header.getByText(".a2c/context.md", { exact: true })).toHaveCount(0);
    await expect(header.getByText(/^(project|private|Updated .*?)$/)).toHaveCount(0);
    const footer = editor.locator(".rte-footer");
    await expect(footer.getByText("words", { exact: true })).toBeVisible();
    await expect(footer.getByText("characters", { exact: true })).toBeVisible();
    await expect(footer.getByText("Updated 2026-12-07")).toHaveAttribute(
      "datetime",
      "2026-12-07",
    );
    const modes = editor.getByRole("group", { name: "Mode editor" });
    await expect(enhance).toHaveCount(0);
    await expect(modes.getByRole("button", { name: "Preview" })).toBeVisible();
    const toolbar = page.getByRole("toolbar", { name: "Editor toolbar" });
    const surface = page.getByRole("textbox", { name: "Visual editor" });
    const menu = page.getByRole("menu", { name: "Insert", exact: true });
    const insert = toolbar.getByRole("button", { name: "Insert" });
    await expect(insert).toHaveCSS("width", "72px");
    await expect(toolbar).toHaveCSS("height", "41px");
    await expect(insert).toHaveCSS("height", "32px");
    const more = toolbar.getByRole("button", { name: "More formatting" });
    await expect(toolbar.getByRole("button", { name: "Undo" })).toBeDisabled();
    await expect(toolbar.getByRole("button", { name: "Redo" })).toBeDisabled();
    await expect(toolbar.getByRole("button", { name: "Remove link" })).toHaveCount(0);
    await surface.press("Control+Home");
    const style = toolbar.getByRole("button", { name: /Text style/ });
    await expect(style).toHaveText("Heading 1");
    await style.press("Enter");
    const headingOption = page.getByRole("menuitemradio", { name: "Heading 6" });
    await expect(headingOption).toHaveCSS("height", "32px");
    await headingOption.press("Enter");
    await expect(surface.locator("h6")).toHaveText("Original heading");
    await toolbar.getByRole("button", { name: "Undo" }).click();
    await expect(surface.locator("h1")).toHaveText("Original heading");
    await expect(toolbar.getByRole("button", { name: "Redo" })).toBeEnabled();
    await more.click();
    await expect(page.getByRole("menuitem", { name: "Import or export Markdown" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(more).toBeFocused();
    await insert.click();
    await expect(menu.getByRole("menuitem", { name: "Callout" })).toHaveCSS(
      "height",
      "32px",
    );
    const insertLabels = await menu.locator('[role^="menuitem"]').allTextContents();
    await surface.click();
    await expect(menu).toBeHidden();
    await surface.press("Control+End");
    await expect(toolbar.getByRole("button", { name: "Bold" })).toHaveAttribute("aria-pressed", "true");
    await surface.press("Shift+Home");
    const bubble = page.getByRole("toolbar", { name: "Selection formatting" });
    await expect(bubble.getByRole("button", { name: "Strikethrough" })).toBeVisible();
    await surface.press("Alt+F10");
    await expect(bubble.getByRole("button", { name: "Bold" })).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(bubble).toBeHidden();
    await surface.press("Control+End");
    await surface.press("Enter");
    await surface.pressSequentially("/");
    await expect(menu).toBeVisible();
    expect(await menu.locator('[role^="menuitem"]').allTextContents()).toEqual(insertLabels);
    await page.keyboard.press("ArrowDown");
    await expect(menu.locator("[data-highlighted]")).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(menu).toBeHidden();
    await expect(surface).toContainText("/");
    await surface.press("Backspace");
    await surface.pressSequentially("/");
    await menu.getByRole("menuitem", { name: "Table", exact: true }).click();
    const tableDialog = page.getByRole("dialog", { name: "Insert table" });
    await tableDialog.getByRole("button", { name: "Cancel" }).click();
    await expect(surface).toContainText("/");
    await surface.press("Backspace");
    await surface.pressSequentially("/");
    await menu.getByRole("menuitem", { name: "Table", exact: true }).press("Enter");
    await tableDialog.getByRole("spinbutton", { name: "Rows" }).fill("2");
    await tableDialog.getByRole("spinbutton", { name: "Columns" }).fill("3");
    await tableDialog.getByRole("button", { name: "Insert" }).press("Enter");
    await expect(surface.getByRole("row")).toHaveCount(2);
    await expect(surface.getByRole("columnheader")).toHaveCount(3);
    await insert.click();
    await menu.getByRole("menuitem", { name: "Table", exact: true }).press("ArrowRight");
    await expect(page.getByRole("menuitem", { name: "Insert row above" })).toBeVisible();
    await page.keyboard.press("Escape");
    await toolbar.getByRole("button", { name: "Undo" }).click();
    await expect(surface.getByRole("table")).toHaveCount(0);
    await expect(surface).toContainText("/");
    await surface.press("Control+End");
    await surface.press("Backspace");
    await surface.pressSequentially("/");
    await menu.getByRole("menuitem", { name: "File", exact: true }).click();
    const fileDialog = page.getByRole("dialog", { name: "Insert file" });
    await fileDialog.getByRole("textbox", { name: "File path" }).fill("../lampiran/format baru.pdf");
    await fileDialog.getByRole("button", { name: "Insert" }).click();
    const fileLink = surface.getByRole("link", { name: "format baru.pdf" });
    await expect(fileLink).toHaveAttribute("href", "../lampiran/format%20baru.pdf");
    await surface.press("ArrowLeft");
    await toolbar.getByRole("button", { name: "Remove link" }).click();
    await expect(fileLink).toHaveCount(0);
    await toolbar.getByRole("button", { name: "Undo" }).click();
    await expect(fileLink).toBeVisible();
    await page.getByRole("button", { name: "Markdown", exact: true }).click();
    await expect(editor.locator("footer").getByText("Updated 2026-12-07")).toBeVisible();
    await expect(page.getByRole("textbox", { name: "Isi Markdown" })).toHaveValue(
      /\[format baru\.pdf\]\(\.\.\/lampiran\/format%20baru\.pdf\)/,
    );
    const visualMode = modes.getByRole("button", { name: "Preview" });
    const markdownMode = modes.getByRole("button", { name: "Markdown" });
    await visualMode.click();
    await surface.press("Control+End");
    await surface.press("Enter");
    await surface.pressSequentially(":smile:");
    await expect(surface).toContainText("😄");
    await insert.click();
    await menu.getByRole("menuitem", { name: "Emoji", exact: true }).click();
    await expect(page.getByRole("dialog", { name: "Emoji" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog", { name: "Emoji" })).toHaveCount(0);

    const imageUrl = "https://media.test/diagram.png";
    await page.route(imageUrl, (route) =>
      route.fulfill({ contentType: "image/png", body: Buffer.from(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/l+QAAAAASUVORK5CYII=",
        "base64",
      ) }),
    );
    await insert.click();
    await menu.getByRole("menuitem", { name: "Embed", exact: true }).click();
    await surface.getByRole("button", { name: "Add a YouTube video" }).click();
    await page.getByRole("textbox", { name: "Media URL" }).fill(imageUrl);
    await page.getByRole("button", { name: "Embed", exact: true }).click();
    await markdownMode.click();
    await expect(page.getByRole("textbox", { name: "Isi Markdown" })).toHaveValue(
      /😄[\s\S]*<div data-type="embed" data-node="image" data-uri="https:\/\/media\.test\/diagram\.png"><\/div>/,
    );
    await visualMode.click();
    await expect(surface.locator("iframe")).toHaveCount(0);
    const imageRequest = page.waitForRequest(imageUrl, { timeout: 10_000 });
    await surface.getByRole("button", { name: "Load Image from media.test" }).click();
    await imageRequest;
    await expect(surface.frameLocator("iframe[title=Image]").getByRole("img")).toBeVisible();

    let sends = 0;
    await page.route("**/api/ai/editor/preflight?*", async (route) => {
      const { prompt } = route.request().postDataJSON() as { prompt: string };
      await route.fulfill({ json: {
        token: "editor-fixture",
        endpoint: "http://127.0.0.1:11434/v1",
        payload: { model: "fixture", messages: [{ role: "user", content: prompt }] },
      } });
    });
    await page.route("**/api/ai/proposal/editor-fixture?*", async (route) => {
      if (route.request().method() === "DELETE") {
        await route.fulfill({ status: 204 });
        return;
      }
      sends++;
      await route.fulfill({ json: { text: "Suggested paragraph." } });
    });
    await surface.press("Control+Home");
    await surface.press("Shift+End");
    const selectionToolbar = page.getByRole("toolbar", {
      name: "Selection formatting",
    });
    await expect(selectionToolbar).toBeVisible();
    await expect(
      selectionToolbar.getByRole("button", { name: "Enhance selection" }),
    ).toHaveCount(0);
    await selectionToolbar.getByRole("button", { name: "Ask AI" }).click();
    const ask = page.getByRole("dialog", { name: "Ask AI" });
    await ask.getByRole("menuitem", { name: "Improve writing", exact: true }).click({ timeout: 10_000 });
    const approval = page.getByRole("alertdialog", { name: "Review AI request" });
    await expect(approval.getByRole("region", { name: "Outgoing messages" })).toContainText("Improve the writing");
    expect(sends).toBe(0);
    await approval.getByRole("button", { name: "Approve and send" }).click();
    await expect(surface.locator(".ext-ai-preview")).toContainText("Suggested paragraph.");
    await ask.getByRole("menuitem", { name: /^Accept/ }).click({ timeout: 10_000 });
    await expect(surface.locator(".ext-ai-preview")).toHaveCount(0);
    await expect(surface).toContainText("Suggested paragraph.");
    expect(sends).toBe(1);
    expect(await readFile(path, "utf8")).toBe(original);
    await markdownMode.click();
    await expect(enhance).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: "Enhance selection" }),
    ).toHaveCount(0);
    await page.reload();
    await openContext();
    const notes = files.getByRole("link", { name: "notes.md", exact: true });
    const guides = files.getByRole("button", { name: "guides", exact: true });
    const teamNotes = files.getByRole("link", {
      name: nestedFile,
      exact: true,
    });
    await expect(context).toHaveAttribute("aria-current", "page");
    await expect(guides).toHaveAttribute("aria-expanded", "false");
    await guides.click();
    await files.getByRole("button", { name: "team", exact: true }).click();
    await teamNotes.click();
    await expect(
      page.getByRole("heading", { name: "Team notes" }),
    ).toBeVisible();
    await expect(teamNotes).toHaveAttribute("aria-current", "page");
    const nestedUrl = new URL(page.url());
    expect(nestedUrl.pathname).toMatch(/^\/projects\/[^/]+\/context$/);
    expect(nestedUrl.searchParams.get("file")).toBe(nestedFile);
    await page.reload();
    await expect(page.getByRole("heading", { name: "Team notes" })).toBeVisible();
    await expect(teamNotes).toHaveAttribute("aria-current", "page");
    await notes.click();
    await expect(
      page.getByRole("heading", { name: "Notes heading" }),
    ).toBeVisible();
    await page.evaluate(() => history.back());
    await expect(page).toHaveURL(nestedUrl.toString());
    await page.evaluate(() => history.forward());
    await expect(page.getByRole("heading", { name: "Notes heading" })).toBeVisible();
    await context.click();
    await page.getByRole("button", { name: "Markdown", exact: true }).click();
    const markdown = page.getByRole("textbox", { name: "Isi Markdown" });
    await expect(markdown).toHaveValue("# Original heading\n\n**Bold text**\n");
    await markdown.fill("# Edited heading\n\n**Styled content**\n");
    await notes.click();
    const unsaved = page.getByRole("alertdialog", { name: "Unsaved Changes" });
    await expect(unsaved).toBeVisible();
    await unsaved.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(markdown).toHaveValue(/Styled content/);
    const draftUrl = page.url();
    await page.evaluate(() => history.back());
    await expect(unsaved).toBeVisible();
    await unsaved.getByRole("button", { name: "Save", exact: true }).click();
    await page.getByRole("alertdialog", { name: "Tinjau perubahan" })
      .getByRole("button", { name: "Batal" }).click();
    await expect(page).toHaveURL(draftUrl);
    await expect(markdown).toHaveValue(/Styled content/);
    expect(await readFile(path, "utf8")).toBe(original);
    await expect(
      page.getByText("Draf belum disimpan", { exact: true }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Preview", exact: true }).click();
    await expect(
      page.getByRole("heading", { name: "Edited heading" }),
    ).toBeVisible();
    const visual = page.getByRole("textbox", { name: "Visual editor" });
    await visual.press("Control+End");
    await visual.press("Enter");
    await visual.pressSequentially("Visual addition");
    await page.getByRole("button", { name: "Markdown", exact: true }).click();
    await expect(markdown).toHaveValue(/Visual addition/);
    await markdown.fill(
      `${(await markdown.inputValue()).trimEnd()}\n\nH2O\n\nx2\n\nNested<sup>1**2**3</sup>\n`,
    );
    await page.getByRole("button", { name: "Preview", exact: true }).click();
    await visual.getByText("H2O", { exact: true }).click();
    await visual.press("End");
    await visual.press("ArrowLeft");
    await visual.press("Shift+ArrowLeft");
    await more.click();
    await page.getByRole("menuitemcheckbox", { name: /^Subscript/ }).click();
    await expect(visual.locator("sub")).toHaveText("2");
    await page.keyboard.press("Escape");
    await visual.getByText("x2", { exact: true }).click();
    await visual.press("End");
    await visual.press("Shift+ArrowLeft");
    await more.click();
    await page.getByRole("menuitemcheckbox", { name: /^Superscript/ }).click();
    const exponent = visual
      .locator("p")
      .filter({ hasText: /^x2$/ })
      .locator("sup");
    const nestedBold = visual.locator("sup strong, strong sup");
    await expect(exponent).toHaveText("2");
    await expect(nestedBold).toHaveText("2");
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "Markdown", exact: true }).click();
    await expect(markdown).toHaveValue(/H<sub>2<\/sub>O\s+x<sup>2<\/sup>/);
    await page.getByRole("button", { name: "Tinjau & simpan" }).click();
    const dialog = page.getByRole("alertdialog");
    await expect(dialog).toContainText("+# Edited heading");
    await expect(dialog).toContainText("+**Visual addition**");
    await dialog.getByRole("button", { name: "Batal" }).click();
    expect(await readFile(path, "utf8")).toBe(original);
    await page.getByRole("button", { name: "Tinjau & simpan" }).click();
    await dialog.getByRole("button", { name: "Simpan ke disk" }).click();
    await expect(page.getByRole("status")).toContainText("Tersimpan di disk.");
    expect(await readFile(path, "utf8")).toContain(prefix + "# Edited heading");
    await page.reload();
    await openContext();
    await expect(
      page.getByRole("heading", { name: "Edited heading" }),
    ).toBeVisible();
    await expect(page.getByText("Visual addition")).toBeVisible();
    await expect(visual.locator("sub")).toHaveText("2");
    await expect(exponent).toHaveText("2");
    await expect(nestedBold).toHaveText("2");
    await expect(
      page.getByRole("button", { name: "Form", exact: true }),
    ).toHaveCount(0);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole("button", { name: "Toggle workspace sidebar" }).click();
    if ((await guides.getAttribute("aria-expanded")) !== "true") await guides.click();
    const team = files.getByRole("button", { name: "team", exact: true });
    if ((await team.getAttribute("aria-expanded")) !== "true") await team.click();
    await teamNotes.click();
    await expect(
      page.getByRole("heading", { name: "Team notes" }),
    ).toBeVisible();
    await expect(page.getByRole("table")).toContainText("Owner");
    await expect(
      page.locator(".ProseMirror pre span[style]").first(),
    ).toBeVisible();
    await expect(page.locator(".ext-mermaid-svg svg").first()).toBeVisible();
    await expect(toolbar.getByRole("button", { name: "Checklist" })).toHaveCount(0);
    await more.press("Enter");
    const overflow = page.getByRole("menu", { name: "More formatting" });
    await expect(overflow).toBeVisible();
    await expect(overflow.getByRole("menuitemcheckbox", { name: /Checklist/ })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(insert).toBeVisible();
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Emulation.setTouchEmulationEnabled", { enabled: true });
    await surface.focus();
    await page.evaluate(() => {
      const viewport = window.visualViewport!;
      Object.defineProperty(viewport, "height", { configurable: true, value: window.innerHeight - 280 });
      viewport.dispatchEvent(new Event("resize"));
    });
    await expect(toolbar).toHaveAttribute("data-docked", "keyboard");
    const dockGap = await toolbar.evaluate((element) =>
      window.visualViewport!.height + window.visualViewport!.offsetTop - element.getBoundingClientRect().bottom,
    );
    expect(Math.abs(dockGap)).toBeLessThan(1);
    await page.evaluate(() => {
      const viewport = window.visualViewport!;
      Reflect.deleteProperty(viewport, "height");
      viewport.dispatchEvent(new Event("resize"));
    });
    await cdp.send("Emulation.setTouchEmulationEnabled", { enabled: false });
    await cdp.detach();
    await expect(toolbar).not.toHaveAttribute("data-docked", "true");
    await page.getByRole("checkbox").check();
    await page.getByRole("button", { name: "Markdown", exact: true }).click();
    await expect(
      page.getByRole("textbox", { name: "Isi Markdown" }),
    ).toHaveValue(/\[x\] Review/);
    await page.evaluate(() => history.back());
    await unsaved.getByRole("button", { name: "Discard", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Edited heading" })).toBeVisible();
    await page.evaluate(() => history.forward());
    await expect(page).toHaveURL(nestedUrl.toString());
    await expect(page.getByRole("checkbox")).not.toBeChecked();
    const missingUrl = new URL(nestedUrl);
    missingUrl.searchParams.set("file", "context/missing.md");
    await page.goto(missingUrl.toString());
    await expect(page.getByRole("heading", { name: "Context document unavailable" })).toBeVisible();
    await page.getByRole("button", { name: "Open Context Editor" }).click();
    await expect(page).toHaveURL(nestedUrl.origin + nestedUrl.pathname);
    expect(pageErrors).toEqual([]);
  } catch (error) {
    throw new Error(
      `Browser scenario failed (server exit: ${child.exitCode ?? "running"}). ${serverErrors}\n${pageErrors.join("\n")}`,
      { cause: error },
    );
  } finally {
    lines.close();
    if (child.exitCode === null && child.signalCode === null) {
      const exited = once(child, "exit");
      child.kill();
      await exited;
    }
    await rm(project, { recursive: true, force: true });
  }
});
