import type { ExportAdapter } from "./agents-md.js";
import { agentsMd } from "./agents-md.js";
import { claudeMd } from "./claude.js";
import { cursor } from "./cursor.js";

export type { ExportAdapter, FileOutput } from "./agents-md.js";
export { agentsMd } from "./agents-md.js";
export { claudeMd } from "./claude.js";
export { cursor } from "./cursor.js";

/** Registry adapter ekspor MVP, urutan ini jadi default `contextant export`. */
export const exportAdapters: readonly ExportAdapter[] = [
  agentsMd,
  claudeMd,
  cursor,
];
