import { cp } from "node:fs/promises";
import { defineConfig } from "tsup";

export default defineConfig({
  entry: { cli: "src/cli/index.ts", "legacy-cli": "src/cli/legacy-cli.ts" },
  format: ["esm"],
  clean: true,
  loader: { ".md": "text" },
  esbuildOptions(options) {
    // Resolve each workspace package with its own tsconfig.
    delete options.tsconfig;
  },
  async onSuccess() {
    await cp("../ui/dist", "dist/ui", { recursive: true });
    await cp("../mcp/skills", "dist/skills", { recursive: true });
  },
  // yaml uses CommonJS imports for Node built-ins inside the ESM bundle.
  banner: {
    js: "import { createRequire as createNodeRequire } from 'node:module'; const require = createNodeRequire(import.meta.url);",
  },
});
