import { useEffect, useRef, useState } from "react";
import { Link, useBlocker, useNavigate } from "@tanstack/react-router";
import { Moon, Plus, Sun } from "lucide-react";
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@/components/ui/breadcrumb";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  SidebarInset,
  SidebarProvider,
  SidebarTrigger,
} from "@/components/ui/sidebar";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Toaster, toast } from "@/components/ui/toast";
import { ContextWorkspace } from "./ContextWorkspace";
import { MySkills } from "./MySkills";
import { AgentSources } from "./AgentSources";
import { Discover } from "./Discover";
import { ProjectSkills } from "./ProjectSkills";
import { SkillEditor } from "./SkillEditor";
import { ProjectEnhancement } from "./ProjectEnhancement";
import { SettingsWorkspace } from "./SettingsWorkspace";
import { DashboardSignOut } from "./DashboardAuth";
import {
  AddProjectDialog,
  ContextItemNameDialog,
  DeleteContextItemDialog,
  ImportProjectDialog,
  InlineError,
  ProjectActionDialog,
} from "./WorkspaceDialogs";
import { WorkspaceNav } from "./WorkspaceNav";
import {
  EmptyPanel,
  LoadingPanel,
  ProjectOverview,
  ResolvedContextView,
  Retry,
  TemplateLibrary,
  WorkspaceOverview,
  type WorkspaceData,
} from "./WorkspacePages";
import { contextRequest } from "./context-api";
import { isContextPage, useWorkspaceLocation, workspaceLink } from "./routes";
import {
  api,
  json,
  pageNames,
  preference,
  savePreference,
  useResource,
  type DraftContinuation,
  type DraftHandle,
  type Location,
  type ProjectAction,
  type ProjectRecord,
} from "./workspace";

const overview: Location = { id: "", page: "overview" };

function loadExpanded(): string[] {
  try {
    const value: unknown = JSON.parse(preference("expanded", "[]"));
    return Array.isArray(value)
      ? value.filter((id): id is string => typeof id === "string")
      : [];
  } catch {
    return [];
  }
}

type WorkspaceDialog =
  | { type: "add" | "import" }
  | { type: "context-item"; projectId: string; kind: "document" | "folder"; folder?: string }
  | {
      type: "rename" | "delete";
      projectId: string;
      kind: "document" | "folder";
      path: string;
      selected?: string;
    }
  | { type: "project"; record: ProjectRecord; action: ProjectAction };

