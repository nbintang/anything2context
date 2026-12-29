import {
  globalPortableApplicationFiles,
  isManagedMetadata,
  legacyYamlPath,
  projectApplicationFiles,
} from "@/filesystem/application-file";
import { readProjectContextSource } from "@/context/sources";
import {
  decodeMarkdown,
  isExcludedArchiveSegment,
  isUnsafeArchiveSegment,
} from "@/filesystem/archive-paths";
import { legacyPrivateMarkdown } from "@anything2context/core";
import { ContextStoreError } from "@/filesystem/errors";
import { exists, safePath } from "@/filesystem/paths";
import { skillResourceHasSecret } from "@/skills/package-resources";
import {
  configurationValuesHaveSecrets,
  contextFolder,
  contextSegment,
  object,
  readConfiguration,
  parseConfigurationData,
  parseContext,
  parseProfile,
  parseSkill,
  resolveAiSettings,
  scanSecrets,
  serializeApplicationData,
} from "@anything2context/core";
import { createHash } from "node:crypto";
import { constants } from "node:fs";
import { lstat, open } from "node:fs/promises";
import { join } from "node:path";

export const invalidBackup = (message: string) =>
  new ContextStoreError(422, message);

export const tooLarge = () =>
  new ContextStoreError(
    413,
    "Backup exceeds 5,000 files, 64 MiB total, or 16 MiB per file.",
  );

export const maxBackupFileBytes = 16 * 1024 * 1024;

export const hashBackupBytes = (bytes: Uint8Array | string) =>
  createHash("sha256").update(bytes).digest("hex");

const credential =
  /^(?:auth(?:entication|orization|token|state)?|password(?:hash|salt)?|passphrase|apikey|clientsecret|accesstoken|refreshtoken|oauthtoken|session(?:token|secret|signingsecret|signingkey)?|jwt(?:secret|key)?|bootstrap(?:token|credential|password)?|secret(?:key)?|environment|credentials?)$/i;

export const blockPin =
  /^[a-z0-9][a-z0-9-]*@(?:0|[1-9]\d{0,8})\.(?:0|[1-9]\d{0,8})\.(?:0|[1-9]\d{0,8})$/;

export const blockPath = (pin: string) =>
  "blocks/" + pin.replace("@", "/") + ".md";

export function backupPath(path: string) {
  const parts = path.split("/");
  if (
    path.length > 1024 ||
    parts.length > 64 ||
    parts.some(
      (part) =>
        isUnsafeArchiveSegment(part) ||
        isExcludedArchiveSegment(part) ||
        /^(?:auth|authentication|session|sessions|password|token|credentials|keychain|\.gitmodules|\.gitattributes)(?:[.-]|$)|(?:\.lock|\.bak|\.tmp|\.pem|\.key|\.pfx|\.p12|\.kdbx)$/i.test(
          part,
        ) ||
        /^\.tmp-/i.test(part) ||
        /^id_(?:rsa|ecdsa|ed25519)(?:\.|$)/i.test(part),
    )
  )
    throw invalidBackup("Unsafe or excluded backup path: " + path);
  return parts;
}

export function canonicalPortablePath(
  scope: "global" | "project",
  name: string,
) {
  const settings =
    scope === "global"
      ? globalPortableApplicationFiles
      : projectApplicationFiles;
  return settings.some((path) => legacyYamlPath(path) === name) ||
    (scope === "global" && isManagedMetadata(name))
    ? name.replace(/\.yaml$/, ".toml")
    : name;
}

export function portableCategory(scope: "global" | "project", name: string) {
  const path = canonicalPortablePath(scope, name);
  const parts = path.split("/");
  const filename = parts.at(-1)!;
  if (path === "config.toml") return "settings";
  if (path === (scope === "global" ? "ai/providers.toml" : "ai.toml"))
    return "provider-definitions";
  if (
    path === "layout.toml" ||
    (scope === "project" && path === "profile.local.toml")
  )
    return "project-metadata";
  if (scope === "project" && path === "skill-sources.toml")
    return "skill-source-selection";
  if (scope === "global" && isManagedMetadata(path)) return "project-metadata";
  if (scope === "global" && path === "registries.toml") return "registries";
  if (scope === "global" && /^ai-history-[\w-]{1,128}\.json$/.test(path))
    return "enhancement-history";
  if (
    (parts[0] === "skills" ||
      (scope === "global" && parts[0] === "external-skills")) &&
    parts.length >= 3 &&
    /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(parts[1]!)
  )
    return "skills";
  if (
    scope === "global" &&
    /^blocks\/[^/]+\/[^/]+\.md$/.test(path) &&
    blockPin.test(parts[1] + "@" + filename.slice(0, -3))
  )
    return "blocks";
  if (
    scope === "global" &&
    parts[0] === "templates" &&
    parts.length === 2 &&
    /\.md$/i.test(filename)
  )
    return "templates";
  if (
    parts.slice(0, -1).every(contextFolder) &&
    contextSegment(filename) &&
    /\.md$/i.test(filename) &&
    filename.toLowerCase() !== "skill.md"
  )
    return "context";
}

