import { ContextStoreError } from "@/filesystem/errors";
import { rememberZipPath, ZipError } from "@anything2context/core/skill-zip";

export function rememberArchivePath(
  paths: Map<string, string>,
  segments: string[],
  directory = false,
) {
  try {
    rememberZipPath(paths, segments, directory);
  } catch (error) {
    if (error instanceof ZipError)
      throw new ContextStoreError(error.status, error.message);
    throw error;
  }
}

export {
  isExcludedArchiveSegment,
  isUnsafeArchiveSegment,
} from "@anything2context/core";
export {
  decodeMarkdown,
  maxArchiveBytes,
  maxArchiveFiles,
} from "@anything2context/core/skill-zip";
