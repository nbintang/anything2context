import { diffArrays, diffLines } from "diff";

type DiffEvent =
  | {
      readonly kind: "equal";
      readonly oldLine: number;
      readonly newLine: number;
      readonly text: string;
    }
  | {
      readonly kind: "delete";
      readonly oldLine: number;
      readonly newLine: number;
      readonly text: string;
    }
  | {
      readonly kind: "add";
      readonly oldLine: number;
      readonly newLine: number;
      readonly text: string;
    };

function splitLines(text: string): string[] {
  if (text === "") return [];
  return text.split("\n").map((line) => line.replace(/\r$/, ""));
}

function diffEvents(oldLines: string[], newLines: string[]): DiffEvent[] {
  const parts = diffArrays(oldLines, newLines, { maxEditLength: 1000 }) ?? [
    { value: oldLines, removed: true, added: false },
    { value: newLines, added: true, removed: false },
  ];
  const events: DiffEvent[] = [];
  let oldLine = 1;
  let newLine = 1;
  for (const part of parts) {
    const kind = part.added ? "add" : part.removed ? "delete" : "equal";
    for (const text of part.value) {
      events.push({ kind, oldLine, newLine, text });
      if (kind !== "add") oldLine++;
      if (kind !== "delete") newLine++;
    }
  }
  return events;
}

function hunkHeader(events: readonly DiffEvent[]): string {
  let oldStart = 0;
  let newStart = 0;
  let oldCount = 0;
  let newCount = 0;
  for (const event of events) {
    if (event.kind !== "add") {
      if (oldCount === 0) oldStart = event.oldLine;
      oldCount++;
    }
    if (event.kind !== "delete") {
      if (newCount === 0) newStart = event.newLine;
      newCount++;
    }
  }
  const oldPart =
    oldCount === 0 ? `${events[0]!.oldLine - 1},0` : `${oldStart},${oldCount}`;
  const newPart =
    newCount === 0 ? `${events[0]!.newLine - 1},0` : `${newStart},${newCount}`;
  return `@@ -${oldPart} +${newPart} @@`;
}

/**
 * Render diff minimal bergaya unified: satu hunk per kelompok perubahan dengan
 * `context` baris konteks di sekitarnya dan `...` untuk bagian yang dilewati.
 * Tanpa header `---`/`+++`; caller menampilkan nama file.
 */
export function renderDiff(
  oldText: string,
  newText: string,
  context = 3,
): string {
  if (oldText === newText) return "";

  const oldLines = splitLines(oldText);
  const newLines = splitLines(newText);
  const events = diffEvents(oldLines, newLines);
  const linesOfContext = Math.max(0, Math.floor(context));
  const ranges: { start: number; end: number }[] = [];
  for (const [index, event] of events.entries()) {
    if (event.kind === "equal") continue;
    const start = Math.max(0, index - linesOfContext);
    const end = Math.min(events.length, index + linesOfContext + 1);
    const previous = ranges.at(-1);
    if (previous && start <= previous.end) previous.end = end;
    else ranges.push({ start, end });
  }

  return ranges
    .map(({ start, end }) => {
      const body = events.slice(start, end);
      const lines = [hunkHeader(body)];
      for (const event of body) {
        const prefix =
          event.kind === "add" ? "+" : event.kind === "delete" ? "-" : " ";
        lines.push(`${prefix}${event.text}`);
      }
      return lines.join("\n");
    })
    .join("\n...\n");
}

export interface TextChange {
  start: number;
  end: number;
  replacement: string;
}

export function textChanges(before: string, after: string): TextChange[] {
  if (before === after) return [];
  const parts = diffLines(before, after, { maxEditLength: 1000 });
  if (!parts) return [{ start: 0, end: before.length, replacement: after }];
  const changes: TextChange[] = [];
  let offset = 0;
  let current: TextChange | undefined;
  for (const part of parts) {
    if (!part.added && !part.removed) {
      offset += part.value.length;
      current = undefined;
      continue;
    }
    if (!current) {
      current = { start: offset, end: offset, replacement: "" };
      changes.push(current);
    }
    if (part.added) current.replacement += part.value;
    else {
      offset += part.value.length;
      current.end = offset;
    }
  }
  return changes;
}

export function applyTextChanges(
  before: string,
  changes: readonly TextChange[],
): string {
  let offset = 0;
  let result = "";
  for (const change of changes) {
    result += before.slice(offset, change.start) + change.replacement;
    offset = change.end;
  }
  return result + before.slice(offset);
}
