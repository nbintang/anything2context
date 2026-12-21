import { useState } from "react";
import {
  Download,
  BookOpen,
  Ellipsis,
  FolderSearch,
  Plus,
  Search,
  Settings2,
} from "lucide-react";
import { renderDiff } from "@contextant/core/diff";
import { skillNamePattern } from "@contextant/core/skills";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ButtonGroup } from "@/components/ui/button-group";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Empty, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from "@/components/ui/input-group";
import {
  NativeSelect,
  NativeSelectOption,
} from "@/components/ui/native-select";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Textarea } from "@/components/ui/textarea";
import { ProjectSkillSources } from "./ProjectSkillSources";
import { SkillPackageDialog } from "./SkillPackageDialog";
import { SkillZipImport } from "./SkillZipImport";
import { contextRequest } from "./context-api";
import { api, json, useResource } from "./workspace";

const canonical = ".agents/skills";
interface SkillRow {
  path: string;
  name: string;
  description: string;
  tags: string[];
  source: string;
  active: boolean;
  canActivate: boolean;
  issues: string[];
  modified?: number;
}
interface Inventory {
  policy?: {
    mode: "single" | "merge" | "skip";
    sources?: string[];
    packages?: string[];
  };
  sources: { path: string; agent: string; error?: string }[];
  destinations: string[];
  consolidatedSources: string[];
  skills: SkillRow[];
  invalid: { path: string; source: string; error: string }[];
}