export default function App() {
  const matchedLocation = useWorkspaceLocation();
  const location = matchedLocation ?? overview;
  const routeNavigate = useNavigate();
  const [records, setRecords] = useState<ProjectRecord[]>([]);
  const [registryLoading, setRegistryLoading] = useState(true);
  const [registryError, setRegistryError] = useState("");
  const [registryRefresh, setRegistryRefresh] = useState(0);
  const [viewRefresh, setViewRefresh] = useState(0);
  const [contextRefresh, setContextRefresh] = useState(0);
  const [lastProjectId, setLastProjectId] = useState<string>();
  const [dirty, setDirty] = useState(false);
  const [showDraftPrompt, setShowDraftPrompt] = useState(false);
  const [dialog, setDialog] = useState<WorkspaceDialog>();
  const [expanded, setExpanded] = useState(loadExpanded);
  const [dark, setDark] = useState(
    () =>
      preference(
        "theme",
        window.matchMedia("(prefers-color-scheme: dark)").matches
          ? "dark"
          : "light",
      ) === "dark",
  );
  const [sidebarOpen, setSidebarOpen] = useState(
    () => preference("sidebar", "open") !== "closed",
  );
  const draft = useRef<DraftHandle>(null);
  const pendingDraft = useRef<DraftContinuation>(null);
  const content = useRef<HTMLDivElement>(null);
  const activeWrite = useRef(Promise.resolve());
  const restoring = useResource<{ projectId?: string }>(
    api("active-project"),
    0,
  );
  const record = records.find((item) => item.id === location.id);
  const activeId = lastProjectId ?? restoring.data?.projectId ?? "";
  const projectId = record?.available ? record.id : undefined;
  const started = !registryLoading;
  const editor = isContextPage(location.page);
  const unavailable = Boolean(location.id && !record?.available);
  useBlocker({
    shouldBlockFn: ({ current, next }) => {
      if (pendingDraft.current) return true;
      if (!dirty || (
        current.pathname === next.pathname &&
        ("skill" in current.search ? current.search.skill : undefined) ===
          ("skill" in next.search ? next.search.skill : undefined) &&
        ("file" in current.search ? current.search.file : undefined) ===
          ("file" in next.search ? next.search.file : undefined)
      )) return false;

      return new Promise<boolean>((resolve) =>
        requestDraftReview({
          saved: () => resolve(false),
          cancelled: () => resolve(true),
        }),
      );
    },
    enableBeforeUnload: dirty,
  });
  const shouldLoadData =
    started &&
    !unavailable &&
    location.id &&
    (location.page === "overview" || location.page === "resolved");
  const scope = useResource<WorkspaceData>(
    shouldLoadData ? api("resolved", location.id) : undefined,
    viewRefresh,
  );


  useEffect(() => {
    const controller = new AbortController();
    contextRequest<{ projects: ProjectRecord[] }>(api("project-records"), {
      signal: controller.signal,
    })
      .then((result) => {
        if (!controller.signal.aborted) {
          setRecords(result.projects);
          setRegistryError("");
        }
      })
      .catch((e: Error) => {
        if (!controller.signal.aborted) setRegistryError(e.message);
      })
      .finally(() => {
        if (!controller.signal.aborted) setRegistryLoading(false);
      });
    return () => controller.abort();
  }, [registryRefresh]);

  useEffect(() => {
    if (!projectId) return;
    setExpanded((current) =>
      current.includes(projectId) ? current : [...current, projectId],
    );
    activeWrite.current = activeWrite.current.then(async () => {
      try {
        await contextRequest(api("active-project"), json("PUT", { projectId }));
        setLastProjectId(projectId);
      } catch (e) {
        setRegistryError(e instanceof Error ? e.message : String(e));
      }
    });
  }, [projectId]);

  useEffect(() => {
    document.documentElement.classList.toggle("dark", dark);
    document.documentElement.style.colorScheme = dark ? "dark" : "light";
    savePreference("theme", dark ? "dark" : "light");
  }, [dark]);
  useEffect(() => {
    savePreference("expanded", JSON.stringify(expanded));
  }, [expanded]);
  useEffect(() => {
    content.current?.scrollTo({ top: 0 });
  }, [location.id, location.page]);
  function guard(action: () => void) {
    if (!started || pendingDraft.current) return;
    if (dirty) requestDraftReview({ saved: action, cancelled: () => {} });
    else action();
  }
  function requestDraftReview(continuation: DraftContinuation) {
    pendingDraft.current = continuation;
    setShowDraftPrompt(true);
  }
  function finishDraftReview(saved: boolean) {
    const continuation = pendingDraft.current;
    pendingDraft.current = null;
    setShowDraftPrompt(false);
    if (saved) {
      setDirty(false);
      continuation?.saved();
    } else {
      continuation?.cancelled();
    }
  }
  function reloadRegistry() {
    setRegistryLoading(true);
    setRegistryRefresh((value) => value + 1);
  }
  function reloadView() {
    setViewRefresh((value) => value + 1);
  }
  function navigate(next: Location, replace = false) {
    void routeNavigate({ ...workspaceLink(next), replace });
  }
  function add() {
    guard(() => setDialog({ type: "add" }));
  }
  function importProject() {
    guard(() => setDialog({ type: "import" }));
  }
  function showNewProject(record: ProjectRecord, imported = false) {
    setRecords((current) => [...current, record]);
    setDialog(undefined);
    reloadView();
    navigate({ id: record.id, page: imported ? "context" : "overview" });
    toast.add({
      title: imported ? "Project imported" : "Project registered",
      type: "success",
    });
  }
  function newDocument() {
    if (location.id) newContextItem(location.id, "document");
  }
  function newContextItem(
    projectId: string,
    kind: "document" | "folder",
    folder?: string,
  ) {
    if (!started) return;
    const show = () =>
      setDialog({ type: "context-item", projectId, kind, folder });
    if (kind === "folder") show();
    else guard(show);
  }
  function action(record: ProjectRecord, action: ProjectAction) {
    guard(() => setDialog({ type: "project", record, action }));
  }
  function changeContextItem(
    projectId: string,
    type: "rename" | "delete",
    kind: "document" | "folder",
    path: string,
    selected?: string,
  ) {
    guard(() => setDialog({ type, projectId, kind, path, selected }));
  }
  function refreshProject(record: ProjectRecord) {
    guard(() => {
      reloadRegistry();
      setContextRefresh((value) => value + 1);
      if (record.id === location.id) reloadView();
      if (location.page === "overview" && !location.id) reloadView();
    });
  }
  const controls = { navigate, action, refresh: refreshProject };

  function fileView() {
    return (
      <ContextWorkspace
        key={location.id + location.page}
        location={location}
        refresh={viewRefresh}
        newDocument={newDocument}
        openEditor={() => navigate({ id: location.id, page: "context" }, true)}
        setDirty={setDirty}
        draft={draft}
      />
    );
  }

  function pageContent() {
    if (!matchedLocation)
      return (
        <EmptyPanel title="Unknown workspace URL" action={<Link to="/">Workspace Overview</Link>}>
          Choose a page from the sidebar.
        </EmptyPanel>
      );
    if (!started) return <LoadingPanel label="Loading workspace" />;
    if (location.id && !record)
      return (
        <EmptyPanel
          title="Project unavailable"
          action={
            <Button onClick={() => navigate(overview)}>
              Workspace Overview
            </Button>
          }
        >
          This project is no longer registered.
        </EmptyPanel>
      );
    if (unavailable && record)
      return (
        <ProjectOverview
          record={record}
          navigate={navigate}
          action={action}
          addDocument={newDocument}
        />
      );
    if (location.page === "overview" && !record)
      return (
        <WorkspaceOverview
          {...controls}
          records={records}
          activeId={activeId}
          refreshKey={viewRefresh}
          add={add}
        />
      );
    if (location.page === "templates")
      return <TemplateLibrary refresh={viewRefresh} />;
    if (location.page === "settings")
      return (
        <SettingsWorkspace
          key={location.id + ":" + (location.settingsTab ?? "general")}
          id={location.id}
          section={location.settingsTab ?? "general"}
          onSectionChange={(settingsTab) =>
            navigate({ id: location.id, page: "settings", settingsTab })
          }
          refresh={viewRefresh}
          theme={dark}
          setTheme={setDark}
          setDirty={setDirty}
          draftHandle={draft}
          onSaved={() => {
            reloadView();
            if (location.settingsTab === "backup")
              setRegistryRefresh((value) => value + 1);
          }}
        />
      );
    if (editor)
      return (
        <Tabs
          value={location.page}
          onValueChange={(page) => {
            if (isContextPage(page))
              navigate({ ...location, page });
          }}
        >
          <TabsList variant="line" aria-label="Context views">
            <TabsTrigger value="context">Editor</TabsTrigger>
            <TabsTrigger value="resolved">Resolved Context</TabsTrigger>
            <TabsTrigger value="enhance">Enhance Project</TabsTrigger>
          </TabsList>
          <TabsContent value="context" className="pt-2">
            {location.page === "context" && fileView()}
          </TabsContent>
          <TabsContent value="enhance" className="pt-2">
            {location.page === "enhance" && (
              <ProjectEnhancement
                key={location.id}
                projectId={location.id}
                refresh={viewRefresh}
                onSaved={reloadView}
              />
            )}
          </TabsContent>
          <TabsContent value="resolved" className="pt-2">
            {location.page === "resolved" &&
              (scope.data ? (
                <ResolvedContextView data={scope.data} />
              ) : (
                waitForScope()
              ))}
          </TabsContent>
        </Tabs>
      );
    if (record && location.page === "overview")
      return (
        <div className="flex flex-col gap-4">
          <ProjectOverview
            record={record}
            data={scope.data}
            navigate={navigate}
            action={action}
            addDocument={newDocument}
          />
          {!scope.data && waitForScope()}
        </div>
      );
    if (location.page === "skills" && record)
      return location.skill ? (
        <SkillEditor
          key={JSON.stringify([record.id, location.skill, location.file])}
          id={record.id} path={location.skill} file={location.file}
          onDirtyChange={setDirty} draftHandle={draft}
          back={() => navigate({ id: record.id, page: "skills" })}
          openFile={(file) => navigate({ id: record.id, page: "skills", skill: location.skill, file })}
          openSkill={(skill) => navigate({ id: record.id, page: "skills", skill })}
        />
      ) : (
        <ProjectSkills key={record.id} id={record.id} open={(skill) => navigate({ id: record.id, page: "skills", skill })} />
      );
    if (location.page === "skills")
      return location.skill ? (
        <SkillEditor
          key={JSON.stringify([location.skill, location.file, location.preview])}
          managed id="" path={location.skill} file={location.file} initialPreview={location.preview}
          onDirtyChange={setDirty} draftHandle={draft}
          back={() => navigate({ id: "", page: "skills" })}
          openFile={(file) => navigate({ id: "", page: "skills", skill: location.skill, file })}
          openSkill={(skill) => navigate({ id: "", page: "skills", skill })}
        />
      ) : (
        <SkillsLibrary
          projectId={activeId}
          refresh={viewRefresh}
          scrollRef={content}
          refreshed={reloadView}
          openProject={(id, skill) => navigate({ id, page: "skills", skill })}
          open={(skill, preview) => navigate({ id: "", page: "skills", skill, preview })}
        />
      );
    return null;
  }

  function waitForScope(error = scope.error) {
    return error ? (
      <div className="flex flex-col items-start gap-3">
        <InlineError>{error}</InlineError>
        <Retry action={reloadView} />
      </div>
    ) : (
      <LoadingPanel label="Loading project data" />
    );
  }

  const label =
    !matchedLocation
      ? "Page not found"
      : !location.id && location.page === "skills"
        ? "Skills Library"
        : pageNames[location.page];
  const title = record && location.page === "overview" ? record.name : label;
  const description =
    matchedLocation && location.page === "overview"
      ? record
        ? "Manage context, profiles, and exports for this project."
        : "Manage local projects, context documents, and skills."
      : location.page === "skills" && location.id && !location.skill
      ? "Manage reusable capabilities across your AI agents."
      : location.page === "context"
        ? "Edit instructions owned by this project."
        : location.page === "resolved"
          ? "Inspect the generated context and trace which sources contributed."
          : undefined;

  function projectChanged(updated?: ProjectRecord) {
    if (!dialog || dialog.type !== "project") return;
    const { record, action } = dialog;
    setRecords((current) =>
      updated
        ? current.map((item) => (item.id === record.id ? updated : item))
        : current.filter((item) => item.id !== record.id),
    );
    if (!updated) {
      setExpanded((current) => current.filter((id) => id !== record.id));
      if (activeId === record.id) setLastProjectId("");
      if (location.id === record.id) navigate(overview, true);
    }
    setDialog(undefined);
    reloadView();
    toast.add({
      title:
        action === "rename"
          ? "Project renamed"
          : action === "relocate"
            ? "Project relocated"
            : "Project unregistered",
      type: "success",
    });
  }

  return (
    <Toaster>
      <SidebarProvider
        className="h-svh min-h-0 overflow-hidden"
        open={sidebarOpen}
        onOpenChange={(open) => {
          setSidebarOpen(open);
          savePreference("sidebar", open ? "open" : "closed");
        }}
        style={
          {
            "--sidebar-width": "16rem",
            "--sidebar-width-icon": "3.5rem",
          } as React.CSSProperties
        }
      >
        <WorkspaceNav
          {...controls}
          location={location}
          records={records}
          loading={registryLoading}
          error={registryError}
          expanded={expanded}
          toggle={(id) =>
            setExpanded((current) =>
              current.includes(id)
                ? current.filter((item) => item !== id)
                : [...current, id],
            )
          }
          add={add}
          importProject={importProject}
          reload={reloadRegistry}
          contextRefresh={contextRefresh}
          newContextItem={newContextItem}
          changeContextItem={changeContextItem}
        />
        <SidebarInset className="min-w-0 overflow-hidden">
          <header className="flex h-13 shrink-0 items-center justify-between gap-3 px-3 sm:px-5">
            <div className="flex min-w-0 items-center gap-2">
              <SidebarTrigger aria-label="Toggle workspace sidebar" />
              <Breadcrumb className="min-w-0">
                <BreadcrumbList className="flex-nowrap text-xs">
                  <BreadcrumbItem>
                    <Link
                      to="/"
                      className={buttonVariants({ variant: "ghost", size: "xs" })}
                    >
                      Workspace
                    </Link>
                  </BreadcrumbItem>
                  <BreadcrumbSeparator />
                  {record && (
                    <>
                      <BreadcrumbItem className="hidden min-w-0 sm:inline-flex">
                        <Link
                          {...workspaceLink({ id: record.id, page: "overview" })}
                          className={buttonVariants({ variant: "ghost", size: "xs", className: "max-w-48" })}
                        >
                          <span className="truncate">{record.name}</span>
                        </Link>
                      </BreadcrumbItem>
                      <BreadcrumbSeparator className="hidden sm:block" />
                    </>
                  )}
                  <BreadcrumbItem className="min-w-0">
                    <BreadcrumbPage className="truncate">
                      {label}
                    </BreadcrumbPage>
                  </BreadcrumbItem>
                </BreadcrumbList>
              </Breadcrumb>
            </div>
            <div className="flex shrink-0 items-center gap-1">
            <DashboardSignOut />
            <Button
              size="icon-sm"
              variant="ghost"
              aria-label={dark ? "Use light theme" : "Use dark theme"}
              onClick={() => setDark(!dark)}
            >
              {dark ? <Sun /> : <Moon />}
            </Button>
            </div>
          </header>
          <div
            ref={content}
            data-slot="workspace-content"
            className="min-h-0 flex-1 overflow-auto"
          >
            <div className="mx-auto flex w-full max-w-[90rem] flex-col gap-5 px-4 py-5 sm:px-7 lg:px-9 lg:py-7">
              {registryError && <InlineError>{registryError}</InlineError>}
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <h1 className="break-words text-2xl font-semibold tracking-tight sm:text-[1.8rem]">
                    {title}
                  </h1>
                  {description && (
                    <p className="mt-1 text-sm text-muted-foreground">
                      {description}
                    </p>
                  )}
                </div>
                {matchedLocation && location.page === "overview" && !location.id && (
                  <Button disabled={!started} onClick={add}>
                    <Plus data-icon="inline-start" />
                    Add Project
                  </Button>
                )}
              </div>
              {pageContent()}
            </div>
          </div>
        </SidebarInset>
        {dialog?.type === "add" && (
          <AddProjectDialog
            close={() => setDialog(undefined)}
            added={showNewProject}
          />
        )}
        {dialog?.type === "import" && (
          <ImportProjectDialog
            close={() => setDialog(undefined)}
            imported={(record) => showNewProject(record, true)}
          />
        )}
        {dialog?.type === "project" && (
          <ProjectActionDialog
            record={dialog.record}
            action={dialog.action}
            close={() => setDialog(undefined)}
            done={projectChanged}
          />
        )}
        {dialog?.type === "rename" && (
          <ContextItemNameDialog
            projectId={dialog.projectId}
            kind={dialog.kind}
            path={dialog.path}
            close={() => setDialog(undefined)}
            saved={(path) => {
              const file = location.file ?? dialog.selected;
              if (
                location.id === dialog.projectId &&
                file &&
                (file === dialog.path || file.startsWith(dialog.path + "/"))
              ) {
                navigate(
                  { ...location, file: path + file.slice(dialog.path.length) },
                  true,
                );
              }
              setDialog(undefined);
              setContextRefresh((value) => value + 1);
              if (location.id === dialog.projectId) reloadView();
              toast.add({
                title:
                  dialog.kind === "folder"
                    ? "Context folder renamed"
                    : "Context document renamed",
                type: "success",
              });
            }}
          />
        )}
        {dialog?.type === "delete" && (
          <DeleteContextItemDialog
            projectId={dialog.projectId}
            kind={dialog.kind}
            path={dialog.path}
            close={() => setDialog(undefined)}
            deleted={(trashPath) => {
              setDialog(undefined);
              setContextRefresh((value) => value + 1);
              if (location.id === dialog.projectId && location.file &&
                  (location.file === dialog.path ||
                    (dialog.kind === "folder" && location.file.startsWith(dialog.path + "/")))) {
                navigate({ ...location, file: undefined }, true);
              }
              reloadView();
              toast.add({
                title: dialog.kind === "folder" ? "Context folder moved to Trash" : "Context document moved to Trash",
                description: ".contextant/" + trashPath,
                type: "success",
              });
            }}
          />
        )}
        {dialog?.type === "context-item" && (
          <ContextItemNameDialog
            projectId={dialog.projectId}
            kind={dialog.kind}
            folder={dialog.folder}
            close={() => setDialog(undefined)}
            saved={(path) => {
              setDialog(undefined);
              setContextRefresh((value) => value + 1);
              if (dialog.kind === "document") {
                reloadView();
                navigate({ id: dialog.projectId, page: "context", file: path });
              }
              toast.add({ title: dialog.kind === "folder" ? "Folder created" : "Document created", type: "success" });
            }}
          />
        )}
        <AlertDialog
          open={showDraftPrompt}
          onOpenChange={(open) => {
            if (!open) finishDraftReview(false);
          }}
        >
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Unsaved Changes</AlertDialogTitle>
              <AlertDialogDescription>
                Save or discard your changes before leaving this view.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <Button
                variant="outline"
                onClick={() => finishDraftReview(false)}
              >
                Cancel
              </Button>
              <Button
                variant="destructive"
                onClick={() => {
                  draft.current?.discard();
                  finishDraftReview(true);
                }}
              >
                Discard
              </Button>
              <Button
                onClick={() => {
                  if (!draft.current) {
                    finishDraftReview(false);
                    return;
                  }
                  setShowDraftPrompt(false);
                  draft.current.review({
                    saved: () => finishDraftReview(true),
                    cancelled: () => finishDraftReview(false),
                  });
                }}
              >
                Save
              </Button>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </SidebarProvider>
    </Toaster>
  );
}

