import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type RefObject,
} from "react";
import { ChevronDown, Grid2X2, List, RefreshCw, Search, X } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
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
import { Separator } from "@/components/ui/separator";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { Spinner } from "@/components/ui/spinner";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { cn } from "@/lib/utils";
import { AgentPackagePreview, ManageAgentSources } from "@/AgentSourceDialogs";
import { AgentSkillDetails } from "@/AgentSkillDetails";
import { ManagedSkillImport } from "@/ManagedSkillImport";
import { SkillFilterSelect } from "@/SkillFilterSelect";
import { VirtualSkillList } from "@/VirtualSkillList";
import { contextRequest } from "@/context-api";
import { json, managedApi } from "@/workspace";

export type LocalSource = {
  id: string;
  name: string;
  path: string;
  agentIds: string[];
  method: string;
  enabled: boolean;
  status: string;
  count: number;
  scannedAt?: string;
  diagnostics: { code: string; message: string; severity: string }[];
};
export type DetectedPackage = {
  id: string;
  name: string;
  description?: string;
  path: string;
  sourceId: string;
  sourceName: string;
  agentIds: string[];
  validation: string;
  importStatus: string;
  fileCount?: number;
  bytes?: number;
  modified?: string;
  managedName?: string;
};
type DetectedSkillIndexRow = DetectedPackage & { snapshot: string };

export type AgentInventory = {
  agents: {
    id: string;
    name: string;
    status: string;
    executable?: string;
    method?: string;
    diagnostic?: string;
  }[];
  sources: LocalSource[];
  packages: DetectedSkillIndexRow[];
  scannedAt: string;
  diagnostics: string[];
};

const sourceLabels = new Map([
  ["Shared Agent Skills", "Agents"],
  ["Claude Code skills", "Claude"],
  ["GitHub Copilot CLI skills", "Copilot CLI"],
]);
const preferredSources = [
  "Agents",
  "Codex CLI",
  "Claude",
  "Cursor",
  "Gemini CLI",
  "Copilot CLI",
];

function sourceRank(label: string) {
  const index = preferredSources.indexOf(label);
  return index === -1 ? preferredSources.length : index;
}

function hasManagedSkill(item: DetectedPackage) {
  return ["Imported", "Already managed"].includes(item.importStatus);
}

function canReview(item: Pick<DetectedPackage, "validation" | "importStatus">) {
  return (
    item.validation !== "invalid" &&
    !["Already managed", "Imported", "Unknown"].includes(item.importStatus)
  );
}

function Filter({
  label,
  value,
  set,
  options,
}: {
  label: string;
  value: string;
  set: (value: string) => void;
  options: [string, string][];
}) {
  return (
    <SkillFilterSelect
      label={label}
      className="max-w-[min(10rem,42vw)]"
      value={value}
      onChange={set}
      items={[
        { value: "", label: "All " + label.toLowerCase() },
        ...options.map(([value, label]) => ({ value, label })),
      ]}
    />
  );
}

