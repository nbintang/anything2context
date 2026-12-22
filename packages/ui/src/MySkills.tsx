import type { RefObject } from "react";
import { VirtualSkillList } from "./VirtualSkillList";
import { useState } from "react";
import {
  Download,
  Ellipsis,
  Grid2X2,
  List,
  Plus,
  RefreshCw,
  Upload,
  Search,
  X,
} from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ButtonGroup } from "@/components/ui/button-group";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@/components/ui/empty";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from "@/components/ui/input-group";
import { SkillFilterSelect } from "./SkillFilterSelect";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { Item, ItemContent } from "@/components/ui/item";
import { cn } from "@/lib/utils";
import { Toggle } from "@/components/ui/toggle";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { contextRequest } from "./context-api";
import {
  ManagedActionDialog,
  ManagedDetailsDialog,
  type ManagedOperation,
} from "./ManagedSkillDialogs";
import { ManagedSkillImport } from "./ManagedSkillImport";
import {
  json,
  managedApi,
  preference,
  savePreference,
  useResource,
} from "./workspace";

interface SkillRow {
  id: string;
  external?: boolean;
  projectId?: string;
  projectName?: string;
  projectPath?: string;
  name: string;
  description?: string;
  category?: string;
  tags?: string[];
  favorite?: boolean;
  status: string;
  modified?: string;
  added?: string;
  fileCount?: number;
  bytes?: number;
  version?: unknown;
  license?: unknown;
  classification?: string;
  issues: { message: string }[];
  origin?: { type: string; source?: string; path?: string };
}

type SkillIndexRow = Omit<SkillRow, "issues"> & { snapshot: string };

const statuses = {
  all: "Total",
  valid: "Valid",
  warning: "Warnings",
  invalid: "Invalid",
  "not validated": "Not validated",
};

