import { legacyYamlPath } from "@/filesystem/application-file";
import { isUnsafeArchiveSegment } from "@/filesystem/archive-paths";
import { ContextStoreError } from "@/filesystem/errors";
import { writeFileAtomic } from "@/filesystem/file-operations";
import { safePath } from "@/filesystem/paths";
import { digest, invalid, key, stale } from "@/skills/package-resources";
import {
  type Policy,
  canonicalSkillSource,
  mapping,
  parsePolicy,
  policyPath,
  privateSkillRoot,
  settings,
} from "@/skills/project/discovery";
import {
  describe,
  identicalGroups,
  inventory,
} from "@/skills/project/inventory";
import {
  type Package,
  checkResources,
  readPackage,
  renamePackage,
  writePackage,
} from "@/skills/project/package-files";
import {
  object,
  selectSkillSources,
  serializeToml,
  skillNamePattern as skillName,
} from "@anything2context/core";
import {
  mkdir,
  mkdtemp,
  readdir,
  rename,
  unlink,
  writeFile,
} from "node:fs/promises";
import { basename, dirname, join } from "node:path";

interface Request extends Policy {
  consolidate: boolean;
  choices: Record<string, string>;
  renames: Record<string, string>;
}

async function prepare(project: string, input: unknown, legacy = false) {
  if (!input || typeof input !== "object" || Array.isArray(input))
    throw invalid("Provide a skill source selection.");
  const raw = object(input);
  const request: Request = {
    ...parsePolicy(raw),
    consolidate: raw.consolidate === true,
    choices: mapping(raw.choices),
    renames: mapping(raw.renames),
  };
  if (request.mode === "skip" && request.consolidate)
    throw invalid("Skip mode has nothing to consolidate.");
  const state = await settings(project);
  const result = await inventory(project, request.custom, legacy);
  if (
    request.sources?.some(
      (path) => !result.detected.some((source) => source.path === path),
    )
  )
    throw invalid("One or more selected sources are unavailable.");
  if (
    request.consolidate &&
    result.detected.some(
      (source) => source.path === canonicalSkillSource && source.error,
    )
  )
    throw invalid("The canonical skills destination is unavailable.");
  const selected = selectSkillSources(result.packages, request);
  if (
    request.packages?.some(
      (path) => !selected.some((item) => item.path === path),
    )
  )
    throw invalid("One or more selected skill packages are unavailable.");
  const destinations = result.packages.filter(
    (item) => item.source === canonicalSkillSource,
  );
  const groups = identicalGroups(
    request.consolidate
      ? [...new Set([...destinations, ...selected])]
      : selected,
  );
  const conflicts: { name: string; candidates: string[]; existing?: string }[] =
    [];
  const copies: {
    item: Package;
    destination: string;
    previous?: Package;
    origins: Package[];
  }[] = [];
  const kept: Package[] = [];
  let pinConsolidated = false;
  const removedNames = new Set<string>();
  const reserved = new Set(result.destinationNames.map(key));

  function add(
    item: Package,
    name: string,
    origins: Package[],
    previous?: Package,
  ) {
    const folder = previous ? basename(previous.path) : name;
    if (!previous && reserved.has(key(folder)))
      throw invalid(
        `Destination already exists: ${canonicalSkillSource}/${folder}`,
      );
    if (
      (!previous && !skillName.test(folder)) ||
      isUnsafeArchiveSegment(folder)
    )
      throw invalid(`Unsafe destination name: ${folder}`);
    reserved.add(key(folder));
    checkResources(item);
    copies.push({
      item,
      destination: canonicalSkillSource + "/" + folder,
      previous,
      origins,
    });
  }

  for (const [name, group] of groups) {
    const existing = group.filter(
      (item) => item.source === canonicalSkillSource,
    );
    const candidates = group.filter(
      (item) => !Object.hasOwn(request.renames, item.path),
    );
    const hasConflict =
      existing.length > 1 ||
      new Set(candidates.map((item) => item.hash)).size > 1;
    const choice = Object.hasOwn(request.choices, name)
      ? request.choices[name]
      : undefined;
    if (hasConflict && !choice) {
      conflicts.push({
        name,
        candidates: group.map((item) => item.path),
        existing: existing[0]?.path,
      });
      continue;
    }
    if (choice === "skip") {
      pinConsolidated = true;
      continue;
    }
    const chosen =
      choice === "keep"
        ? existing[0]
        : choice
          ? candidates.find((item) => item.path === choice)
          : candidates[0];
    if (!chosen && (choice || candidates.length))
      throw invalid(`Choose a valid version of ${name}.`);
    if (chosen) {
      if (existing.length > 1) {
        if (!existing.includes(chosen))
          throw invalid(
            `Select an existing destination for ${name}, or rename the incoming package.`,
          );
        pinConsolidated = true;
      }
      kept.push(chosen);
      if (request.consolidate && chosen.source !== canonicalSkillSource)
        add(
          chosen,
          name,
          group.filter((item) => item.hash === chosen.hash),
          existing[0],
        );
    }
    for (const item of group) {
      if (!Object.hasOwn(request.renames, item.path)) continue;
      if (!request.consolidate || existing.includes(item))
        throw invalid(
          "Only incoming packages can get a new identity during consolidation.",
        );
      const next = request.renames[item.path]!;
      if (groups.has(next) || removedNames.has(next))
        throw invalid(`Skill identity already exists: ${next}`);
      removedNames.add(next);
      add(renamePackage(item, next), next, [item]);
    }
  }

  const policy: Policy =
    legacy && state.policy
      ? state.policy
      : request.consolidate
        ? {
            mode: "single",
            custom: request.custom,
            sources: [canonicalSkillSource],
            packages: pinConsolidated
              ? [
                  ...kept
                    .filter((item) => item.source === canonicalSkillSource)
                    .map((item) => item.path),
                  ...copies.map((item) => item.destination),
                ]
              : undefined,
          }
        : {
            mode: request.mode,
            custom: request.custom,
            sources: request.sources,
            packages:
              request.mode !== "skip" &&
              (request.packages || Object.keys(request.choices).length)
                ? kept.map((item) => item.path)
                : undefined,
          };
  const provenance = { ...state.provenance };
  const unchanged = request.consolidate
    ? kept
        .filter((item) => item.source === canonicalSkillSource)
        .map((item) => ({
          destination: item.path,
          origins: groups
            .get(item.skill.name)!
            .filter((origin) => origin.hash === item.hash),
        }))
    : [];
  for (const { destination, origins } of [...unchanged, ...copies]) {
    const prior =
      Array.isArray(provenance[destination]) &&
      !copies.some((item) => item.destination === destination)
        ? (provenance[destination] as {
            source: string;
            version?: unknown;
            hash: string;
          }[])
        : [];
    provenance[destination] = [
      ...new Map(
        [
          ...prior,
          ...origins.map((item) => ({
            source: item.path,
            version: item.skill.metadata.version,
            hash: item.hash,
          })),
        ].map((entry) => [entry.source, entry]),
      ).values(),
    ];
  }
  const source = serializeToml({ schema_version: 1, ...policy, provenance });
  const preview = {
    destination: canonicalSkillSource,
    policy,
    conflicts,
    copies: copies.map((copy) => ({
      source: copy.item.path,
      destination: copy.destination,
      files: copy.item.files.map((file) => file.path),
      existing: copy.previous?.files.map((file) => file.path) ?? [],
    })),
    invalid: result.errors,
    skills: describe(result.packages),
    token: digest(
      JSON.stringify([
        project,
        legacy,
        request,
        state.source,
        result.detected,
        result.destinationNames,
        result.errors,
        result.packages.map((item) => [
          item.path,
          item.hash,
          item.files.map((file) => file.mode),
        ]),
      ]),
    ),
  };
  return { preview, copies, state, source };
}

