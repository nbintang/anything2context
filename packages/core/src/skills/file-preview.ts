export const maxFilePreviewBytes = 1024 * 1024;

const formats = {
  markdown: ["Markdown", "markdown"],
  text: ["Plain text", null],
  mdx: ["MDX", "mdx"],
  javascript: ["JavaScript", "javascript"],
  jsx: ["JSX", "jsx"],
  typescript: ["TypeScript", "typescript"],
  tsx: ["TSX", "tsx"],
  python: ["Python", "python"],
  shellscript: ["Shell", "shellscript"],
  fish: ["Fish", "fish"],
  powershell: ["PowerShell", "powershell"],
  bat: ["Batch", "bat"],
  go: ["Go", "go"],
  rust: ["Rust", "rust"],
  java: ["Java", "java"],
  kotlin: ["Kotlin", "kotlin"],
  c: ["C", "c"],
  cpp: ["C++", "cpp"],
  csharp: ["C#", "csharp"],
  php: ["PHP", "php"],
  ruby: ["Ruby", "ruby"],
  lua: ["Lua", "lua"],
  swift: ["Swift", "swift"],
  sql: ["SQL", "sql"],
  r: ["R", "r"],
  dart: ["Dart", "dart"],
  elixir: ["Elixir", "elixir"],
  perl: ["Perl", "perl"],
  groovy: ["Groovy", "groovy"],
  json: ["JSON", "json"],
  jsonc: ["JSON with comments", "jsonc"],
  jsonl: ["JSON Lines", "json"],
  yaml: ["YAML", "yaml"],
  toml: ["TOML", "toml"],
  ini: ["INI", "ini"],
  dotenv: ["Environment template", "dotenv"],
  xml: ["XML", "xml"],
  svg: ["SVG", "xml"],
  dockerfile: ["Dockerfile", "dockerfile"],
  make: ["Makefile", "make"],
  cmake: ["CMake", "cmake"],
  html: ["HTML", "html"],
  css: ["CSS", "css"],
  scss: ["SCSS", "scss"],
  sass: ["Sass", "sass"],
  less: ["Less", "less"],
  vue: ["Vue", "vue"],
  svelte: ["Svelte", "svelte"],
  astro: ["Astro", "astro"],
  handlebars: ["Handlebars", "handlebars"],
  jinja: ["Jinja", "jinja"],
  csv: ["CSV", null],
  tsv: ["TSV", null],
  graphql: ["GraphQL", "graphql"],
  proto: ["Protocol Buffers", "proto"],
  image: ["Image", null],
  document: ["Document", null],
  media: ["Media", null],
  archive: ["Archive", null],
  binary: ["Binary", null],
} as const;

type Format = keyof typeof formats;
export type PreviewLanguage = NonNullable<(typeof formats)[Format][1]>;
export type FileCategory =
  | "markdown"
  | "code"
  | "text"
  | "image"
  | "document"
  | "media"
  | "archive"
  | "binary"
  | "unknown";

const filenames = new Map<string, Format>([
  ["dockerfile", "dockerfile"],
  ["containerfile", "dockerfile"],
  ["makefile", "make"],
  ["gnumakefile", "make"],
  ["cmakelists.txt", "cmake"],
  ["jenkinsfile", "groovy"],
  ["license", "text"],
  ["readme", "text"],
  ["changelog", "text"],
  [".gitignore", "text"],
  [".gitattributes", "text"],
  [".editorconfig", "ini"],
  ["requirements.txt", "text"],
  ["go.mod", "text"],
  ["go.sum", "text"],
  [".env.example", "dotenv"],
]);

