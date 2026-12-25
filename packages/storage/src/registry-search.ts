import MiniSearch from "minisearch";
import {
  registryRelationships,
  registrySorts,
  type CatalogSkill,
  type RegistryRelationship,
  type RegistryResults,
  type RegistrySearchRow,
  type RegistrySort,
} from "@anything2context/core";
import type { inventoryManagedSkills } from "./managed-skills.js";
import { ContextStoreError } from "./files.js";

export const registryIndexVersion = 1;
export const registryPageSize = 24;
type Inventory = Awaited<ReturnType<typeof inventoryManagedSkills>>;
type SearchFilters = {
  q?: string;
  category?: string;
  repository?: string;
  tag?: string;
  license?: string;
  imported?: string;
  sort?: string;
  page?: string;
};
const nameKey = (value: string) => value.normalize("NFC").toLowerCase();
const licenseOf = (entry: CatalogSkill) =>
  entry.packageLicense ?? entry.repositoryLicense;

function relationships(inventory: Inventory | undefined) {
  const sources = new Map<string, Inventory>();
  const names = new Map<string, Inventory[number]>();
  for (const row of inventory ?? []) {
    names.set(nameKey(row.name), row);
    if (!("origin" in row) || row.origin?.type !== "github") continue;
    for (const key of [
      row.origin.sourceId,
      JSON.stringify([row.origin.source?.toLowerCase(), row.origin.path ?? ""]),
    ]) {
      if (!key) continue;
      const matches = sources.get(key) ?? [];
      matches.push(row);
      sources.set(key, matches);
    }
  }
  return (
    entry: CatalogSkill,
  ): { relationship: RegistryRelationship; managedName?: string } => {
    if (!inventory) return { relationship: "Unknown" };
    const source =
      sources.get(entry.id) ??
      sources.get(
        JSON.stringify([entry.source.repositoryUrl, entry.source.packagePath]),
      );
    const exact = source?.find(
      (row) =>
        "origin" in row &&
        row.origin?.commit === entry.source.commit &&
        "fingerprint" in row &&
        row.status !== "invalid",
    );
    if (exact)
      return {
        relationship:
          "origin" in exact && exact.origin?.sourceId === entry.id
            ? "Imported"
            : "Already available",
        managedName: exact.name,
      };
    const different = source?.find(
      (row) =>
        "origin" in row &&
        row.origin?.commit &&
        "fingerprint" in row &&
        row.status !== "invalid",
    );
    if (different)
      return {
        relationship: "Different revision available",
        managedName: different.name,
      };
    if (source?.length) return { relationship: "Unknown" };
    const local = names.get(nameKey(entry.name));
    return { relationship: local ? "Conflict" : "Not imported" };
  };
}

export interface RegistrySearch {
  get(id: string): CatalogSkill | undefined;
  browse(filters: SearchFilters, inventory?: Inventory): RegistryResults;
}

export function buildRegistrySearch(
  skills: readonly CatalogSkill[],
): RegistrySearch {
  const entries = new Map(skills.map((skill) => [skill.id, skill]));
  const index = new MiniSearch({
    fields: [
      "name",
      "displayName",
      "tags",
      "category",
      "description",
      "repository",
      "sourceMetadata",
    ],
    searchOptions: {
      boost: {
        name: 12,
        displayName: 8,
        tags: 6,
        category: 4,
        description: 2,
        repository: 1,
      },
      prefix: true,
      fuzzy: (term) => (term.length >= 4 ? 0.2 : false),
      combineWith: "AND",
    },
  });
  index.addAll(
    skills.map((skill) => ({
      id: skill.id,
      name: skill.name,
      displayName: skill.displayName,
      description: skill.description,
      tags: skill.tags.join(" "),
      category: skill.category,
      repository: skill.source.repository,
      sourceMetadata: [
        skill.source.packagePath,
        skill.packageLicense,
        skill.repositoryLicense,
      ].join(" "),
    })),
  );
  const compareName = (a: CatalogSkill, b: CatalogSkill) =>
    a.name.localeCompare(b.name) || a.id.localeCompare(b.id);
  const byName = [...skills].sort(compareName);
  const facets = {
    categories: [...new Set(skills.map(({ category }) => category))].sort(),
    licenses: [
      ...new Set(
        skills
          .map(licenseOf)
          .filter((license): license is string => license !== null),
      ),
    ]
      .sort()
      .slice(0, 100),
    hasStars: skills.some(
      ({ repositoryStars }) => repositoryStars !== undefined,
    ),
  };
  return {
    get: (id) => entries.get(id),
    browse(filters, inventory) {
      const {
        q = "",
        category,
        repository,
        tag,
        license,
        imported,
        sort = "relevance",
      } = filters;
      const page = filters.page === undefined ? 1 : Number(filters.page);
      if (
        q.length > 160 ||
        Object.values(filters).some(
          (value) => value !== undefined && value.length > 256,
        ) ||
        !Number.isSafeInteger(page) ||
        page < 1 ||
        !registrySorts.includes(sort as RegistrySort) ||
        (imported &&
          !registryRelationships.includes(imported as RegistryRelationship))
      )
        throw new ContextStoreError(400, "Invalid catalog search filters.");
      const term = nameKey(q.trim());
      const rank = (entry: CatalogSkill) =>
        nameKey(entry.name) === term
          ? 2
          : nameKey(entry.name).startsWith(term)
            ? 1
            : 0;
      let ordered = byName;
      if (term) {
        const matches = index
          .search(term)
          .map(({ id, score }) => ({ entry: entries.get(String(id))!, score }));
        // A literal name can contain separators that tokenize differently than the query.
        const found = new Set(matches.map(({ entry }) => entry.id));
        for (const entry of byName)
          if (!found.has(entry.id) && rank(entry))
            matches.push({ entry, score: 0 });
        ordered = matches
          .sort(
            (a, b) =>
              rank(b.entry) - rank(a.entry) ||
              b.score - a.score ||
              compareName(a.entry, b.entry),
          )
          .map(({ entry }) => entry);
      }
      const related = relationships(inventory);
      let selected = ordered.filter(
        (entry) =>
          (!category || entry.category === category) &&
          (!repository ||
            entry.source.repository.includes(repository.toLowerCase())) &&
          (!tag ||
            entry.tags.some((value) =>
              value.toLowerCase().includes(tag.toLowerCase()),
            )) &&
          (!license ||
            (license === "unknown"
              ? licenseOf(entry) === null
              : licenseOf(entry) === license)) &&
          (!imported || related(entry).relationship === imported),
      );
      if (sort === "name") selected.sort(compareName);
      if (sort === "name-desc") selected.sort((a, b) => compareName(b, a));
      if (sort === "indexed")
        selected.sort(
          (a, b) => b.indexedAt.localeCompare(a.indexedAt) || compareName(a, b),
        );
      if (sort === "stars")
        selected.sort(
          (a, b) =>
            (b.repositoryStars ?? -1) - (a.repositoryStars ?? -1) ||
            compareName(a, b),
        );
      const total = selected.length;
      const pages = Math.max(1, Math.ceil(total / registryPageSize));
      const current = Math.min(page, pages);
      selected = selected.slice(
        (current - 1) * registryPageSize,
        current * registryPageSize,
      );
      const rows: RegistrySearchRow[] = selected.map((entry) => ({
        ...entry,
        ...related(entry),
      }));
      return { rows, total, page: current, pages, facets };
    },
  };
}
