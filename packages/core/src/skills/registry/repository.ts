import {
  isExcludedArchiveSegment,
  isUnsafeArchiveSegment,
} from "@/skills/archive/path-policy";

export const githubRepository = /^[a-z0-9-]{1,39}\/[a-z0-9_.-]{1,100}$/i;
export const gitCommit = /^[a-f0-9]{40}$/;

export function normalizeRepository(value: string) {
  const repository = value.toLowerCase();
  return githubRepository.test(repository) &&
    !repository.endsWith(".git") &&
    repository.split("/").every((part) => !isUnsafeArchiveSegment(part))
    ? repository
    : undefined;
}

export function registryPackagePath(value: string) {
  return (
    value === "" ||
    (value.length <= 512 &&
      value
        .split("/")
        .every(
          (segment) =>
            !isUnsafeArchiveSegment(segment) &&
            !isExcludedArchiveSegment(segment) &&
            !/\p{C}/u.test(segment),
        ))
  );
}

export function catalogId(repositoryId: number, packagePath: string) {
  return "github:" + repositoryId + ":" + packagePath;
}
