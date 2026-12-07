import { cp } from "node:fs/promises";
import { defineConfig } from "tsup";

export default defineConfig({
  entry: { cli: "src/cli/index.ts" },
  format: ["esm"],
  clean: true,
  async onSuccess() {
    await cp("../ui/dist", "dist/ui", { recursive: true });
  },
  // yaml uses CommonJS imports for Node built-ins inside the ESM bundle.
  banner: {
    js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);",
  },
});
