import { useId, useState, type ReactNode } from "react";
import { Plus, Trash2 } from "lucide-react";
import type { AiSettingsForm, GeneralSettingsForm } from "@anything2context/core";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Field,
  FieldDescription,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSet,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  NativeSelect,
  NativeSelectOption,
} from "@/components/ui/native-select";
import { Switch } from "@/components/ui/switch";

export function SettingsPanel({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children: ReactNode;
}) {
  return (
    <Card className="gap-4 sm:grid sm:grid-cols-[minmax(9rem,1fr)_minmax(0,2fr)] sm:items-start">
      <CardHeader>
        <CardTitle>
          <h2>{title}</h2>
        </CardTitle>
        {description && <CardDescription>{description}</CardDescription>}
      </CardHeader>
      <CardContent className="min-w-0">{children}</CardContent>
    </Card>
  );
}

function AddSetting({
  label,
  names,
  onAdd,
  provider = false,
}: {
  label: string;
  names: string[];
  onAdd: (name: string) => void;
  provider?: boolean;
}) {
  const id = useId();
  const [value, setValue] = useState("");
  const name = value.trim();
  const duplicate = names.includes(name);
  const invalid =
    ["__proto__", "prototype", "constructor"].includes(name) ||
    (provider &&
      name.length > 0 &&
      !/^[A-Za-z0-9][A-Za-z0-9._:/-]{0,127}$/.test(name));
  function add() {
    if (!name || duplicate || invalid) return;
    onAdd(name);
    setValue("");
  }
  return (
    <Field data-invalid={duplicate || invalid}>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <div className="flex flex-wrap items-center gap-2">
        <Input
          id={id}
          className="min-w-28 flex-1"
          value={value}
          aria-invalid={duplicate || invalid}
          aria-describedby={duplicate || invalid ? id + "-error" : undefined}
          onChange={(event) => setValue(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              add();
            }
          }}
        />
        <Button
          type="button"
          variant="outline"
          disabled={!name || duplicate || invalid}
          onClick={add}
        >
          <Plus data-icon="inline-start" />
          {provider ? "Add provider" : "Add skill"}
        </Button>
      </div>
      {(duplicate || invalid) && (
        <p id={id + "-error"} className="text-sm" role="status">
          {duplicate
            ? "This name is already configured."
            : "Enter a valid name."}
        </p>
      )}
    </Field>
  );
}

function RemoveSetting({
  name,
  onRemove,
}: {
  name: string;
  onRemove: () => void;
}) {
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon-sm"
      aria-label={`Remove ${name}`}
      onClick={onRemove}
    >
      <Trash2 />
    </Button>
  );
}

export function GeneralSettingsFields({
  value,
  project,
  onChange,
}: {
  value: GeneralSettingsForm;
  project: boolean;
  onChange: (value: GeneralSettingsForm) => void;
}) {
  const id = useId();
  return (
    <>
      {project && (
        <SettingsPanel
          title="Shared defaults"
          description="Use shared configuration and skill activation defaults for this project."
        >
          <FieldGroup>
            <Field orientation="horizontal">
              <FieldLabel htmlFor={id + "-inherit"}>
                Inherit shared settings and skills
              </FieldLabel>
              <Switch
                id={id + "-inherit"}
                checked={value.inherit_global}
                onCheckedChange={(inherit_global) =>
                  onChange({ ...value, inherit_global })
                }
              />
            </Field>
          </FieldGroup>
        </SettingsPanel>
      )}
      <SettingsPanel
        title="Skill activation"
        description={
          project
            ? "Set project overrides for individual skills."
            : "Choose which skills are active by default."
        }
      >
        <FieldGroup>
          {Object.entries(value.skills).map(([name, skill], index) => {
            const versionId = id + "-skill-" + index;
            return (
              <FieldSet key={name} className="gap-3 rounded-lg border p-3">
                <FieldLegend className="sr-only">{name}</FieldLegend>
                <div className="flex min-w-0 items-center justify-between gap-2">
                  <span className="min-w-0 break-all font-medium">{name}</span>
                  <RemoveSetting
                    name={"skill " + name}
                    onRemove={() => {
                      const skills = { ...value.skills };
                      delete skills[name];
                      onChange({ ...value, skills });
                    }}
                  />
                </div>
                <Field orientation="horizontal">
                  <FieldLabel htmlFor={versionId + "-active"}>
                    Active
                  </FieldLabel>
                  <Switch
                    id={versionId + "-active"}
                    checked={skill.enabled}
                    onCheckedChange={(enabled) =>
                      onChange({
                        ...value,
                        skills: {
                          ...value.skills,
                          [name]: { ...skill, enabled },
                        },
                      })
                    }
                  />
                </Field>
                <Field>
                  <FieldLabel htmlFor={versionId}>Version pin</FieldLabel>
                  <Input
                    id={versionId}
                    placeholder="Any version"
                    value={skill.version ?? ""}
                    onChange={(event) =>
                      onChange({
                        ...value,
                        skills: {
                          ...value.skills,
                          [name]: {
                            ...skill,
                            version: event.target.value || undefined,
                          },
                        },
                      })
                    }
                  />
                </Field>
              </FieldSet>
            );
          })}
          <AddSetting
            label="Skill name"
            names={Object.keys(value.skills)}
            onAdd={(name) =>
              onChange({
                ...value,
                skills: { ...value.skills, [name]: { enabled: true } },
              })
            }
          />
        </FieldGroup>
      </SettingsPanel>
    </>
  );
}

