import { isMap, isSeq, parseDocument } from "yaml";
import { z } from "@/schema/validator";
import { object, parseConfiguration } from "@/configuration/configuration";

const skill = z.object({
  enabled: z.boolean(),
  version: z.string().optional(),
});
const provider = z.object({
  endpoint: z.string(),
  credential_env: z.string().optional(),
  streaming: z.boolean().optional(),
  structured_models: z.array(z.string()).optional(),
  temperature: z.number().optional(),
  max_output_tokens: z.number().optional(),
});
const policy = z.enum(["disabled", "local-only", "ask", "trusted"]);

export const generalSettingsForm = z.object({
  section: z.literal("general"),
  inherit_global: z.boolean(),
  skills: z.record(z.string(), skill),
});

export const aiSettingsForm = z.object({
  section: z.literal("ai"),
  policy: policy.optional(),
  provider: z.string().optional(),
  model: z.string().optional(),
  providers: z.record(z.string(), provider).optional(),
  trusted: z.array(z.string()).optional(),
});

export type GeneralSettingsForm = z.infer<typeof generalSettingsForm>;
export type AiSettingsForm = z.infer<typeof aiSettingsForm>;
export type SettingsForm = GeneralSettingsForm | AiSettingsForm;
export interface SettingsChange {
  field: string;
  before: string;
  after: string;
}

export const policyNames = {
  disabled: "Disabled",
  "local-only": "Local Only",
  ask: "Ask Before Sending",
  trusted: "Trusted Providers",
} as const;

export function readSettingsForm(
  source: string,
  section: SettingsForm["section"],
  project: boolean,
): SettingsForm {
  const configuration = parseConfiguration(source);
  if (section === "general")
    return generalSettingsForm.parse({ ...configuration, section });
  const ai = object(configuration.settings.ai ?? {});
  return aiSettingsForm.parse({
    section,
    policy: ai.policy,
    provider: ai.provider,
    model: ai.model,
    ...(!project && {
      providers: ai.providers ?? {},
      trusted: ai.trusted ?? [],
    }),
  });
}

function display(value: unknown): string {
  if (value === undefined || value === "") return "Unset";
  if (value === true) return "On";
  if (value === false) return "Off";
  if (Array.isArray(value)) return value.join(", ") || "Default";
  return String(value);
}

export function updateSettingsForm(
  source: string,
  before: SettingsForm,
  after: SettingsForm,
  project: boolean,
) {
  const doc = parseDocument(source, { prettyErrors: false });
  const changes: SettingsChange[] = [];
  const removedProviders: string[] = [];

  function update(
    path: string[],
    field: string,
    previous: unknown,
    value: unknown,
    format = display,
  ) {
    if (JSON.stringify(previous) === JSON.stringify(value)) return;
    changes.push({ field, before: format(previous), after: format(value) });
    if (value === undefined) {
      if (doc.hasIn(path)) doc.deleteIn(path);
    } else {
      const sequence = doc.getIn(path);
      if (Array.isArray(value) && isSeq(sequence)) {
        const indices = new Map<unknown, number[]>();
        for (let index = sequence.items.length - 1; index >= 0; index--) {
          const key = sequence.get(index);
          const matches = indices.get(key);
          if (matches) matches.push(index);
          else indices.set(key, [index]);
        }
        sequence.items = value.map((item) => {
          const index = indices.get(item)?.pop();
          return index === undefined
            ? doc.createNode(item)
            : sequence.items[index];
        });
        return;
      }
      // The parser accepts null as an empty optional mapping.
      for (let length = 1; length < path.length; length++) {
        const parent = path.slice(0, length);
        if (doc.getIn(parent) === null) doc.setIn(parent, {});
      }
      doc.setIn(path, value);
    }
  }

  function rows<T extends object>(
    path: string[],
    label: string,
    previous: Record<string, T>,
    next: Record<string, T>,
    fields: { [K in keyof T]-?: string },
  ) {
    for (const name of new Set([
      ...Object.keys(previous),
      ...Object.keys(next),
    ])) {
      const oldRow = Object.hasOwn(previous, name) ? previous[name] : undefined;
      const newRow = Object.hasOwn(next, name) ? next[name] : undefined;
      if (JSON.stringify(oldRow) === JSON.stringify(newRow)) continue;
      if (
        !name.trim() ||
        ["__proto__", "prototype", "constructor"].includes(name)
      )
        throw new Error("Invalid " + label.toLowerCase() + " name.");
      for (const key of Object.keys(fields) as (keyof T & string)[]) {
        const rowPath = [...path, name, key];
        update(
          rowPath,
          `${label} ${name} · ${fields[key]}`,
          oldRow?.[key],
          newRow?.[key],
        );
      }
      if (oldRow && !newRow) {
        if (label === "Provider") removedProviders.push(name);
        // Keep custom fields on a skill or provider that the form cannot edit.
        const row = doc.getIn([...path, name]);
        if (isMap(row) && row.items.length === 0) doc.deleteIn([...path, name]);
        else
          throw new Error(
            `${label} ${name} contains custom fields and cannot be removed here.`,
          );
      }
    }
  }

  if (before.section === "general" && after.section === "general") {
    if (!project && before.inherit_global !== after.inherit_global)
      throw new Error("Inheritance is a project setting.");
    update(
      ["inherit_global"],
      "Inherit shared settings and skills",
      before.inherit_global,
      after.inherit_global,
    );
    rows(["skills"], "Skill", before.skills, after.skills, {
      enabled: "Activation",
      version: "Version",
    });
  } else if (before.section === "ai" && after.section === "ai") {
    const path = ["settings", "ai"];
    if (
      project &&
      (after.providers !== undefined || after.trusted !== undefined)
    )
      throw new Error(
        "Provider definitions and trust lists are global settings.",
      );
    for (const [field, label] of [
      ["policy", "Privacy policy"],
      ["provider", "Provider"],
      ["model", "Model"],
    ] as const) {
      update([...path, field], label, before[field], after[field], (value) => {
        if (value === undefined)
          return project ? "Use global setting" : "Default";
        return field === "policy"
          ? policyNames[value as keyof typeof policyNames]
          : display(value);
      });
    }
    if (!project) {
      rows(
        [...path, "providers"],
        "Provider",
        before.providers ?? {},
        after.providers ?? {},
        {
          endpoint: "Endpoint",
          credential_env: "Credential environment variable",
          streaming: "Streaming",
          structured_models: "Native structured output models",
          temperature: "Temperature",
          max_output_tokens: "Maximum output tokens",
        },
      );
      update(
        [...path, "trusted"],
        "Trusted providers",
        before.trusted ?? [],
        after.trusted ?? [],
      );
    }
  } else {
    throw new Error("Settings section does not match the form.");
  }

  let nextSource = changes.length ? doc.toString() : source;
  if (changes.length && source.match(/\r?\n/)?.[0] === "\r\n")
    nextSource = nextSource.replace(/\n/g, "\r\n");
  if (source.startsWith("\uFEFF") && !nextSource.startsWith("\uFEFF"))
    nextSource = "\uFEFF" + nextSource;
  return { source: nextSource, changes, removedProviders };
}
