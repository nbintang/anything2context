import { renderDiff } from "@anything2context/core";

export function preview(before: string, after: string): string {
  if (before === after) return "";
  return renderDiff(before, after) || "Perubahan akhir baris";
}
