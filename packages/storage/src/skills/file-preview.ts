import {
  decodeMarkdown,
  isExcludedArchiveSegment,
  isUnsafeArchiveSegment,
} from "@/filesystem/archive-paths";
import { ContextStoreError } from "@/filesystem/errors";
import {
  digest,
  restrictedResource,
  textEncoding,
  type Resource,
} from "@/skills/package-resources";
import {
  classifyFile,
  maxFilePreviewBytes,
  type FilePreviewData,
  type SkillPackagePreview,
} from "@anything2context/core/file-preview";

export interface SkillFileRequest {
  file: string;
  mode?: "image" | "download";
  revision?: string;
}

export interface SkillFileResult {
  data: SkillPackagePreview;
  body?: { bytes: Uint8Array; mimeType: string; name: string };
}

export function selectedResource(request: SkillFileRequest) {
  const parts = request.file.split("/");
  if (parts.length > 64 || parts.some(isUnsafeArchiveSegment))
    throw new ContextStoreError(
      422,
      "Choose a safe path relative to the skill package.",
    );
  return { file: request.file, download: request.mode === "download" };
}

function signature(bytes: Buffer, offset: number, value: string) {
  return (
    bytes.subarray(offset, offset + value.length).toString("latin1") === value
  );
}

function imageMime(bytes: Buffer) {
  if (signature(bytes, 0, "\x89PNG\r\n\x1a\n")) return "image/png";
  if (signature(bytes, 0, "\xff\xd8\xff")) return "image/jpeg";
  if (signature(bytes, 0, "GIF87a") || signature(bytes, 0, "GIF89a"))
    return "image/gif";
  if (signature(bytes, 0, "RIFF") && signature(bytes, 8, "WEBP"))
    return "image/webp";
  if (bytes.length >= 16 && signature(bytes, 4, "ftyp")) {
    const end = bytes.readUInt32BE(0);
    if (end >= 16 && end <= bytes.length) {
      if (signature(bytes, 8, "avif") || signature(bytes, 8, "avis")) return "image/avif";
      for (let offset = 16; offset + 4 <= end; offset += 4) {
        if (signature(bytes, offset, "avif") || signature(bytes, offset, "avis")) return "image/avif";
      }
    }
  }
  if (
    signature(bytes, 0, "\0\0\x01\0") &&
    bytes.length >= 6 &&
    bytes.readUInt16LE(4)
  )
    return "image/x-icon";
}

function binaryMime(bytes: Buffer) {
  if (signature(bytes, 0, "%PDF-")) return "application/pdf";
  if (signature(bytes, 0, "PK\x03\x04") || signature(bytes, 0, "PK\x05\x06"))
    return "application/zip";
  if (signature(bytes, 0, "\x1f\x8b\x08")) return "application/gzip";
  if (signature(bytes, 0, "\x7fELF") || signature(bytes, 0, "\0asm"))
    return "application/octet-stream";
}

function previewResource(entry: Resource): FilePreviewData {
  const { path, bytes, modified } = entry;
  const size = entry.size ?? bytes.length;
  const oversized = size > maxFilePreviewBytes;
  const restricted =
    path.split("/").some(isExcludedArchiveSegment) ||
    (!oversized && restrictedResource(entry));
  const base = {
    relativePath: path,
    size,
    modified:
      modified === undefined ? undefined : new Date(modified).toISOString(),
    downloadable: !restricted,
  };
  const format = classifyFile(path);
  const fallback = (
    reason: Extract<FilePreviewData["preview"], { kind: "metadata" }>["reason"],
    mimeType?: string,
  ): FilePreviewData => ({
    file: {
      ...(reason === "binary" && format.category === "unknown"
        ? classifyFile(path, mimeType ?? "application/octet-stream")
        : format),
      ...base,
      mimeType,
      revision:
        entry.size === undefined && !oversized && !restricted
          ? digest(bytes)
          : undefined,
    },
    preview: { kind: "metadata", reason },
  });
  if (restricted) return fallback("restricted");
  if (oversized) return fallback("oversized");
  const mimeType = imageMime(bytes);
  if (mimeType) {
    return {
      file: {
        ...format,
        ...base,
        mimeType,
        category: "image",
        label: "Image",
        language: null,
        revision: digest(bytes),
      },
      preview: { kind: "image" },
    };
  }
  const binary = binaryMime(bytes);
  if (
    binary ||
    ["image", "archive", "document", "media", "binary"].includes(
      format.category,
    )
  )
    return fallback("binary", binary);
  try {
    const content = decodeMarkdown(bytes);
    // Escape sequences and other binary controls do not belong in a source preview.
    // oxlint-disable-next-line eslint/no-control-regex
    if (/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(content))
      return fallback(format.category === "unknown" ? "binary" : "encoding");
    return {
      file: {
        ...classifyFile(path, undefined, content),
        ...base,
        encoding: textEncoding(entry),
        revision: digest(bytes),
      },
      preview: { kind: "text", content },
    };
  } catch {
    return fallback(format.category === "unknown" ? "binary" : "encoding");
  }
}

export function packageFileResult(
  resources: { files: Resource[]; directories: string[] },
  request: SkillFileRequest,
): SkillFileResult {
  const { file, mode, revision } = request;
  const entry = resources.files.find((entry) => entry.path === file);
  const data = {
    files: resources.files.map(({ path }) => path),
    directories: resources.directories,
  };
  if (!entry) {
    if (!mode && file === "SKILL.md") return { data };
    throw new ContextStoreError(404, "Package file not found.");
  }
  if (!mode) return { data: { ...data, resource: previewResource(entry) } };
  if (entry.path.split("/").some(isExcludedArchiveSegment))
    throw new ContextStoreError(
      403,
      "Access to this package file is restricted.",
    );
  if (
    mode === "image" &&
    (entry.size ?? entry.bytes.length) > maxFilePreviewBytes
  )
    throw new ContextStoreError(413, "This image exceeds the preview limit.");
  if (restrictedResource(entry))
    throw new ContextStoreError(
      403,
      "Access to this package file is restricted.",
    );
  if (revision && revision !== digest(entry.bytes))
    throw new ContextStoreError(
      412,
      "This file changed. Refresh the preview and try again.",
    );
  const mimeType =
    mode === "image" ? imageMime(entry.bytes) : "application/octet-stream";
  if (!mimeType)
    throw new ContextStoreError(415, "This image format cannot be previewed.");
  return {
    data,
    body: { bytes: entry.bytes, mimeType, name: classifyFile(file).name },
  };
}

export function legacyPreview({ data }: SkillFileResult) {
  const { resource } = data;
  return {
    ...data,
    text:
      resource?.preview.kind === "text" ? resource.preview.content : undefined,
    bytes: resource?.file.size,
  };
}
