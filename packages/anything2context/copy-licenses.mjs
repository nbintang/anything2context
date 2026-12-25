import { readdir, readFile, writeFile } from "node:fs/promises";

const rootLicense = await readFile(
  new URL("../../LICENSE", import.meta.url),
  "utf8",
);
const notices = [`Anything2Context\n\n${rootLicense.trim()}`];

async function addNotice(root, dependency) {
  const directory = new URL(`node_modules/${dependency}/`, root);
  const filename = (await readdir(directory)).find((file) =>
    /^licen[cs]e(?:\.md|\.txt)?$/i.test(file),
  );
  if (!filename) throw new Error(`LICENSE missing for ${dependency}`);
  const license = await readFile(new URL(filename, directory), "utf8");
  notices.push(`${dependency}\n\n${license.trim()}`);
}

for (const workspace of ["core", "server", "storage"]) {
  const root = new URL(`../${workspace}/`, import.meta.url);
  const manifest = JSON.parse(
    await readFile(new URL("package.json", root), "utf8"),
  );
  for (const [dependency, version] of Object.entries(manifest.dependencies)) {
    if (version.startsWith("workspace:")) continue;
    await addNotice(root, dependency);
  }
}

// Vite's bundle report covers JavaScript modules. Include CSS and font imports here.
const ui = new URL("../ui/", import.meta.url);
for (const dependency of [
  "@fontsource-variable/geist",
  "shadcn",
  "tailwindcss",
  "tw-animate-css",
]) {
  await addNotice(ui, dependency);
}

await writeFile(
  new URL("./dist/LICENSES.txt", import.meta.url),
  notices.join("\n\n---\n\n") + "\n",
);
