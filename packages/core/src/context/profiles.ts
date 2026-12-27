export const contextProfiles = [
  "development",
  "debugging",
  "code-review",
  "testing",
  "refactoring",
  "deployment",
  "documentation",
] as const;

export type ContextProfile = (typeof contextProfiles)[number];

export function matchesProfile(
  profiles: readonly ContextProfile[] | undefined,
  profile: ContextProfile,
): boolean {
  return profiles === undefined || profiles.includes(profile);
}

export function parseProfile(value: unknown): ContextProfile {
  const profile = contextProfiles.find((candidate) => candidate === value);
  if (!profile) throw new Error("Unknown context profile: " + String(value));
  return profile;
}
