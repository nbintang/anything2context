import { execSync } from "node:child_process";
import { fileURLToPath } from "node:url";

export default function setup() {
  execSync("pnpm run build", {
    cwd: fileURLToPath(new URL("./packages/contextant", import.meta.url)),
    stdio: "inherit",
  });
}
