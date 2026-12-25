import { useEffect, useState } from "react";
import {
  Database,
  ExternalLink,
  LayoutGrid,
  List,
  RefreshCw,
  Search,
} from "lucide-react";
import {
  registryRelationships,
  type RegistryResults,
  type RegistrySearchRow,
  type RegistryStatus,
} from "@anything2context/core";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from "@/components/ui/input-group";
import { Spinner } from "@/components/ui/spinner";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { contextRequest } from "./context-api";
import { DiscoverPackage } from "./DiscoverPackage";
import { ManagedSkillImport } from "./ManagedSkillImport";
import { SkillFilterSelect } from "./SkillFilterSelect";
import {
  managedApi,
  preference,
  savePreference,
  useResource,
} from "./workspace";

const options = (all: string, values: string[]) => [
  { value: "", label: all },
  ...values.map((value) => ({ value, label: value })),
];

export function Discover({
  active,
  refreshed,
  view,
}: {
  active: boolean;
  refreshed: () => void;
  view: (name: string) => void;
}) {
  const [query, setQuery] = useState("");
  const [repository, setRepository] = useState("");
  const [tag, setTag] = useState("");
  const [terms, setTerms] = useState({ q: "", repository: "", tag: "" });
  const [category, setCategory] = useState("");
  const [license, setLicense] = useState("");
  const [imported, setImported] = useState("");
  const [sort, setSort] = useState("relevance");
  const [layout, setLayout] = useState(() =>
    preference("discover-view", "list"),
  );
  const [page, setPage] = useState(1);
  const [refresh, setRefresh] = useState(0);
  const [syncing, setSyncing] = useState(false);
  const [error, setError] = useState("");
  const [opened, setOpened] = useState<RegistrySearchRow>();
  const [importing, setImporting] = useState<RegistrySearchRow>();

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setTerms({
        q: query.trim(),
        repository: repository.trim(),
        tag: tag.trim(),
      });
      setPage(1);
    }, 220);
    return () => window.clearTimeout(timer);
  }, [query, repository, tag]);

  const state = useResource<RegistryStatus>(
    active ? managedApi("/discover/status") : undefined,
    refresh,
    true,
  );
  const status = state.data;
  const manifest = status?.manifest;
  const updating =
    syncing ||
    status?.state === "Synchronizing" ||
    status?.state === "Update available";
  useEffect(() => {
    if (!active || !updating) return;
    const timer = window.setTimeout(
      () => setRefresh((current) => current + 1),
      1000,
    );
    return () => window.clearTimeout(timer);
  }, [active, updating, refresh]);

  const data = useResource<{ results?: RegistryResults }>(
    active && manifest
      ? managedApi("/discover", {
          ...terms,
          category,
          license,
          imported,
          sort,
          page: String(page),
          version: manifest.catalogVersion,
        })
      : undefined,
    refresh,
    true,
  );
  const results = data.data?.results;
  const hasStars = results?.facets.hasStars || sort === "stars";

  async function sync() {
    setSyncing(true);
    setError("");
    try {
      await contextRequest<RegistryStatus>(managedApi("/discover/sync"), {
        method: "POST",
      });
    } catch (error) {
      setError((error as Error).message);
    } finally {
      setSyncing(false);
      setRefresh((current) => current + 1);
    }
  }

  function filters(change: (value: string) => void) {
    return (value: string) => {
      change(value);
      setPage(1);
    };
  }

  return (
    <section
      aria-label="Discover skills"
      className="flex min-w-0 flex-col gap-5"
    >
      <Card className="overflow-hidden bg-muted/30">
        <CardHeader className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex min-w-0 flex-col gap-2">
            <CardTitle className="flex items-center gap-2">
              <Database aria-hidden="true" className="size-4" />
              Anything2Context Open Registry
            </CardTitle>
            <CardDescription role="status">
              {status?.state ?? "Checking local index…"}
              {manifest &&
                status?.state !== "Local index ready" &&
                " · Cached catalog ready"}
            </CardDescription>
          </div>
          <Button
            variant="outline"
            size="sm"
            disabled={!status?.sourceConfigured || updating}
            onClick={() => void sync()}
          >
            {updating ? (
              <Spinner data-icon="inline-start" />
            ) : (
              <RefreshCw data-icon="inline-start" />
            )}
            Sync
          </Button>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          {manifest && (
            <dl className="grid grid-cols-3 divide-x overflow-hidden rounded-lg border bg-background">
              {[
                ["Indexed skills", manifest.statistics.skills],
                ["Repositories", manifest.statistics.repositories],
                ["Categories", manifest.statistics.categories],
              ].map(([label, count]) => (
                <div
                  key={label}
                  className="flex min-w-0 flex-col gap-1 px-3 py-3 sm:px-5"
                >
                  <dt className="text-xs text-muted-foreground">{label}</dt>
                  <dd className="font-mono text-xl font-semibold tabular-nums sm:text-2xl">
                    {count.toLocaleString()}
                  </dd>
                </div>
              ))}
            </dl>
          )}
          {manifest && status.lastSynchronized && (
            <p className="text-xs text-muted-foreground">
              Last synchronized{" "}
              {new Date(status.lastSynchronized).toLocaleString()}
              {" · Catalog "}
              <code>{manifest.catalogVersion.slice(0, 12)}</code>
            </p>
          )}
          {(error || state.error || status?.diagnostic) && (
            <Alert>
              <AlertDescription>
                {error || state.error || status?.diagnostic}
              </AlertDescription>
            </Alert>
          )}
          {status && !status.sourceConfigured && !manifest && (
            <details className="text-sm">
              <summary className="cursor-pointer font-medium">
                Use a local catalog
              </summary>
              <div className="flex min-w-0 flex-col gap-2 pt-2 text-muted-foreground">
                <p>
                  Discover needs a catalog before it can search. To use a
                  catalog generated from the Anything2Context source checkout, run
                  these PowerShell commands from the checkout root.
                </p>
                <p>Generate the catalog first if it does not exist.</p>
                <pre className="overflow-x-auto rounded-md border p-3 text-xs">
                  {
                    "pnpm --filter @anything2context/registry build\npnpm --filter @anything2context/registry registry run"
                  }
                </pre>
                <p>
                  Start a new dashboard with the catalog directory. The
                  dashboard reads this setting at startup.
                </p>
                <pre className="overflow-x-auto rounded-md border p-3 text-xs">
                  {
                    "$env:A2C_DEV_REGISTRY_DIR = (Resolve-Path 'tools/anything2context-registry/.registry-data/registry').Path\npnpm ui"
                  }
                </pre>
                <p>Open Discover in the new dashboard to sync the catalog.</p>
              </div>
            </details>
          )}
        </CardContent>
      </Card>

      {manifest && (
        <>
          <FieldGroup className="gap-3">
            <Field>
              <FieldLabel htmlFor="discover-query" className="sr-only">
                Search registry skills
              </FieldLabel>
              <InputGroup>
                <InputGroupInput
                  id="discover-query"
                  placeholder="Search registry skills"
                  value={query}
                  maxLength={160}
                  onChange={(event) => setQuery(event.target.value)}
                />
                <InputGroupAddon>
                  <Search aria-hidden="true" />
                </InputGroupAddon>
              </InputGroup>
            </Field>
            <div
              className="flex flex-wrap items-center gap-2"
              role="group"
              aria-label="Registry filters"
            >
              <SkillFilterSelect
                label="Category"
                value={category}
                onChange={filters(setCategory)}
                items={options(
                  "All categories",
                  results?.facets.categories ?? (category ? [category] : []),
                )}
              />
              <Input
                aria-label="Filter by repository"
                placeholder="Repository"
                value={repository}
                maxLength={140}
                onChange={(event) => setRepository(event.target.value)}
                className="w-36"
              />
              <Input
                aria-label="Filter by tag"
                placeholder="Tag"
                value={tag}
                maxLength={80}
                onChange={(event) => setTag(event.target.value)}
                className="w-28"
              />
              <SkillFilterSelect
                label="License"
                value={license}
                onChange={filters(setLicense)}
                items={[
                  ...options(
                    "All licenses",
                    results?.facets.licenses ??
                      (license && license !== "unknown" ? [license] : []),
                  ),
                  { value: "unknown", label: "Unknown license" },
                ]}
              />
              <SkillFilterSelect
                label="Import status"
                value={imported}
                onChange={filters(setImported)}
                items={options("Any import status", [...registryRelationships])}
              />
              <SkillFilterSelect
                label="Sort registry skills"
                value={sort}
                onChange={filters(setSort)}
                items={[
                  { value: "relevance", label: "Relevance" },
                  { value: "name", label: "Name A–Z" },
                  { value: "name-desc", label: "Name Z–A" },
                  { value: "indexed", label: "Recently indexed" },
                  ...(hasStars
                    ? [{ value: "stars", label: "Repository stars" }]
                    : []),
                ]}
              />
              <ToggleGroup
                className="ml-auto"
                value={[layout]}
                onValueChange={([value]) => {
                  if (value !== "list" && value !== "grid") return;
                  setLayout(value);
                  savePreference("discover-view", value);
                }}
                aria-label="Registry layout"
              >
                <ToggleGroupItem value="list" aria-label="List">
                  <List />
                </ToggleGroupItem>
                <ToggleGroupItem value="grid" aria-label="Grid">
                  <LayoutGrid />
                </ToggleGroupItem>
              </ToggleGroup>
            </div>
          </FieldGroup>

          {data.error ? (
            <Alert variant="destructive">
              <AlertDescription>{data.error}</AlertDescription>
            </Alert>
          ) : results ? (
            <>
              <p className="text-xs text-muted-foreground" role="status">
                {results.total.toLocaleString()}{" "}
                {results.total === 1 ? "skill" : "skills"}
              </p>
              {results.rows.length ? (
                <ul
                  className={
                    layout === "grid"
                      ? "grid gap-3 sm:grid-cols-2 2xl:grid-cols-3"
                      : "flex flex-col gap-3"
                  }
                >
                  {results.rows.map((entry) => (
                    <li key={entry.id} className="min-w-0">
                      <Card size="sm" className="h-full">
                        <CardHeader>
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <CardTitle className="min-w-0 break-words">
                              {entry.displayName ?? entry.name}
                            </CardTitle>
                            <Badge variant="outline">{entry.category}</Badge>
                          </div>
                          <CardDescription className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                            <a
                              href={entry.source.repositoryUrl}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex max-w-full items-center gap-1 break-all underline-offset-4 hover:underline"
                            >
                              {entry.source.repository}
                              <ExternalLink
                                className="size-3 shrink-0"
                                aria-hidden="true"
                              />
                            </a>
                            {sort === "stars" &&
                              entry.repositoryStars !== undefined && (
                                <span>
                                  {entry.repositoryStars.toLocaleString()}{" "}
                                  repository stars
                                </span>
                              )}
                          </CardDescription>
                        </CardHeader>
                        <CardContent className="flex flex-1 flex-col gap-2">
                          <p className="line-clamp-2 break-words">
                            {entry.description}
                          </p>
                          <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                            <span>
                              {entry.packageLicense ??
                                entry.repositoryLicense ??
                                "Unknown license"}
                            </span>
                            <span>
                              · {entry.fileCount}{" "}
                              {entry.fileCount === 1 ? "file" : "files"}
                            </span>
                            {entry.tags.slice(0, 4).map((value) => (
                              <Badge key={value} variant="secondary">
                                {value}
                              </Badge>
                            ))}
                          </div>
                        </CardContent>
                        <CardFooter className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-xs text-muted-foreground">
                            {entry.relationship}
                          </span>
                          <div className="flex flex-wrap gap-2">
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => setOpened(entry)}
                            >
                              Preview
                            </Button>
                            {entry.managedName &&
                            entry.relationship !==
                              "Different revision available" ? (
                              <Button
                                size="sm"
                                onClick={() => view(entry.managedName!)}
                              >
                                View in My Skills
                              </Button>
                            ) : (
                              <Button
                                size="sm"
                                onClick={() => setImporting(entry)}
                              >
                                Import
                              </Button>
                            )}
                          </div>
                        </CardFooter>
                      </Card>
                    </li>
                  ))}
                </ul>
              ) : (
                <Empty>
                  <EmptyHeader>
                    <EmptyMedia variant="icon">
                      <Search />
                    </EmptyMedia>
                    <EmptyTitle>No matching skills</EmptyTitle>
                    <EmptyDescription>
                      Try a different search or filter.
                    </EmptyDescription>
                  </EmptyHeader>
                </Empty>
              )}
              {results.pages > 1 && (
                <nav
                  aria-label="Registry results pages"
                  className="flex items-center justify-end gap-3"
                >
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={results.page <= 1}
                    onClick={() => setPage(results.page - 1)}
                  >
                    Previous
                  </Button>
                  <span className="text-xs tabular-nums">
                    Page {results.page} of {results.pages}
                  </span>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={results.page >= results.pages}
                    onClick={() => setPage(results.page + 1)}
                  >
                    Next
                  </Button>
                </nav>
              )}
            </>
          ) : (
            <p
              role="status"
              className="flex items-center gap-2 text-muted-foreground"
            >
              <Spinner /> Loading skills…
            </p>
          )}
        </>
      )}

      {active && opened && (
        <DiscoverPackage
          entry={opened}
          close={() => setOpened(undefined)}
          view={view}
          review={() => {
            setOpened(undefined);
            setImporting(opened);
          }}
        />
      )}
      {active && importing && (
        <ManagedSkillImport
          catalog={{
            id: importing.id,
            commit: importing.source.commit,
            name: importing.name,
          }}
          close={() => setImporting(undefined)}
          done={() => {
            setImporting(undefined);
            refreshed();
            setRefresh((current) => current + 1);
          }}
        />
      )}
    </section>
  );
}