export function AiSettingsFields({
  value,
  project,
  globalDefaults,
  globalProviders,
  policies,
  onChange,
}: {
  value: AiSettingsForm;
  project: boolean;
  globalDefaults?: Pick<AiSettingsForm, "policy" | "provider" | "model">;
  globalProviders: string[];
  policies: Record<string, string>;
  onChange: (value: AiSettingsForm) => void;
}) {
  const id = useId();
  const providers = value.providers ?? {};
  const trusted = value.trusted ?? [];
  const choices = project ? globalProviders : Object.keys(providers);
  const globalPolicy =
    policies[globalDefaults?.policy ?? "disabled"] ?? "Disabled";
  const hasOverrides = [value.policy, value.provider, value.model].some(
    (field) => field !== undefined,
  );
  const sourceBadge = (field: "policy" | "provider" | "model") =>
    project && (
      <Badge variant={value[field] === undefined ? "secondary" : "outline"}>
        {value[field] === undefined
          ? "Inherited from Global"
          : "Project override"}
      </Badge>
    );
  const setProvider = (
    name: string,
    provider: NonNullable<AiSettingsForm["providers"]>[string],
  ) => onChange({ ...value, providers: { ...providers, [name]: provider } });
  return (
    <>
      <SettingsPanel
        title={
          project
            ? "Project enhancement settings"
            : "Global enhancement defaults"
        }
        description={
          project
            ? "This project follows Global unless you override a field here."
            : "Projects inherit these settings for AI enhancement."
        }
      >
        <FieldGroup>
          <Field>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <FieldLabel htmlFor={id + "-policy"}>Privacy policy</FieldLabel>
              {sourceBadge("policy")}
            </div>
            <NativeSelect
              id={id + "-policy"}
              value={value.policy ?? ""}
              onChange={(event) =>
                onChange({
                  ...value,
                  policy: (event.target.value ||
                    undefined) as AiSettingsForm["policy"],
                })
              }
            >
              <NativeSelectOption value="">
                {project
                  ? `Use global policy (${globalPolicy})`
                  : "Default (Disabled)"}
              </NativeSelectOption>
              {Object.entries(policies).map(([policy, label]) => (
                <NativeSelectOption key={policy} value={policy}>
                  {label}
                </NativeSelectOption>
              ))}
            </NativeSelect>
            {project && (
              <FieldDescription>
                The Global policy ({globalPolicy}) also applies to this project.
              </FieldDescription>
            )}
          </Field>
          <Field>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <FieldLabel htmlFor={id + "-provider"}>Provider</FieldLabel>
              {sourceBadge("provider")}
            </div>
            <NativeSelect
              id={id + "-provider"}
              value={value.provider ?? ""}
              onChange={(event) =>
                onChange({
                  ...value,
                  provider: event.target.value || undefined,
                })
              }
            >
              <NativeSelectOption value="">
                {project
                  ? `Use global provider (${globalDefaults?.provider ?? "unset"})`
                  : "Choose a provider"}
              </NativeSelectOption>
              {value.provider && !choices.includes(value.provider) && (
                <NativeSelectOption value={value.provider}>
                  {value.provider} (unavailable)
                </NativeSelectOption>
              )}
              {choices.map((name) => (
                <NativeSelectOption key={name} value={name}>
                  {name}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </Field>
          <Field>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <FieldLabel htmlFor={id + "-model"}>
                {project ? "Model override" : "Default model"}
              </FieldLabel>
              {sourceBadge("model")}
            </div>
            <Input
              id={id + "-model"}
              maxLength={128}
              pattern={"[!-~]+"}
              placeholder={project ? "Use global model" : undefined}
              value={value.model ?? ""}
              onChange={(event) =>
                onChange({ ...value, model: event.target.value || undefined })
              }
              aria-describedby={project ? id + "-model-default" : undefined}
            />
            {project && (
              <FieldDescription
                id={id + "-model-default"}
                className="break-all"
              >
                {globalDefaults?.model ? (
                  <>
                    Global model <code>{globalDefaults.model}</code>
                  </>
                ) : (
                  "Global model is unset."
                )}
              </FieldDescription>
            )}
          </Field>
          {project && hasOverrides && (
            <div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() =>
                  onChange({
                    ...value,
                    policy: undefined,
                    provider: undefined,
                    model: undefined,
                  })
                }
              >
                Use global defaults
              </Button>
            </div>
          )}
        </FieldGroup>
      </SettingsPanel>
      {!project && (
        <SettingsPanel
          title="Provider registry"
          description="Configure OpenAI-compatible endpoints and environment variable references."
        >
          <FieldGroup>
            {Object.entries(providers).map(([name, provider], index) => {
              const rowId = id + "-provider-" + index;
              return (
                <FieldSet key={name} className="gap-3 rounded-lg border p-3">
                  <FieldLegend className="sr-only">{name}</FieldLegend>
                  <div className="flex min-w-0 items-center justify-between gap-2">
                    <span className="min-w-0 break-all font-medium">
                      {name}
                    </span>
                    <RemoveSetting
                      name={"provider " + name}
                      onRemove={() => {
                        const next = { ...providers };
                        delete next[name];
                        onChange({
                          ...value,
                          providers: next,
                          trusted: trusted.filter((entry) => entry !== name),
                          provider:
                            value.provider === name
                              ? undefined
                              : value.provider,
                        });
                      }}
                    />
                  </div>
                  <Field>
                    <FieldLabel htmlFor={rowId + "-endpoint"}>
                      Endpoint
                    </FieldLabel>
                    <Input
                      id={rowId + "-endpoint"}
                      type="url"
                      required
                      placeholder="http://127.0.0.1:11434/v1"
                      value={provider.endpoint}
                      onChange={(event) =>
                        setProvider(name, {
                          ...provider,
                          endpoint: event.target.value,
                        })
                      }
                    />
                  </Field>
                  <Field>
                    <FieldLabel htmlFor={rowId + "-env"}>
                      Credential environment variable
                    </FieldLabel>
                    <Input
                      id={rowId + "-env"}
                      pattern="[A-Z_][A-Z0-9_]*"
                      placeholder="OPENAI_API_KEY"
                      value={provider.credential_env ?? ""}
                      onChange={(event) =>
                        setProvider(name, {
                          ...provider,
                          credential_env: event.target.value || undefined,
                        })
                      }
                    />
                  </Field>
                  <Field orientation="horizontal">
                    <FieldLabel htmlFor={rowId + "-streaming"}>
                      Streaming
                    </FieldLabel>
                    <Switch
                      id={rowId + "-streaming"}
                      checked={provider.streaming === true}
                      onCheckedChange={(streaming) =>
                        setProvider(name, { ...provider, streaming })
                      }
                    />
                  </Field>
                  <Field orientation="horizontal">
                    <FieldLabel htmlFor={rowId + "-trusted"}>
                      Trusted provider
                    </FieldLabel>
                    <Checkbox
                      id={rowId + "-trusted"}
                      checked={trusted.includes(name)}
                      onCheckedChange={(checked) =>
                        onChange({
                          ...value,
                          trusted: checked
                            ? [...trusted, name]
                            : trusted.filter((entry) => entry !== name),
                        })
                      }
                    />
                  </Field>
                </FieldSet>
              );
            })}
            <AddSetting
              label="Provider ID"
              provider
              names={Object.keys(providers)}
              onAdd={(name) => setProvider(name, { endpoint: "" })}
            />
          </FieldGroup>
        </SettingsPanel>
      )}
    </>
  );
}
