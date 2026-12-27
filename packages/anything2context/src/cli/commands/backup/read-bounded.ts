import { open } from "node:fs/promises";
import { resolve } from "node:path";
import { safePath } from "@anything2context/storage";

export async function readBounded(name: string, limit: number) {
  const path = await safePath(resolve(name));
  const file = await open(path, "r");
  try {
    const stat = await file.stat();
    if (!stat.isFile() || stat.size > limit)
      throw new Error(
        "Input exceeds the supported size or is not an ordinary file.",
      );
    const bytes = Buffer.alloc(stat.size + 1);
    let offset = 0;
    while (offset < bytes.length) {
      const { bytesRead } = await file.read(
        bytes,
        offset,
        bytes.length - offset,
        offset,
      );
      if (!bytesRead) break;
      offset += bytesRead;
    }
    if (offset !== stat.size) throw new Error("Input changed while reading.");
    return bytes.subarray(0, offset);
  } finally {
    await file.close();
  }
}
