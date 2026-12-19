import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";

test("edits in both modes and only writes after diff confirmation", async ({
  page,
}) => {
  test.setTimeout(60_000);
  const project = await mkdtemp(join(tmpdir(), "contextant-ui-"));
  const folder = join(project, ".contextant");
  const path = join(folder, "context.md");
  const prefix =
    "---\nid: demo\ntype: context\nscope: global\nvisibility: private\nschema_version: 1\nupdated_at: 2026-12-07\n---\n";
  const original = prefix + "# Original heading\n\n**Bold text**\n";
  await mkdir(folder);
  await writeFile(path, original);
  await writeFile(
    join(folder, "notes.md"),
    prefix.replace("id: demo", "id: notes") + "# Notes heading\n",
  );
  await mkdir(join(folder, "guides", "team"), { recursive: true });
  await writeFile(
    join(folder, "guides", "team", "notes.md"),
    prefix.replace("id: demo", "id: team-notes") +
      "# Team notes\n\n- [ ] Review\n\n| Role | Owner |\n| --- | --- |\n| UI | Team |\n" +
      "\n```javascript\nconst note = 'local';\n```\n\n```mermaid\nflowchart TD\n  A --> B\n```\n",
  );
  const entry = fileURLToPath(
    new URL("../../contextant/dist/cli.js", import.meta.url),
  );
  const child = spawn(process.execPath, [entry, "ui", "--port", "0"], {
    stdio: ["ignore", "pipe", "inherit"],
    env: {
      ...process.env,
      CONTEXTANT_HOME: folder,
      HOME: project,
      USERPROFILE: project,
    },
  });
  const lines = createInterface({ input: child.stdout });
  const pageErrors: string[] = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") pageErrors.push(message.text());
  });

  try {
    const [line] = await once(lines, "line", {
      signal: AbortSignal.timeout(5_000),
    });
    const url = /http:\/\/127\.0\.0\.1:\d+/.exec(line)?.[0];
    expect(url).toBeDefined();
    await page.goto(url!);
    await expect(
      page.getByRole("heading", { name: "Original heading" }),
    ).toBeVisible({ timeout: 10_000 });
    const registered = join(project, "registered");
    const init = spawnSync(
      process.execPath,
      [entry, "init", "--home", folder, "--dir", registered],
      { encoding: "utf8" },
    );
    expect(init.status, init.stderr).toBe(0);
    await page.getByRole("textbox", { name: "Path proyek" }).fill(registered);
    await page.getByRole("button", { name: "Daftarkan", exact: true }).click();
    await expect(
      page.getByRole("combobox", { name: "Scope konteks" }),
    ).toContainText(registered);
    await page
      .getByRole("combobox", { name: "Scope konteks" })
      .selectOption(registered);
    await expect(
      page.getByRole("heading", { name: "Project Context", exact: true }),
    ).toBeVisible();
    await page
      .getByRole("button", { name: "Edit konfigurasi", exact: true })
      .click();
    await page
      .getByRole("textbox", { name: "Konfigurasi YAML" })
      .fill("schema_version: 1\ninherit_global: false\ntargets: [agents-md]\n");
    await expect(
      page.getByRole("combobox", { name: "Scope konteks" }),
    ).toBeDisabled();
    await page
      .getByRole("button", { name: "Tinjau konfigurasi", exact: true })
      .click();
    await expect(page.getByLabel("Tinjauan konfigurasi")).toContainText(
      "+inherit_global: false",
    );
    await page
      .getByRole("button", { name: "Konfirmasi konfigurasi", exact: true })
      .click();
    await expect(
      page
        .getByRole("region", { name: "Pengaturan dan ekspor" })
        .getByRole("status"),
    ).toContainText("Konfigurasi tersimpan.");
    await page
      .getByRole("button", { name: "Tinjau ekspor", exact: true })
      .click();
    await expect(
      page.getByRole("button", { name: "Konfirmasi ekspor", exact: true }),
    ).toBeVisible();
    await expect(readFile(join(registered, "AGENTS.md"))).rejects.toThrow();
    await page
      .getByRole("button", { name: "Konfirmasi ekspor", exact: true })
      .click();
    await expect(
      page
        .getByRole("region", { name: "Pengaturan dan ekspor" })
        .getByRole("status"),
    ).toContainText("Ekspor tersimpan.");
    expect(await readFile(join(registered, "AGENTS.md"), "utf8")).toContain(
      "Project Context",
    );
    await page
      .getByRole("combobox", { name: "Scope konteks" })
      .selectOption("");
    await expect(
      page.getByRole("heading", { name: "Original heading" }),
    ).toBeVisible();
    await expect(page.getByRole("button", { name: "Heading 6" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Callout" })).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Impor atau ekspor Markdown" }),
    ).toBeVisible();
    const files = page.getByRole("navigation", { name: "File konteks" });
    const context = files.getByRole("button", { name: "context.md" });
    const notes = files.getByRole("button", { name: "notes.md", exact: true });
    const guides = files.getByRole("button", { name: "guides", exact: true });
    const team = files.getByRole("button", { name: "team", exact: true });
    const teamNotes = files.getByRole("button", {
      name: "guides/team/notes.md",
    });
    const refresh = files.getByRole("button", { name: "Muat ulang explorer" });
    await expect(context).toHaveAttribute("aria-current", "page");
    await expect(guides).toHaveAttribute("aria-expanded", "false");
    await guides.click();
    await team.click();
    await teamNotes.click();
    await expect(
      page.getByRole("heading", { name: "Team notes" }),
    ).toBeVisible();
    await expect(teamNotes).toHaveAttribute("aria-current", "page");
    await writeFile(
      join(folder, "guides", "new.md"),
      prefix.replace("id: demo", "id: new") + "# New guide\n",
    );
    await refresh.click();
    await expect(
      files.getByRole("button", { name: "guides/new.md" }),
    ).toBeVisible();
    await expect(teamNotes).toHaveAttribute("aria-current", "page");
    await notes.click();
    await expect(
      page.getByRole("heading", { name: "Notes heading" }),
    ).toBeVisible();
    await context.click();
    await page.getByRole("button", { name: "Markdown", exact: true }).click();
    const markdown = page.getByRole("textbox", { name: "Isi Markdown" });
    await expect(markdown).toHaveValue("# Original heading\n\n**Bold text**\n");
    await markdown.fill("# Edited heading\n\n**Styled content**\n");
    await expect(notes).toBeDisabled();
    await expect(teamNotes).toBeDisabled();
    await expect(refresh).toBeDisabled();
    await expect(page.getByText("Draf", { exact: true })).toBeVisible();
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
    await page.getByRole("button", { name: "Form", exact: true }).click();
    await expect(page.getByLabel("Build", { exact: true })).toHaveValue(
      "pnpm build",
    );
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole("button", { name: "Buka atau tutup sidebar" }).click();
    const mobileSidebar = page.getByRole("dialog", { name: "Sidebar" });
    await expect(mobileSidebar).toBeVisible();
    await mobileSidebar
      .getByRole("button", { name: "guides", exact: true })
      .click();
    await mobileSidebar
      .getByRole("button", { name: "team", exact: true })
      .click();
    await mobileSidebar
      .getByRole("button", { name: "guides/team/notes.md" })
      .click();
    await expect(mobileSidebar).toBeHidden();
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
    expect(pageErrors).toEqual([]);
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
