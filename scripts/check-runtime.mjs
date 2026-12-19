import { readFileSync } from "node:fs";

const expected = readFileSync(
  new URL("../.node-version", import.meta.url),
  "utf8",
).trim();
if (process.versions.node !== expected) {
  console.error(
    `Development requires Node ${expected}. Current Node is ${process.versions.node}.`,
  );
  process.exitCode = 1;
}
