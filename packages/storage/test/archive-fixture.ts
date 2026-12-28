import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";

export function archiveText(bytes: Uint8Array): Record<string, string> {
  return Object.fromEntries(
    Object.entries(unzipSync(bytes)).map(([name, content]) => [
      name,
      strFromU8(content),
    ]),
  );
}

export function archiveBytes(
  files: Record<string, string | Uint8Array>,
): Uint8Array {
  return zipSync(
    Object.fromEntries(
      Object.entries(files).map(([name, content]) => [
        name,
        typeof content === "string" ? strToU8(content) : content,
      ]),
    ),
  );
}
