import { open, rm } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { safePath } from "@anything2context/storage";

export async function writeNewZip(path: string, zip: Uint8Array) {
  const output = resolve(path);
  if (!/\.zip$/i.test(output))
    throw new Error("Use a .zip extension for --output.");
  await safePath(dirname(output), output);
  const file = await open(output, "wx", 0o600).catch((error) => {
    if (error.code === "EEXIST")
      throw new Error("ZIP already exists. Choose a new path with --output.");
    throw error;
  });
  try {
    try {
      await file.writeFile(zip);
    } finally {
      await file.close();
    }
  } catch (error) {
    await rm(output, { force: true });
    throw error;
  }
  return output;
}
