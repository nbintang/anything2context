import { useState, type ReactNode } from "react";
import {
  ArrowUpRight,
  BookOpen,
  Boxes,
  FilePlus,
  FileText,
  Folder,
  FolderOpen,
  FolderPlus,
  Globe2,
  Plug,
  RefreshCw,
  Settings2,
  Upload,
} from "lucide-react";
import { Button } from "@/components/ui/button";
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
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Skeleton } from "@/components/ui/skeleton";
import { toast } from "@/components/ui/toast";
import { InlineError } from "./WorkspaceDialogs";
import { contextRequest } from "./context-api";
import {
  agentNames,
  api,
  json,
  useResource,
  type Location,
  type ProjectRecord,
} from "./workspace";
import { ProjectMenu, type ProjectControls } from "./WorkspaceNav";

interface Summary {
  documents: number;
  skills: string[];
  targets: string[];
}
interface OverviewData {
  global: Summary | null;
  projects: (ProjectRecord & { summary: Summary | null })[];
}

interface Entry {
  scope: string;
  source: string;
  document: {
    body: string;
    frontmatter: { id: string; visibility: string; profiles?: string[] };
  };
}

export interface WorkspaceData {
  profile: string;
  targets: string[];
  blocks: { source: string; path: string; pin: string; latest: string }[];
  layers: {
    scope: string;
    config: { inherit_global: boolean };
    entries: Entry[];
  }[];
  resolution: {
    entries: Entry[];
    overridden: Entry[];
    diagnostics: { kind: string; message: string; sources: string[] }[];
  };
  markdown: string;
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

export function Targets({
  targets,
  fallback = false,
}: {
  targets: string[];
  fallback?: boolean;
}) {
  const labels =
    targets.length || !fallback ? targets : Object.keys(agentNames);
  return labels.length ? (
    <div className="flex flex-wrap gap-1.5">
      {labels.map((target) => (
        <Badge key={target} variant="outline">
          {agentNames[target] ?? target}
        </Badge>
      ))}
    </div>
  ) : (
    <p className="text-sm text-muted-foreground">
      No explicit targets configured.
    </p>
  );
}

export function WorkspaceOverview(
  props: ProjectControls & {
    records: ProjectRecord[];
    refreshKey: number;
    activeId: string;
    add: () => void;
    newDocument: () => void;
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
        ? summaries.reduce((sum, item) => sum + item.documents, 0)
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
    {
      label: "Configured targets",
      value: complete
        ? new Set(summaries.flatMap((item) => item.targets)).size
        : undefined,
      icon: Plug,
    },
  ];
  const exportProject =
    records.find((p) => p.id === activeId && p.available) ??
    records.find((p) => p.available);
  return (
    <div className="flex flex-col gap-7">
      {result.error && <InlineError>{result.error}</InlineError>}
      {records.length > 0 && (
        <div
          className="grid grid-cols-2 gap-3 lg:grid-cols-4"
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
                <article
                  key={record.id}
                  className="grid min-w-0 gap-3 px-4 py-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center"
                >
                  <div className="flex min-w-0 items-start gap-3">
                    <span className="project-icon">
                      <Folder aria-hidden="true" />
                    </span>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <Button
                          size="sm"
                          variant="link"
                          className="h-auto p-0"
                          onClick={() =>
                            navigate({ id: record.id, page: "overview" })
                          }
                        >
                          {record.name}
                        </Button>
                        <Badge
                          variant={record.available ? "secondary" : "outline"}
                        >
                          {record.available ? "Initialized" : "Unavailable"}
                        </Badge>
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
                          {detail.targets.length > 0 && (
                            <Targets targets={detail.targets} />
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-1 sm:justify-end">
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() =>
                        navigate({ id: record.id, page: "overview" })
                      }
                    >
                      Open Project
                      <ArrowUpRight data-icon="inline-end" />
                    </Button>
                    <ProjectMenu {...props} record={record} />
                  </div>
                </article>
              );
            })}
          </div>
        ) : (
          <EmptyPanel
            title="Add your first project"
            action={
              <div className="flex flex-wrap justify-center gap-2">
                <Button onClick={add}>
                  <FolderPlus data-icon="inline-start" />
                  Add Project
                </Button>
                <Button
                  variant="outline"
                  onClick={() => navigate({ id: "", page: "context" })}
                >
                  Global Context
                </Button>
              </div>
            }
          >
            A Contextant project connects a local directory to its context
            documents, profiles, and agent exports.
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
            onClick={() => navigate({ id: "", page: "context" })}
          >
            <Globe2 data-icon="inline-start" />
            Edit Global Context
          </Button>
          <Button size="sm" variant="outline" onClick={props.newDocument}>
            <FilePlus data-icon="inline-start" />
            Create Context Document
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={() => navigate({ id: "", page: "skills" })}
          >
            <Boxes data-icon="inline-start" />
            Browse Skills
          </Button>
          {exportProject && (
            <Button
              size="sm"
              variant="outline"
              title={exportProject.name}
              onClick={() => navigate({ id: exportProject.id, page: "export" })}
            >
              <Upload data-icon="inline-start" />
              Export Context
            </Button>
          )}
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
}: {
  record: ProjectRecord;
  data?: WorkspaceData;
  navigate: (where: Location) => void;
  action: ProjectControls["action"];
  addDocument: () => void;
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
        <Badge variant={record.available ? "secondary" : "outline"}>
          {record.available ? "Initialized" : "Unavailable"}
        </Badge>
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
                <dt>Global inheritance</dt>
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
            <Button onClick={() => open("context")}>
              <FileText data-icon="inline-start" />
              Edit Context
            </Button>
            <Button variant="outline" onClick={addDocument}>
              <FilePlus data-icon="inline-start" />
              Create Context Document
            </Button>
            <Button variant="outline" onClick={() => open("resolved")}>
              Inspect Resolved Context
            </Button>
            <Button variant="outline" onClick={() => open("export")}>
              <Upload data-icon="inline-start" />
              Export Context
            </Button>
            <Button variant="outline" onClick={() => open("skills")}>
              <Boxes data-icon="inline-start" />
              Manage Skills
            </Button>
            <Button variant="outline" onClick={() => open("settings")}>
              <Settings2 data-icon="inline-start" />
              Project Settings
            </Button>
          </div>
          {data && (
            <section className="flex flex-col gap-3">
              <h2 className="font-semibold">Agent Integrations</h2>
              <Targets targets={data.targets} fallback />
            </section>
          )}
        </>
      )}
    </div>
  );
}

