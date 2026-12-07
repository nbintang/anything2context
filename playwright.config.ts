import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./packages/ui/test",
  testMatch: "**/*.e2e.ts",
  use: { channel: process.env.CONTEXTANT_BROWSER_CHANNEL },
});
