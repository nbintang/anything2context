import { defineConfig } from "tsup";

export default defineConfig({
  format: ["cjs"],
  noExternal: ["@anything2context/core"],
  removeNodeProtocol: false,
  esbuildOptions(options) {
    // Resolve each workspace package with its own tsconfig.
    delete options.tsconfig;
  },
});