export function MySkills({
  open,
  openProject,
  projectId,
  scrollRef,
  refresh: outerRefresh,
}: {
  open: (name: string, preview?: boolean) => void;
  openProject: (id: string, path?: string) => void;
  projectId?: string;
  scrollRef: RefObject<HTMLDivElement | null>;
  refresh: number;
}) {
  const [refresh, setRefresh] = useState(0);
  const [scope, setScope] = useState("all");
  const [preview, setPreview] = useState<SkillRow>();
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("all");
  const [category, setCategory] = useState("");
  const [origin, setOrigin] = useState("");
  const [tag, setTag] = useState("");
  const [favorites, setFavorites] = useState(false);
  const [sort, setSort] = useState("name");
  const [view, setView] = useState(() => preference("my-skills-view", "list"));
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [action, setAction] = useState<{
    operation: ManagedOperation;
    packages: { name: string; label?: string }[];
  }>();
  const [details, setDetails] = useState<SkillRow | "new">();
  const [importing, setImporting] = useState(false);
  const [exporting, setExporting] = useState<{ names?: string[] }>();
  const [includeProvenance, setIncludeProvenance] = useState(false);
  const [trashOpen, setTrashOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const inventory = useResource<SkillIndexRow[]>(
    managedApi("", { view: "index" }),
    refresh + outerRefresh,
    true,
  );
  const projectInventory = useResource<{
    rows: SkillIndexRow[];
    unavailable: string[];
    configuredError?: string;
  }>(
    managedApi("/project-inventory", {
      view: "index",
      ...(projectId ? { projectId } : {}),
    }),
    refresh + outerRefresh,
    true,
  );
  const trash = useResource<{ name: string; id: string; deleted: string }[]>(
    trashOpen ? managedApi("/trash") : undefined,
    refresh,
  );
  const previewData = useResource<{ text: string }>(
    preview ? managedApi("/configured-preview", { id: preview.id }) : undefined,
    refresh,
  );
  const managed = inventory.data ?? [];
  const rows = [...managed, ...(projectInventory.data?.rows ?? [])];
  const loaded =
    (inventory.data || inventory.error) &&
    (projectInventory.data || projectInventory.error);
  const hasProjects = rows.some((row) => row.projectId);
  const hasGlobal = rows.some((row) => !row.projectId);
  const filterScope = hasProjects && hasGlobal ? scope : "all";
  const originOf = (row: Pick<SkillRow, "origin">) =>
    row.origin?.type ?? "local";
  const origins = [...new Set(rows.map(originOf))].sort();
  const categories = [
    ...new Set(rows.flatMap((row) => (row.category ? [row.category] : []))),
  ].sort();
  const tags = [...new Set(rows.flatMap((row) => row.tags ?? []))].sort();
  const phrase = search.trim().toLowerCase();
  const visible = rows.filter(
    (row) =>
      (filterScope === "all" ||
        (filterScope === "project" ? row.projectId : !row.projectId)) &&
      (status === "all" || row.status === status) &&
      (!origin || origin === originOf(row)) &&
      (!category || row.category === category) &&
      (!tag || row.tags?.includes(tag)) &&
      (!favorites || row.favorite) &&
      (!phrase ||
        [
          row.name,
          row.projectName,
          row.description,
          row.category,
          ...(row.tags ?? []),
          originOf(row),
          row.origin?.source,
          row.origin?.path,
          row.version,
          row.license,
          row.classification,
        ]
          .filter((value) => typeof value === "string")
          .join(" ")
          .toLowerCase()
          .includes(phrase)),
  );
  visible.sort((a, b) => {
    const comparison =
      sort === "name-desc"
        ? b.name.localeCompare(a.name)
        : sort === "added"
          ? (b.added ?? "").localeCompare(a.added ?? "")
          : sort === "modified"
            ? (b.modified ?? "").localeCompare(a.modified ?? "")
            : sort === "size"
              ? (b.bytes ?? -1) - (a.bytes ?? -1)
              : sort === "files"
                ? (b.fileCount ?? -1) - (a.fileCount ?? -1)
                : 0;
    return comparison || a.name.localeCompare(b.name);
  });
  const selectable = visible.filter((row) => !row.projectId && !row.external);
  const chosen = managed.filter((row) => selected.has(row.id));
  const allVisible =
    !!selectable.length && selectable.every((row) => selected.has(row.id));

  function reload() {
    setRefresh((value) => value + 1);
  }
  function select(ids: string[], checked: boolean) {
    setSelected((previous) => {
      const next = new Set(previous);
      for (const id of ids) {
        if (checked) next.add(id);
        else next.delete(id);
      }
      return next;
    });
  }
  async function run(work: () => Promise<void>) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await work();
    } catch (error) {
      setError((error as Error).message);
    } finally {
      setBusy(false);
    }
  }
  function validate(names: string[]) {
    void run(async () => {
      const result = await contextRequest<
        { name: string; status: string; error?: string }[]
      >(managedApi("/validate"), json("POST", { names }));
      const failures = result.filter((item) => item.error);
      if (failures.length)
        setError(
          failures.map((item) => item.name + " · " + item.error).join("\n"),
        );
      setNotice("Checked " + (result.length - failures.length) + " packages.");
      reload();
    });
  }
  function download(names?: string[]) {
    setExporting({ names });
  }
  function confirmExport(names?: string[]) {
    setExporting(undefined);
    void run(async () => {
      const response = await fetch(
        managedApi("/export"),
        json("POST", { names, includeProvenance }),
      );
      if (!response.ok) {
        if (response.status === 401)
          window.dispatchEvent(new Event("contextant:auth-required"));
        const data = await response.json().catch(() => null);
        throw new Error(data?.error ?? "Export failed.");
      }
      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement("a");
      link.href = url;
      link.download = "contextant-skills.zip";
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      const omitted = Number(response.headers.get("X-Contextant-Omitted"));
      setNotice(
        omitted
          ? "ZIP downloaded. " +
              omitted +
              " private, invalid, or unsafe packages omitted."
          : "ZIP downloaded.",
      );
    });
  }
  function begin(
    operation: ManagedOperation,
    packages: Pick<SkillRow, "name">[],
  ) {
    setAction({ operation, packages: packages.map(({ name }) => ({ name })) });
  }
  function rowMenu(row: SkillRow) {
    return (
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <Button
              size="icon-sm"
              variant="ghost"
              aria-label={"Actions for " + row.name}
              disabled={busy}
            />
          }
        >
          <Ellipsis />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuGroup>
            <DropdownMenuItem onClick={() => open(row.name)}>
              Edit package
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => open(row.name, true)}>
              Preview
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => setDetails(row)}>
              Organize
            </DropdownMenuItem>
            <DropdownMenuItem
              onClick={() =>
                void run(async () => {
                  await contextRequest(
                    managedApi("/organization"),
                    json("PUT", {
                      name: row.name,
                      organization: { favorite: !row.favorite },
                    }),
                  );
                  reload();
                })
              }
            >
              {row.favorite ? "Remove from favorites" : "Add to favorites"}
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => begin("rename", [row])}>
              Rename
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => begin("duplicate", [row])}>
              Duplicate
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => validate([row.name])}>
              Validate
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => download([row.name])}>
              Export ZIP
            </DropdownMenuItem>
            <DropdownMenuItem
              variant="destructive"
              onClick={() => begin("trash", [row])}
            >
              Move to Trash
            </DropdownMenuItem>
          </DropdownMenuGroup>
        </DropdownMenuContent>
      </DropdownMenu>
    );
  }

  return (
    <section
      className="flex flex-col gap-5"
      aria-labelledby="my-skills-heading"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="my-skills-heading" className="text-lg font-semibold">
          My Skills
        </h2>
        <div className="flex flex-wrap gap-2">
          <ButtonGroup aria-label="Create or import skills">
            <Button onClick={() => setDetails("new")}>
              <Plus data-icon="inline-start" />
              New Skill
            </Button>
            <Button variant="outline" onClick={() => setImporting(true)}>
              <Upload data-icon="inline-start" />
              Import
            </Button>
          </ButtonGroup>
          <ButtonGroup aria-label="Managed skill actions">
            <Button
              variant="outline"
              disabled={busy || !managed.length}
              onClick={() => download()}
            >
              <Download data-icon="inline-start" />
              Export Managed
            </Button>
            <Button
              variant="outline"
              disabled={busy || !managed.length}
              onClick={() => validate(managed.map((row) => row.name))}
            >
              Validate Managed
            </Button>
          </ButtonGroup>
          <ButtonGroup aria-label="Library controls">
            <Button variant="outline" onClick={() => setTrashOpen(!trashOpen)}>
              {trashOpen ? "Close Trash" : "Trash"}
            </Button>
            <Button
              size="icon"
              variant="outline"
              disabled={busy}
              aria-label="Refresh skills"
              onClick={reload}
            >
              <RefreshCw />
            </Button>
          </ButtonGroup>
        </div>
      </div>
      {trashOpen && (
        <Card>
          <CardHeader>
            <CardTitle>Skill Trash</CardTitle>
          </CardHeader>
          <CardContent>
            {trash.error ? (
              <p>{trash.error}</p>
            ) : !trash.data ? (
              <p role="status" className="flex items-center gap-2">
                <Spinner aria-hidden="true" /> Loading Trash…
              </p>
            ) : !trash.data.length ? (
              <p>Trash is empty.</p>
            ) : (
              <ul className="flex flex-col gap-2">
                {trash.data.map((item) => (
                  <li
                    key={item.id}
                    className="flex items-center justify-between gap-3"
                  >
                    <span>
                      {item.name} · {new Date(item.deleted).toLocaleString()}
                    </span>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() =>
                        setAction({
                          operation: "restore",
                          packages: [{ name: item.id, label: item.name }],
                        })
                      }
                    >
                      Restore
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      )}
      {loaded && (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {Object.entries(statuses)
            .slice(0, 4)
            .map(([key, label]) => (
              <Button
                key={key}
                variant={status === key ? "secondary" : "outline"}
                className="h-auto min-h-20 flex-col items-start justify-center gap-1 px-4"
                aria-pressed={status === key}
                onClick={() => setStatus(key)}
              >
                <span className="text-xs text-muted-foreground">{label}</span>
                <span className="text-2xl font-semibold tabular-nums">
                  {key === "all"
                    ? rows.length
                    : rows.filter((row) => row.status === key).length}
                </span>
              </Button>
            ))}
        </div>
      )}
      <div
        role="group"
        aria-label="My Skills toolbar"
        className="flex w-full flex-wrap items-center gap-2"
      >
        <InputGroup className="min-w-40 flex-1">
          <InputGroupInput
            aria-label="Search skills"
            placeholder="Search skills…"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
          <InputGroupAddon>
            <Search aria-hidden="true" />
          </InputGroupAddon>
          {search && (
            <InputGroupAddon align="inline-end">
              <InputGroupButton
                size="icon-xs"
                aria-label="Clear search"
                onClick={() => setSearch("")}
              >
                <X aria-hidden="true" />
              </InputGroupButton>
            </InputGroupAddon>
          )}
        </InputGroup>
        <ButtonGroup aria-label="Skill scope and status">
          {hasProjects && hasGlobal && (
            <SkillFilterSelect
              label="Skill scope"
              value={scope}
              onChange={setScope}
              items={[
                { value: "all", label: "All scopes" },
                { value: "global", label: "Global" },
                { value: "project", label: "Project" },
              ]}
            />
          )}
          <SkillFilterSelect
            label="Status filter"
            value={status}
            onChange={setStatus}
            items={Object.entries(statuses).map(([value, label]) => ({
              value,
              label: value === "all" ? "All statuses" : label,
            }))}
          />
        </ButtonGroup>
        {(
          [
            [origins, "Origin", origin, setOrigin],
            [categories, "Category", category, setCategory],
            [tags, "Tag", tag, setTag],
          ] as const
        )
          .filter(([options, , value]) => options.length || value)
          .map(([options, label, value, onChange]) => (
            <SkillFilterSelect
              key={label}
              label={label + " filter"}
              className="max-w-36"
              value={value}
              onChange={onChange}
              items={[
                { value: "", label: "All " + label.toLowerCase() + "s" },
                ...options.map((option) => ({ value: option, label: option })),
              ]}
            />
          ))}
        <Toggle
          variant="outline"
          pressed={favorites}
          onPressedChange={setFavorites}
        >
          Favorites
        </Toggle>
        <ButtonGroup aria-label="Skill display options">
          <SkillFilterSelect
            label="Sort skills"
            value={sort}
            onChange={setSort}
            items={[
              { value: "name", label: "Name A–Z" },
              { value: "name-desc", label: "Name Z–A" },
              ...(rows.some((row) => row.added)
                ? [{ value: "added", label: "Recently added" }]
                : []),
              ...(rows.some((row) => row.modified)
                ? [{ value: "modified", label: "Recently modified" }]
                : []),
              ...(rows.some((row) => row.bytes !== undefined)
                ? [{ value: "size", label: "Package size" }]
                : []),
              ...(rows.some((row) => row.fileCount !== undefined)
                ? [{ value: "files", label: "File count" }]
                : []),
            ]}
          />
          <ToggleGroup
            aria-label="Inventory layout"
            variant="outline"
            spacing={0}
            value={[view]}
            onValueChange={([next]) => {
              if (next) {
                setView(next);
                savePreference("my-skills-view", next);
              }
            }}
          >
            <ToggleGroupItem
              value="list"
              aria-label="List view"
              className="rounded-l-none! border-l-0!"
            >
              <List />
            </ToggleGroupItem>
            <ToggleGroupItem value="grid" aria-label="Grid view">
              <Grid2X2 />
            </ToggleGroupItem>
          </ToggleGroup>
        </ButtonGroup>
      </div>
      {projectInventory.error ||
      projectInventory.data?.configuredError ||
      projectInventory.data?.unavailable.length ? (
        <Alert variant="destructive">
          <AlertDescription>
            {projectInventory.error ??
              projectInventory.data?.configuredError ??
              "Could not read skills from " +
                projectInventory.data?.unavailable.join(", ")}
            <Button variant="outline" size="sm" onClick={reload}>
              Retry
            </Button>
          </AlertDescription>
        </Alert>
      ) : null}
      {(inventory.error || error) && (
        <Alert variant="destructive">
          <AlertDescription className="whitespace-pre-line">
            {inventory.error || error}{" "}
            {inventory.error && (
              <Button variant="outline" size="sm" onClick={reload}>
                Retry
              </Button>
            )}
          </AlertDescription>
        </Alert>
      )}
      {(notice || busy) && (
        <p role="status" className="text-sm text-muted-foreground">
          {busy ? "Working…" : notice}
        </p>
      )}
      {loaded ? (
        <>
          {(!!selectable.length || !!chosen.length) && (
            <div className="flex flex-wrap items-center gap-3 text-sm">
              {!!selectable.length && (
                <label className="flex items-center gap-2">
                  <Checkbox
                    checked={allVisible}
                    indeterminate={
                      !allVisible &&
                      selectable.some((row) => selected.has(row.id))
                    }
                    onCheckedChange={(checked) =>
                      select(
                        selectable.map((row) => row.id),
                        checked,
                      )
                    }
                  />
                  Select visible managed skills
                </label>
              )}
              {!!chosen.length && (
                <>
                  <span>{chosen.length} selected</span>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => setSelected(new Set())}
                  >
                    Clear Selection
                  </Button>
                  <ButtonGroup aria-label="Selected skill actions">
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={busy}
                      onClick={() => validate(chosen.map((row) => row.name))}
                    >
                      Validate Selected
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={busy}
                      onClick={() => download(chosen.map((row) => row.name))}
                    >
                      Export Selected
                    </Button>
                  </ButtonGroup>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={busy}
                    onClick={() => begin("trash", chosen)}
                  >
                    Trash Selected
                  </Button>
                </>
              )}
            </div>
          )}
          {visible.length ? (
            <VirtualSkillList<SkillRow>
              refreshInventory={reload}
              scrollRef={scrollRef}
              key={JSON.stringify([
                managed[0]?.snapshot,
                projectInventory.data?.rows[0]?.snapshot,
                search,
                scope,
                status,
                origin,
                category,
                tag,
                favorites,
                sort,
              ])}
              skills={visible}
              grid={view === "grid"}
              label="My Skills inventory"
              renderSkill={(row) => (
                <Item
                  variant={view === "grid" ? "outline" : "default"}
                  className={cn(
                    "flex-nowrap items-start gap-3",
                    view === "grid" && "h-full",
                  )}
                >
                  {!row.projectId && !row.external && (
                    <Checkbox
                      aria-label={"Select " + row.name}
                      checked={selected.has(row.id)}
                      onCheckedChange={(checked) => select([row.id], checked)}
                    />
                  )}
                  <ItemContent className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        variant="link"
                        size="sm"
                        className="h-auto min-w-0 justify-start p-0 text-left whitespace-normal wrap-anywhere"
                        onClick={() =>
                          row.projectId
                            ? openProject(row.projectId, row.projectPath)
                            : row.external
                              ? setPreview(row)
                              : open(row.name)
                        }
                      >
                        {row.name}
                      </Button>
                      <Badge
                        variant={
                          row.status === "invalid"
                            ? "destructive"
                            : row.status === "valid"
                              ? "secondary"
                              : "outline"
                        }
                      >
                        {statuses[row.status as keyof typeof statuses] ??
                          row.status}
                      </Badge>
                      {row.favorite && (
                        <Badge variant="outline">Favorite</Badge>
                      )}
                    </div>
                    {row.description && (
                      <p className="line-clamp-2 text-sm text-muted-foreground">
                        {row.description}
                      </p>
                    )}
                    <p className="break-all text-xs text-muted-foreground">
                      {[
                        row.projectName ?? row.origin?.source ?? originOf(row),
                        row.external ? "Read-only" : undefined,
                        row.projectId ? row.origin?.source : undefined,
                        row.category,
                        row.fileCount === undefined
                          ? undefined
                          : row.fileCount +
                            (row.fileCount === 1 ? " file" : " files"),
                        typeof row.version === "string"
                          ? row.version
                          : undefined,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </p>
                    {row.issues[0] && (
                      <p className="break-words text-xs text-muted-foreground">
                        {row.issues[0].message}
                      </p>
                    )}
                  </ItemContent>
                  {!row.projectId && !row.external && rowMenu(row)}
                </Item>
              )}
            />
          ) : (
            <Empty>
              <EmptyHeader>
                <EmptyTitle>
                  {rows.length ? "No matching skills" : "No skills yet"}
                </EmptyTitle>
                <EmptyDescription>
                  {rows.length
                    ? "Change your search or filters."
                    : "Create or import a skill, or add a project with skills."}
                </EmptyDescription>
              </EmptyHeader>
            </Empty>
          )}
          <p className="text-xs tabular-nums text-muted-foreground">
            Showing {visible.length} of {rows.length} skills
          </p>
        </>
      ) : (
        !inventory.error && (
          <Skeleton className="h-32 w-full" aria-label="Loading skills" />
        )
      )}
      {preview && (
        <Dialog
          open
          onOpenChange={(open) => {
            if (!open) setPreview(undefined);
          }}
        >
          <DialogContent>
            <DialogHeader>
              <DialogTitle>{preview.name}</DialogTitle>
              <DialogDescription>
                Configured source · Read-only
              </DialogDescription>
            </DialogHeader>
            {previewData.error ? (
              <Alert variant="destructive">
                <AlertDescription>{previewData.error}</AlertDescription>
              </Alert>
            ) : previewData.data ? (
              <pre className="max-h-[60vh] overflow-auto whitespace-pre-wrap break-words text-sm">
                {previewData.data.text}
              </pre>
            ) : (
              <Skeleton
                className="h-24 w-full"
                aria-label="Loading skill preview"
              />
            )}
          </DialogContent>
        </Dialog>
      )}
      {exporting && (
        <Dialog
          open
          onOpenChange={(open) => {
            if (!open) setExporting(undefined);
          }}
        >
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Export Skills</DialogTitle>
              <DialogDescription>
                {exporting.names
                  ? exporting.names.length + " selected packages"
                  : "All managed packages"}{" "}
                will be exported as ZIP. Private and unsafe packages are
                excluded.
              </DialogDescription>
            </DialogHeader>
            <label className="flex items-center gap-2 text-sm">
              <Checkbox
                checked={includeProvenance}
                onCheckedChange={setIncludeProvenance}
              />
              Include portable source provenance
            </label>
            <DialogFooter>
              <Button onClick={() => confirmExport(exporting.names)}>
                Export ZIP
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
      {details && (
        <ManagedDetailsDialog
          skill={details === "new" ? undefined : details}
          close={() => setDetails(undefined)}
          done={() => {
            setDetails(undefined);
            reload();
          }}
        />
      )}
      {importing && (
        <ManagedSkillImport
          close={() => setImporting(false)}
          done={() => {
            setImporting(false);
            reload();
          }}
        />
      )}
      {action && (
        <ManagedActionDialog
          {...action}
          close={() => setAction(undefined)}
          done={() => {
            setAction(undefined);
            reload();
          }}
        />
      )}
    </section>
  );
}
