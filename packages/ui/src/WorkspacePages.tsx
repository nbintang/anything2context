import { useState, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import {
  ArrowUpRight,
  BookOpen,
  Boxes,
  FilePlus,
  FileText,
  Folder,
  FolderOpen,
  FolderPlus,
  RefreshCw,
  Settings2,
} from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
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
import { InlineError } from "./WorkspaceDialogs";
import {
  api,
  useResource,
  type Location,
  type ProjectRecord,
} from "./workspace";
import { ProjectMenu, type ProjectControls } from "./WorkspaceNav";
import { workspaceLink } from "./routes";

interface Summary {
  documents: number;
  skills: string[];
}
interface OverviewData {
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

export function WorkspaceOverview(
  props: ProjectControls & {
    records: ProjectRecord[];
    refreshKey: number;
    activeId: string;
    add: () => void;
  },
) {
  const { records, navigate, add, activeId } = props;
  const result = useResource<OverviewData>(api("overview"), props.refreshKey);
  const info = result.data;
  const summaries = info
    ? [info.global, ...info.projects.map((p) => p.summary)].filter(
        (summary) => summary !== null,
      )
    : [];
  const complete =
    info && info.global && info.projects.every((project) => project.summary);
  const stats = [
    { label: "Registered projects", value: records.length, icon: Folder },
    {
      label: "Context documents",
      value: complete
        ? info.projects.reduce((sum, item) => sum + (item.summary?.documents ?? 0), 0)
        : undefined,
      icon: FileText,
    },
    {
      label: "Discovered skills",
      value: complete
        ? new Set(summaries.flatMap((item) => item.skills)).size
        : undefined,
      icon: Boxes,
    },
  ];
  return (
    <div className="flex flex-col gap-7">
      {result.error && <InlineError>{result.error}</InlineError>}
      {records.length > 0 && (
        <div
          className="grid grid-cols-2 gap-3 sm:grid-cols-3"
          aria-label="Workspace statistics"
        >
          {stats.map(({ label, value, icon: Icon }) => (
            <Card key={label} size="sm" className="gap-3">
              <CardHeader className="flex flex-row items-center justify-between gap-2">
                <CardTitle className="text-xs font-medium text-muted-foreground">
                  {label}
                </CardTitle>
                <Icon
                  aria-hidden="true"
                  className="size-4 shrink-0 text-muted-foreground"
                />
              </CardHeader>
              <CardContent>
                {value === undefined && !info ? (
                  <Skeleton className="h-7 w-10" />
                ) : (
                  <p
                    className="text-2xl font-semibold tabular-nums tracking-tight"
                    title={
                      value === undefined
                        ? "One or more scopes could not be read"
                        : undefined
                    }
                  >
                    {value ?? "—"}
                  </p>
                )}
              </CardContent>
            </Card>
          ))}
        </div>
      )}
      <section
        className="flex flex-col gap-3"
        aria-labelledby="projects-heading"
      >
        <h2 id="projects-heading" className="text-base font-semibold">
          Your Projects
        </h2>
        {records.length ? (
          <div className="divide-y rounded-lg border bg-card">
            {records.map((record) => {
              const detail = info?.projects.find(
                (project) =>
                  project.id === record.id && project.path === record.path,
              )?.summary;
              return (
                <ProjectMenu key={record.id} {...props} record={record}>
                  {(row, trigger) => <article
                    {...row}
                    className="grid min-w-0 gap-3 px-4 py-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center"
                  >
                  <div className="flex min-w-0 items-start gap-3">
                    <span className="project-icon">
                      <Folder aria-hidden="true" />
                    </span>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <Link
                          {...workspaceLink({ id: record.id, page: "overview" })}
                          className={buttonVariants({ variant: "link", size: "sm", className: "h-auto p-0" })}
                        >
                          {record.name}
                        </Link>
                        <Badge
                          variant={record.available ? "secondary" : "outline"}
                        >
                          {record.available ? "Initialized" : "Unavailable"}
                        </Badge>
                        {record.available && record.id === activeId && (
                          <Badge variant="outline">Last opened</Badge>
                        )}
                      </div>
                      <p className="mt-1 break-all font-mono text-xs text-muted-foreground">
                        {record.path}
                      </p>
                      {detail && (
                        <div className="mt-2 flex flex-wrap items-center gap-2">
                          <span className="text-xs text-muted-foreground">
                            {detail.documents}{" "}
                            {detail.documents === 1 ? "document" : "documents"}
                          </span>
                        </div>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-1 sm:justify-end">
                    <Link
                      {...workspaceLink({ id: record.id, page: "overview" })}
                      className={buttonVariants({ variant: "outline", size: "sm" })}
                    >
                      Open Project
                      <ArrowUpRight data-icon="inline-end" />
                    </Link>
                    {trigger}
                  </div>
                </article>}
                </ProjectMenu>
              );
            })}
          </div>
        ) : (
          <EmptyPanel
            title="Add your first project"
            action={
              <Button onClick={add}>
                <FolderPlus data-icon="inline-start" />
                Add Project
              </Button>
            }
          >
            An Anything2Context project connects a local directory to its context
            documents, profiles, and skills.
          </EmptyPanel>
        )}
      </section>
      <section className="flex flex-col gap-3" aria-labelledby="quick-heading">
        <h2 className="text-base font-semibold" id="quick-heading">
          Quick Actions
        </h2>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="outline" onClick={add}>
            <FolderPlus data-icon="inline-start" />
            Add Project
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={() => navigate({ id: "", page: "skills" })}
          >
            <Boxes data-icon="inline-start" />
            Browse Skills
          </Button>
        </div>
      </section>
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
