const reservedFolders = new Set([
  "ai",
  "blocks",
  "cache",
  "history",
  "profiles",
  "private",
  "rules",
  "skills",
  "managed-skill-metadata",
  "managed-skill-recovery",
  "managed-skill-trash",
  "snapshots",
  "templates",
  "node_modules",
  "dist",
  "build",
  "out",
  "coverage",
  "credentials",
  "secrets",
  "global",
  "registries",
]);

export function contextSegment(name: string) {
  return (
    !!name &&
    !name.startsWith(".") &&
    !/[<>:"/\\|?*]|[. ]$|^(?:con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³]) *(?:\.|$)/i.test(
      name,
    ) &&
    !Array.from(name).some((character) => character.charCodeAt(0) < 32)
  );
}

export function contextFolder(name: string) {
  return contextSegment(name) && !reservedFolders.has(name.toLowerCase());
}

export function formatContextName(name: string, kind: "document" | "folder") {
  const label = name.trim().normalize("NFKD").toLowerCase();
  const stem = (kind === "document" ? label.replace(/\.md$/, "") : label)
    .replace(/\p{M}/gu, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-/, "")
    .slice(0, 80)
    .replace(/-$/, "");
  if (!stem) return kind;
  if (
    !contextFolder(stem) ||
    stem === "context" ||
    (kind === "document" && stem === "skill")
  )
    return `${kind}-${stem}`;
  return stem;
}
