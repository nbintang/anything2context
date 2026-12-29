import { z } from "@/schema/validator";
import { scanSecrets } from "@/security/scan-secrets";

export const projectContextLimits = {
  entries: 20_000,
  depth: 12,
  fileBytes: 256 * 1024,
  readBytes: 8 * 1024 * 1024,
  responseBytes: 32 * 1024,
  overviewTokens: 2_000,
  evidenceTokens: 1_500,
  sessionTokens: 12_000,
  documents: 12,
  markdownBytes: 128 * 1024,
  reviewBytes: 320 * 1024,
  idleMs: 15 * 60_000,
};

export function estimateContextTokens(text: string) {
  let words = 0;
  let symbols = 0;
  for (const character of text) {
    if (/^[a-zA-Z0-9\s]$/.test(character)) words++;
    else symbols += character.codePointAt(0)! > 0x7f ? 2 : 1;
  }
  return Math.ceil(words / 4) + symbols;
}

const manifestNames = new Map(
  Object.entries({
    "package.json": "JavaScript/TypeScript",
    "pnpm-workspace.yaml": "JavaScript/TypeScript",
    "deno.json": "JavaScript/TypeScript",
    "pyproject.toml": "Python",
    "requirements.txt": "Python",
    "cargo.toml": "Rust",
    "go.mod": "Go",
    "pom.xml": "JVM",
    "build.gradle": "JVM",
    "build.gradle.kts": "JVM",
    gemfile: "Ruby",
    "composer.json": "PHP",
  }),
);

export function classifyProjectFile(path: string) {
  const name = path.toLowerCase().split("/").at(-1)!;
  const technology =
    manifestNames.get(name) ?? (name.endsWith(".csproj") ? ".NET" : undefined);
  if (technology) return { kind: "manifest" as const, technology, priority: 0 };
  if (/^(readme|architecture|contributing|agents)([.-]|$)/.test(name))
    return { kind: "documentation" as const, priority: 1 };
  if (
    /^\.github\/workflows\/|^\.gitlab-ci\.|dockerfile|(?:^|\/)(?:docker-)?compose\.ya?ml$/i.test(
      path,
    )
  )
    return { kind: "workflow" as const, priority: 2 };
  if (/\.(md|rst|adoc|txt)$/.test(name))
    return { kind: "documentation" as const, priority: 4 };
  if (["makefile", "justfile", "taskfile.yml"].includes(name))
    return { kind: "workflow" as const, priority: 2 };
  if (/\.(toml|json|ya?ml|xml|ini)$/.test(name) && !/lock/.test(name))
    return { kind: "configuration" as const, priority: 5 };
  if (
    /\.(?:[cm]?[jt]sx?|py|rs|go|java|kt|cs|rb|php|swift|scala|c|cpp|h|hpp|exs?|lua|sh)$/.test(
      name,
    )
  )
    return {
      kind: "source" as const,
      priority: /^(index|main|app|server|mod|lib)\./.test(name) ? 3 : 6,
    };
  return undefined;
}

const evidenceIds = z
  .array(z.string().regex(/^[a-f0-9]{24}$/))
  .min(1)
  .max(12);
const fragment = z.string().trim().min(1).max(24_000);
export const generatedContextDocument = z.strictObject({
  name: z
    .string()
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
    .max(72),
  title: z
    .string()
    .trim()
    .min(1)
    .max(120)
    .regex(/^[^\r\n]+$/),
  facts: z
    .array(z.strictObject({ text: fragment, evidence: evidenceIds }))
    .min(1)
    .max(24),
  inferences: z
    .array(z.strictObject({ text: fragment, evidence: evidenceIds }))
    .max(12)
    .optional(),
  recommendations: z.array(fragment).max(12).optional(),
});
export const generatedContextProposal = z
  .array(generatedContextDocument)
  .min(1)
  .max(projectContextLimits.documents);
export type GeneratedContextDocument = z.infer<typeof generatedContextDocument>;

export const projectContextProvenance = z.object({
  workflow: z.literal("project-to-context"),
  version: z.number().int().positive(),
  body_digest: z.string().regex(/^[a-f0-9]{64}$/),
  evidence: z
    .array(
      z.object({
        path: z.string(),
        digest: z.string().regex(/^[a-f0-9]{64}$/),
      }),
    )
    .max(432),
});

export function restrictedDisplayCharacter(character: string) {
  const code = character.charCodeAt(0);
  return (
    (code < 32 && code !== 9 && code !== 10) ||
    (code >= 0x7f && code <= 0x9f) ||
    (code >= 0x202a && code <= 0x202e) ||
    (code >= 0x2066 && code <= 0x2069)
  );
}

export function safeProjectText(text: string) {
  return (
    !Array.from(text.replaceAll("\r\n", "\n")).some(
      restrictedDisplayCharacter,
    ) && scanSecrets(text).length === 0
  );
}