export function AgentSources({
  projectId,
  scrollRef,
  refreshed,
  view,
}: {
  projectId?: string;
  scrollRef: RefObject<HTMLDivElement | null>;
  refreshed: () => void;
  view: (name?: string) => void;
}) {
  const [inventory, setInventory] = useState<AgentInventory>();
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");
  const [manage, setManage] = useState(false);
  const [preview, setPreview] = useState<DetectedPackage>();
  const [review, setReview] = useState<string[]>();
  const [search, setSearch] = useState("");
  const [source, setSource] = useState("");
  const [agent, setAgent] = useState("");
  const [status, setStatus] = useState("");
  const [sort, setSort] = useState("name");
  const [layout, setLayout] = useState("list");
  const [selected, setSelected] = useState<string[]>([]);
  const [currentId, setCurrentId] = useState("");
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [wide, setWide] = useState(false);
  const explorer = useRef<HTMLElement>(null);
  const detailTrigger = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const element = explorer.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => {
      // Sidebar, inventory, and details need room for their own controls.
      const fits = entry.contentRect.width >= 920;
      setWide(fits);
      if (fits) setDetailsOpen(false);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  const requestScan = useCallback(
    (sourceId?: string, signal?: AbortSignal) =>
      contextRequest<AgentInventory>(
        managedApi("/agent-sources/scan", {
          view: "index",
          ...(projectId ? { projectId } : {}),
        }),
        { ...json("POST", { sourceId }), signal },
      ),
    [projectId],
  );
  function acceptScan(data: AgentInventory) {
    setInventory(data);
    setSource((id) => (data.sources.some((row) => row.id === id) ? id : ""));
    setCurrentId((id) =>
      data.packages.some((item) => item.id === id) ? id : "",
    );
    setSelected((prior) =>
      prior.filter((id) =>
        data.packages.some((item) => item.id === id && canReview(item)),
      ),
    );
  }
  async function scan(sourceId?: string) {
    setBusy(true);
    setError("");
    try {
      acceptScan(await requestScan(sourceId));
    } catch (cause) {
      setError((cause as Error).message);
      throw cause;
    } finally {
      setBusy(false);
    }
  }
  function rescan() {
    void scan().catch(() => undefined);
  }
  useEffect(() => {
    const controller = new AbortController();
    void requestScan(undefined, controller.signal)
      .then((data) => {
        if (!controller.signal.aborted) acceptScan(data);
      })
      .catch((cause: Error) => {
        if (!controller.signal.aborted) setError(cause.message);
      })
      .finally(() => {
        if (!controller.signal.aborted) setBusy(false);
      });
    return () => controller.abort();
  }, [requestScan]);

  const packages = inventory?.packages ?? [];
  const agents = inventory?.agents ?? [];
  const sources = inventory?.sources ?? [];
  const sourceOptions = [
    { id: "", label: "All sources", count: packages.length },
    ...sources
      .map((row) => ({
        id: row.id,
        label:
          row.method === "custom"
            ? row.name
            : (sourceLabels.get(row.name) ?? row.name.replace(/ skills$/, "")),
        count: row.count,
      }))
      .sort(
        (a, b) =>
          sourceRank(a.label) - sourceRank(b.label) ||
          a.label.localeCompare(b.label),
      ),
  ];
  const activeSources = sources.filter(
    (row) => row.enabled && row.status === "Available",
  ).length;
  const installed = agents.filter((row) => row.status === "Installed").length;
  const agentNames = (ids: string[]) =>
    ids
      .filter((id) => id !== "shared")
      .map((id) => agents.find((item) => item.id === id)?.name)
      .filter(Boolean)
      .join(", ");
  const visible = packages
    .filter(
      (row) =>
        (!agent || row.agentIds.includes(agent)) &&
        (!source || row.sourceId === source) &&
        (!status || row.importStatus === status) &&
        [
          row.name,
          row.description,
          row.path,
          row.sourceName,
          agentNames(row.agentIds),
        ].some((value) =>
          value?.toLowerCase().includes(search.trim().toLowerCase()),
        ),
    )
    .sort((a, b) => {
      if (sort === "recent")
        return (b.modified ?? "").localeCompare(a.modified ?? "");
      if (sort === "source")
        return (
          a.sourceName.localeCompare(b.sourceName) ||
          a.name.localeCompare(b.name)
        );
      if (sort === "status")
        return (
          a.importStatus.localeCompare(b.importStatus) ||
          a.name.localeCompare(b.name)
        );
      return sort === "reverse"
        ? b.name.localeCompare(a.name)
        : a.name.localeCompare(b.name);
    });
  const select = (ids: string[]) => setSelected(ids.slice(0, 256));
  const lookup = (values: string[]): [string, string][] =>
    [...new Set(values)].sort().map((value) => [value, value]);
  const eligible = visible.filter(canReview).map(({ id }) => id);

  function viewPackage(item: DetectedPackage) {
    setPreview(undefined);
    view(item.managedName);
  }
  function reviewPackages(ids: string[]) {
    setPreview(undefined);
    setReview(ids);
  }
  const current = visible.find((item) => item.id === currentId);
  const allSelected =
    eligible.length > 0 && eligible.every((id) => selected.includes(id));
  const details = current && (
    <AgentSkillDetails
      item={current}
      agents={agentNames(current.agentIds)}
      review={
        canReview(current) ? () => reviewPackages([current.id]) : undefined
      }
      reviewDisabled={busy || !!error}
      preview={() => setPreview(current)}
      view={hasManagedSkill(current) ? () => viewPackage(current) : undefined}
    />
  );
  return (
    <section
      ref={explorer}
      className="@container flex min-w-0 flex-col gap-4"
      aria-label="Agent Sources explorer"
    >
      <Collapsible>
        <div className="flex flex-wrap items-center justify-between gap-x-5 gap-y-2">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted-foreground">
            {inventory && (
              <>
                <p>
                  <strong className="font-medium text-foreground">
                    {packages.length}
                  </strong>{" "}
                  {packages.length === 1 ? "skill" : "skills"} from{" "}
                  {activeSources} {activeSources === 1 ? "source" : "sources"} ·{" "}
                  {installed} {installed === 1 ? "agent" : "agents"} installed
                </p>
                <span aria-hidden="true">·</span>
                <CollapsibleTrigger
                  render={<Button size="xs" variant="link" className="px-0" />}
                >
                  View evidence <ChevronDown data-icon="inline-end" />
                </CollapsibleTrigger>
              </>
            )}
          </div>
          <div
            role="group"
            aria-label="Source controls"
            className="flex flex-wrap items-center gap-x-3 gap-y-2"
          >
            {inventory && (
              <p className="text-xs text-muted-foreground">
                Last scan{" "}
                <time dateTime={inventory.scannedAt}>
                  {new Date(inventory.scannedAt).toLocaleString()}
                </time>
              </p>
            )}
            <Button disabled={busy} onClick={rescan}>
              {busy ? (
                <Spinner data-icon="inline-start" />
              ) : (
                <RefreshCw data-icon="inline-start" />
              )}
              Rescan
            </Button>
            {!inventory && !busy && (
              <Button variant="outline" onClick={() => setManage(true)}>
                Manage Sources
              </Button>
            )}
          </div>
        </div>
        {inventory && (
          <CollapsibleContent>
            <ul className="mt-3 divide-y rounded-lg border bg-card px-3">
              {agents
                .filter(({ id }) => id !== "shared")
                .map((row) => (
                  <li
                    key={row.id}
                    className="flex flex-wrap items-center justify-between gap-2 py-2 text-xs"
                  >
                    <div className="min-w-0">
                      <Button
                        size="sm"
                        variant="ghost"
                        aria-pressed={agent === row.id}
                        onClick={() => {
                          setAgent(agent === row.id ? "" : row.id);
                          setSource("");
                        }}
                      >
                        {row.name}
                      </Button>
                      {(row.executable || row.diagnostic) && (
                        <p className="break-all font-mono text-muted-foreground">
                          {row.executable ?? row.diagnostic}
                          {row.method && " · " + row.method}
                        </p>
                      )}
                    </div>
                    <span className="text-muted-foreground">{row.status}</span>
                  </li>
                ))}
            </ul>
          </CollapsibleContent>
        )}
      </Collapsible>
      {busy && (
        <p role="status" className="sr-only">
          Scanning local skills directories…
        </p>
      )}
      {error && (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
      {inventory?.diagnostics.map((message) => (
        <Alert key={message}>
          <AlertDescription>{message}</AlertDescription>
        </Alert>
      ))}
      {inventory && (
        <div
          className={cn(
            "grid min-w-0 items-start gap-3 @min-[36rem]:grid-cols-[10rem_minmax(0,1fr)]",
            wide && "@min-[36rem]:grid-cols-[14rem_minmax(0,1fr)_19rem]",
          )}
        >
          <nav
            aria-label="Skill sources"
            className="min-w-0 rounded-lg border bg-card p-2 @min-[36rem]:sticky @min-[36rem]:top-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 @min-[36rem]:hidden">
              <SkillFilterSelect
                label="Sources"
                className="min-w-0 flex-1"
                value={source}
                onChange={setSource}
                items={sourceOptions.map(({ id, label, count }) => ({
                  value: id,
                  label: `${label} (${count})`,
                  badge: label === "Agents" || label === "Claude",
                }))}
              />
              <Button
                size="sm"
                variant="ghost"
                disabled={busy}
                onClick={() => setManage(true)}
              >
                Manage Sources
              </Button>
            </div>
            <div className="hidden flex-col gap-2 @min-[36rem]:flex">
              <h2 className="px-2 pt-2 text-xs font-semibold text-muted-foreground">
                Sources
              </h2>
              <ul className="flex flex-col gap-1">
                {sourceOptions.map(({ id, label, count }) => (
                  <li key={id}>
                    <Button
                      variant="ghost"
                      aria-pressed={source === id}
                      className="w-full min-w-0 justify-between px-2 aria-pressed:bg-primary/10"
                      onClick={() => setSource(id)}
                    >
                      {label === "Agents" || label === "Claude" ? (
                        <Badge variant="outline">{label}</Badge>
                      ) : (
                        <span className="truncate" title={label}>{label}</span>
                      )}
                      <span className="font-mono text-xs tabular-nums text-muted-foreground">
                        {count}
                      </span>
                    </Button>
                  </li>
                ))}
              </ul>
              <Separator />
              <Button
                size="sm"
                variant="ghost"
                className="justify-start"
                disabled={busy}
                onClick={() => setManage(true)}
              >
                Manage Sources
              </Button>
            </div>
          </nav>
          <section
            aria-labelledby="detected-skills-heading"
            className="min-w-0 rounded-lg border bg-background"
          >
            <div
              role="group"
              aria-label="Agent Sources toolbar"
              className="flex flex-col gap-3 px-3 pt-3 pb-2"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2
                  id="detected-skills-heading"
                  className="text-sm font-semibold"
                >
                  Detected Skills
                </h2>
                <ToggleGroup
                  aria-label="Detected skill layout"
                  variant="outline"
                  size="sm"
                  spacing={0}
                  value={[layout]}
                  onValueChange={([value]) => {
                    if (value) setLayout(value);
                  }}
                >
                  <ToggleGroupItem
                    value="list"
                    aria-label="List view"
                    title="List view"
                  >
                    <List aria-hidden="true" />
                  </ToggleGroupItem>
                  <ToggleGroupItem
                    value="grid"
                    aria-label="Grid view"
                    title="Grid view"
                  >
                    <Grid2X2 aria-hidden="true" />
                  </ToggleGroupItem>
                </ToggleGroup>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <InputGroup className="min-w-36 flex-1">
                  <InputGroupInput
                    aria-label="Search detected skills"
                    placeholder="Search skills"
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
                <Filter
                  label="Agents"
                  value={agent}
                  set={setAgent}
                  options={agents
                    .filter((row) => row.id !== "shared")
                    .map((row) => [row.id, row.name])}
                />
                <Filter
                  label="Import statuses"
                  value={status}
                  set={setStatus}
                  options={lookup(packages.map((row) => row.importStatus))}
                />
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p aria-live="polite" className="text-xs text-muted-foreground">
                  {visible.length} {visible.length === 1 ? "skill" : "skills"}
                  {selected.length > 0 && ` · ${selected.length} selected`}
                </p>
                <SkillFilterSelect
                  label="Sort detected skills"
                  value={sort}
                  onChange={setSort}
                  items={[
                    { value: "name", label: "Name A–Z" },
                    { value: "reverse", label: "Name Z–A" },
                    { value: "recent", label: "Recently modified" },
                    { value: "source", label: "Source" },
                    { value: "status", label: "Import status" },
                  ]}
                />
              </div>
            </div>
            <Separator />
            <div
              role="group"
              aria-label="Detected skill selection"
              className="flex flex-wrap items-center gap-2 px-3 py-2"
            >
              <label className="flex min-h-7 items-center gap-2 text-xs">
                <Checkbox
                  aria-label="Select all visible"
                  checked={allSelected}
                  indeterminate={
                    !allSelected && eligible.some((id) => selected.includes(id))
                  }
                  disabled={
                    !eligible.length || busy || !!error || eligible.length > 256
                  }
                  onCheckedChange={(checked) =>
                    select(
                      checked
                        ? eligible
                        : selected.filter((id) => !eligible.includes(id)),
                    )
                  }
                />
                Select all visible
              </label>
              {selected.length > 0 && (
                <>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => setSelected([])}
                  >
                    Clear selection
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    className="ml-auto"
                    disabled={busy || !!error}
                    onClick={() => reviewPackages(selected)}
                  >
                    Import Selected ({selected.length})
                  </Button>
                </>
              )}
              {eligible.length > 256 && (
                <p className="text-xs text-muted-foreground">
                  Filter to 256 packages or fewer to select all.
                </p>
              )}
            </div>
            <Separator />
            {visible.length ? (
              <div className="px-2 pt-2 pb-1">
                <VirtualSkillList<DetectedPackage>
                  compact
                  refreshInventory={rescan}
                  scrollRef={scrollRef}
                  key={JSON.stringify([
                    packages[0]?.snapshot,
                    search,
                    source,
                    agent,
                    status,
                    sort,
                  ])}
                  skills={visible}
                  grid={layout === "grid"}
                  label="Detected skills inventory"
                  renderSkill={(item) => (
                    <div
                      className={cn(
                        "flex h-13 min-w-0 items-center gap-2 rounded-md px-2 hover:bg-muted/50",
                        layout === "grid" && "border",
                        current?.id === item.id &&
                          "bg-primary/10 hover:bg-primary/10",
                      )}
                    >
                      <Checkbox
                        aria-label={`Select ${item.name} from ${item.sourceName}`}
                        disabled={
                          !canReview(item) ||
                          busy ||
                          !!error ||
                          (selected.length === 256 &&
                            !selected.includes(item.id))
                        }
                        checked={selected.includes(item.id)}
                        onCheckedChange={(checked) =>
                          select(
                            checked
                              ? [...selected, item.id]
                              : selected.filter((id) => id !== item.id),
                          )
                        }
                      />
                      <button
                        type="button"
                        aria-label={item.name}
                        aria-description={item.sourceName}
                        aria-current={
                          current?.id === item.id ? "true" : undefined
                        }
                        aria-haspopup={wide ? undefined : "dialog"}
                        className="flex h-full min-w-0 flex-1 flex-col justify-center gap-0.5 rounded-sm text-left focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                        onClick={(event) => {
                          setCurrentId(item.id);
                          if (!wide) {
                            detailTrigger.current = event.currentTarget;
                            setDetailsOpen(true);
                          }
                        }}
                      >
                        <span
                          className="truncate text-sm font-medium"
                          title={item.name}
                        >
                          {item.name}
                        </span>
                        <span className="truncate text-xs text-muted-foreground">
                          {item.description || "No description available"}
                        </span>
                      </button>
                    </div>
                  )}
                />
              </div>
            ) : (
              <Empty className="min-h-48">
                <EmptyHeader>
                  <EmptyTitle>
                    {packages.length
                      ? "No matching skills"
                      : "No skill packages found"}
                  </EmptyTitle>
                  <EmptyDescription>
                    {packages.length
                      ? "Change your search or filters."
                      : "Check source diagnostics or add a local skills directory in Manage Sources."}
                  </EmptyDescription>
                </EmptyHeader>
              </Empty>
            )}
          </section>
          {wide ? (
            <aside
              aria-label="Skill details"
              className="sticky top-4 max-h-[calc(100svh-6rem)] min-w-0 overflow-auto rounded-lg border bg-card"
            >
              {details ?? (
                <Empty className="min-h-48">
                  <EmptyHeader>
                    <EmptyTitle>Select a skill</EmptyTitle>
                    <EmptyDescription>
                      Choose a skill to see its details and import options.
                    </EmptyDescription>
                  </EmptyHeader>
                </Empty>
              )}
            </aside>
          ) : (
            <Sheet
              open={detailsOpen && !!details}
              onOpenChange={setDetailsOpen}
            >
              <SheetContent
                className="w-[min(100%,24rem)] overflow-auto pt-8"
                finalFocus={detailTrigger}
              >
                <SheetTitle className="sr-only">
                  {current?.name ?? "Skill details"}
                </SheetTitle>
                {details}
              </SheetContent>
            </Sheet>
          )}
        </div>
      )}
      {manage && (
        <ManageAgentSources
          inventory={inventory}
          close={() => setManage(false)}
          rescan={scan}
        />
      )}
      {preview && (
        <AgentPackagePreview
          item={preview}
          close={() => setPreview(undefined)}
          review={
            canReview(preview) && !busy && !error
              ? () => reviewPackages([preview.id])
              : undefined
          }
          view={
            hasManagedSkill(preview) ? () => viewPackage(preview) : undefined
          }
        />
      )}
      {review && (
        <ManagedSkillImport
          selection={{ ids: review, projectId }}
          close={() => setReview(undefined)}
          done={() => {
            setReview(undefined);
            setSelected([]);
            refreshed();
            rescan();
          }}
        />
      )}
    </section>
  );
}
