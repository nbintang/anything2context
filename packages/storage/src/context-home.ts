import { homedir } from "node:os";
import { join, resolve } from "node:path";

/** Direktori sumber milik pengguna, terpisah dari tujuan ekspor. */
export function resolveContextHome(home?: string): string {
  const selected = home ?? process.env.CONTEXTANT_HOME;
  return selected === undefined
    ? join(homedir(), ".contextant")
    : resolve(selected);
}
