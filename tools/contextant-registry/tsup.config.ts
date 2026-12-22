import { defineConfig } from "tsup";

export default defineConfig({
  format: ["cjs"],
  noExternal: ["@contextant/core"],
  removeNodeProtocol: false,
});
