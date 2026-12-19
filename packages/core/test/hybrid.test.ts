import { expect, it } from "vitest";
import {
  parseConfiguration,
  mergeSettings,
  parseContext,
  resolveContext,
  parseSkill,
  resolveSkills,
  type ContextEntry,
} from "../src/index.js";
const config = parseConfiguration();
it("keeps project visibility when identical global instructions are deduplicated", () => {
  const global = entry("a", "global", "Identical instruction");
  const project = entry("b", "project", "Identical instruction");
  project.document.frontmatter.visibility = "shared";
  const resolved = resolveContext([
    { scope: "global", config, entries: [global] },
    { scope: "project", config, entries: [project] },
  ]);
  expect(resolved.entries).toEqual([project]);
  expect(resolved.documents[0]?.frontmatter.visibility).toBe("shared");
});
function entry(
  id: string,
  scope: "global" | "project",
  body: string,
  merge?: string,
): ContextEntry {
  return {
    scope,
    source: `${scope}/${id}.md`,
    document: parseContext(
      `---\nid: ${id}\ntype: context\nscope: ${scope}\nvisibility: private\nschema_version: 1\nupdated_at: 2026-12-19\n${merge ? `merge: ${merge}\n` : ""}---\n${body}`,
    ),
  };
}
it("merges structured settings recursively with project precedence and array replacement", () => {
  expect(
    mergeSettings(
      { editor: { width: 80, tabs: true }, list: [1] },
      { editor: { width: 100 }, list: [2] },
    ),
  ).toEqual({ editor: { width: 100, tabs: true }, list: [2] });
  expect(() => parseConfiguration("schema_version: 2")).toThrow();
  expect(() =>
    parseConfiguration("schema_version: 1\nsettings:\n  __proto__: bad"),
  ).toThrow();
  expect(() =>
    parseConfiguration("schema_version: 1\ninherit_global: nope"),
  ).toThrow();
});
it("retains provenance, reports ambiguous overrides and applies explicit replace/append", () => {
  const global = {
    scope: "global" as const,
    config,
    entries: [entry("style", "global", "Use tabs")],
  };
  const project = {
    scope: "project" as const,
    config,
    entries: [entry("style", "project", "Use spaces")],
  };
  expect(resolveContext([global, project]).diagnostics[0]?.kind).toBe(
    "conflict",
  );
  project.entries = [entry("style", "project", "Use spaces", "replace")];
  const result = resolveContext([global, project]);
  expect(result.entries.map((e) => e.scope)).toEqual(["project"]);
  expect(result.overridden[0]?.source).toBe("global/style.md");
  project.entries = [
    entry("style", "project", "Additional instruction", "append"),
  ];
  expect(
    resolveContext([global, project]).documents.map((d) => d.frontmatter.id),
  ).toEqual(["global-style", "project-style"]);
});
it("is deterministic, detects duplicate prose and reports section overlaps", () => {
  const a = entry("a", "global", "# Style\nUse tabs");
  const b = entry("b", "global", "# Style\nUse tabs");
  const c = entry("c", "project", "# Style\nUse spaces");
  const first = resolveContext([
    { scope: "global", config, entries: [b, a] },
    { scope: "project", config, entries: [c] },
  ]);
  const second = resolveContext([
    { scope: "global", config, entries: [a, b] },
    { scope: "project", config, entries: [c] },
  ]);
  expect(first).toEqual(second);
  expect(first.entries).toHaveLength(2);
  expect(first.diagnostics.map((d) => d.kind)).toEqual([
    "duplicate",
    "conflict",
  ]);
  expect(() =>
    resolveContext([{ scope: "global", config, entries: [a, a] }]),
  ).toThrow(/Duplicate/);
});
it("keeps skills inactive, project overrides global and pins versions", () => {
  const source =
    "---\nname: review\ndescription: Review code\nversion: 1.0.0\ndependencies: [base]\ncustom: keep\n---\nUntrusted instructions";
  const global = parseSkill(source, "global/review/SKILL.md", "global");
  const project = parseSkill(
    source.replace("1.0.0", "2.0.0"),
    "project/review/SKILL.md",
    "project",
  );
  expect(resolveSkills([project, global], {})[0]).toMatchObject({
    active: false,
    scope: "project",
    metadata: { custom: "keep", dependencies: ["base"] },
  });
  expect(
    resolveSkills([global], { review: { enabled: true, version: "1.0.0" } })[0]
      ?.active,
  ).toBe(true);
  expect(() =>
    resolveSkills([project], { review: { enabled: true, version: "1.0.0" } }),
  ).toThrow(/version/);
  expect(() => parseSkill("bad", "bad/SKILL.md", "global")).toThrow();
});

it("selects matching profile instructions and keeps common context", () => {
  const common = entry("base", "project", "Shared instructions");
  const debug = entry("debug", "project", "Debugging instructions");
  Object.assign(debug.document.frontmatter, { profiles: ["debugging"] });
  const layer = {scope: "project" as const, config, entries: [common, debug]};
  expect(resolveContext([layer]).entries).toEqual([common]);
  expect(resolveContext([layer], "debugging").entries).toEqual([common, debug]);
});
