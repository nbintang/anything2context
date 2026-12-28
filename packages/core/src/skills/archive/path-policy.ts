const skipped = new Set([
  ".git",
  ".hg",
  ".svn",
  ".ssh",
  ".aws",
  ".gnupg",
  "node_modules",
  "dist",
  "build",
  "out",
  "coverage",
  ".cache",
  "cache",
  ".next",
  ".pnpm-store",
  "private",
  "credentials",
  "secrets",
]);
const sensitive =
  /^(?:\.env(?:\.|$)|credentials?(?:[._-]|$)|secrets?(?:[._-]|$))/i;
const unsafeSegment =
  /[<>:"/\\|?*]|[. ]$|^(?:con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³])(?:\.|$)/i;

export function isExcludedArchiveSegment(segment: string): boolean {
  return (
    skipped.has(segment.toLowerCase()) ||
    (segment.toLowerCase() !== ".env.example" && sensitive.test(segment)) ||
    /^\.a2c-migration-/i.test(segment)
  );
}

export function isUnsafeArchiveSegment(segment: string): boolean {
  return (
    !segment ||
    unsafeSegment.test(segment) ||
    Array.from(segment).some((character) => character.charCodeAt(0) < 32)
  );
}