const suffixes = new Map<string, Format>();
for (const [format, extensions] of Object.entries({
  markdown: "md markdown",
  text: "txt rst adoc",
  mdx: "mdx",
  javascript: "js mjs cjs",
  jsx: "jsx",
  typescript: "ts mts cts",
  tsx: "tsx",
  python: "py pyw",
  shellscript: "sh bash zsh",
  fish: "fish",
  powershell: "ps1 psm1",
  bat: "bat cmd",
  go: "go",
  rust: "rs",
  java: "java",
  kotlin: "kt kts",
  c: "c h",
  cpp: "cc cpp cxx hh hpp",
  csharp: "cs",
  php: "php",
  ruby: "rb",
  lua: "lua",
  swift: "swift",
  sql: "sql",
  r: "r",
  dart: "dart",
  elixir: "ex exs",
  perl: "pl pm",
  groovy: "groovy",
  json: "json",
  jsonc: "jsonc",
  jsonl: "jsonl",
  yaml: "yaml yml",
  toml: "toml",
  ini: "ini cfg conf properties",
  dotenv: "env.example",
  xml: "xml xsd",
  svg: "svg",
  dockerfile: "dockerfile containerfile",
  make: "mk",
  cmake: "cmake",
  html: "html htm",
  css: "css",
  scss: "scss",
  sass: "sass",
  less: "less",
  vue: "vue",
  svelte: "svelte",
  astro: "astro",
  handlebars: "hbs handlebars mustache",
  jinja: "j2 jinja jinja2",
  csv: "csv",
  tsv: "tsv",
  graphql: "graphql gql",
  proto: "proto",
  image: "png jpg jpeg webp gif avif ico",
  document: "pdf doc docx xls xlsx ppt pptx",
  media: "mp3 wav ogg mp4 webm mov",
  archive: "tar.gz tar.bz2 tar.xz zip tar gz 7z bz2 xz tgz",
  binary: "exe dll so dylib wasm bin ttf otf woff woff2",
} satisfies Partial<Record<Format, string>>)) {
  for (const suffix of extensions.split(" "))
    suffixes.set(suffix, format as Format);
}

const mimeFormats = new Map<string, Format>([
  ["text/markdown", "markdown"],
  ["text/plain", "text"],
  ["application/pdf", "document"],
  ["application/json", "json"],
  ["application/yaml", "yaml"],
  ["application/xml", "xml"],
  ["application/zip", "archive"],
  ["application/gzip", "archive"],
  ["text/html", "html"],
  ["text/css", "css"],
  ["image/svg+xml", "svg"],
  ["application/octet-stream", "binary"],
]);

export function classifyFile(path: string, mime?: string, text?: string) {
  const name = path.slice(path.lastIndexOf("/") + 1);
  const normalized = name.toLowerCase();
  const parts = normalized.split(".");
  const extension =
    parts.length > 1 && !(parts.length === 2 && !parts[0])
      ? parts.at(-1) || null
      : null;
  const mediaType = mime?.split(";")[0]?.trim().toLowerCase();
  const shebang = text?.startsWith("#!") ? text.split("\n", 1)[0] : undefined;
  const interpreter = shebang
    ?.match(
      /(?:^|[ /\t])(?:python[\d.]*|node|deno|bash|sh|zsh|dash|ksh|fish|pwsh|ruby|perl)(?=\s|$)/,
    )?.[0]
    .slice(1);
  const scripts: Record<string, Format> = {
    node: "javascript",
    deno: "typescript",
    bash: "shellscript",
    sh: "shellscript",
    zsh: "shellscript",
    dash: "shellscript",
    ksh: "shellscript",
    fish: "fish",
    pwsh: "powershell",
    ruby: "ruby",
    perl: "perl",
  };
  const format =
    filenames.get(normalized) ??
    (parts.length > 2 ? suffixes.get(parts.slice(-2).join(".")) : undefined) ??
    (extension ? suffixes.get(extension) : undefined) ??
    (mediaType
      ? (mimeFormats.get(mediaType) ??
        (mediaType.startsWith("image/")
          ? "image"
          : /^(audio|video)\//.test(mediaType)
            ? "media"
            : undefined))
      : undefined) ??
    (interpreter?.startsWith("python")
      ? "python"
      : interpreter
        ? scripts[interpreter]
        : undefined) ??
    (text !== undefined ? "text" : undefined);
  const [label, language] = format ? formats[format] : ["Unknown format", null];
  const category: FileCategory =
    format === "markdown"
      ? format
      : language
        ? "code"
        : format === "image" ||
            format === "document" ||
            format === "media" ||
            format === "archive" ||
            format === "binary"
          ? format
          : format
            ? "text"
            : "unknown";
  return { name, extension, category, label, language };
}

export interface FileDescriptor extends ReturnType<typeof classifyFile> {
  relativePath: string;
  size: number;
  modified?: string;
  mimeType?: string;
  encoding?: string;
  revision?: string;
  downloadable: boolean;
  editable?: boolean;
}

export interface FilePreviewData {
  file: FileDescriptor;
  preview:
    | { kind: "text"; content: string }
    | { kind: "image" }
    | {
        kind: "metadata";
        reason: "binary" | "oversized" | "encoding" | "restricted";
      };
}

export interface SkillPackagePreview {
  files: string[];
  directories: string[];
  resource?: FilePreviewData;
}
