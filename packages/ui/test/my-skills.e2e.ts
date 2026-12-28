import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";

test("My Skills manages a local package through export and Trash", async ({
  page,
}) => {
  test.setTimeout(60_000);
  const root = await mkdtemp(join(tmpdir(), "anything2context-my-skills-"));
  const home = join(root, "home");
  const cli = fileURLToPath(
    new URL("../../anything2context/dist/cli.js", import.meta.url),
  );
  const child = spawn(
    process.execPath,
    [cli, "ui", "--home", home, "--port", "0"],
    { stdio: ["ignore", "pipe", "pipe"] },
  );
  try {
    const lines = createInterface({ input: child.stdout });
    const [line] = await once(lines, "line", {
      signal: AbortSignal.timeout(10_000),
    });
    lines.close();
    const url = /http:\/\/127\.0\.0\.1:\d+/.exec(line)?.[0];
    expect(url).toBeTruthy();
    await page.goto(url + "/skills");
    await expect(
      page.getByRole("heading", { name: "My Skills" }),
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Project Skills", exact: true }),
    ).toHaveCount(0);
    await expect(page.getByText("No skills yet")).toBeVisible();
    const project = join(root, "fixture-project");
    const packagePath = join(project, ".agents", "skills", "project-review");
    await mkdir(packagePath, { recursive: true });
    await writeFile(
      join(packagePath, "SKILL.md"),
      "---\nname: project-review\ndescription: Project review skill\n---\n",
    );
    const registered = await page.request.post(url + "/api/project-records", {
      data: { name: "Fixture Project", path: project, initialize: true },
    });
    expect(registered.status()).toBe(201);
    const { id } = await registered.json();
    const otherProject = join(root, "other-project");
    const otherPackage = join(otherProject, ".agents", "skills", "other-review");
    await mkdir(otherPackage, { recursive: true });
    await writeFile(
      join(otherPackage, "SKILL.md"),
      "---\nname: other-review\ndescription: Other project skill\n---\n",
    );
    const other = await page.request.post(url + "/api/project-records", {
      data: { name: "Other Project", path: otherProject, initialize: true },
    });
    expect(other.status()).toBe(201);
    const { id: otherId } = await other.json();
    await page.reload();
    const projectReview = page.getByRole("button", {
      name: "project-review",
      exact: true,
    });
    const otherReview = page.getByRole("button", {
      name: "other-review",
      exact: true,
    });
    await expect(projectReview).toBeVisible();
    await expect(otherReview).toBeVisible();
    const library = page.getByRole("link", {
      name: "Skills Library",
      exact: true,
    });
    for (const [from, to, skill] of [
      [id, otherId, otherReview],
      [otherId, id, projectReview],
    ] as const) {
      await page.goto(url + "/projects/" + from + "/skills");
      await library.click();
      await expect(projectReview).toBeVisible();
      await expect(otherReview).toBeVisible();
      await skill.click();
      await expect(page).toHaveURL(
        (location) =>
          location.pathname === "/projects/" + to + "/skills" &&
          location.searchParams.has("skill"),
      );
    }
    await library.click();

    await page.getByRole("button", { name: "New Skill" }).click();
    await page.getByLabel("Skill name").fill("review");
    await page
      .getByLabel("Description", { exact: true })
      .fill("Review changes");
    await page.getByRole("button", { name: "Create Skill" }).click();
    await expect(page.getByText("Review changes")).toBeVisible();
    const globalReview = page.getByRole("button", { name: "review", exact: true });
    const scope = page.getByRole("combobox", { name: "Skill scope" });
    await expect(scope.getByText("All scopes", { exact: true })).toBeVisible();
    await expect(
      page.getByRole("combobox", { name: "Origin filter" }),
    ).toHaveCount(0);
    await scope.click();
    await page.getByRole("option", { name: "Global", exact: true }).click();
    await expect(globalReview).toBeVisible();
    await expect(projectReview).toHaveCount(0);
    await scope.click();
    await page.getByRole("option", { name: "Project", exact: true }).click();
    await expect(projectReview).toBeVisible();
    await expect(otherReview).toBeVisible();
    await expect(globalReview).toHaveCount(0);
    await scope.click();
    await page.getByRole("option", { name: "All scopes", exact: true }).click();
    await expect(globalReview).toBeVisible();
    await expect(projectReview).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Favorites", exact: true }),
    ).toHaveCount(0);
    await page.getByRole("button", { name: "Actions for review" }).click();
    await expect(page.getByRole("menuitem", { name: "Organize" })).toBeVisible();
    await expect(page.getByRole("menuitem", { name: /favorites/i })).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(page.getByRole("button", { name: "Validate Managed" })).toHaveCount(0);
    await expect(page.getByRole("combobox", { name: "Status filter" })).toHaveCount(0);
    const inventory = page.getByRole("list", { name: "My Skills inventory" });
    const gridView = page.getByRole("button", { name: "Grid view" });
    const listView = page.getByRole("button", { name: "List view" });
    const selectReview = inventory.getByRole("checkbox", {
      name: "Select review",
    });
    const viewport = page.viewportSize()!;
    await page.setViewportSize({ width: 1440, height: 900 });
    await gridView.click();
    await expect
      .poll(async () => (await projectReview.boundingBox())!.x)
      .toBeGreaterThan((await otherReview.boundingBox())!.x);
    await selectReview.check();
    await listView.click();
    await expect(selectReview).toBeChecked();
    await expect
      .poll(async () => (await projectReview.boundingBox())!.x)
      .toBe((await otherReview.boundingBox())!.x);
    await page.setViewportSize({ width: 390, height: 844 });
    await gridView.click();
    await expect
      .poll(async () => (await projectReview.boundingBox())!.x)
      .toBe((await otherReview.boundingBox())!.x);
    await expect(inventory.getByText("Project review skill")).toBeVisible();
    await expect(selectReview).toBeChecked();
    await page.setViewportSize(viewport);
    await page.getByRole("button", { name: "Export Selected" }).click();
    const download = page.waitForEvent("download");
    await page.getByRole("button", { name: "Export ZIP" }).click();
    const exported = await download;
    expect(exported.suggestedFilename()).toBe("anything2context-skills.zip");
    const zip = await readFile(await exported.path());
    await page.getByRole("button", { name: "review", exact: true }).click();
    const explorer = page.getByRole("complementary", { name: "Explorer" });
    const notes = explorer.getByRole("treeitem", { name: "notes.txt" });
    await explorer.getByRole("button", { name: "New Folder" }).click();
    const folderDialog = page.getByRole("dialog", { name: "New Folder" });
    await folderDialog.getByLabel("Name").fill("references");
    await folderDialog.getByRole("button", { name: "Review Changes" }).click();
    await folderDialog.getByRole("button", { name: "New Folder" }).click();
    const references = explorer.getByRole("treeitem", { name: "references" });
    await references.click();
    await explorer.getByRole("button", { name: "New File" }).click();
    const fileDialog = page.getByRole("dialog", { name: "New File" });
    await expect(fileDialog.getByLabel("Name")).toHaveValue("");
    await fileDialog.getByLabel("Name").fill("notes.txt");
    await fileDialog.getByRole("button", { name: "Review Changes" }).click();
    await fileDialog.getByRole("button", { name: "New File" }).click();
    await expect(notes).toBeVisible();
    expect(
      await readFile(
        join(home, "skills", "review", "references", "notes.txt"),
        "utf8",
      ),
    ).toBe("");
    await notes.click();
    await notes.click({ button: "right" });
    await page.getByRole("menuitem", { name: "Move to...", exact: true }).click();
    const move = page.getByRole("dialog", { name: "Move File" });
    await move.getByLabel("Destination folder").selectOption({ label: "Package root" });
    await move.getByRole("button", { name: "Review Changes" }).click();
    await move.getByRole("button", { name: "Move File" }).click();
    await expect(notes).toHaveAttribute("aria-level", "2");
    await expect(notes).toHaveAttribute("aria-current", "page");
    await page.goto(url + "/skills");
    await page.getByRole("button", { name: "Actions for review" }).click();
    await page.getByRole("menuitem", { name: "Move to Trash" }).click();
    await page.getByRole("button", { name: "Review Changes" }).click();
    await page
      .getByRole("button", { name: "Move to Trash", exact: true })
      .click();
    await expect(
      page.getByRole("button", { name: "review", exact: true }),
    ).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: "project-review", exact: true }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Trash", exact: true }).click();
    await page.getByRole("button", { name: "Restore", exact: true }).click();
    await page.getByRole("button", { name: "Review Changes" }).click();
    await page.getByRole("button", { name: "Restore Skill" }).click();
    await expect(page.getByText("Review changes")).toBeVisible();
    await page.getByRole("button", { name: "Import", exact: true }).click();
    await page.getByLabel("ZIP archive", { exact: true }).setInputFiles({
      name: "review.zip",
      mimeType: "application/zip",
      buffer: zip,
    });
    await page.getByRole("button", { name: "Find Packages" }).click();
    await page
      .getByRole("combobox", { name: "Import decision for review" })
      .click();
    await page.getByRole("option", { name: "Keep both", exact: true }).click();
    await page
      .getByRole("button", { name: "Import Selected Packages" })
      .click();
    await expect(page.getByText("review-copy", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Done" }).click();
    await expect(
      page.getByRole("button", { name: "review-copy", exact: true }),
    ).toBeVisible();
    const configure = (path: string) =>
      writeFile(
        join(home, "config.toml"),
        "schema_version = 1\n[settings]\nskill_source = " +
          JSON.stringify(path) +
          "\n",
      );
    await configure(join(project, ".agents", "skills"));
    await page.reload();
    await expect(
      page.getByRole("button", { name: "project-review", exact: true }),
    ).toHaveCount(1);

    const external = join(root, "external");
    await mkdir(join(external, "review"), { recursive: true });
    await mkdir(join(external, "broken"), { recursive: true });
    await writeFile(
      join(external, "review", "SKILL.md"),
      "---\nname: review\ndescription: External reference\n---\n",
    );
    await writeFile(
      join(external, "broken", "SKILL.md"),
      "# Missing frontmatter",
    );
    await configure(external);
    await page.reload();
    await expect(
      page.getByRole("button", { name: "review", exact: true }),
    ).toHaveCount(2);
    await expect(
      page.getByRole("button", { name: "broken", exact: true }),
    ).toBeVisible();
    await page
      .getByText("External reference", { exact: true })
      .locator("..")
      .getByRole("button", { name: "review", exact: true })
      .click();
    await expect(
      page.getByRole("dialog").getByText("Configured source · Read-only"),
    ).toBeVisible();
    await page.getByRole("dialog").getByRole("button", { name: "Show Raw Markdown" }).click();
    await expect(
      page.getByRole("dialog").getByText(/description: External reference/),
    ).toBeVisible();
  } finally {
    if (child.exitCode === null) {
      const exited = once(child, "exit");
      child.kill();
      await exited;
    }
    await rm(root, { recursive: true, force: true });
  }
});
