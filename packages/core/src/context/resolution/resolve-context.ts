import { matchesProfile, type ContextProfile } from "@/context/profiles";
import type { ContextDocument } from "@/context/document/context-document";
import {
  mergeSettings,
  type Configuration,
} from "@/configuration/configuration";

export interface ContextEntry {
  source: string;
  scope: "global" | "project";
  document: ContextDocument;
}
export interface ContextLayer {
  scope: ContextEntry["scope"];
  entries: ContextEntry[];
  config: Configuration;
}
export interface Resolution {
  documents: ContextDocument[];
  entries: ContextEntry[];
  overridden: ContextEntry[];
  diagnostics: {
    kind: "duplicate" | "conflict";
    sources: string[];
    message: string;
  }[];
  settings: Configuration["settings"];
}

/** Layers are ordered by precedence; IDs identify explicit document overrides. */
export function resolveContext(
  layers: ContextLayer[],
  profile: ContextProfile = "development",
): Resolution {
  const entries = new Map<string, ContextEntry[]>();
  const overridden: ContextEntry[] = [];
  const diagnostics: Resolution["diagnostics"] = [];
  let settings: Configuration["settings"] = {};
  for (const layer of layers) {
    settings = mergeSettings(settings, layer.config.settings);
    const ids = new Set<string>();
    for (const entry of [...layer.entries].sort((a, b) =>
      a.source < b.source ? -1 : a.source > b.source ? 1 : 0,
    )) {
      const { id, scope } = entry.document.frontmatter;
      if (scope !== layer.scope || entry.scope !== layer.scope)
        throw new Error(`Scope mismatch: ${entry.source}`);
      if (!matchesProfile(entry.document.frontmatter.profiles, profile))
        continue;
      if (ids.has(id))
        throw new Error(`Duplicate document ID in ${scope}: ${id}`);
      ids.add(id);
      const previous = entries.get(id)?.at(-1);
      if (previous) {
        const mode = entry.document.frontmatter.merge;
        if (mode !== "replace" && mode !== "append") {
          diagnostics.push({
            kind: "conflict",
            sources: [previous.source, entry.source],
            message: `ID ${id}: set merge: replace or append`,
          });
          continue;
        }
        if (mode === "replace") {
          overridden.push(previous);
          entries.delete(id);
        }
      }
      entries.set(
        id,
        previous && entry.document.frontmatter.merge === "append"
          ? [...(entries.get(id) ?? []), entry]
          : [entry],
      );
    }
  }
  const result: ContextEntry[] = [];
  const bodies = new Map<string, ContextEntry>();
  const lines = new Map<string, ContextEntry>();
  for (const entry of [...entries.values()].flat()) {
    const body = entry.document.body.trim().replace(/\r\n/g, "\n");
    const prior = bodies.get(body);
    if (prior && body) {
      diagnostics.push({
        kind: "duplicate",
        sources: [prior.source, entry.source],
        message: "Identical document content",
      });
      if (prior.scope !== entry.scope) {
        result[result.indexOf(prior)] = entry;
        bodies.set(body, entry);
        for (const [line, source] of lines)
          if (source === prior) lines.set(line, entry);
      }
      continue;
    }
    bodies.set(body, entry);
    for (const line of entry.document.body
      .split(/\r?\n/)
      .map((v) => v.trim())
      .filter(
        (v) =>
          v.length > 8 &&
          !v.startsWith("#") &&
          !v.startsWith("```") &&
          !v.startsWith("|"),
      )) {
      const other = lines.get(line);
      if (other && other !== entry)
        diagnostics.push({
          kind: "duplicate",
          sources: [other.source, entry.source],
          message: "Repeated instruction",
        });
      lines.set(line, entry);
    }
    result.push(entry);
  }
  // Different prose under the same heading needs human review, not semantic guessing.
  const headings = new Map<string, ContextEntry>();
  for (const entry of result)
    for (const heading of entry.document.body.match(/^#{1,6}\s+.+$/gm) ?? []) {
      const prior = headings.get(heading.toLowerCase());
      if (
        prior &&
        prior.scope !== entry.scope &&
        entry.document.frontmatter.merge !== "append"
      )
        diagnostics.push({
          kind: "conflict",
          sources: [prior.source, entry.source],
          message: `Review overlapping section ${heading}`,
        });
      headings.set(heading.toLowerCase(), entry);
    }
  const counts = new Map<string, number>();
  for (const entry of result)
    counts.set(
      entry.document.frontmatter.id,
      (counts.get(entry.document.frontmatter.id) ?? 0) + 1,
    );
  const documents = result.map((e) =>
    counts.get(e.document.frontmatter.id)! > 1
      ? {
          ...e.document,
          frontmatter: {
            ...e.document.frontmatter,
            id: `${e.scope}-${e.document.frontmatter.id}`,
          },
        }
      : e.document,
  );
  return { documents, entries: result, overridden, diagnostics, settings };
}
