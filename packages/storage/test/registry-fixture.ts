import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { zipSync } from "fflate";
import { catalogId, type CatalogSkill } from "@anything2context/core";
import {
  digest,
  snapshot,
} from "../../../tools/anything2context-registry/src/catalog.ts";

export const fixtureCommit = "a".repeat(40);
export const fixtureTime = "2026-01-05T08:00:00.000Z";
export const fixtureManifest =
  "---\nname: frontend-design\ndescription: Design React interfaces\nlicense: MIT\n---\n\n# Frontend notes\n\n<script>window.fixtureExecuted = true</script>\n\n" +
  '<div data-type="embed" data-node="iframe" data-uri="https://example.com"></div>\n';
export const fixtureArchive = zipSync({
  "owner-skills-aabb/skills/frontend-design/SKILL.md": new TextEncoder().encode(
    fixtureManifest,
  ),
  "owner-skills-aabb/skills/frontend-design/references/notes.txt":
    new TextEncoder().encode("Review component accessibility."),
  "owner-skills-aabb/skills/frontend-design/assets/palette.bin": new Uint8Array(
    [0, 255, 0],
  ),
});

export function fixtureSkill(index = 0): CatalogSkill {
  const name = index ? "tool-" + index : "frontend-design";
  const packagePath = "skills/" + name;
  return {
    id: catalogId(index + 100, packagePath),
    name,
    description: index
      ? "Development automation and integration tool " + index
      : "Design React interfaces",
    category: index ? "Development" : "Design",
    categorySource: "registry",
    tags: index ? ["development", "automation"] : ["frontend", "react"],
    packageLicense: "MIT",
    repositoryLicense: null,
    fileCount: 3,
    packageBytes:
      Buffer.byteLength(fixtureManifest) +
      Buffer.byteLength("Review component accessibility.") +
      3,
    manifestDigest: digest(fixtureManifest),
    repositoryStars: index,
    indexedAt: fixtureTime,
    source: {
      provider: "github",
      repository: index ? "owner/tools-" + index : "owner/skills",
      repositoryId: index + 100,
      repositoryUrl: index
        ? "https://github.com/owner/tools-" + index
        : "https://github.com/owner/skills",
      commit: fixtureCommit,
      archived: false,
      packagePath,
      manifestPath: packagePath + "/SKILL.md",
    },
  };
}

export async function writeRegistryFixture(
  directory: string,
  skills: CatalogSkill[],
) {
  const built = snapshot(skills, fixtureTime);
  const target = join(directory, built.manifest.artifacts[0].path);
  await mkdir(dirname(target), { recursive: true });
  await writeFile(target, built.catalog);
  await writeFile(
    join(directory, "manifest.json"),
    JSON.stringify(built.manifest),
  );
  return built;
}
