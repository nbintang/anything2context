import {
  decodeMarkdown,
  isExcludedArchiveSegment,
  isUnsafeArchiveSegment,
} from "@/filesystem/archive-paths";
import { writeFileAtomic } from "@/filesystem/file-operations";
import { safePath } from "@/filesystem/paths";
import {
  digest,
  invalid,
  key,
  resourceRevision,
  stale,
} from "@/skills/package-resources";
import {
  builtinSkillSources,
  canonicalSkillSource,
  privateSkillRoot,
  settings,
  skillLocation,
  writableSource,
} from "@/skills/project/discovery";
import { inventory } from "@/skills/project/inventory";
import { configSource, withManagerLock } from "@/skills/project/manager";
import {
  checkResources,
  inspectSkill,
  type Package,
  readPackage,
  renamePackage,
  writePackage,
} from "@/skills/project/package-files";
import {
  parseConfiguration,
  parseSkill,
  scanSecrets,
  serializeYaml,
  serializeToml,
  skillNamePattern as skillName,
} from "@anything2context/core";
import {
  mkdir,
  mkdtemp,
  readdir,
  rename,
  rmdir,
  writeFile,
} from "node:fs/promises";
import { dirname, join } from "node:path";

export async function changeSkillPackage(
  project: string,
  path: string,
  operation: "rename" | "trash",
  name: string | undefined,
  token?: string,
) {
  async function prepare() {
    const item = await inspectSkill(project, path);
    const manifest = item.files.find((file) => file.path === "SKILL.md");
    if (!manifest || !writableSource(item.source, item.state))
      throw invalid("Choose a writable skill package.");
    const configuration = await configSource(project);
    const config = parseConfiguration(
      configuration.source,
      configuration.format,
    );
    let identity = item.name;
    try {
      identity = parseSkill(
        decodeMarkdown(manifest.bytes),
        path,
        "project",
      ).name;
    } catch {
      /* An invalid package can still be moved to trash. */
    }
    const rule = config.skills[identity];
    if (
      (operation === "rename" && rule) ||
      (operation === "trash" && rule?.enabled)
    )
      throw invalid(
        operation === "rename"
          ? "Remove the skill's activation entry from Skill Configuration before renaming it."
          : "Deactivate the skill before moving it to trash.",
      );
    if (item.state.policy?.packages?.includes(path))
      throw invalid(
        "Remove the package from the explicit selection in Manage Sources first.",
      );
    let copy: Package | undefined;
    let destination: string | undefined;
    if (operation === "rename") {
      if (
        !name ||
        name === item.name ||
        name.length > 64 ||
        !skillName.test(name) ||
        isUnsafeArchiveSegment(name) ||
        isExcludedArchiveSegment(name)
      )
        throw invalid("Choose a new lowercase skill identity.");
      const result = await inventory(
        project,
        item.state.policy?.custom ?? [],
        !item.state.policy,
      );
      if (
        result.packages.some((pkg) => pkg.skill.name === name) ||
        (await readdir(dirname(item.folder))).some(
          (entry) => key(entry) === key(name),
        )
      )
        throw invalid("The new skill identity or destination already exists.");
      const original = await readPackage(project, item.source, path, {
        bytes: 0,
        files: 0,
      });
      if (resourceRevision(original) !== resourceRevision(item)) throw stale();
      copy = renamePackage(original, name);
      checkResources(copy);
      destination = item.source + "/" + name;
    }
    return {
      item,
      copy,
      destination,
      preview: {
        path,
        destination,
        files: item.files.map((file) => file.path),
        token: digest(
          JSON.stringify([
            path,
            destination,
            operation,
            configuration,
            item.state.source,
            resourceRevision(item),
          ]),
        ),
      },
    };
  }
  if (token === undefined) return (await prepare()).preview;
  return withManagerLock(project, async () => {
    const plan = await prepare();
    if (plan.preview.token !== token) throw stale();
    const trash = await safePath(
      project,
      join(project, privateSkillRoot, "skill-trash"),
    );
    await mkdir(trash, { recursive: true, mode: 0o700 });
    const batch = await mkdtemp(join(trash, "package-"));
    if (plan.copy && plan.destination)
      await writePackage(project, plan.destination, plan.copy);
    try {
      const latest = await inspectSkill(project, path);
      if (resourceRevision(latest) !== resourceRevision(plan.item))
        throw stale();
      const previous = await safePath(project, plan.item.folder);
      await rename(previous, join(batch, plan.item.name));
    } catch (failure) {
      if (plan.destination)
        throw invalid(
          `The copy exists at ${plan.destination}. The original could not be moved to trash.`,
        );
      throw failure;
    }
    if (
      plan.item.state.policy &&
      plan.item.state.provenance &&
      Object.hasOwn(plan.item.state.provenance, path)
    ) {
      const provenance = { ...plan.item.state.provenance };
      if (plan.destination) provenance[plan.destination] = provenance[path];
      delete provenance[path];
      await writeFileAtomic(
        plan.item.state.path,
        serializeToml({
          schema_version: 1,
          ...plan.item.state.policy,
          provenance,
        }),
        0o600,
      );
    }
    return { ...plan.preview, trashPath: join(batch, plan.item.name) };
  });
}

