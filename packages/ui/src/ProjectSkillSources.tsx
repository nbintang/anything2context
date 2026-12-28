import { useState } from "react";
import { FolderSearch } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Field, FieldGroup, FieldLabel, FieldLegend, FieldSet } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { contextRequest } from "@/context-api";
import { api, json } from "@/workspace";
import { skillSourceLabel, skillSourceOption } from "@/skill-source-label";
import { SkillFilterSelect } from "@/SkillFilterSelect";

type Mode = "single" | "merge" | "skip";
type Selection = "all" | "sources" | "packages";
interface Inventory {
  policy?: { mode: Mode; custom: string[]; sources?: string[]; packages?: string[] };
  sources: { path: string; agent: string; error?: string }[];
  skills: { path: string; source: string; name: string; status: string; destination: string }[];
  invalid: { path: string; source: string; error: string }[];
}
interface Preview {
  token: string;
  destination: string;
  conflicts: { name: string; candidates: string[]; existing?: string }[];
  copies: { source: string; destination: string; files: string[]; existing: string[] }[];
}

function toggle(path: string, checked: boolean, values: string[]) {
  return checked ? [...new Set([...values, path])] : values.filter(value => value !== path);
}

export function ProjectSkillSources({ id, saved }: { id: string; saved: () => void }) {
  const [inventory, setInventory] = useState<Inventory>();
  const [customInput, setCustomInput] = useState("");
  const [custom, setCustom] = useState<string[]>([]);
  const [mode, setMode] = useState<Mode>("single");
  const [selection, setSelection] = useState<Selection>("all");
  const [sources, setSources] = useState<string[]>([]);
  const [packages, setPackages] = useState<string[]>([]);
  const [consolidate, setConsolidate] = useState(false);
  const [choices, setChoices] = useState<Record<string, string>>({});
  const [renames, setRenames] = useState<Record<string, string>>({});
  const [preview, setPreview] = useState<(Preview & { input: string })>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const request = {
    mode, custom,
    sources: mode === "single" || mode === "merge" && selection === "sources" ? sources : undefined,
    packages: mode === "merge" && selection === "packages" ? packages : undefined,
    consolidate: mode === "merge" || mode === "single" && consolidate,
    choices,
    renames: Object.fromEntries(Object.entries(renames).filter(([, name]) => name.trim())),
  };
  const route = "projects/skill-sources";
  const input = JSON.stringify(request);

  async function run(operation: () => Promise<void>) {
    setError("");
    setStatus("");
    setBusy(true);
    try {
      await operation();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Skill operation failed.");
    } finally {
      setBusy(false);
    }
  }

  async function scan(paths: string[], reset: boolean) {
    const query = new URLSearchParams(paths.map(path => ["custom", path]));
    const data = await contextRequest<Inventory>(api(route, id) + "&" + query);
    setInventory(data);
    setCustom([...new Set([...(data.policy?.custom ?? []), ...paths])]);
    if (reset) {
      setMode(data.policy?.mode ?? "single");
      setSources(data.policy?.sources ?? data.sources.filter(source => !source.error).slice(0, 1).map(source => source.path));
      setPackages(data.policy?.packages ?? []);
      setSelection(data.policy?.packages ? "packages" : data.policy?.sources ? "sources" : "all");
      setChoices({});
      setRenames({});
    }
    setPreview(undefined);
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Detected Skill Sources</CardTitle>
        <CardDescription>
          Scan this project for <code>SKILL.md</code> packages. Consolidation copies packages to <code>.agents/skills/</code>.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-5">
        <form className="flex flex-wrap items-end gap-3" onSubmit={event => {
          event.preventDefault();
          const paths = customInput.trim() ? [...custom, customInput.trim()] : custom;
          void run(async () => {
            await scan(paths, !inventory);
            setCustomInput("");
          });
        }}>
          <Field className="max-w-sm">
            <FieldLabel htmlFor="skill-custom">Custom source path</FieldLabel>
            <Input id="skill-custom" placeholder=".clauder/skills" value={customInput} onChange={event => setCustomInput(event.target.value)} disabled={busy} />
          </Field>
          <Button type="submit" variant="outline" disabled={busy}>
            <FolderSearch data-icon="inline-start" />
            {inventory ? "Rescan" : "Scan Project Skills"}
          </Button>
        </form>
        {inventory && (
          <>
            {inventory.sources.length === 0 && <p className="text-sm text-muted-foreground">No skill sources found in this project.</p>}
            <ul className="grid gap-2 sm:grid-cols-2">
              {inventory.sources.map(source => {
                const label = skillSourceLabel(source.path);
                const found = inventory.skills.filter(skill => skill.source === source.path);
                const selected = inventory.policy?.mode !== "skip" &&
                  (inventory.policy?.sources?.includes(source.path) ??
                   (inventory.policy?.mode === "merge" || source.path === ".agents/skills"));
                return (
                  <li key={source.path} className="flex min-w-0 flex-col gap-2 rounded-lg border p-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant="outline">{label === source.path ? source.agent : label}</Badge>
                      {selected && <Badge variant="secondary">Selected</Badge>}
                    </div>
                    <code className="break-all text-xs">{source.path}</code>
                    <span className="text-xs text-muted-foreground">
                      {found.length} packages · {found.filter(item => item.status === "identical duplicate").length} duplicates · {found.filter(item => item.status === "conflicting").length} conflicts
                    </span>
                    {source.error && <span className="text-sm text-destructive">{source.error}</span>}
                  </li>
                );
              })}
            </ul>
            <FieldGroup>
              <Field>
                <FieldLabel htmlFor="skill-mode">Source mode</FieldLabel>
                <NativeSelect id="skill-mode" value={mode} disabled={busy} onChange={event => setMode(event.target.value as Mode)}>
                  <NativeSelectOption value="single">Use Single Source</NativeSelectOption>
                  <NativeSelectOption value="merge">Merge Sources</NativeSelectOption>
                  <NativeSelectOption value="skip">Skip Skills</NativeSelectOption>
                </NativeSelect>
              </Field>
              {mode === "single" && (
                <>
                  <Field>
                    <FieldLabel htmlFor="skill-source">Skill source</FieldLabel>
                    <SkillFilterSelect
                      id="skill-source"
                      value={sources[0] ?? ""}
                      disabled={busy}
                      onChange={(value) => setSources(value ? [value] : [])}
                      items={[
                        { value: "", label: "Choose a source" },
                        ...inventory.sources.filter((source) => !source.error).map(({ path }) => skillSourceOption(path)),
                      ]}
                    />
                  </Field>
                  <Field orientation="horizontal">
                    <Checkbox id="skill-consolidate" checked={consolidate} disabled={busy} onCheckedChange={setConsolidate} />
                    <FieldLabel htmlFor="skill-consolidate">Copy to .agents/skills/</FieldLabel>
                  </Field>
                </>
              )}
              {mode === "merge" && (
                <>
                  <Field>
                    <FieldLabel htmlFor="skill-selection">Merge selection</FieldLabel>
                    <NativeSelect id="skill-selection" value={selection} disabled={busy} onChange={event => setSelection(event.target.value as Selection)}>
                      <NativeSelectOption value="all">Merge All Sources</NativeSelectOption>
                      <NativeSelectOption value="sources">Merge Selected Sources</NativeSelectOption>
                      <NativeSelectOption value="packages">Select Individual Skills</NativeSelectOption>
                    </NativeSelect>
                  </Field>
                  {selection === "sources" && <FieldSet>
                    <FieldLegend>Sources to merge</FieldLegend>
                    <FieldGroup>{inventory.sources.filter(source => !source.error).map(source => (
                      <Field key={source.path} orientation="horizontal">
                        <Checkbox id={"source-" + source.path} checked={sources.includes(source.path)} disabled={busy} onCheckedChange={checked => setSources(values => toggle(source.path, checked, values))} />
                        <FieldLabel htmlFor={"source-" + source.path}><Badge variant="outline">{skillSourceLabel(source.path)}</Badge></FieldLabel>
                      </Field>
                    ))}</FieldGroup>
                  </FieldSet>}
                </>
              )}
              {!!inventory.skills.length && <FieldSet>
                <FieldLegend>Skill packages</FieldLegend>
                <FieldGroup>
                  {inventory.skills.map(skill => (
                    <Field key={skill.path} orientation="horizontal">
                      {mode === "merge" && selection === "packages" && <Checkbox id={"package-" + skill.path} checked={packages.includes(skill.path)} disabled={busy} onCheckedChange={checked => setPackages(values => toggle(skill.path, checked, values))} />}
                      <div className="flex min-w-0 flex-col gap-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <FieldLabel htmlFor={mode === "merge" && selection === "packages" ? "package-" + skill.path : undefined}>{skill.name}</FieldLabel>
                          <Badge variant="outline">{skill.status}</Badge>
                        </div>
                        <code className="break-all text-xs text-muted-foreground">{skill.path} → {skill.destination}</code>
                      </div>
                    </Field>
                  ))}
                </FieldGroup>
              </FieldSet>}
            </FieldGroup>
            {inventory.invalid.map(item => <Alert key={item.path} variant="destructive">
              <AlertDescription className="break-all">{item.path} · {item.error}</AlertDescription>
            </Alert>)}
          </>
        )}
        {preview && (
          <div className="flex flex-col gap-3 rounded-lg border p-4">
            <h3 className="text-sm font-semibold">{preview.conflicts.length ? "Resolve Conflicts" : "Changes to apply"}</h3>
            {preview.conflicts.map(conflict => (
              <FieldGroup key={conflict.name}>
                <Field>
                  <FieldLabel htmlFor={"choice-" + conflict.name}>{conflict.name}</FieldLabel>
                  <NativeSelect id={"choice-" + conflict.name} value={choices[conflict.name] ?? ""} disabled={busy} onChange={event => setChoices(current => ({ ...current, [conflict.name]: event.target.value }))}>
                    <NativeSelectOption value="">Choose a version</NativeSelectOption>
                    {conflict.existing && <NativeSelectOption value="keep">Keep existing destination skill</NativeSelectOption>}
                    {conflict.candidates.map(path => <NativeSelectOption key={path} value={path}>{path}</NativeSelectOption>)}
                    <NativeSelectOption value="skip">Skip conflicting skill</NativeSelectOption>
                  </NativeSelect>
                </Field>
                {request.consolidate && conflict.candidates.filter(path => !path.startsWith(".agents/skills/") && choices[conflict.name] !== path).map(path => (
                  <Field key={path}>
                    <FieldLabel htmlFor={"rename-" + path}>Keep {path} under a distinct identity</FieldLabel>
                    <Input id={"rename-" + path} disabled={busy} placeholder="New skill name" value={renames[path] ?? ""} onChange={event => setRenames(current => ({ ...current, [path]: event.target.value }))} />
                  </Field>
                ))}
              </FieldGroup>
            ))}
            {!preview.copies.length && !preview.conflicts.length && <p className="text-sm text-muted-foreground">Only the source selection will be saved.</p>}
            {preview.copies.map(copy => <details key={copy.destination} className="min-w-0 rounded-lg border p-3 text-sm">
              <summary className="cursor-pointer break-all">{copy.source} → {copy.destination} · {copy.files.length} files</summary>
              <ul className="mt-2 flex flex-col gap-1">{copy.files.map(path => <li key={path}><code className="break-all text-xs">{path}</code></li>)}</ul>
              {!!copy.existing.length && <p className="mt-2 break-all text-sm">Existing files moved to backup: {copy.existing.join(", ")}</p>}
            </details>)}
          </div>
        )}
        {error && <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}
      </CardContent>
      {inventory && <CardFooter className="flex flex-wrap gap-3">
        <Button variant="outline" disabled={busy || mode === "single" && sources.length !== 1} onClick={() => {
          void run(async () => {
            const data = await contextRequest<Preview>(api(route + "/preview", id), json("POST", request));
            setPreview({ ...data, input });
          });
        }}>Preview Changes</Button>
        <Button disabled={busy || !preview || !!preview.conflicts.length || preview.input !== input} onClick={() => {
          if (!preview) return;
          void run(async () => {
            const options = json("PUT", request);
            await contextRequest(api(route, id), { ...options, headers: { ...options.headers, "If-Match": preview.token } });
            await scan(custom, true);
            saved();
            setStatus("Skill selection saved.");
          });
        }}>Apply Changes</Button>
        <span role="status" className="text-sm text-muted-foreground">{status}</span>
      </CardFooter>}
    </Card>
  );
}

