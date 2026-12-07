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

function diffEvents(
  oldLines: readonly string[],
  newLines: readonly string[],
): DiffEvent[] {
  const m = oldLines.length;
  const n = newLines.length;
  // lcs[i][j] = panjang LCS suffix oldLines[i:] dan newLines[j:]
  const lcs: number[][] = Array.from({ length: m + 1 }, () =>
    Array.from({ length: n + 1 }, () => 0),
  );
  for (let i = m - 1; i >= 0; i--) {
    for (let j = n - 1; j >= 0; j--) {
      lcs[i]![j] =
        oldLines[i] === newLines[j]
          ? lcs[i + 1]![j + 1]! + 1
          : Math.max(lcs[i + 1]![j]!, lcs[i]![j + 1]!);
    }
  }

  const events: DiffEvent[] = [];
  let i = 0;
  let j = 0;
  while (i < m && j < n) {
    if (oldLines[i] === newLines[j]) {
      events.push({
        kind: "equal",
        oldLine: i + 1,
        newLine: j + 1,
        text: oldLines[i]!,
      });
      i++;
      j++;
    } else if (lcs[i + 1]![j]! >= lcs[i]![j + 1]!) {
      events.push({
        kind: "delete",
        oldLine: i + 1,
        newLine: j + 1,
        text: oldLines[i]!,
      });
      i++;
    } else {
      events.push({
        kind: "add",
        oldLine: i + 1,
        newLine: j + 1,
        text: newLines[j]!,
      });
      j++;
    }
  }
  while (i < m) {
    events.push({
      kind: "delete",
      oldLine: i + 1,
      newLine: j + 1,
      text: oldLines[i]!,
    });
    i++;
  }
  while (j < n) {
    events.push({
      kind: "add",
      oldLine: i + 1,
      newLine: j + 1,
      text: newLines[j]!,
    });
    j++;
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
