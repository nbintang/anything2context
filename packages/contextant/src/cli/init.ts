import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { Io } from "./io.js";
import { INIT_DIR, INIT_FILE, initTemplate, pathExists } from "./fs.js";

export interface InitOptions {
  /** Direktori root proyek; default `process.cwd()`. */
  readonly dir?: string;
  readonly assumeYes?: boolean;
}

export async function runInit(
  io: Io,
  options: InitOptions = {},
): Promise<number> {
  const root = options.dir ?? process.cwd();
  const target = join(root, INIT_FILE);

  if (await pathExists(target)) {
    io.stdout(`Sudah ada ${INIT_FILE} — tidak menimpa.\n`);
    return 0;
  }

  await mkdir(join(root, INIT_DIR), { recursive: true });
  await writeFile(target, initTemplate(new Date()), "utf8");
  io.stdout(`Dibuat ${INIT_FILE}\n`);

  // Pastikan .contextant masuk .gitignore root.
  const gitignorePath = join(root, ".gitignore");
  let gitignore = "";
  try {
    gitignore = await readFile(gitignorePath, "utf8");
  } catch {
    // belum ada .gitignore
  }
  const entry = `${INIT_DIR}/`;
  const hasEntry = gitignore
    .split(/\r?\n/)
    .some((line) => line.trim() === entry || line.trim() === INIT_DIR);
  if (!hasEntry) {
    const prefix =
      gitignore.length > 0 && !gitignore.endsWith("\n") ? "\n" : "";
    await writeFile(gitignorePath, `${gitignore}${prefix}${entry}\n`, "utf8");
    io.stdout(`Menambahkan ${entry} ke .gitignore\n`);
  }

  io.stdout(`\nEdit ${INIT_FILE}, lalu jalankan: contextant export\n`);
  return 0;
}