function SkillsLibrary({
  refreshed,
  ...props
}: React.ComponentProps<typeof MySkills> & { refreshed: () => void }) {
  const [tab, setTab] = useState("mine");
  const [visitedDiscover, setVisitedDiscover] = useState(false);
  return (
    <Tabs value={tab} onValueChange={(value) => {
      if (value === "discover") setVisitedDiscover(true);
      setTab(value);
    }} className="gap-5">
      <TabsList variant="line" aria-label="Skills Library">
        <TabsTrigger value="mine">My Skills</TabsTrigger>
        <TabsTrigger value="sources">Agent Sources</TabsTrigger>
        <TabsTrigger value="discover">Discover</TabsTrigger>
      </TabsList>
      <TabsContent value="mine">
        <MySkills {...props} />
      </TabsContent>
      <TabsContent value="sources">
        <AgentSources
          key={props.projectId}
          projectId={props.projectId}
          scrollRef={props.scrollRef}
          refreshed={refreshed}
          view={(name) => {
            if (name) props.open(name, true);
            else setTab("mine");
          }}
        />
      </TabsContent>
      <TabsContent value="discover" keepMounted>
        {visitedDiscover && <Discover active={tab === "discover"} refreshed={refreshed}
          view={(name) => props.open(name, true)} />}
      </TabsContent>
    </Tabs>
  );
}