export async function readBackupFile(
  root: string,
  name: string,
  limit = maxBackupFileBytes,
) {
  const path = await safePath(root, join(root, ...name.split("/")));
  if (!(await exists(path))) return undefined;
  const before = await lstat(path, { bigint: true });
  if (!before.isFile() || before.nlink !== 1n)
    throw invalidBackup("Expected an ordinary file: " + name);
  if (before.size > limit) throw tooLarge();
  const handle = await open(
    path,
    constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0),
  );
  try {
    const opened = await handle.stat({ bigint: true });
    const stale = () =>
      new ContextStoreError(412, "File changed while reading: " + name);
    if (
      !opened.isFile() ||
      opened.nlink !== 1n ||
      opened.ino !== before.ino ||
      opened.size !== before.size ||
      opened.mtimeNs !== before.mtimeNs
    )
      throw stale();
    const bytes = Buffer.alloc(Number(opened.size));
    let offset = 0;
    while (offset < bytes.length) {
      const { bytesRead } = await handle.read(
        bytes,
        offset,
        bytes.length - offset,
        offset,
      );
      if (!bytesRead) throw stale();
      offset += bytesRead;
    }
    const after = await lstat(await safePath(root, path), { bigint: true });
    if (
      after.ino !== opened.ino ||
      after.mtimeNs !== opened.mtimeNs ||
      after.size !== opened.size
    )
      throw stale();
    return {
      bytes,
      mode: Number(opened.mode & 0o777n),
      mtime: Math.max(0, Math.trunc(Number(opened.mtimeMs))),
    };
  } finally {
    await handle.close();
  }
}

function credentialField(value: unknown): boolean {
  if (Array.isArray(value)) return value.some(credentialField);
  if (value === null || typeof value !== "object") return false;
  return Object.entries(value).some(
    ([key, child]) =>
      credential.test(key.replace(/[_-]/g, "")) ||
      ["__proto__", "constructor", "prototype"].includes(key) ||
      credentialField(child),
  );
}

export function destinationHasCredential(name: string, bytes: Uint8Array) {
  if (skillResourceHasSecret(bytes)) return true;
  if (!/\.(?:ya?ml|json|toml)$/i.test(name)) return false;
  try {
    const source = decodeMarkdown(bytes);
    const data: unknown = /\.json$/i.test(name)
      ? JSON.parse(source)
      : parseConfigurationData(
          source,
          name.endsWith(".toml") ? "toml" : "yaml",
        );
    return credentialField(data) || configurationValuesHaveSecrets(data);
  } catch {
    return false;
  }
}