export async function createProjectSkill(
  project: string,
  source: string,
  name: string,
  description: string,
) {
  return withManagerLock(project, async () => {
    const state = await settings(project);
    if (
      !writableSource(source, state) ||
      ![...builtinSkillSources, ...(state.policy?.custom ?? [])].includes(
        source,
      )
    )
      throw invalid("Choose an explicitly selected project source.");
    if (
      !skillName.test(name) ||
      name.length > 64 ||
      isUnsafeArchiveSegment(name) ||
      isExcludedArchiveSegment(name) ||
      !description.trim()
    )
      throw invalid("Enter a unique lowercase skill name and a description.");
    const result = await inventory(
      project,
      state.policy?.custom ?? [],
      !state.policy,
    );
    if (result.packages.some((item) => item.skill.name === name))
      throw invalid("That skill identity already exists.");
    const parent = await safePath(project, join(project, source));
    if (source === canonicalSkillSource)
      await mkdir(parent, { recursive: true });
    if ((await readdir(parent)).some((entry) => key(entry) === key(name)))
      throw invalid("The destination already exists.");
    const path = source + "/" + name;
    const text = `---\n${serializeYaml({ name, description: description.trim() })}---\n\n# ${name.replaceAll("-", " ")}\n\n## Instructions\n\nDescribe the workflow for this skill.\n`;
    if (scanSecrets(text).length)
      throw invalid("Remove possible secrets from the skill description.");
    const packagePath = await safePath(project, join(project, path));
    await mkdir(packagePath);
    try {
      await writeFile(
        await safePath(project, join(packagePath, "SKILL.md")),
        text,
        { flag: "wx", mode: 0o600 },
      );
    } catch (error) {
      await rmdir(packagePath).catch(() => undefined);
      throw error;
    }
    return { path };
  });
}

export async function writableCanonicalDirectory(project: string) {
  const parent = await safePath(project, join(project, canonicalSkillSource));
  await mkdir(parent, { recursive: true });
  return new Set((await readdir(parent)).map(key));
}

export async function copyManagedSkill(
  project: string,
  path: string,
  name: string,
) {
  return withManagerLock(project, async () => {
    const state = await settings(project);
    const { source } = skillLocation(path, state);
    const item = await readPackage(project, source, path, {
      files: 0,
      bytes: 0,
    });
    const destination = canonicalSkillSource + "/" + name;
    if (
      path === destination ||
      !skillName.test(name) ||
      name.length > 64 ||
      isUnsafeArchiveSegment(name) ||
      isExcludedArchiveSegment(name)
    )
      throw invalid("Choose a safe destination skill identity.");
    const result = await inventory(
      project,
      state.policy?.custom ?? [],
      !state.policy,
    );
    if (
      result.packages.some(
        (candidate) => candidate.path !== path && candidate.skill.name === name,
      ) ||
      (await writableCanonicalDirectory(project)).has(key(name))
    )
      throw invalid(
        "That skill identity or destination already exists. Choose a distinct name.",
      );
    const copy = name === item.skill.name ? item : renamePackage(item, name);
    checkResources(copy);
    await writePackage(project, destination, copy);
    const policy = state.policy ?? {
      mode: "single",
      sources: [canonicalSkillSource],
      custom: [],
    };
    await writeFileAtomic(
      state.path,
      serializeToml({
        schema_version: 1,
        ...policy,
        provenance: {
          ...state.provenance,
          [destination]: [
            {
              source: path,
              version: item.skill.metadata.version,
              hash: item.hash,
            },
          ],
        },
      }),
      0o600,
    );
    return { path: destination };
  });
}