function SourceList({ entries }: { entries: Entry[] }) {
  if (!entries.length)
    return <p className="text-sm text-muted-foreground">None</p>;
  return (
    <ul className="flex flex-col gap-2">
      {entries.map((entry) => (
        <li
          key={entry.source}
          className="flex min-w-0 flex-wrap items-start gap-2 text-sm"
        >
          <Badge variant="outline">{entry.scope}</Badge>
          <span className="font-medium">{entry.document.frontmatter.id}</span>
          <code className="min-w-0 break-all text-xs text-muted-foreground">
            {entry.source}
          </code>
        </li>
      ))}
    </ul>
  );
}

export function ResolvedContextView({ data }: { data: WorkspaceData }) {
  const included = new Set(
    data.resolution.entries.map((entry) => entry.source),
  );
  const excluded = data.layers
    .flatMap((layer) => layer.entries)
    .filter((entry) => !included.has(entry.source));
  const groups = [
    { label: "Included sources", entries: data.resolution.entries },
    { label: "Excluded sources", entries: excluded },
    { label: "Overridden sources", entries: data.resolution.overridden },
  ];
  return (
    <section
      className="grid min-w-0 gap-4 xl:grid-cols-[minmax(0,1fr)_20rem]"
      aria-label="Resolved context"
    >
      <div className="min-w-0 rounded-lg border bg-card">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3">
          <h2 className="text-sm font-semibold">Resolved Markdown</h2>
          <Badge variant="outline">Read only</Badge>
        </div>
        <pre
          aria-label="Resolved Markdown"
          tabIndex={0}
          className="min-h-40 whitespace-pre-wrap break-words p-4 font-mono text-xs leading-relaxed"
        >
          {data.markdown || "No matching documents."}
        </pre>
      </div>
      <aside
        className="flex min-w-0 flex-col gap-3"
        aria-label="Source provenance"
      >
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm font-medium">Active profile</span>
          <Badge variant="secondary">{data.profile}</Badge>
        </div>
        <div className="divide-y rounded-lg border bg-card">
          {groups.map(({ label, entries }) => (
            <details
              className="p-3"
              key={label}
              open={label === "Included sources"}
            >
              <summary className="cursor-pointer text-sm font-medium">
                {label} ({entries.length})
              </summary>
              <div className="mt-3">
                <SourceList entries={entries} />
              </div>
            </details>
          ))}
          <details
            className="p-3"
            open={Boolean(data.resolution.diagnostics.length)}
          >
            <summary className="cursor-pointer text-sm font-medium">
              Diagnostics ({data.resolution.diagnostics.length})
            </summary>
            <ul className="mt-3 flex flex-col gap-2">
              {data.resolution.diagnostics.map((item, index) => (
                <li key={item.kind + index} className="text-sm">
                  <Badge
                    variant={
                      item.kind === "conflict" ? "destructive" : "outline"
                    }
                  >
                    {item.kind}
                  </Badge>{" "}
                  {item.message}
                  <ul className="break-all text-xs text-muted-foreground">
                    {item.sources.map((source) => (
                      <li key={source}>{source}</li>
                    ))}
                  </ul>
                </li>
              ))}
            </ul>
          </details>
          <details className="p-3" open={Boolean(data.blocks.length)}>
            <summary className="cursor-pointer text-sm font-medium">
              Reusable blocks ({data.blocks.length})
            </summary>
            <ul className="mt-3 flex flex-col gap-2">
              {data.blocks.map((block) => (
                <li key={block.source + block.pin}>
                  <code className="break-all text-xs">{block.pin}</code>
                  <p className="break-all text-xs text-muted-foreground">
                    {block.path}
                  </p>
                  {!block.pin.endsWith("@" + block.latest) && (
                    <Badge variant="secondary">{block.latest} available</Badge>
                  )}
                </li>
              ))}
            </ul>
          </details>
        </div>
      </aside>
    </section>
  );
}