export async function previewProjectSkills(
  project: string,
  input: unknown,
  legacy = false,
) {
  return (await prepare(project, input, legacy)).preview;
}

export async function applyProjectSkills(
  project: string,
  input: unknown,
  token: string,
  legacy = false,
) {
  const lock = await safePath(
    project,
    legacyYamlPath(policyPath(project)) + ".lock",
  );
  await writeFile(lock, "", { flag: "wx" }).catch((error) => {
    if (error.code === "EEXIST") throw stale();
    throw error;
  });
  const completed: string[] = [];
  try {
    const plan = await prepare(project, input, legacy);
    if (token !== plan.preview.token) throw stale();
    if (plan.preview.conflicts.length)
      throw invalid("Resolve every listed skill conflict before applying.");
    if (plan.copies.length)
      await mkdir(
        await safePath(project, join(project, canonicalSkillSource)),
        { recursive: true },
      );
    for (const copy of plan.copies) {
      const target = await safePath(project, join(project, copy.destination));
      const siblings = (await readdir(dirname(target))).filter(
        (name) => key(name) === key(basename(target)),
      );
      if (copy.previous) {
        if (siblings.length !== 1 || siblings[0] !== basename(target))
          throw stale();
        const current = await readPackage(
          project,
          canonicalSkillSource,
          copy.destination,
          { files: 0, bytes: 0 },
        );
        if (current.hash !== copy.previous.hash) throw stale();
        const backupRoot = await safePath(
          project,
          join(project, privateSkillRoot, "skill-backups"),
        );
        await mkdir(backupRoot, { recursive: true, mode: 0o700 });
        const backup = await mkdtemp(join(backupRoot, "replaced-"));
        await rename(target, join(backup, basename(target)));
        completed.push(`Backed up ${copy.destination} to ${backup}`);
      } else if (siblings.length) throw stale();
      await writePackage(project, copy.destination, copy.item);
      completed.push(copy.destination);
    }
    if ((await settings(project)).source !== plan.state.source) throw stale();
    if (plan.state.source !== plan.source)
      await writeFileAtomic(plan.state.path, plan.source, 0o600);
    return { ...plan.preview, applied: completed };
  } catch (error) {
    if (completed.length || !(error instanceof ContextStoreError))
      throw invalid(
        `Skill apply interrupted. Completed: ${completed.join(", ") || "none"}. ${error instanceof Error ? error.message : error}`,
      );
    throw error;
  } finally {
    await unlink(lock);
  }
}
