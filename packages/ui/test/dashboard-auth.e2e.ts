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
  new URL("../../anything2context/dist/cli.js", import.meta.url),
);

test("sets up dashboard protection, signs in again, and reacts to CLI revocation", async ({
  page,
}) => {
  const home = await mkdtemp(join(tmpdir(), "anything2context-ui-auth-"));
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
    await expect(page.getByText(/Forgot password\?/)).toHaveCount(0);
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
    const art = page.locator(".dashboard-auth-art");
    await expect(art).toBeVisible();
    await page.setViewportSize({ width: 320, height: 640 });
    await expect(art).toBeHidden();
    const loginPassword = page.getByLabel("Password", { exact: true });
    await page
      .getByRole("button", { name: "Show password", exact: true })
      .click();
    await expect(loginPassword).toHaveAttribute("type", "text");
    await page
      .getByRole("button", { name: "Hide password", exact: true })
      .click();
    await expect(loginPassword).toHaveAttribute("type", "password");
    const recovery = page.getByText(/Forgot password\?/);
    await expect(recovery).toHaveCount(0);
    await loginPassword.fill("invalid password");
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(page.getByRole("alert")).toContainText("Invalid password.");
    await loginPassword.fill(password);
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
    await page.clock.install();
    const submit = page.getByRole("button", { name: "Sign in", exact: true });
    for (let n = 0; n < 5; n++) {
      await loginPassword.fill("invalid password");
      const response = page.waitForResponse(
        (response) => new URL(response.url()).pathname === "/api/auth/login",
      );
      await submit.click();
      expect((await response).status()).toBe(n < 4 ? 401 : 429);
      if (n < 4) await expect(recovery).toHaveCount(0);
    }
    await expect(page.getByRole("alert")).toContainText(
      "Too many failed attempts.",
    );
    await expect(recovery).toContainText("a2c auth reset-password");
    await expect(submit).toBeDisabled();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
    await page.clock.fastForward(5000);
    await expect(page.getByText(/Locked\. Retry in \d+s\./)).toBeVisible();
    await page.clock.fastForward(25_000);
    await expect(submit).toBeEnabled();
    await expect(recovery).toHaveCount(0);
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
