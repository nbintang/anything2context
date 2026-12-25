import { createHash } from "node:crypto";
import {
  catalogSchema,
  catalogStatistics,
  maxCatalogBytes,
  readRegistryCatalog,
  registryId,
  registryManifestSchema,
  registrySchemaVersion,
  type CatalogSkill,
} from "@anything2context/core";

export function digest(value: string | Uint8Array) {
  return createHash("sha256").update(value).digest("hex");
}

export function snapshot(entries: CatalogSkill[], generatedAt: string) {
  const skills = [...entries].sort((a, b) =>
    a.id < b.id ? -1 : a.id > b.id ? 1 : 0,
  );
  catalogSchema.parse({ schemaVersion: registrySchemaVersion, skills });
  const catalog =
    JSON.stringify({ schemaVersion: registrySchemaVersion, skills }) + "\n";
  const size = Buffer.byteLength(catalog);
  if (size > maxCatalogBytes)
    throw new Error("Catalog exceeds publication limit.");
  const catalogVersion = digest(catalog);
  const path = "snapshots/" + catalogVersion + "/catalog.json";
  const manifest = registryManifestSchema.parse({
    schemaVersion: registrySchemaVersion,
    registryId,
    generatedAt,
    catalogVersion,
    statistics: catalogStatistics(skills),
    artifacts: [{ path, sha256: catalogVersion, size }],
  });
  return { catalog, manifest };
}

export function validateSnapshot(manifestInput: unknown, read: Uint8Array) {
  const manifest = registryManifestSchema.parse(manifestInput);
  readRegistryCatalog(manifest, read, digest(read));
  return manifest;
}
