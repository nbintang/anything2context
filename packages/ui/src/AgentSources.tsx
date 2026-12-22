import type { RefObject } from "react";
import { VirtualSkillList } from "./VirtualSkillList";
import { useCallback, useEffect, useState } from "react";
import {
  FolderSearch,
  LibraryBig,
  RefreshCw,
  Search,
  X,
  ChevronDown,
} from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ButtonGroup } from "@/components/ui/button-group";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import { Spinner } from "@/components/ui/spinner";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from "@/components/ui/input-group";
import { SkillFilterSelect } from "./SkillFilterSelect";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { AgentPackagePreview, ManageAgentSources } from "./AgentSourceDialogs";
import { ManagedSkillImport } from "./ManagedSkillImport";
import { contextRequest } from "./context-api";
import { json, managedApi } from "./workspace";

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
  diagnostics: LocalSource["diagnostics"];
  managedName?: string;
};
type DetectedSkillIndexRow = Omit<
  DetectedPackage,
  "diagnostics" | "managedName"
> & { snapshot: string };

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
  const [validation, setValidation] = useState("");
  const [sort, setSort] = useState("name");
  const [layout, setLayout] = useState("list");
  const [selected, setSelected] = useState<string[]>([]);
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

  const available =
    inventory?.sources.filter(
      (row) => row.status !== "Missing" || row.method === "custom",
    ) ?? [];
  const packages = inventory?.packages ?? [];
  const agents = inventory?.agents ?? [];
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
        (!validation || row.validation === validation) &&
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
  return (
    <section
      className="flex min-w-0 flex-col gap-6"
      aria-labelledby="agent-sources-heading"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 id="agent-sources-heading" className="text-lg font-semibold">
            Agent Sources
          </h2>
          {inventory && (
            <p className="text-xs text-muted-foreground">
              Last successful scan ·{" "}
              {new Date(inventory.scannedAt).toLocaleString()}
            </p>
          )}
        </div>
        <ButtonGroup aria-label="Source controls">
          <Button variant="outline" disabled={busy} onClick={rescan}>
            <RefreshCw data-icon="inline-start" />
            Rescan
          </Button>
          <Button
            variant="outline"
            disabled={busy}
            onClick={() => setManage(true)}
          >
            Manage Sources
          </Button>
        </ButtonGroup>
      </div>
      {busy && (
        <p
          role="status"
          className="flex items-center gap-2 text-sm text-muted-foreground"
        >
          <Spinner aria-hidden="true" /> Scanning local skills directories…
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
        <>
          <div className="grid gap-2 sm:grid-cols-3">
            {(
              [
                [
                  "Installed agents",
                  agents.filter((row) => row.status === "Installed").length,
                ],
                [
                  "Active sources",
                  available.filter(
                    (row) => row.enabled && row.status === "Available",
                  ).length,
                ],
                ["Detected skills", packages.length],
              ] as const
            ).map(([label, value]) => (
              <Card size="sm" key={label}>
                <CardHeader>
                  <CardTitle className="text-muted-foreground">
                    {label}
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  <span className="font-mono text-3xl tabular-nums">
                    {value}
                  </span>
                </CardContent>
              </Card>
            ))}
          </div>
          <Collapsible>
            <CollapsibleTrigger render={<Button variant="outline" />}>
              Agent installation evidence <ChevronDown data-icon="inline-end" />
            </CollapsibleTrigger>
            <CollapsibleContent>
              <ul className="mt-2 flex flex-col divide-y">
                {agents
                  .filter((row) => row.id !== "shared")
                  .map((row) => (
                    <li
                      key={row.id}
                      className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm"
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
                          <p className="break-all font-mono text-xs text-muted-foreground">
                            {row.executable ?? row.diagnostic}
                            {row.method && " · " + row.method}
                          </p>
                        )}
                      </div>
                      <Badge variant="outline">{row.status}</Badge>
                    </li>
                  ))}
              </ul>
            </CollapsibleContent>
          </Collapsible>
          <div className="flex flex-col gap-3">
            <h3 className="text-sm font-semibold">Detected Sources</h3>
            {available.length ? (
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                {available.map((row) => (
                  <Card size="sm" className="min-w-0" key={row.id}>
                    <CardHeader>
                      <CardTitle>{row.name}</CardTitle>
                      <CardDescription className="break-all font-mono text-xs">
                        {row.path}
                      </CardDescription>
                    </CardHeader>
                    <CardContent className="flex flex-col gap-2">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <Badge variant="outline">
                          {!row.enabled ? "Disabled" : row.status}
                        </Badge>
                        <span>{row.count} skills</span>
                        {row.scannedAt && (
                          <span className="text-muted-foreground">
                            {new Date(row.scannedAt).toLocaleTimeString()}
                          </span>
                        )}
                      </div>
                      {row.diagnostics.length > 0 && (
                        <p className="break-words text-xs text-destructive">
                          {row.diagnostics[0]?.message}
                        </p>
                      )}
                    </CardContent>
                    <CardFooter>
                      <Button
                        variant="ghost"
                        size="sm"
                        aria-pressed={source === row.id}
                        onClick={() => {
                          setSource(source === row.id ? "" : row.id);
                          setAgent("");
                        }}
                      >
                        Filter by source
                      </Button>
                    </CardFooter>
                  </Card>
                ))}
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">
                No local sources found. Add a dedicated skills directory in
                Manage Sources.
              </p>
            )}
          </div>
          <div className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold">Detected Skills</h3>
              <Button
                disabled={busy || !!error || !selected.length}
                onClick={() => reviewPackages(selected)}
              >
                <LibraryBig data-icon="inline-start" />
                Import Selected{selected.length ? ` (${selected.length})` : ""}
              </Button>
            </div>
            <div
              role="group"
              aria-label="Agent Sources toolbar"
              className="flex w-full flex-wrap items-center gap-2"
            >
              <InputGroup className="min-w-40 flex-1">
                <InputGroupInput
                  aria-label="Search detected skills"
                  placeholder="Search detected skills"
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
              <ButtonGroup aria-label="Agent and source filters">
                <Filter
                  label="Agents"
                  value={agent}
                  set={setAgent}
                  options={agents
                    .filter((row) => row.id !== "shared")
                    .map((row) => [row.id, row.name])}
                />
                <Filter
                  label="Sources"
                  value={source}
                  set={setSource}
                  options={available.map((row) => [row.id, row.name])}
                />
              </ButtonGroup>
              <ButtonGroup aria-label="Skill status filters">
                <Filter
                  label="Import statuses"
                  value={status}
                  set={setStatus}
                  options={lookup(packages.map((row) => row.importStatus))}
                />
                <Filter
                  label="Validation statuses"
                  value={validation}
                  set={setValidation}
                  options={lookup(packages.map((row) => row.validation))}
                />
              </ButtonGroup>
              <ButtonGroup aria-label="Detected skill display options">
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
                <ToggleGroup
                  aria-label="Detected skill layout"
                  variant="outline"
                  spacing={0}
                  value={[layout]}
                  onValueChange={([value]) => {
                    if (value) setLayout(value);
                  }}
                >
                  <ToggleGroupItem
                    value="list"
                    className="rounded-l-none! border-l-0!"
                  >
                    List
                  </ToggleGroupItem>
                  <ToggleGroupItem value="grid">Grid</ToggleGroupItem>
                </ToggleGroup>
              </ButtonGroup>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <ButtonGroup aria-label="Detected skill selection">
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={
                    !eligible.length || busy || !!error || eligible.length > 256
                  }
                  onClick={() => select(eligible)}
                >
                  Select all visible
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={!selected.length}
                  onClick={() => setSelected([])}
                >
                  Clear selection
                </Button>
              </ButtonGroup>
              {eligible.length > 256 && (
                <span className="text-xs text-muted-foreground">
                  Filter to 256 packages or fewer to select all.
                </span>
              )}
            </div>
            {visible.length ? (
              <VirtualSkillList<DetectedPackage>
                refreshInventory={rescan}
                scrollRef={scrollRef}
                key={JSON.stringify([
                  packages[0]?.snapshot,
                  search,
                  source,
                  agent,
                  status,
                  validation,
                  sort,
                ])}
                skills={visible}
                grid={layout === "grid"}
                label="Detected skills inventory"
                renderSkill={(item) => (
                  <Card size="sm" className="min-w-0">
                    <CardHeader>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-2">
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
                          <CardTitle className="break-all">
                            {item.name}
                          </CardTitle>
                        </div>
                        <div className="flex flex-wrap gap-1">
                          <Badge variant="outline">{item.validation}</Badge>
                          <Badge variant="secondary">{item.importStatus}</Badge>
                        </div>
                      </div>
                      {item.description && (
                        <CardDescription className="break-words">
                          {item.description}
                        </CardDescription>
                      )}
                    </CardHeader>
                    <CardContent className="flex flex-col gap-1 text-xs text-muted-foreground">
                      <p>
                        {[
                          item.sourceName,
                          agentNames(item.agentIds),
                          item.fileCount === undefined
                            ? ""
                            : `${item.fileCount} files`,
                          item.bytes === undefined
                            ? ""
                            : `${item.bytes.toLocaleString()} bytes`,
                          item.modified
                            ? new Date(item.modified).toLocaleDateString()
                            : "",
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </p>
                      <code className="break-all">{item.path}</code>
                      {item.diagnostics.length > 0 && (
                        <p className="break-words text-destructive">
                          {item.diagnostics[0]?.message}
                        </p>
                      )}
                    </CardContent>
                    <CardFooter>
                      <ButtonGroup aria-label={item.name + " actions"}>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => setPreview(item)}
                        >
                          Preview
                        </Button>
                        {canReview(item) && (
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={busy || !!error}
                            onClick={() => reviewPackages([item.id])}
                          >
                            Review Import
                          </Button>
                        )}
                        {["Imported", "Already managed"].includes(
                          item.importStatus,
                        ) && (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => viewPackage(item)}
                          >
                            View in My Skills
                          </Button>
                        )}
                      </ButtonGroup>
                    </CardFooter>
                  </Card>
                )}
              />
            ) : (
              <Empty>
                <EmptyHeader>
                  <EmptyMedia variant="icon">
                    <FolderSearch />
                  </EmptyMedia>
                  <EmptyTitle>
                    {packages.length
                      ? "No matching skills"
                      : "No skill packages found"}
                  </EmptyTitle>
                  <EmptyDescription>
                    {packages.length
                      ? "Change your search or filters."
                      : "Check source diagnostics or add another local skills directory."}
                  </EmptyDescription>
                </EmptyHeader>
              </Empty>
            )}
          </div>
        </>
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
            canReview(preview) && !error
              ? () => reviewPackages([preview.id])
              : undefined
          }
          view={
            ["Imported", "Already managed"].includes(preview.importStatus)
              ? () => viewPackage(preview)
              : undefined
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
