import { ContextStoreError } from "@/filesystem/errors";
import {
  type SkillCandidate,
  githubSkillCandidates,
} from "@/skills/managed/import-export";
import { managedDigest, managedRelative } from "@/skills/managed/paths";
import { skillText, validateManagedPackage } from "@/skills/managed/validation";
import { skillResourceHasSecret } from "@/skills/package-resources";
import { discoverRegistry } from "@/skills/registry/discover";
import { type RegistrySelection } from "@anything2context/core";

const lifetimeMs = 60_000;

export function registryPackagePreview(
  registry: ReturnType<typeof discoverRegistry>,
) {
  let pending: { key: string; result: Promise<SkillCandidate> } | undefined;
  let staged: { key: string; candidate: SkillCandidate } | undefined;
  let expiry: ReturnType<typeof setTimeout> | undefined;

  function clear() {
    clearTimeout(expiry);
    staged = undefined;
  }

  async function candidate(selection: RegistrySelection) {
    const { entry, catalogVersion } = await registry.entry(selection);
    const { source } = entry;
    const key = JSON.stringify([
      entry.id,
      source.commit,
      entry.manifestDigest,
      catalogVersion,
    ]);
    if (staged?.key === key) return staged.candidate;
    if (pending?.key === key) return pending.result;
    if (pending)
      throw new ContextStoreError(
        412,
        "Wait for the current package download.",
      );
    clear();
    const result = (async () => {
      const candidates = await githubSkillCandidates({
        url: source.repositoryUrl,
        kind: "commit",
        ref: source.commit,
        directory: source.packagePath,
      });
      const item = candidates.find(
        ({ origin }) =>
          origin.path === source.packagePath && origin.commit === source.commit,
      );
      const manifest = item?.resources.files.find(
        ({ path }) => path === "SKILL.md",
      );
      if (
        !item ||
        item.name !== entry.name ||
        !manifest ||
        item.resources.files.length !== entry.fileCount ||
        item.resources.files.reduce(
          (total, file) => total + file.bytes.length,
          0,
        ) !== entry.packageBytes ||
        managedDigest(manifest.bytes) !== entry.manifestDigest
      )
        throw new ContextStoreError(
          422,
          "Package differs from this indexed revision. Sync Discover and review it again.",
        );
      item.origin = {
        ...item.origin,
        sourceId: entry.id,
        catalogVersion,
        packageLicense: entry.packageLicense,
        repositoryLicense: entry.repositoryLicense,
      };
      staged = { key, candidate: item };
      expiry = setTimeout(clear, lifetimeMs);
      expiry.unref();
      return item;
    })();
    pending = { key, result };
    try {
      return await result;
    } finally {
      pending = undefined;
    }
  }

  return {
    async preview(selection: RegistrySelection, file: string) {
      managedRelative(file);
      const item = await candidate(selection);
      const entry = item.resources.files.find(({ path }) => path === file);
      return {
        files: item.resources.files.map(({ path }) => path),
        directories: item.resources.directories,
        text:
          entry && !skillResourceHasSecret(entry.bytes)
            ? skillText(entry)
            : undefined,
        bytes: entry?.bytes.length,
        issues: validateManagedPackage(item.name, item.resources).issues.map(
          ({ message }) => message,
        ),
      };
    },
    async take(selection: RegistrySelection) {
      const item = await candidate(selection);
      if (staged?.candidate === item) clear();
      return item;
    },
  };
}
