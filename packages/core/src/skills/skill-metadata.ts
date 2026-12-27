import { parseDocument } from "yaml";
import { object } from "@/configuration/configuration";
import { splitSkillMarkdown } from "@/skills/skill-document";

export function setSkillProperty(
  source: string,
  property: "description" | "name" | "version" | "license",
  value: string,
) {
  const { header, body } = splitSkillMarkdown(source);
  if (!header)
    throw new Error("Add YAML frontmatter before editing properties.");
  const document = parseDocument(header[2]!);
  if (document.errors.length)
    throw new Error("Fix the YAML frontmatter first.");
  object(document.toJS({ maxAliasCount: 0 }));
  document.set(property, value);
  const yaml = document.toString().trimEnd();
  return (
    header[1] +
    (header[1]!.endsWith("\r\n") ? yaml.replaceAll("\n", "\r\n") : yaml) +
    header[3] +
    body
  );
}

export function setSkillActivation(
  source: string,
  name: string,
  enabled: boolean,
) {
  const document = parseDocument(source);
  if (document.errors.length) throw new Error("Invalid project configuration.");
  document.toJS({ maxAliasCount: 0 });
  document.setIn(["skills", name, "enabled"], enabled);
  return document.toString();
}
