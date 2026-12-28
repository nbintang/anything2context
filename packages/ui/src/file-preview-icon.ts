import { Archive, Code, File, FileText, Image } from "lucide-react";
import {
  classifyFile,
  type FileCategory,
} from "@anything2context/core/file-preview";

const icons = {
  markdown: FileText,
  text: FileText,
  code: Code,
  image: Image,
  archive: Archive,
  binary: File,
  unknown: File,
  document: FileText,
  media: File,
};

export function previewFileIcon(
  path: string,
  category: FileCategory = classifyFile(path).category,
) {
  return icons[category];
}
