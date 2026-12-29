import { useState, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import type { WorkspaceActivity } from "@anything2context/core";
import { RecentActivity } from "@/RecentActivity";
import {
  BookOpen,
  Boxes,
  FilePlus,
  FileText,
  Folder,
  FolderOpen,
  RefreshCw,
  Settings2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { ButtonGroup } from "@/components/ui/button-group";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import { InlineError } from "@/WorkspaceDialogs";
import {
  api,
  useResource,
  type Location,
  type ProjectRecord,
} from "@/workspace";
import { ProjectMenu, type ProjectControls } from "@/WorkspaceNav";
import { workspaceLink } from "@/routes";

interface Summary {
  documents: number;
  skills: string[];
}
interface OverviewData {
  activity: WorkspaceActivity[] | null;
  global: Summary | null;
  projects: (ProjectRecord & { summary: Summary | null })[];
}

export interface WorkspaceData {
  profile: string;
  blocks: { source: string; path: string; pin: string; latest: string }[];
  layers: {
    scope: string;
    config: { inherit_global: boolean };
    entries: unknown[];
  }[];
  skills: {
    name: string;
    description: string;
    source: string;
    scope: string;
    active: boolean;
    metadata: { version?: string };
  }[];
}

export function LoadingPanel({ label }: { label: string }) {
  return (
    <div role="status" className="flex flex-col gap-3">
      <span className="sr-only">{label}</span>
      <Skeleton className="h-9 w-56 max-w-full" />
      <Skeleton className="h-28 w-full" />
    </div>
  );
}

export function EmptyPanel({
  title,
  children,
  action,
}: {
  title: string;
  children: ReactNode;
  action?: ReactNode;
}) {
  return (
    <Empty className="rounded-lg border bg-card">
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <FolderOpen />
        </EmptyMedia>
        <EmptyTitle role="heading" aria-level={3}>
          {title}
        </EmptyTitle>
        <EmptyDescription>{children}</EmptyDescription>
      </EmptyHeader>
      {action && <EmptyContent>{action}</EmptyContent>}
    </Empty>
  );
}

const overviewMetrics = [
  { label: "Projects", icon: Folder },
  { label: "Context documents", icon: FileText },
  { label: "Skills", icon: Boxes },
];

export function WorkspaceOverview({
  records,
  registryLoading,
  registryError,
  retryRegistry,
  refreshKey,
  refresh,
  ...controls
}: ProjectControls & {
  records: ProjectRecord[];
  registryLoading: boolean;
  registryError: string;
  retryRegistry: () => void;
  refreshKey: number;
  refresh: () => void;
}) {
  const { data, error } = useResource<OverviewData>(
    !registryLoading && !registryError ? api("overview") : undefined,
    refreshKey,
  );
  const loading =
    registryLoading ||
    (records.length > 0 && !registryError && !data && !error);
  const byId = new Map(data?.projects.map((project) => [project.id, project]));
  const summaries = records.map((record) => {
    const project = byId.get(record.id);
    return project?.path === record.path &&
      project.available === record.available
      ? project.summary
      : null;
  });
  const complete = summaries.every((summary) => summary !== null);
  const totals = [
    records.length,
    complete
      ? summaries.reduce((sum, summary) => sum + summary.documents, 0)
      : undefined,
    complete && data?.global
      ? new Set(
          [data.global, ...summaries].flatMap((summary) => summary.skills),
        ).size
      : undefined,
  ];
  const failed =
    error ||
    (data &&
      records.length > 0 &&
      (!data.global ||
        records.some(
          (record, index) => record.available && !summaries[index],
        )));
  if (registryError && !registryLoading) {
    return (
      <div className="flex flex-col items-start gap-3">
        <InlineError>Could not load projects. {registryError}</InlineError>
        <Retry action={retryRegistry} />
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-6" aria-busy={loading}>
      {loading && (
        <span role="status" className="sr-only">
          Loading overview
        </span>
      )}
      {failed && (
        <div className="flex flex-col items-start gap-3">
          <InlineError>
            Could not load all workspace counts. {error}
          </InlineError>
          <Retry action={refresh} />
        </div>
      )}
      {(loading || records.length > 0) && (
        <div
          role="group"
          className="grid grid-cols-1 gap-3 sm:grid-cols-3"
          aria-label="Workspace statistics"
        >
          {overviewMetrics.map(({ label, icon: Icon }, index) => (
            <Card
              key={label}
              size="sm"
              className="flex-row items-center gap-3 px-3 sm:px-4"
            >
              <span className="project-icon text-primary">
                <Icon aria-hidden="true" />
              </span>
              <div className="flex min-w-0 flex-1 flex-col gap-1">
                <CardHeader className="px-0">
                  <CardTitle className="text-muted-foreground">
                    {label}
                  </CardTitle>
                </CardHeader>
                <CardContent className="px-0">
                  {loading && (registryLoading || index > 0) ? (
                    <Skeleton className="h-7 w-10" />
                  ) : (
                    <p className="text-2xl leading-7 font-semibold tracking-tight tabular-nums">
                      {totals[index] ?? (
                        <span aria-label="Count unavailable">—</span>
                      )}
                    </p>
                  )}
                </CardContent>
              </div>
            </Card>
          ))}
        </div>
      )}
      <section
        className="flex flex-col gap-3"
        aria-labelledby="projects-heading"
      >
        <h2 id="projects-heading" className="text-base font-semibold">
          Your projects
        </h2>
        {registryLoading ? (
          <Card className="gap-4 px-4">
            <Skeleton className="h-10 w-52 max-w-full" />
            <Skeleton className="h-10 w-44 max-w-full" />
          </Card>
        ) : records.length ? (
          <Card className="gap-0 py-0">
            <CardContent className="divide-y px-0">
              {records.map((record, index) => {
                const detail = summaries[index];
                return (
                  <ProjectMenu key={record.id} {...controls} record={record}>
                    {(row, trigger) => (
                      <article
                        {...row}
                        className="relative flex min-w-0 items-center pr-3 hover:bg-muted/40 focus-within:bg-muted/40"
                      >
                        <Link
                          {...workspaceLink({
                            id: record.id,
                            page: "overview",
                          })}
                          aria-label={record.name}
                          className="flex min-w-0 flex-1 items-center gap-3 px-4 py-3.5 outline-none after:absolute after:inset-0 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
                        >
                          <span className="project-icon">
                            <Folder aria-hidden="true" />
                          </span>
                          <div className="grid min-w-0 flex-1 gap-x-5 gap-y-1 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
                            <span className="break-words text-sm font-medium">
                              {record.name}
                            </span>
                            <span className="text-xs text-muted-foreground sm:col-start-2 sm:row-start-1">
                              {record.available ? "Initialized" : "Unavailable"}
                            </span>
                            <div className="text-xs text-muted-foreground">
                              {detail ? (
                                `${detail.documents} ${detail.documents === 1 ? "document" : "documents"}`
                              ) : loading ? (
                                <Skeleton className="h-4 w-20" />
                              ) : (
                                "Document count unavailable"
                              )}
                            </div>
                          </div>
                        </Link>
                        <div className="relative">{trigger}</div>
                      </article>
                    )}
                  </ProjectMenu>
                );
              })}
            </CardContent>
          </Card>
        ) : (
          <EmptyPanel title="No projects registered">
            Add a project to see its context documents and skills.
          </EmptyPanel>
        )}
      </section>
      <RecentActivity
        events={data?.activity ?? []}
        loading={!data && !error}
        unavailable={Boolean(error) || data?.activity === null}
      />
    </div>
  );
}

export function ProjectOverview({
  record,
  data,
  navigate,
  action,
  addDocument,
  refresh,
}: {
  record: ProjectRecord;
  data?: WorkspaceData;
  navigate: (where: Location) => void;
  action: ProjectControls["action"];
  addDocument: () => void;
  refresh: () => void;
}) {
  const open = (page: Location["page"]) => navigate({ id: record.id, page });
  const local = data?.layers.find((layer) => layer.scope === "project");
  const documents = local?.entries ?? [];
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-card px-4 py-3">
        <div className="min-w-0">
          <div className="mb-1 text-xs font-medium text-muted-foreground">
            Local directory
          </div>
          <p className="break-all font-mono text-sm">{record.path}</p>
        </div>
        <div className="flex items-center gap-2">
          <Badge variant={record.available ? "secondary" : "outline"}>
            {record.available ? "Initialized" : "Unavailable"}
          </Badge>
          {record.available && (
            <Button size="sm" variant="outline" onClick={() => action(record, "relocate")}>
              Relocate Project
            </Button>
          )}
          <Button type="button" size="icon-sm" variant="ghost" aria-label="Refresh Project" onClick={refresh}>
            <RefreshCw aria-hidden="true" />
          </Button>
        </div>
      </div>
      {!record.available ? (
        <InlineError>
          Project directory is unavailable.{" "}
          <Button
            size="sm"
            variant="outline"
            onClick={() => action(record, "relocate")}
          >
            Relocate Project
          </Button>
        </InlineError>
      ) : (
        <>
          {data && (
            <dl className="grid grid-cols-2 gap-4 border-b pb-5 lg:grid-cols-4">
              <div>
                <dt>Shared settings and skills</dt>
                <dd>{local?.config.inherit_global ? "Enabled" : "Disabled"}</dd>
              </div>
              <div>
                <dt>Context documents</dt>
                <dd>{documents.length}</dd>
              </div>
              <div>
                <dt>Active profile</dt>
                <dd className="capitalize">
                  {data.profile.replaceAll("-", " ")}
                </dd>
              </div>
              <div>
                <dt>Skills</dt>
                <dd>
                  {data.skills.filter((skill) => skill.active).length} active /{" "}
                  {data.skills.length} discovered
                </dd>
              </div>
            </dl>
          )}
          <div className="flex flex-wrap gap-2">
            <ButtonGroup aria-label="Edit project context" className="max-w-full">
              <Button onClick={() => open("context")}>
                <FileText data-icon="inline-start" />
                Edit Context
              </Button>
              <Button
                variant="outline"
                className="h-auto whitespace-normal"
                onClick={addDocument}
              >
                <FilePlus data-icon="inline-start" />
                Create Context Document
              </Button>
            </ButtonGroup>
            <ButtonGroup aria-label="Manage project">
              <Button variant="outline" onClick={() => open("instructions")}>
                <BookOpen data-icon="inline-start" />
                Manage Instructions
              </Button>
              <Button variant="outline" onClick={() => open("skills")}>
                <Boxes data-icon="inline-start" />
                Manage Skills
              </Button>
              <Button variant="outline" onClick={() => open("settings")}>
                <Settings2 data-icon="inline-start" />
                Project Settings
              </Button>
            </ButtonGroup>
          </div>
        </>
      )}
    </div>
  );
}

export function TemplateLibrary({ refresh }: { refresh: number }) {
  const catalog = useResource<{ templates: string[]; blocks: string[] }>(
    api("templates"),
    refresh,
  );
  const [name, setName] = useState("");
  const source = useResource<{ body: string }>(
    name ? api("templates", "", { name }) : undefined,
    refresh,
  );
  if (catalog.error) return <InlineError>{catalog.error}</InlineError>;
  if (!catalog.data)
    return <LoadingPanel label="Loading templates and blocks" />;
  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(16rem,0.6fr)]">
      <section className="flex min-w-0 flex-col gap-3">
        <h2 className="font-semibold">Templates</h2>
        <div className="flex flex-wrap gap-2">
          {catalog.data.templates.map((template) => (
            <Button
              key={template}
              variant={template === name ? "secondary" : "outline"}
              onClick={() => setName(template)}
            >
              <BookOpen data-icon="inline-start" />
              {template}
            </Button>
          ))}
        </div>
        {source.error && <InlineError>{source.error}</InlineError>}
        {name && !source.data && !source.error && (
          <LoadingPanel label="Loading template" />
        )}
        {source.data && (
          <pre
            tabIndex={0}
            className="whitespace-pre-wrap break-words rounded-lg border bg-card p-4 text-xs"
          >
            {source.data.body}
          </pre>
        )}
      </section>
      <section className="flex min-w-0 flex-col gap-3">
        <h2 className="font-semibold">Reusable Blocks</h2>
        <p className="text-sm text-muted-foreground">
          Reference an exact pin in a document’s <code>includes</code> list.
        </p>
        {catalog.data.blocks.length ? (
          <ul className="divide-y rounded-lg border bg-card">
            {catalog.data.blocks.map((pin) => (
              <li className="break-all px-3 py-2 font-mono text-xs" key={pin}>
                {pin}
              </li>
            ))}
          </ul>
        ) : (
          <EmptyPanel title="No local blocks">
            The library reads versioned Markdown from the global blocks
            directory.
          </EmptyPanel>
        )}
      </section>
    </div>
  );
}

export function Retry({ action }: { action: () => void }) {
  return (
    <Button variant="outline" size="sm" onClick={action}>
      <RefreshCw data-icon="inline-start" />
      Retry
    </Button>
  );
}
