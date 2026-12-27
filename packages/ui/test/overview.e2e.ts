import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";

test.use({ colorScheme: "dark" });

test("Overview shows real counts and opens projects by registry ID", async ({
  page,
}, info) => {
  const root = await mkdtemp(join(tmpdir(), "anything2context-overview-"));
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
  const exited = once(child, "exit");
  try {
    const lines = createInterface({ input: child.stdout });
    const [line] = await once(lines, "line", {
      signal: AbortSignal.timeout(10_000),
    });
    lines.close();
    const url = /http:\/\/127\.0\.0\.1:\d+/.exec(line)?.[0];
    expect(url).toBeTruthy();
    const main = page.getByRole("main");
    const addProject = page.getByRole("button", {
      name: "Add project",
      exact: true,
    });
    const retry = main.getByRole("button", { name: "Retry", exact: true });
    const metrics = main.getByRole("group", { name: "Workspace statistics" });
    const registryApi = /\/api\/project-records\?/;
    await page.route(registryApi, (route) =>
      route.fulfill({ status: 400, json: { error: "Registry unavailable." } }),
    );
    await page.goto(url!);
    await expect(main.getByRole("alert")).toContainText(
      "Could not load projects.",
    );
    await page.unroute(registryApi);
    await retry.click();
    await expect(
      main.getByRole("heading", { name: "No projects registered" }),
    ).toBeVisible();
    await expect(addProject).toHaveCount(1);
    await expect(metrics).toHaveCount(0);
    await expect(main.getByText("No recent activity yet.")).toBeVisible();
    await addProject.click();
    const dialog = page.getByRole("dialog", { name: "Add Project" });
    await expect(dialog).toBeVisible();
    await dialog.getByRole("button", { name: "Cancel" }).click();

    await page.getByRole("button", { name: "Import ZIP", exact: true }).click();
    const importer = page.getByRole("dialog", { name: "Import Project" });
    await expect(importer).toBeVisible();
    await importer.getByRole("button", { name: "Cancel" }).click();

    const projects = [];
    for (const name of ["Service API", "Web Client"]) {
      const path = join(root, name);
      const skill = join(path, ".agents", "skills", "shared");
      await mkdir(skill, { recursive: true });
      await writeFile(
        join(skill, "SKILL.md"),
        "---\nname: shared\ndescription: Shared skill\n---\n# Shared\n",
      );
      await writeFile(join(path, "README.md"), "# Outside the context source");
      const response = await page.request.post(url + "/api/project-records", {
        data: { name, path, initialize: true },
      });
      expect(response.status()).toBe(201);
      const record: { id: string } = await response.json();
      projects.push({ id: record.id, path });
    }
    await writeFile(
      join(projects[0]!.path, ".a2c", "notes.md"),
      "# Service notes",
    );

    const overviewApi = /\/api\/overview\?/;
    const release = Promise.withResolvers<void>();
    await page.route(overviewApi, async (route) => {
      await release.promise;
      await route.fulfill({
        status: 400,
        json: { error: "Counts unavailable." },
      });
    });
    try {
      await page.reload();
      await expect(metrics.locator('[data-slot="skeleton"]')).toHaveCount(2);
    } finally {
      release.resolve();
    }
    await expect(main.getByRole("alert")).toContainText(
      "Could not load all workspace counts.",
    );
    await page.unroute(overviewApi);
    await retry.click();
    await expect(metrics.locator('[data-slot="card-title"]')).toHaveText([
      "Projects",
      "Context documents",
      "Skills",
    ]);
    await expect(metrics.locator('[data-slot="card-content"]')).toHaveText([
      "2",
      "3",
      "1",
    ]);
    await expect(addProject).toHaveCount(1);
    const activity = main.getByRole("region", { name: "Recent activity" });
    await expect(activity.getByRole("listitem")).toHaveCount(2);
    await expect(activity.getByRole("listitem").first()).toContainText(
      "Web Client",
    );
    await expect(activity.getByText("Project initialized")).toHaveCount(2);
    await expect(activity.locator("time").first()).toHaveText("Just now");
    await expect(
      main.getByRole("heading", {
        name: /Quick Actions|Needs Review|Context Status/,
      }),
    ).toHaveCount(0);
    await expect(
      main.getByText(projects[0]!.path, { exact: true }),
    ).toHaveCount(0);
    await expect(page.locator("html")).toHaveClass(/dark/);
    await expect(metrics).toHaveCSS("grid-template-columns", /px .*px .*px/);
    await page.screenshot({
      path: info.outputPath("overview-dark.png"),
      animations: "disabled",
    });

    await page.setViewportSize({ width: 820, height: 900 });
    await expect(metrics).toHaveCSS("grid-template-columns", /px .*px .*px/);
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(metrics).toHaveCSS("grid-template-columns", /^\d+(\.\d+)?px$/);
    const workspace = main.locator('[data-slot="workspace-content"]');
    expect(
      await workspace.evaluate(
        (element) => element.scrollWidth <= element.clientWidth,
      ),
    ).toBe(true);
    await page.screenshot({
      path: info.outputPath("overview-mobile.png"),
      animations: "disabled",
    });

    const row = main.getByRole("article").filter({ hasText: "Service API" });
    await expect(row).toContainText("Initialized");
    await row.getByRole("button", { name: "Actions for Service API" }).click();
    const menu = page.getByRole("menu", { name: "Actions for Service API" });
    await expect(menu.getByRole("menuitem", { name: "Rename" })).toBeVisible();
    await expect(
      menu.getByRole("menuitem", { name: "Open Overview" }),
    ).toHaveCount(0);
    await page.keyboard.press("Escape");
    await row.getByText("2 documents", { exact: true }).click();
    await expect(page).toHaveURL(url + "/projects/" + projects[0]!.id);
  } finally {
    child.kill();
    await exited;
    await rm(root, { recursive: true, force: true });
  }
});