export function ProfilesPage({
  id,
  refresh,
  reload,
}: {
  id: string;
  refresh: number;
  reload: () => void;
}) {
  const resource = useResource<{
    profile: string;
    profiles: string[];
    blocks: WorkspaceData["blocks"];
  }>(api("profile", id), refresh);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  if (resource.error) return <InlineError>{resource.error}</InlineError>;
  if (!resource.data) return <LoadingPanel label="Loading profiles" />;
  const { profile, profiles, blocks } = resource.data;
  async function save(next: string) {
    setBusy(true);
    setError("");
    try {
      await contextRequest(api("profile", id), json("PUT", { profile: next }));
      reload();
      toast.add({ title: "Active profile updated", type: "success" });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="flex flex-col gap-4">
      <FieldGroup>
        <Field className="max-w-xs">
          <FieldLabel htmlFor="profile">Context profile</FieldLabel>
          <select
            className="workspace-select"
            id="profile"
            disabled={busy}
            value={profile}
            onChange={(e) => save(e.target.value)}
          >
            {profiles.map((item) => (
              <option key={item} value={item}>
                {item.replaceAll("-", " ")}
              </option>
            ))}
          </select>
        </Field>
      </FieldGroup>
      <p className="text-sm text-muted-foreground">
        The choice applies to this worktree. Documents without a profile apply
        to every profile.
      </p>
      {error && <InlineError>{error}</InlineError>}
      {blocks
        .filter((block) => !block.pin.endsWith("@" + block.latest))
        .map((block) => (
          <p key={block.source + block.pin} className="text-sm">
            <code>{block.pin}</code>{" "}
            <Badge variant="secondary">{block.latest} available</Badge>
          </p>
        ))}
    </section>
  );
}

export function SkillsPage({
  data,
  goSettings,
}: {
  data: WorkspaceData;
  goSettings: () => void;
}) {
  return (
    <section className="flex flex-col gap-4">
      <div>
        <Button variant="outline" onClick={goSettings}>
          <Settings2 data-icon="inline-start" />
          Edit Skill Configuration
        </Button>
      </div>
      {data.skills.length ? (
        <ul className="divide-y rounded-lg border bg-card">
          {data.skills.map((skill) => (
            <li key={skill.source} className="flex flex-col gap-2 px-4 py-3">
              <div className="flex flex-wrap items-center gap-2">
                <strong className="text-sm">{skill.name}</strong>
                <Badge variant="outline">{skill.scope}</Badge>
                <Badge variant={skill.active ? "secondary" : "outline"}>
                  {skill.active ? "Active" : "Inactive"}
                </Badge>
                {skill.metadata.version && (
                  <Badge variant="outline">{skill.metadata.version}</Badge>
                )}
              </div>
              <p className="text-sm text-muted-foreground">
                {skill.description}
              </p>
              <code className="break-all text-xs text-muted-foreground">
                {skill.source}
              </code>
            </li>
          ))}
        </ul>
      ) : (
        <EmptyPanel title="No local skills discovered">
          Place a SKILL.md file in a skill folder under your Contextant skills
          directory.
        </EmptyPanel>
      )}
    </section>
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
