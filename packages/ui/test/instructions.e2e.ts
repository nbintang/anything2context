import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";

test("creates, edits and trashes project instructions after review", async ({
  page,
}) => {
  test.setTimeout(60_000);
  const pageErrors: string[] = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  const fixture = await mkdtemp(join(tmpdir(), "a2c-instructions-ui-"));
  const root = join(fixture, "project");
  const home = join(fixture, "app");
  const cli = fileURLToPath(
    new URL("../../anything2context/dist/cli.js", import.meta.url),
  );
  await mkdir(root);
  const path = join(root, "AGENTS.md");
  await writeFile(path, "# Existing instructions\n");
  const rules = join(root, ".cursor", "rules");
  await mkdir(rules, { recursive: true });
  const metadata = "---\nglobs: '**/*.ts'\n---\n";
  await writeFile(join(rules, "typescript.mdc"), metadata + "# TypeScript\n");
  const registered = spawnSync(
    process.execPath,
    [cli, "init", "--home", home, "--dir", root],
    { encoding: "utf8" },
  );
  expect(registered.status, registered.stderr).toBe(0);
  const child = spawn(
    process.execPath,
    [cli, "ui", "--home", home, "--port", "0"],
    { stdio: ["ignore", "pipe", "pipe"] },
  );
  const lines = createInterface({ input: child.stdout });
  try {
    const [line] = await once(lines, "line", {
      signal: AbortSignal.timeout(8000),
    });
    const url = String(line).match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];
    expect(url).toBeTruthy();
    await page.goto(url!);
    await page
      .getByRole("navigation", { name: "Workspace navigation" })
      .getByRole("button", { name: "project", exact: true })
      .click();
    await page.getByRole("link", { name: "Instructions", exact: true }).click();
    const files = page.getByRole("list", { name: "Instruction files" });
    await expect(files.getByRole("link")).toHaveCount(2);
    const inventory = page.getByRole("region", {
      name: "Project instructions",
    });
    await expect(inventory.getByRole("textbox")).toHaveCount(0);
    await expect(inventory.getByRole("combobox")).toHaveCount(0);
    await expect(
      inventory.getByRole("button", { name: "Create draft" }),
    ).toHaveCount(0);
    await files.getByRole("link", { name: "AGENTS.md", exact: true }).click();
    await expect(page).toHaveURL(/instructions\?file=AGENTS\.md$/);
    await expect(files).toHaveCount(0);
    const detail = page.getByRole("region", { name: "Instruction details" });
    const visual = detail.getByRole("textbox", { name: "Visual editor" });
    const save = detail.getByRole("button", { name: "Save", exact: true });
    const edit = detail.getByRole("button", { name: "Edit", exact: true });
    await expect(visual.getByRole("heading")).toHaveText(
      "Existing instructions",
    );
    await expect(visual).toHaveAttribute("contenteditable", "false");
    await edit.click();
    await expect(
      detail.getByRole("toolbar", { name: "Editor toolbar" }),
    ).toBeVisible();
    await expect(detail.getByRole("combobox")).toHaveCount(0);
    await expect(
      detail.getByRole("button", { name: "Review changes" }),
    ).toHaveCount(0);
    await expect(save).toBeDisabled();
    await visual.getByRole("heading").click();
    await page.keyboard.press("End");
    await page.keyboard.type(" updated");
    await detail.getByRole("button", { name: "Markdown", exact: true }).click();
    const raw = detail.getByRole("textbox", { name: "Instruction Markdown" });
    await expect(raw).toHaveValue("# Existing instructions updated\n");
    await raw.fill("# Reviewed instructions\n");
    await detail.getByRole("button", { name: "Preview", exact: true }).click();
    await expect(visual.getByRole("heading")).toHaveText(
      "Reviewed instructions",
    );
    await save.click();
    const review = page.getByRole("dialog", { name: "Save instructions?" });
    await expect(review).toContainText("+# Reviewed instructions");
    await review.getByRole("button", { name: "Cancel" }).click();
    expect(await readFile(path, "utf8")).toBe("# Existing instructions\n");
    await save.click();
    await review.getByRole("button", { name: "Save to disk" }).click();
    await expect(page.getByText("Instructions saved.")).toBeVisible();
    await expect(edit).toBeVisible();
    await expect(visual).toHaveAttribute("contenteditable", "false");
    expect(await readFile(path, "utf8")).toBe("# Reviewed instructions\n");
    await page.reload();
    await expect(visual.getByRole("heading")).toHaveText(
      "Reviewed instructions",
    );
    await page.goBack();
    await files
      .getByRole("link", { name: ".cursor/rules/typescript.mdc" })
      .click();
    await expect(visual.getByRole("heading")).toHaveText("TypeScript");
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole("button", { name: "Use dark theme" }).click();
    await expect(page.locator("html")).toHaveClass(/dark/);
    await expect
      .poll(() =>
        page
          .locator('[data-slot="workspace-content"]')
          .evaluate((element) => element.scrollWidth - element.clientWidth),
      )
      .toBe(0);
    await edit.click();
    await visual.getByRole("heading").click();
    await page.keyboard.press("End");
    await page.keyboard.type(" rules");
    await detail.getByRole("button", { name: "Markdown", exact: true }).click();
    await expect(raw).toHaveValue(metadata + "# TypeScript rules\n");
    await page
      .getByRole("navigation", { name: "breadcrumb" })
      .getByRole("link", { name: "Instructions" })
      .click();
    await page.getByRole("button", { name: "Discard", exact: true }).click();
    await expect(files).toBeVisible();
    expect(await readFile(join(rules, "typescript.mdc"), "utf8")).toBe(
      metadata + "# TypeScript\n",
    );
    const rulePath = ".claude/rules/team-guide.md";
    const newPath = join(root, rulePath);
    await inventory.getByRole("button", { name: "New instruction" }).click();
    const chooser = page.getByRole("dialog", { name: "New instruction" });
    await expect(chooser).toBeInViewport({ ratio: 1 });
    const format = chooser.getByRole("combobox", { name: "Format" });
    const filename = chooser.getByRole("textbox", {
      name: /^File (path|name)$/,
    });
    const openEditor = chooser.getByRole("button", { name: "Open editor" });
    await format.click();
    await page.getByRole("option", { name: "AGENTS.md", exact: true }).click();
    await expect(filename).toHaveValue("AGENTS.md");
    await expect(openEditor).toBeDisabled();
    await format.click();
    await page
      .getByRole("option", { name: "Claude rule", exact: true })
      .click();
    await expect(filename).toHaveValue("project.md");
    await filename.fill("../team-guide.md");
    await expect(openEditor).toBeDisabled();
    await filename.fill("team-guide.md");
    await expect(chooser.getByText(rulePath, { exact: true })).toBeVisible();
    await openEditor.click();
    await expect(page).toHaveURL(/instructions\/new\?file=/);
    expect(new URL(page.url()).searchParams.get("file")).toBe(rulePath);
    await expect(visual).toBeEditable();
    await detail.getByRole("button", { name: "Markdown", exact: true }).click();
    await raw.fill("# New Claude instruction\n");
    await detail.getByRole("button", { name: "Create", exact: true }).click();
    const createReview = page.getByRole("dialog", {
      name: "Create instruction?",
    });
    await expect(createReview).toContainText("+# New Claude instruction");
    await expect(readFile(newPath)).rejects.toMatchObject({ code: "ENOENT" });
    await createReview.getByRole("button", { name: "Create file" }).click();
    await expect(page).toHaveURL(/instructions\?file=/);
    expect(new URL(page.url()).searchParams.get("file")).toBe(rulePath);
    await expect(visual.getByRole("heading")).toHaveText(
      "New Claude instruction",
    );
    expect(await readFile(newPath, "utf8")).toBe("# New Claude instruction\n");

    const remove = detail.getByRole("button", { name: "Delete", exact: true });
    const deletion = page.getByRole("alertdialog", {
      name: "Move instruction to Trash?",
    });
    const confirmDeletion = deletion.getByRole("button", {
      name: "Move to Trash",
    });
    await remove.click();
    await expect(deletion).toBeInViewport({ ratio: 1 });
    await expect(deletion.getByLabel("Markdown diff")).toContainText(
      "-# New Claude instruction",
    );
    await deletion.getByRole("button", { name: "Cancel" }).click();
    expect(await readFile(newPath, "utf8")).toBe("# New Claude instruction\n");
    await remove.click();
    await writeFile(newPath, "# Changed outside the dashboard\n");
    await confirmDeletion.click();
    await expect(deletion.getByRole("alert")).toContainText(
      "Instructions changed.",
    );
    expect(await readFile(newPath, "utf8")).toBe(
      "# Changed outside the dashboard\n",
    );

    await page.reload();
    await expect(visual.getByRole("heading")).toHaveText(
      "Changed outside the dashboard",
    );
    await remove.click();
    await confirmDeletion.click();
    await expect(inventory).toBeVisible();
    await expect(
      files.getByRole("link", { name: rulePath, exact: true }),
    ).toHaveCount(0);
    await expect(readFile(newPath)).rejects.toMatchObject({ code: "ENOENT" });
    const recovery = page.getByText(/^Recovery ID: [a-f0-9-]{36}$/);
    await expect(recovery).toBeVisible();
    const recoveryId = (await recovery.innerText()).slice(
      "Recovery ID: ".length,
    );
    const recovered = spawnSync(
      process.execPath,
      [
        cli,
        "instructions",
        "recover",
        recoveryId,
        "--dry-run",
        "--home",
        home,
        "--dir",
        root,
      ],
      { encoding: "utf8" },
    );
    expect(recovered.status, recovered.stderr).toBe(0);
    expect(recovered.stdout).toContain("+# Changed outside the dashboard");
    expect(pageErrors).toEqual([]);
  } finally {
    lines.close();
    const stopped = once(child, "exit");
    child.kill();
    await stopped;
    await rm(fixture, { recursive: true, force: true });
  }
});
