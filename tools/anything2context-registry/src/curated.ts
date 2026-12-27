import type { CatalogSkill } from "@anything2context/core";
import { crawl, discover, type Sources } from "./crawler.ts";
import type { github, Limits } from "./github.ts";

export async function curatedCatalog(
  config: Sources,
  baseline: CatalogSkill[],
  api: ReturnType<typeof github>,
  limits: Limits,
  now: string,
) {
  const { state } = await discover(
    config,
    { schema_version: 1, sources: [], nextDiscovery: 0 },
    api,
    limits,
    now,
    false,
  );
  const enabled = new Set(
    state.sources
      .map(({ repository }) => repository)
      .filter((repository) => !config.exclusions.includes(repository)),
  );
  const entries = baseline.filter(
    ({ source }) => !config.exclusions.includes(source.repository),
  );
  const pins = new Map<string, string>();
  for (const { source } of entries) {
    const { repository, commit } = source;
    if (
      !enabled.has(repository) ||
      (pins.has(repository) && pins.get(repository) !== commit)
    )
      throw new Error("Inconsistent approved baseline revision: " + repository);
    pins.set(repository, commit);
  }
  for (const repository of enabled) {
    if (!pins.has(repository))
      throw new Error("Missing approved baseline revision: " + repository);
  }
  if (!entries.length) throw new Error("The approved catalog is empty.");

  const { attempted } = await crawl(
    config,
    state,
    api,
    limits,
    now,
    true,
    undefined,
    pins,
  );
  for (const repository of enabled) {
    const row = attempted.find((source) => source.repository === repository);
    if (row?.status !== "indexed")
      throw new Error(
        repository +
          ": " +
          (row?.diagnostic ?? row?.status ?? "crawl did not complete"),
      );
  }

  const indexed = new Map(
    attempted.flatMap(({ skills }) =>
      skills.map((skill) => [skill.id, skill] as const),
    ),
  );
  const changed: string[] = [];
  for (const entry of entries) {
    const actual = indexed.get(entry.id);
    if (
      !actual ||
      actual.source.repository !== entry.source.repository ||
      actual.source.commit !== entry.source.commit ||
      actual.source.packagePath !== entry.source.packagePath ||
      actual.manifestDigest !== entry.manifestDigest ||
      actual.fileCount !== entry.fileCount ||
      actual.packageBytes !== entry.packageBytes
    )
      changed.push(entry.id);
    indexed.delete(entry.id);
  }
  changed.push(...indexed.keys());
  if (changed.length)
    throw new Error(
      "Pinned catalog differs from baseline: " + changed.join(", "),
    );
  return entries;
}