function SkillConfiguration({
  id,
  close,
  saved,
}: {
  id: string;
  close: () => void;
  saved: () => void;
}) {
  const url = api("settings", id);
  const config = useResource<{ source: string }>(url, 0);
  const [draft, setDraft] = useState<string>();
  const [review, setReview] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (
          !open &&
          !busy &&
          (draft === undefined || draft === config.data?.source)
        )
          close();
      }}
    >
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Skill Configuration</DialogTitle>
          <DialogDescription>
            Edit activation rules and version pins under skills in
            .contextant/config.yaml.
          </DialogDescription>
        </DialogHeader>
        {config.error && (
          <Alert variant="destructive">
            <AlertDescription>{config.error}</AlertDescription>
          </Alert>
        )}
        {!config.data && !config.error && (
          <p role="status">Loading configuration…</p>
        )}
        {config.data &&
          (review && draft !== undefined ? (
            <pre
              aria-label="Configuration changes"
              className="max-h-[55vh] overflow-auto whitespace-pre-wrap rounded-lg border bg-muted p-3 text-xs"
            >
              {renderDiff(config.data.source, draft)}
            </pre>
          ) : (
            <Field>
              <FieldLabel htmlFor="skill-config-yaml">
                Project configuration YAML
              </FieldLabel>
              <Textarea
                id="skill-config-yaml"
                className="min-h-64 font-mono"
                spellCheck={false}
                value={draft ?? config.data.source}
                onChange={(event) => setDraft(event.target.value)}
              />
            </Field>
          ))}
        {error && (
          <Alert variant="destructive">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}
        <DialogFooter>
          <Button
            variant="outline"
            disabled={busy}
            onClick={() => (review ? setReview(false) : close())}
          >
            {review
              ? "Keep Editing"
              : draft !== undefined && draft !== config.data?.source
                ? "Discard Draft"
                : "Cancel"}
          </Button>
          <Button
            disabled={
              busy ||
              !config.data ||
              draft === undefined ||
              draft === config.data.source
            }
            onClick={() => {
              if (!config.data || draft === undefined) return;
              if (!review) {
                setReview(true);
                return;
              }
              setBusy(true);
              setError("");
              void contextRequest(
                url,
                json("PUT", { source: draft, before: config.data.source }),
              )
                .then(saved)
                .catch((failure: Error) => setError(failure.message))
                .finally(() => setBusy(false));
            }}
          >
            {review ? "Apply Configuration" : "Review Changes"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

const skillStatuses = [
  { value: "all", label: "All skills" },
  { value: "active", label: "Active" },
  { value: "inactive", label: "Inactive" },
  { value: "valid", label: "Valid" },
  { value: "invalid", label: "Invalid" },
];

const skillSortOrders = [
  { value: "name", label: "Name" },
  { value: "modified", label: "Last modified" },
  { value: "activation", label: "Activation" },
];

function SkillFilterSelect({
  label,
  items,
  value,
  onChange,
  className,
}: {
  label: string;
  items: { value: string; label: string }[];
  value: string;
  onChange: (value: string) => void;
  className?: string;
}) {
  return (
    <Select
      items={items}
      value={value}
      onValueChange={(next) => {
        if (next !== null) onChange(next);
      }}
    >
      <SelectTrigger aria-label={label} className={className}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent align="start" alignItemWithTrigger={false}>
        <SelectGroup>
          {items.map((item) => (
            <SelectItem key={item.value} value={item.value}>
              <span className="break-all whitespace-normal">{item.label}</span>
            </SelectItem>
          ))}
        </SelectGroup>
      </SelectContent>
    </Select>
  );
}

export function ProjectSkills({
  id,
  open,
}: {
  id: string;
  open: (path: string) => void;
}) {
  const [refresh, setRefresh] = useState(0);
  const inventory = useResource<Inventory>(
    api("projects/skills", id),
    refresh,
    true,
  );
  const [discover, setDiscover] = useState(false);
  const [creating, setCreating] = useState(false);
  const [configuring, setConfiguring] = useState(false);
  const [copying, setCopying] = useState<{
    row: SkillRow;
    duplicate: boolean;
  }>();
  const [packageAction, setPackageAction] = useState<{
    path: string;
    operation: "rename" | "trash";
  }>();
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("all");
  const [source, setSource] = useState("");
  const [sort, setSort] = useState("name");
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [destination, setDestination] = useState(canonical);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [selected, setSelected] = useState<string[]>([]);
  const data = inventory.data;
  const rows: SkillRow[] = [
    ...(data?.skills ?? []),
    ...(data?.invalid ?? []).map((item) => ({
      ...item,
      name: item.path.split("/").at(-1)!,
      description: item.error,
      tags: [],
      active: false,
      canActivate: false,
      issues: [item.error],
    })),
  ];
  const noSkills = data !== undefined && rows.length === 0;
  const search = query.trim().toLowerCase();
  const visible = rows
    .filter(
      (row) =>
        (!source || row.source === source) &&
        (!search ||
          [row.name, row.description, row.source, ...row.tags].some((value) =>
            value.toLowerCase().includes(search),
          )) &&
        (filter === "all" ||
          (filter === "active" && row.active) ||
          (filter === "inactive" && !row.active) ||
          (filter === "valid" && !row.issues.length) ||
          (filter === "invalid" && row.issues.length > 0)),
    )
    .sort(
      (a, b) =>
        (sort === "modified"
          ? (b.modified ?? 0) - (a.modified ?? 0)
          : sort === "activation"
            ? Number(b.active) - Number(a.active)
            : 0) ||
        a.name.localeCompare(b.name) ||
        a.path.localeCompare(b.path),
    );
  const issues =
    rows.filter((row) => row.issues.length).length +
    (data?.sources.filter((source) => source.error).length ?? 0);
  const strategy = data?.policy?.mode;
  const activeSource =
    strategy === "skip"
      ? "None"
      : strategy === "merge" && !data?.policy?.sources
        ? "All detected sources"
        : (
            data?.policy?.sources ?? [
              data?.sources.some((source) => source.path === canonical)
                ? canonical
                : (data?.sources.find(
                    (source) => source.agent === "Legacy Contextant",
                  )?.path ?? canonical),
            ]
          ).join(", ");
  function reload() {
    setRefresh((value) => value + 1);
  }
  function newSkill() {
    setName("");
    setDescription("");
    setDestination(canonical);
    setError("");
    setCreating(true);
  }
  function openCopy(row: SkillRow, duplicate: boolean) {
    setName(
      duplicate ? row.name.slice(0, 59).replace(/-$/, "") + "-copy" : row.name,
    );
    setError("");
    setCopying({ row, duplicate });
  }
  async function run(operation: () => Promise<void>) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await operation();
    } catch (error) {
      setError((error as Error).message);
    } finally {
      setBusy(false);
    }
  }
  function download(paths?: string[]) {
    void run(async () => {
      const response = await fetch(
        api("projects/archive", id),
        json("POST", {
          includePrivate: false,
          mode: "skills",
          skillPaths: paths,
        }),
      );
      if (!response.ok)
        throw new Error(
          (await response.json().catch(() => null))?.error ??
            "Skill download failed.",
        );
      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement("a");
      link.href = url;
      link.download = "project-skills.zip";
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      const skipped = Number(
        response.headers.get("X-Contextant-Skipped-Skills") ?? 0,
      );
      setNotice(
        skipped
          ? `ZIP downloaded. ${skipped} packages with possible secrets or excluded files were skipped.`
          : "Skills ZIP downloaded.",
      );
    });
  }

  return (
    <section
      aria-label="Manage project skills"
      className="flex min-w-0 flex-col gap-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm"
          aria-label="Skills summary"
        >
          {data && (
            <>
              <span>
                <strong>{rows.length}</strong> skills
              </span>
              <span>
                <strong>{rows.filter((row) => row.active).length}</strong>{" "}
                active
              </span>
              <span>
                <strong>{data.sources.length}</strong> sources
              </span>
              {issues > 0 && (
                <span className="text-destructive">
                  <strong>{issues}</strong> with issues
                </span>
              )}
            </>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          {!noSkills && (
            <>
              <Button variant="outline" onClick={() => setDiscover(true)}>
                <FolderSearch data-icon="inline-start" /> Detect Sources
              </Button>
              <Button onClick={newSkill}>
                <Plus data-icon="inline-start" /> New Skill
              </Button>
            </>
          )}
          <DropdownMenu>
            <DropdownMenuTrigger
              aria-label="Skill management actions"
              render={<Button variant="outline" size="icon" />}
            >
              <Ellipsis />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuGroup>
                <DropdownMenuItem
                  disabled={busy || !rows.length}
                  onClick={() => download()}
                >
                  <Download aria-hidden="true" /> Download Skills
                </DropdownMenuItem>
                {selected.length > 0 && (
                  <DropdownMenuItem
                    disabled={busy}
                    onClick={() => download(selected)}
                  >
                    <Download aria-hidden="true" /> Download Selected Skills
                  </DropdownMenuItem>
                )}
                <DropdownMenuItem onClick={() => setConfiguring(true)}>
                  <Settings2 /> Skill Configuration
                </DropdownMenuItem>
              </DropdownMenuGroup>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>
      {data && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-muted/35 px-3 py-2">
          <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-xs">
            <span className="break-all">
              <strong>Active source</strong> <code>{activeSource}</code>
            </span>
            <span className="text-muted-foreground">
              {strategy === "merge"
                ? "Merged sources"
                : strategy === "skip"
                  ? "Skills skipped"
                  : "Single source"}
            </span>
            {strategy === "merge" && (
              <span className="text-muted-foreground">
                Consolidation destination <code>{canonical}/</code>
              </span>
            )}
            {data.consolidatedSources.length > 0 && (
              <span className="break-all text-muted-foreground">
                Consolidated into <code>{canonical}/</code> from{" "}
                {data.consolidatedSources.join(", ")}
              </span>
            )}
          </div>
          <Button size="sm" variant="ghost" onClick={() => setDiscover(true)}>
            Manage Sources
          </Button>
        </div>
      )}
      <SkillZipImport
        id={id}
        refresh={reload}
        emptyActions={
          noSkills ? (
            <div className="flex flex-wrap justify-center gap-2">
              <Button size="sm" onClick={newSkill}>
                Create New Skill
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() => setDiscover(true)}
              >
                Detect Existing Skills
              </Button>
            </div>
          ) : undefined
        }
      />
      {!creating && !copying && error && (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
      {notice && (
        <p role="status" className="text-sm text-muted-foreground">
          {notice}
        </p>
      )}
      {inventory.error && (
        <Alert variant="destructive">
          <AlertDescription>{inventory.error}</AlertDescription>
          <Button size="sm" variant="outline" onClick={reload}>
            Retry
          </Button>
        </Alert>
      )}
      {!data && !inventory.error && (
        <p role="status" className="text-sm text-muted-foreground">
          Loading skills…
        </p>
      )}
      {data && rows.length > 0 && (
        <>
          <div className="flex flex-wrap gap-2">
            <ButtonGroup
              aria-label="Search and filter skills"
              className="min-w-0 flex-1 basis-64"
            >
              <InputGroup>
                <InputGroupInput
                  aria-label="Search skills"
                  placeholder="Search skills"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
                <InputGroupAddon>
                  <Search aria-hidden="true" />
                </InputGroupAddon>
              </InputGroup>
              <SkillFilterSelect
                label="Status"
                items={skillStatuses}
                value={filter}
                onChange={setFilter}
              />
            </ButtonGroup>
            <ButtonGroup
              aria-label="Skill source and sort order"
              className="w-full max-w-full sm:w-fit"
            >
              <SkillFilterSelect
                label="Source"
                className="min-w-0 flex-1 sm:max-w-48"
                items={[
                  { value: "", label: "All sources" },
                  ...data.sources.map(({ path }) => ({
                    value: path,
                    label: path,
                  })),
                ]}
                value={source}
                onChange={setSource}
              />
              <SkillFilterSelect
                label="Sort by"
                items={skillSortOrders}
                value={sort}
                onChange={setSort}
              />
            </ButtonGroup>
          </div>
          {visible.length > 0 && (
            <ul className="divide-y rounded-lg border bg-card">
              {visible.map((row) => (
                <li
                  key={row.path}
                  className="flex min-w-0 items-center gap-2 px-3 py-2 sm:gap-3"
                >
                  <Button
                    variant="ghost"
                    aria-label={`Open ${row.name}`}
                    className="h-auto min-w-0 flex-1 justify-start gap-3 px-1 text-left"
                    onClick={() => open(row.path)}
                  >
                    <BookOpen data-icon="inline-start" />
                    <span className="flex min-w-0 flex-col gap-0.5">
                      <strong className="truncate">{row.name}</strong>
                      {row.description && (
                        <span className="line-clamp-2 whitespace-normal text-xs font-normal text-muted-foreground">
                          {row.description}
                        </span>
                      )}
                      <code className="truncate text-xs font-normal text-muted-foreground">
                        {row.source}
                      </code>
                    </span>
                  </Button>
                  <div className="flex shrink-0 flex-col items-end gap-1 sm:flex-row">
                    <Badge variant={row.active ? "secondary" : "outline"}>
                      {row.active ? "Active" : "Inactive"}
                    </Badge>
                    {!!row.issues.length && (
                      <Badge variant="destructive">Issues</Badge>
                    )}
                  </div>
                  <DropdownMenu>
                    <DropdownMenuTrigger
                      aria-label={`Actions for ${row.name}`}
                      render={<Button variant="ghost" size="icon-sm" />}
                    >
                      <Ellipsis />
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuGroup>
                        <DropdownMenuItem onClick={() => open(row.path)}>
                          Open Skill
                        </DropdownMenuItem>
                        {!row.issues.length && (
                          <DropdownMenuItem onClick={() => openCopy(row, true)}>
                            Duplicate
                          </DropdownMenuItem>
                        )}
                        {!row.issues.length && row.source !== canonical && (
                          <DropdownMenuItem
                            onClick={() => openCopy(row, false)}
                          >
                            Copy &amp; Edit
                          </DropdownMenuItem>
                        )}
                        {data.destinations.includes(row.source) &&
                          !row.issues.length && (
                            <DropdownMenuItem
                              onClick={() =>
                                setPackageAction({
                                  path: row.path,
                                  operation: "rename",
                                })
                              }
                            >
                              Rename
                            </DropdownMenuItem>
                          )}
                        <DropdownMenuItem
                          disabled={busy || (!row.canActivate && !row.active)}
                          onClick={() =>
                            void run(async () => {
                              await contextRequest(
                                api("projects/skill/activation", id, {
                                  path: row.path,
                                }),
                                json("PUT", { enabled: !row.active }),
                              );
                              reload();
                            })
                          }
                        >
                          {row.active ? "Deactivate" : "Activate"}
                        </DropdownMenuItem>
                        <DropdownMenuItem
                          onClick={() =>
                            void run(async () => {
                              const result = await contextRequest<{
                                issues: string[];
                              }>(api("projects/skill", id, { path: row.path }));
                              setNotice(
                                result.issues.length
                                  ? result.issues.join(" ")
                                  : `${row.name}: no validation issues.`,
                              );
                            })
                          }
                        >
                          Validate
                        </DropdownMenuItem>
                        <DropdownMenuItem
                          disabled={busy || !!row.issues.length}
                          onClick={() => download([row.path])}
                        >
                          <Download aria-hidden="true" /> Download
                        </DropdownMenuItem>
                        <DropdownMenuItem
                          onClick={() =>
                            setSelected((current) =>
                              current.includes(row.path)
                                ? current.filter((path) => path !== row.path)
                                : [...current, row.path],
                            )
                          }
                        >
                          {selected.includes(row.path)
                            ? "Deselect for download"
                            : "Select for download"}
                        </DropdownMenuItem>
                        {data.destinations.includes(row.source) && (
                          <DropdownMenuItem
                            variant="destructive"
                            onClick={() =>
                              setPackageAction({
                                path: row.path,
                                operation: "trash",
                              })
                            }
                          >
                            Move Package to Trash
                          </DropdownMenuItem>
                        )}
                      </DropdownMenuGroup>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
      {data && rows.length > 0 && !visible.length && (
        <Empty className="border">
          <EmptyHeader>
            <EmptyTitle>No matching skills</EmptyTitle>
          </EmptyHeader>
        </Empty>
      )}
      <Sheet open={discover} onOpenChange={setDiscover}>
        <SheetContent className="w-full overflow-auto sm:max-w-2xl">
          <SheetHeader>
            <SheetTitle>Manage Skill Sources</SheetTitle>
            <SheetDescription>
              Scan, select, or consolidate project skills.
            </SheetDescription>
          </SheetHeader>
          <div className="px-4 pb-4">
            <ProjectSkillSources id={id} saved={reload} />
          </div>
        </SheetContent>
      </Sheet>
      <Dialog
        open={creating}
        onOpenChange={(open) => {
          if (!busy) setCreating(open);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>New Skill</DialogTitle>
            <DialogDescription>Create a local skill package.</DialogDescription>
          </DialogHeader>
          <form
            className="flex flex-col gap-4"
            onSubmit={(event) => {
              event.preventDefault();
              void run(async () => {
                const result = await contextRequest<{ path: string }>(
                  api("projects/skills", id),
                  json("POST", { source: destination, name, description }),
                );
                setCreating(false);
                open(result.path);
              });
            }}
          >
            <FieldGroup>
              <Field>
                <FieldLabel htmlFor="new-skill-name">Skill name</FieldLabel>
                <Input
                  id="new-skill-name"
                  required
                  maxLength={64}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="api-development"
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="new-skill-description">
                  Description
                </FieldLabel>
                <Textarea
                  id="new-skill-description"
                  required
                  maxLength={4096}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="new-skill-source">Destination</FieldLabel>
                <NativeSelect
                  id="new-skill-source"
                  value={destination}
                  onChange={(e) => setDestination(e.target.value)}
                >
                  {(data?.destinations ?? [canonical]).map((path) => (
                    <NativeSelectOption key={path} value={path}>
                      {path}
                    </NativeSelectOption>
                  ))}
                </NativeSelect>
                <code className="break-all text-xs text-muted-foreground">
                  {destination}/{name || "<skill-name>"}/SKILL.md
                </code>
              </Field>
            </FieldGroup>
            {error && (
              <Alert variant="destructive">
                <AlertDescription>{error}</AlertDescription>
              </Alert>
            )}
            <DialogFooter>
              <Button
                type="submit"
                disabled={
                  busy || !skillNamePattern.test(name) || !description.trim()
                }
              >
                Create Skill
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
      <Dialog
        open={!!copying}
        onOpenChange={(open) => {
          if (!open && !busy) setCopying(undefined);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {copying?.duplicate ? "Duplicate Skill" : "Copy & Edit"}
            </DialogTitle>
            <DialogDescription>
              Copy the complete package and its resources to .agents/skills/.
            </DialogDescription>
          </DialogHeader>
          <form
            className="flex flex-col gap-4"
            onSubmit={(event) => {
              event.preventDefault();
              if (!copying) return;
              void run(async () => {
                const result = await contextRequest<{ path: string }>(
                  api("projects/skill/copy", id, { path: copying.row.path }),
                  json("POST", { name }),
                );
                setCopying(undefined);
                open(result.path);
              });
            }}
          >
            <Field>
              <FieldLabel htmlFor="copy-skill-name">
                Destination name
              </FieldLabel>
              <Input
                id="copy-skill-name"
                maxLength={64}
                value={name}
                onChange={(event) => setName(event.target.value)}
              />
            </Field>
            {error && (
              <Alert variant="destructive">
                <AlertDescription>{error}</AlertDescription>
              </Alert>
            )}
            <DialogFooter>
              <Button
                type="submit"
                disabled={busy || !skillNamePattern.test(name)}
              >
                Copy Skill
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
      {packageAction && (
        <SkillPackageDialog
          id={id}
          {...packageAction}
          close={() => setPackageAction(undefined)}
          saved={(destination) => {
            setSelected((current) =>
              current.filter((path) => path !== packageAction.path),
            );
            setPackageAction(undefined);
            if (destination) open(destination);
            else {
              reload();
              setNotice("Package moved to trash.");
            }
          }}
        />
      )}
      {configuring && (
        <SkillConfiguration
          id={id}
          close={() => setConfiguring(false)}
          saved={() => {
            setConfiguring(false);
            reload();
            setNotice("Skill configuration saved.");
          }}
        />
      )}
    </section>
  );
}
