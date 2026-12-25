import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./packages/ui/test",
  testMatch: "**/*.e2e.ts",
  use: { channel: process.env.A2C_BROWSER_CHANNEL },
});
