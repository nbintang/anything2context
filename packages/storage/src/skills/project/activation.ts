import { decodeMarkdown } from "@/filesystem/archive-paths";
import { invalid } from "@/skills/package-resources";
import { settings, skillLocation } from "@/skills/project/discovery";
import { selectedPackages } from "@/skills/project/inventory";
import { configSource, withManagerLock } from "@/skills/project/manager";
import { checkResources, manifestIssue } from "@/skills/project/package-files";
import { parseConfiguration, resolveSkills } from "@anything2context/core";

export async function changeManagedSkillActivation(
  project: string,
  path: string,
  enabled: boolean,
  persist: (
    name: string,
    source: string,
    format: "toml" | "yaml",
  ) => Promise<void>,
) {
  return withManagerLock(project, async () => {
    const state = await settings(project);
    const { name } = skillLocation(path, state);
    const selected = await selectedPackages(project);
    const item = selected.find((item) => item.path === path);
    const identity = item?.skill.name ?? name;
    const file = await configSource(project);
    const source = file.source ?? "schema_version = 1\n";
    const config = parseConfiguration(source, file.format);
    if (
      enabled &&
      (!item ||
        manifestIssue(
          path,
          name,
          decodeMarkdown(
            item.files.find((file) => file.path === "SKILL.md")!.bytes,
          ),
        ))
    )
      throw invalid(
        "Select a valid, unambiguous package in Manage Sources first.",
      );
    if (enabled && item) {
      checkResources(item);
      try {
        resolveSkills([item.skill], {
          [identity]: { ...config.skills[identity], enabled: true },
        });
      } catch (error) {
        throw invalid((error as Error).message);
      }
    }
    if ((config.skills[identity]?.enabled === true) === enabled) return;
    await persist(identity, source, file.format);
    return identity;
  });
}
