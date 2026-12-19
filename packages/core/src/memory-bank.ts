export interface RepoFact {
  path: string;
  digest: string;
  valid: boolean;
}
export type DriftStatus =
  "Valid" | "Outdated" | "Missing" | "Invalid" | "Conflict";
const begin = "<!-- contextant:memory-bank:v1 -->",
  end = "<!-- /contextant:memory-bank -->";
const row =
  /^- `([^\x60\r\n]+)` — ([a-f0-9]{64}|directory|unsupported|absent)(?: \((ignore|intentional)\))?$/;

export function inspectMemoryBank(body: string, facts: RepoFact[]) {
  const baseline = new Map<string, { digest: string; decision?: string }>();
  const a = body.indexOf(begin),
    b = body.indexOf(end);
  const exists = a !== -1;
  let conflict =
    exists !== (b !== -1) ||
    (exists &&
      (b < a ||
        body.indexOf(begin, a + 1) !== -1 ||
        body.indexOf(end, b + 1) !== -1));
  if (exists && !conflict)
    for (const line of body
      .slice(a + begin.length, b)
      .trim()
      .split(/\r?\n/)
      .filter(Boolean)) {
      const match = row.exec(line);
      if (!match || baseline.has(match[1]!)) {
        conflict = true;
        break;
      }
      baseline.set(match[1]!, { digest: match[2]!, decision: match[3] });
    }
  const current = new Map(facts.map((f) => [f.path, f]));
  const findings = [...new Set([...baseline.keys(), ...current.keys()])]
    .sort()
    .map((path) => {
      const fact = current.get(path),
        before = baseline.get(path);
      const digest = fact?.digest ?? "absent";
      const status: DriftStatus = conflict
        ? "Conflict"
        : !fact
          ? "Missing"
          : !fact.valid
            ? "Invalid"
            : before && before.digest !== digest
              ? "Outdated"
              : exists && !before
                ? "Missing"
                : "Valid";
      return {
        path,
        digest,
        status,
        decision: before?.digest === digest ? before.decision : undefined,
      };
    });
  return { exists, conflict, findings };
}

export function memoryBankDraft(
  body: string,
  facts: RepoFact[],
  decision?: { path: string; action: "ignore" | "intentional" },
) {
  const review = inspectMemoryBank(body, facts);
  if (review.conflict)
    throw new Error(
      "Conflicting evidence block. Review the Markdown before updating.",
    );
  const old = body
    .slice(body.indexOf(begin) + begin.length, body.indexOf(end))
    .trim()
    .split(/\r?\n/);
  const lines = review.findings.flatMap((f) => {
    if (decision && f.path !== decision.path)
      return old.filter((line) => row.exec(line)?.[1] === f.path);
    const action = decision?.action ?? f.decision;
    if (f.digest === "absent" && !action) return [];
    return [
      "- `" + f.path + "` — " + f.digest + (action ? " (" + action + ")" : ""),
    ];
  });
  const block = [begin, ...lines, end].join("\n");
  if (!review.exists)
    return (
      body +
      "\n\n## Memory Bank\n\n### Project brief\n\n### Active context\n\n### Progress\n\n### Decisions\n\n### Repository evidence\n\n" +
      block +
      "\n"
    );
  return (
    body.slice(0, body.indexOf(begin)) +
    block +
    body.slice(body.indexOf(end) + end.length)
  );
}
