import { readdir, readFile, realpath, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";

const rootLicense = await readFile(
  new URL("../../LICENSE", import.meta.url),
  "utf8",
);
const notices = [`Anything2Context\n\n${rootLicense.trim()}`];

async function addNotice(dependency, directory) {
  const filename = (await readdir(directory)).find((file) =>
    /^licen[cs]e(?:-mit|\.md|\.txt)?$/i.test(file),
  );
  if (!filename) throw new Error(`LICENSE missing for ${dependency}`);
  const license = await readFile(new URL(filename, directory), "utf8");
  notices.push(`${dependency}\n\n${license.trim()}`);
}

for (const workspace of ["core", "server", "storage", "mcp"]) {
  const root = new URL(`../${workspace}/`, import.meta.url);
  const manifest = JSON.parse(
    await readFile(new URL("package.json", root), "utf8"),
  );
  for (const [dependency, version] of Object.entries(manifest.dependencies)) {
    if (version.startsWith("workspace:")) continue;
    await addNotice(dependency, new URL(`node_modules/${dependency}/`, root));
  }
}

// The CLI tools and their runtime dependencies are bundled into the tarball.
const cliRequire = createRequire(new URL("./package.json", import.meta.url));
const cliNotices = new Set();
async function addCliNotices(dependency, requireFrom) {
  let directory = dirname(requireFrom.resolve(dependency));
  for (;;) {
    const path = join(directory, "package.json");
    const manifest = await readFile(path, "utf8").then(JSON.parse, (error) => {
      if (error.code !== "ENOENT") throw error;
    });
    if (manifest?.name === dependency) {
      if (cliNotices.has(directory)) return;
      cliNotices.add(directory);
      await addNotice(dependency, pathToFileURL(directory + "/"));
      for (const child of Object.keys(manifest.dependencies ?? {}))
        await addCliNotices(child, createRequire(path));
      return;
    }
    const parent = dirname(directory);
    if (parent === directory)
      throw new Error(`Package root missing for ${dependency}`);
    directory = parent;
  }
}

for (const dependency of ["commander", "@clack/prompts", "picocolors", "ora"])
  await addCliNotices(dependency, cliRequire);

const mcp = new URL("../mcp/", import.meta.url);
const sdkRequire = createRequire(
  await realpath(
    new URL("node_modules/@modelcontextprotocol/server/package.json", mcp),
  ),
);
for (const [dependency, packageRoot] of [
  ["@modelcontextprotocol/core", "../"],
  ["@opentelemetry/api", "../../"],
]) {
  await addNotice(
    dependency,
    new URL(packageRoot, pathToFileURL(sdkRequire.resolve(dependency))),
  );
}

// Vite's bundle report covers JavaScript modules. Include CSS and font imports here.
const ui = new URL("../ui/", import.meta.url);
for (const dependency of [
  "@fontsource-variable/geist",
  "shadcn",
  "tailwindcss",
  "tw-animate-css",
]) {
  await addNotice(dependency, new URL(`node_modules/${dependency}/`, ui));
}

await writeFile(
  new URL("./dist/LICENSES.txt", import.meta.url),
  notices.join("\n\n---\n\n") + "\n",
);