/** Configuration is portable only after machine bindings and pre-approved AI access are removed. */
export function validatePortableFile(
  scope: "global" | "project",
  path: string,
  category: string,
  bytes: Uint8Array,
  collecting: boolean,
  mtime: number,
) {
  if (category === "skills") {
    if (skillResourceHasSecret(bytes))
      throw invalidBackup("Possible credential in " + path);
    if (/^(?:skills|external-skills)\/[^/]+\/SKILL\.md$/.test(path)) {
      const skill = parseSkill(decodeMarkdown(bytes), path, scope);
      if (credentialField(skill.metadata))
        throw invalidBackup("Credential field in " + path);
      if (skill.name !== path.split("/")[1])
        throw invalidBackup(
          "Skill identity does not match its directory: " + path,
        );
    }
    return bytes;
  }
  const source = decodeMarkdown(bytes);
  const findings = scanSecrets(source);
  if (findings.length)
    throw invalidBackup(
      "Possible credential (" + findings[0]!.rule + ") in " + path,
    );
  if (category === "instructions") {
    if (legacyPrivateMarkdown(source)) throw invalidBackup("Private native instruction: " + path);
    return bytes;
  }
  if (
    category === "context" ||
    category === "blocks" ||
    category === "templates"
  ) {
    if (category === "context") {
      const doc = readProjectContextSource(
        bytes,
        path,
        new Date(mtime),
        scope,
      ).document;
      if (credentialField(doc.frontmatter))
        throw invalidBackup("Credential field in " + path);
    } else if (category === "blocks") {
      const meta = parseContext(source).frontmatter;
      if (
        meta.scope !== "global" ||
        meta.includes !== undefined ||
        blockPath(meta.id + "@" + String(meta.version)) !== path ||
        typeof meta.name !== "string" ||
        !Array.isArray(meta.tags) ||
        credentialField(meta)
      )
        throw invalidBackup("Invalid reusable block: " + path);
    } else if (/^\uFEFF?---[\t ]*\r?\n/.test(source)) {
      const meta = parseContext(source).frontmatter;
      if (meta.scope !== "project" || credentialField(meta))
        throw invalidBackup("Invalid project template: " + path);
    }
    return bytes;
  }

  const canonical = canonicalPortablePath(scope, path);
  const format = path.endsWith(".toml") ? "toml" : "yaml";
  const data = object(
    category === "enhancement-history"
      ? JSON.parse(source)
      : parseConfigurationData(source, format),
  );
  const portableSource = () =>
    collecting && format === "yaml"
      ? Buffer.from(serializeApplicationData(data, canonical))
      : bytes;
  if (credentialField(data) || configurationValuesHaveSecrets(data))
    throw invalidBackup("Credential or unsafe field in " + path);
  if (category === "enhancement-history") {
    if (
      data.schema_version !== 1 ||
      typeof data.enabled !== "boolean" ||
      !Array.isArray(data.entries) ||
      data.entries.length > 500 ||
      data.entries.some((entry) => {
        const row = object(entry);
        return (
          typeof row.timestamp !== "number" ||
          typeof row.requestId !== "string" ||
          typeof row.projectId !== "string" ||
          Object.keys(row).some(
            (key) =>
              ![
                "requestId",
                "projectId",
                "provider",
                "model",
                "mode",
                "timestamp",
                "usage",
                "costEstimated",
                "errorCategory",
                "status",
              ].includes(key),
          )
        );
      })
    )
      throw invalidBackup("Invalid enhancement history: " + path);
    return bytes;
  }
  if (category === "registries") {
    if (
      data.schema_version !== 1 ||
      !Array.isArray(data.registries) ||
      data.registries.length
    )
      throw invalidBackup(
        "Only the current empty registry configuration is portable.",
      );
    return portableSource();
  }
  if (category === "project-metadata") {
    if (path.startsWith("managed-skill-metadata/")) {
      if (
        data.schema_version !== 1 ||
        credentialField(data) ||
        Object.keys(data).some(
          (key) =>
            ![
              "schema_version",
              "id",
              "category",
              "tags",
              "favorite",
              "added",
              "origin",
            ].includes(key),
        )
      )
        throw invalidBackup("Invalid managed skill metadata.");
      const origin = object(data.origin ?? {});
      if (origin.type === "folder") delete origin.source;
      if (origin.type === "agent-source" || origin.type === "custom-source") {
        delete origin.source;
        delete origin.path;
        delete origin.sourceId;
      }
      return collecting
        ? Buffer.from(
            serializeApplicationData(
              {
                ...data,
                ...(data.origin !== undefined ? { origin } : {}),
              },
              canonical,
            ),
          )
        : bytes;
    }
    if (canonical === "profile.local.toml") {
      if (data.schema_version !== 1 || typeof data.profile !== "string")
        throw invalidBackup("Invalid project profile.");
      parseProfile(data.profile);
    } else if (data.schema_version !== 1 || data.layout !== 2) {
      throw invalidBackup("Invalid context layout marker.");
    }
    return portableSource();
  }
  if (category === "skill-source-selection") {
    if (
      data.schema_version !== 1 ||
      Object.keys(data).some(
        (key) =>
          !["schema_version", "mode", "sources", "packages"].includes(key),
      ) ||
      !["single", "skip"].includes(String(data.mode)) ||
      (data.mode === "skip"
        ? data.sources !== undefined || data.packages !== undefined
        : !Array.isArray(data.sources) ||
          data.sources.length !== 1 ||
          data.sources[0] !== ".agents/skills" ||
          !Array.isArray(data.packages) ||
          data.packages.some(
            (name) =>
              typeof name !== "string" ||
              !/^\.agents\/skills\/[a-z0-9]+(?:-[a-z0-9]+)*$/.test(name),
          ))
    )
      throw invalidBackup("Invalid portable skill source selection.");
    return portableSource();
  }
  const config = readConfiguration(data);
  let changed = false;
  const settings = object(data.settings ?? {});
  if ("skill_source" in settings) {
    delete settings.skill_source;
    changed = true;
  }
  if (settings.ai !== undefined) {
    const ai = object(settings.ai);
    if (ai.trusted !== undefined) {
      delete ai.trusted;
      changed = true;
    }
    if (ai.policy === "trusted") {
      ai.policy = "ask";
      changed = true;
    }
    for (const provider of Object.values(object(ai.providers ?? {}))) {
      const row = object(provider);
      if ("credential_env" in row) {
        delete row.credential_env;
        changed = true;
      }
    }
    const { ai: checked } = config.settings;
    if (scope === "global") {
      // Dedicated definitions take precedence over legacy settings embedded in config.toml.
      const settingsForValidation =
        canonical === "config.toml" && ai.providers === undefined
          ? { ...object(checked), provider: undefined }
          : checked;
      resolveAiSettings(
        { ai: settingsForValidation as typeof checked & {} },
        {},
      );
    } else
      resolveAiSettings(
        {
          ai: {
            providers: Object.fromEntries(
              typeof ai.provider === "string"
                ? [[ai.provider, { endpoint: "https://example.invalid/" }]]
                : [],
            ),
          },
        },
        { ai: checked! },
      );
  }
  if (changed && !collecting)
    throw invalidBackup("Machine-specific or trusted AI settings in " + path);
  return changed
    ? Buffer.from(serializeApplicationData(data, canonical))
    : portableSource();
}
