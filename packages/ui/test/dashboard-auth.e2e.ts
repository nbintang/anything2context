import { execFile, spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { expect, test } from "@playwright/test";

const cli = fileURLToPath(
  new URL("../../contextant/dist/cli.js", import.meta.url),
);

test("sets up dashboard protection, signs in again, and reacts to CLI revocation", async ({
  page,
}) => {
  const home = await mkdtemp(join(tmpdir(), "contextant-ui-auth-"));
  const child = spawn(
    process.execPath,
    [cli, "ui", "--home", home, "--port", "0"],
    {
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  const line = createInterface({ input: child.stdout });
  const password = "local browser test password";
  try {
    const [ready] = await once(line, "line", {
      signal: AbortSignal.timeout(10_000),
    });
    const origin = /http:\/\/127\.0\.0\.1:\d+/.exec(ready)?.[0];
    expect(origin).toBeTruthy();
    await page.goto(origin + "/settings/security");
    await page
      .getByRole("button", { name: "Enable password protection" })
      .click();
    await expect(
      page.getByRole("heading", { name: "Set dashboard password" }),
    ).toBeVisible();
    await expect(
      page.getByRole("navigation", { name: "Workspace navigation" }),
    ).toHaveCount(0);
    const newPassword = page.getByLabel("New password", { exact: true });
    await newPassword.fill(password);
    await page
      .getByRole("button", { name: "Show new password", exact: true })
      .click();
    await expect(newPassword).toHaveAttribute("type", "text");
    await page
      .getByRole("button", { name: "Hide new password", exact: true })
      .click();
    await page
      .getByLabel("Confirm new password", { exact: true })
      .fill(password);
    await page
      .getByRole("button", { name: "Set password", exact: true })
      .click();
    await expect(page).toHaveURL(origin + "/settings/security");
    await expect(page.getByText("Enabled", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Sign out", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
    await page.getByLabel("Password", { exact: true }).fill("invalid password");
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(page.getByRole("alert")).toContainText("Invalid password.");
    await page.getByLabel("Password", { exact: true }).fill(password);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(page).toHaveURL(origin + "/settings/security");
    await promisify(execFile)(process.execPath, [
      cli,
      "auth",
      "revoke-sessions",
      "--home",
      home,
    ]);
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
    expect(
      await page
        .locator("main")
        .evaluate((el) => el.scrollWidth <= el.clientWidth),
    ).toBe(true);
  } finally {
    line.close();
    if (child.exitCode === null && child.signalCode === null) {
      const exit = once(child, "exit");
      child.kill();
      await exit;
    }
    await rm(home, { recursive: true, force: true });
  }
});
