import { cp, mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const source = fileURLToPath(new URL(".", import.meta.url));
const root = resolve(source, "../..");
const destination = process.argv[2];
if (!destination)
  throw new Error("Supply a new directory for the standalone registry.");
const out = resolve(destination);
await mkdir(out);
for (const item of [
  ".github",
  ".gitignore",
  "README.md",
  "CONTRIBUTING.md",
  "package.json",
  "sources",
  "src",
  "test",
  "tsup.config.ts",
])
  await cp(resolve(source, item), resolve(out, item), { recursive: true });
for (const item of [
  "LICENSE",
  ".node-version",
  "tsconfig.base.json",
  "tsconfig.library.json",
])
  await cp(resolve(root, item), resolve(out, item));
const tsconfig = JSON.parse(
  await readFile(resolve(source, "tsconfig.json"), "utf8"),
);
tsconfig.extends = "./tsconfig.base.json";
tsconfig.references = [{ path: "./packages/core" }];
await writeFile(
  resolve(out, "tsconfig.json"),
  JSON.stringify(tsconfig, null, 2) + "\n",
);
await mkdir(resolve(out, "packages/core"), { recursive: true });
for (const item of ["package.json", "src", "tsconfig.json"])
  await cp(
    resolve(root, "packages/core", item),
    resolve(out, "packages/core", item),
    { recursive: true },
  );
await writeFile(
  resolve(out, "pnpm-workspace.yaml"),
  "packages:\n  - packages/core\n\nallowBuilds:\n  esbuild: true\n",
);
console.log("Standalone registry workspace created at " + out);
