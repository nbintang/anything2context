import { defineConfig } from "tsup";

export default defineConfig({
  format: ["cjs"],
  noExternal: ["@anything2context/core"],
  removeNodeProtocol: false,
});
