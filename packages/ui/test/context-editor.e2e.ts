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
  const project = await mkdtemp(join(tmpdir(), "contextant-ui-"));
  const folder = join(project, ".contextant");
  const path = join(folder, "context.md");
  const nestedFile = "context/guides/team/catatan tim é.md";
  const prefix =
    "---\nid: demo\ntype: context\nscope: project\nvisibility: private\nschema_version: 1\nupdated_at: 2026-12-07\n---\n";
  const original = prefix + "# Original heading\n\n**Bold text**\n";
  await mkdir(folder);
  await writeFile(path, original);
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
    new URL("../../contextant/dist/cli.js", import.meta.url),
  );
  const home = join(project, "app-home");
  const registered = spawnSync(process.execPath, [entry, "projects", "--home", home, "--dir", project], { encoding: "utf8", windowsHide: true });
  expect(registered.status, registered.stderr).toBe(0);
  const projectName = basename(project);
  const child = spawn(process.execPath, [entry, "ui", "--port", "0"], {
    stdio: ["ignore", "pipe", "pipe"],
    env: {
      ...process.env,
      CONTEXTANT_HOME: home,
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
    if (message.type() === "error")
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
    await expect(
      page.getByRole("heading", { name: "Original heading" }),
    ).toBeVisible();
    await expect(page.getByRole("button", { name: "Heading 6" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Callout" })).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Impor atau ekspor Markdown" }),
    ).toBeVisible();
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
    await page.getByRole("button", { name: "Visual", exact: true }).click();
    await expect(
      page.getByRole("heading", { name: "Edited heading" }),
    ).toBeVisible();
    const visual = page.getByRole("textbox", { name: "Editor visual" });
    await visual.press("Control+End");
    await visual.press("Enter");
    await visual.pressSequentially("Visual addition");
    await page.getByRole("button", { name: "Markdown", exact: true }).click();
    await expect(markdown).toHaveValue(/Visual addition/);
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
    const originalWithVisualEdits = await readFile(path, "utf8");
    await page.getByRole("button", { name: "Form", exact: true }).click();
    await page.getByLabel("Runtime", { exact: true }).fill("Node.js");
    await page
      .getByLabel("Konvensi", { exact: true })
      .fill("Uji setiap perubahan");
    await page
      .getByLabel("Larangan", { exact: true })
      .fill("Simpan rahasia di luar repo");
    await page.getByLabel("Build", { exact: true }).fill("pnpm build");
    await page.getByLabel("Test", { exact: true }).fill("pnpm test");
    await page.getByRole("button", { name: "Visual", exact: true }).click();
    await expect(
      page.getByRole("heading", { name: "Tech Stack" }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Markdown", exact: true }).click();
    await expect(markdown).toHaveValue(
      /## Restrictions\n\n- Simpan rahasia di luar repo/,
    );
    await page.getByRole("button", { name: "Form", exact: true }).click();
    await expect(page.getByLabel("Test", { exact: true })).toHaveValue(
      "pnpm test",
    );
    await page.getByRole("button", { name: "Tinjau & simpan" }).click();
    await expect(dialog).toContainText("+## Tech Stack");
    await dialog.getByRole("button", { name: "Batal" }).click();
    expect(await readFile(path, "utf8")).toBe(originalWithVisualEdits);
    await page.getByRole("button", { name: "Tinjau & simpan" }).click();
    await dialog.getByRole("button", { name: "Simpan ke disk" }).click();
    await expect(page.getByRole("status")).toContainText("Tersimpan di disk.");
    expect(
      (await readFile(path, "utf8")).startsWith(originalWithVisualEdits),
    ).toBe(true);
    await page.reload();
    await openContext();
    await page.getByRole("button", { name: "Form", exact: true }).click();
    await expect(page.getByLabel("Build", { exact: true })).toHaveValue(
      "pnpm build",
    );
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
      `Browser scenario failed (server exit: ${child.exitCode ?? "running"}). ${serverErrors}`,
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
