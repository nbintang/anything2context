import { decodeMarkdown } from "@/filesystem/archive-paths";
import { managedName, managedRelative } from "@/skills/managed/paths";
import {
  encodeSkillText,
  readPackageResources,
  skillResourceHasSecret,
} from "@/skills/package-resources";
import {
  isPrivateMarkdown,
  parseSkill,
  setSkillProperty,
} from "@anything2context/core";

export const limit = 512 * 1024;

const textExtension =
  /\.(md|markdown|txt|json|ya?ml|toml|[cm]?js|tsx?|jsx|py|sh|ps1|bat|css|html|xml|ini|csv|rs|go|rb)$/i;

export type SkillResources = Awaited<ReturnType<typeof readPackageResources>>;

type SkillFile = SkillResources["files"][number];

export function skillText(file?: SkillFile) {
  if (!file || file.bytes.length > limit || !textExtension.test(file.path))
    return;
  try {
    const text = decodeMarkdown(file.bytes);
    if (!text.includes("\0")) return text;
  } catch {
    return undefined;
  }
}

export function validateManagedPackage(
  name: string,
  resources: SkillResources,
  scan = true,
) {
  const issues: {
    severity: "error" | "warning";
    code: string;
    message: string;
    file: string;
    package: string;
  }[] = [];
  function issue(
    severity: "error" | "warning",
    code: string,
    message: string,
    file: string,
  ) {
    issues.push({ severity, code, message, file, package: name });
  }
  const manifest = resources.files.find((file) => file.path === "SKILL.md");
  let skill;
  try {
    managedName(name);
    const text = skillText(manifest);
    if (text === undefined)
      throw new Error(
        "SKILL.md is missing or is not supported UTF-8 text up to 512 KiB.",
      );
    skill = parseSkill(text, name + "/SKILL.md", "global");
    if (skill.name !== name)
      throw new Error("SKILL.md name must match the package directory.");
  } catch (error) {
    issue("error", "manifest", (error as Error).message, "SKILL.md");
  }
  for (const path of [
    ...resources.directories,
    ...resources.files.map((file) => file.path),
  ]) {
    try {
      managedRelative(path);
    } catch {
      issue("error", "path", "Unsafe or excluded package resource.", path);
    }
  }
  if (scan) {
    for (const file of resources.files) {
      if (skillResourceHasSecret(file.bytes))
        issue(
          "error",
          "secret",
          "Possible secret in a package resource.",
          file.path,
        );
      else if (
        textExtension.test(file.path) &&
        file.bytes.length <= limit &&
        skillText(file) === undefined
      )
        issue(
          "warning",
          "encoding",
          "This file cannot be edited as text.",
          file.path,
        );
    }
  }
  if (skill && scan) {
    const paths = new Set([
      ...resources.directories,
      ...resources.files.map((file) => file.path),
    ]);
    for (const match of skill.body.matchAll(
      /\]\((\.?\/?(?:references|assets|scripts|templates)\/[^\s)#]+)\)/g,
    )) {
      const path = match[1]!.replace(/^\.\//, "");
      if (!paths.has(path))
        issue(
          "warning",
          "reference",
          "Missing local resource: " + path,
          "SKILL.md",
        );
    }
  }
  const status = issues.some((entry) => entry.severity === "error")
    ? "invalid"
    : issues.length
      ? "warning"
      : scan
        ? "valid"
        : "not validated";
  return { skill, issues, status };
}

export function renameManagedResources(
  resources: SkillResources,
  name: string,
) {
  return {
    ...resources,
    files: resources.files.map((file) =>
      file.path === "SKILL.md"
        ? {
            ...file,
            bytes: encodeSkillText(
              setSkillProperty(decodeMarkdown(file.bytes), "name", name),
              file,
            ),
          }
        : file,
    ),
  };
}

export function exportableManagedPackage(resources: SkillResources) {
  try {
    return resources.files.every(
      (file) =>
        !skillResourceHasSecret(file.bytes) &&
        (!/\.(md|markdown)$/i.test(file.path) ||
          !isPrivateMarkdown(decodeMarkdown(file.bytes))),
    );
  } catch {
    return false;
  }
}
