import { resolve } from "node:path";
import {
  initialize,
  projectContextHome,
  registerProject,
  resolveContextHome,
} from "@anything2context/storage";
import type { Io } from "./io.js";
export interface InitOptions {
  home?: string;
  dir?: string;
  global?: boolean;
  assumeYes?: boolean;
}
export async function runInit(
  io: Io,
  options: InitOptions = {},
): Promise<number> {
  const home = resolveContextHome(options.home);
  const root = options.global
    ? home
    : projectContextHome(resolve(options.dir ?? process.cwd()));
  const created = await initialize(root, options.global ? "global" : "project");
  if (!options.global)
    await registerProject(home, resolve(options.dir ?? process.cwd()));
  io.stdout(
    created.length
      ? `Dibuat:\n${created.join("\n")}\n`
      : "Sudah ada — tidak menimpa.\n",
  );
  return 0;
}
