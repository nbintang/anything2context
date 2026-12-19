import { useEffect, useRef, useState } from "react";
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
import { Button } from "@/components/ui/button";
import {
  SidebarInset,
  SidebarProvider,
  SidebarTrigger,
} from "@/components/ui/sidebar";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Toaster, toast } from "@/components/ui/toast";
import { ContextWorkspace } from "./ContextWorkspace";
import { ExportWorkspace, SettingsWorkspace } from "./Management";
import {
  AddProjectDialog,
  InlineError,
  NewDocumentDialog,
  ProjectActionDialog,
} from "./WorkspaceDialogs";
import { WorkspaceNav } from "./WorkspaceNav";
import {
  EmptyPanel,
  LoadingPanel,
  ProfilesPage,
  ProjectOverview,
  ResolvedContextView,
  Retry,
  SkillsPage,
  Targets,
  TemplateLibrary,
  WorkspaceOverview,
  type WorkspaceData,
} from "./WorkspacePages";
import { contextRequest } from "./context-api";
import {
  api,
  json,
  pageNames,
  preference,
  savePreference,
  useResource,
  type DraftHandle,
  type Location,
  type ProjectAction,
  type ProjectRecord,
} from "./workspace";

const overview: Location = { id: "", page: "overview" };
const editorPages = new Set(["context", "resolved", "export", "rules"]);
const dataPages = new Set([
  "context",
  "resolved",
  "export",
  "skills",
  "rules",
  "integrations",
  "overview",
]);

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
  | { type: "add" | "document" }
  | { type: "project"; record: ProjectRecord; action: ProjectAction };

export default function App() {
  const [location, setLocation] = useState(overview);
  const [records, setRecords] = useState<ProjectRecord[]>([]);
  const [registryLoading, setRegistryLoading] = useState(true);
  const [registryError, setRegistryError] = useState("");
  const [registryRefresh, setRegistryRefresh] = useState(0);
  const [viewRefresh, setViewRefresh] = useState(0);
  const [started, setStarted] = useState(false);
  const [switching, setSwitching] = useState(false);
  const [activeId, setActiveId] = useState("");
  const [dirty, setDirty] = useState(false);
  const [afterReview, setAfterReview] = useState<() => void>();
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
  const content = useRef<HTMLDivElement>(null);
  const restored = useRef(false);
  const restoring = useResource<{ projectId?: string }>(
    api("active-project"),
    0,
  );
  const record = records.find((item) => item.id === location.id);
  const editor = editorPages.has(location.page);
  const unavailable = Boolean(location.id && !record?.available);
  const shouldLoadData =
    started &&
    !unavailable &&
    dataPages.has(location.page) &&
    (location.id || location.page !== "overview");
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
    if (
      registryLoading ||
      (!restoring.data && !restoring.error) ||
      restored.current
    )
      return;
    restored.current = true;
    const match = records.find(
      (item) => item.id === restoring.data?.projectId && item.available,
    );
    if (match) {
      setLocation({ id: match.id, page: "overview" });
      setActiveId(match.id);
      setExpanded((current) =>
        current.includes(match.id) ? current : [...current, match.id],
      );
    }
    setStarted(true);
  }, [registryLoading, restoring.data, restoring.error, records]);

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
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  function guard(action: () => void) {
    if (switching || !started) return;
    if (dirty) setAfterReview(() => action);
    else action();
  }
  function reloadRegistry() {
    setRegistryLoading(true);
    setRegistryRefresh((value) => value + 1);
  }
  function reloadView() {
    setViewRefresh((value) => value + 1);
  }
  async function open(
    next: Location,
    selectedRecord = records.find((item) => item.id === next.id),
  ) {
    if (
      next.id &&
      selectedRecord?.available &&
      (activeId !== next.id || location.id !== next.id)
    ) {
      setSwitching(true);
      try {
        await contextRequest(
          api("active-project"),
          json("PUT", { projectId: next.id }),
        );
        setActiveId(next.id);
      } catch (e) {
        setRegistryError(e instanceof Error ? e.message : String(e));
        return;
      } finally {
        setSwitching(false);
      }
    }
    if (next.id)
      setExpanded((current) =>
        current.includes(next.id) ? current : [...current, next.id],
      );
    setDirty(false);
    if (location.id !== next.id) reloadView();
    setLocation(next);
  }
  function navigate(next: Location) {
    if (
      next.id === location.id &&
      next.page === location.page &&
      (next.file === location.file || next.file === undefined)
    )
      return;
    guard(() => {
      void open(next);
    });
  }
  function add() {
    guard(() => setDialog({ type: "add" }));
  }
  function newDocument() {
    guard(() => setDialog({ type: "document" }));
  }
  function action(record: ProjectRecord, action: ProjectAction) {
    guard(() => setDialog({ type: "project", record, action }));
  }
  function refreshProject(record: ProjectRecord) {
    guard(() => {
      reloadRegistry();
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
        data={scope.data}
        refresh={viewRefresh}
        reload={reloadView}
        select={(file) => setLocation({ ...location, file })}
        guard={guard}
        newDocument={newDocument}
        setDirty={setDirty}
        draft={draft}
      />
    );
  }

  function pageContent() {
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
          newDocument={newDocument}
        />
      );
    if (location.page === "templates")
      return <TemplateLibrary refresh={viewRefresh} />;
    if (location.page === "settings")
      return (
        <SettingsWorkspace
          key={location.id}
          id={location.id}
          refresh={viewRefresh}
          theme={dark}
          setTheme={setDark}
          setDirty={setDirty}
          draftHandle={draft}
          onSaved={reloadView}
        />
      );
    if (location.page === "profiles")
      return (
        <ProfilesPage
          id={location.id}
          refresh={viewRefresh}
          reload={reloadView}
        />
      );
    if (editor)
      return location.page === "rules" ? (
        fileView()
      ) : (
        <Tabs
          value={location.page}
          onValueChange={(page) => {
            if (page === "context" || page === "resolved" || page === "export")
              navigate({ ...location, page });
          }}
        >
          <TabsList variant="line" aria-label="Context views">
            <TabsTrigger value="context">Editor</TabsTrigger>
            <TabsTrigger value="resolved">Resolved Context</TabsTrigger>
            {location.id && <TabsTrigger value="export">Export</TabsTrigger>}
          </TabsList>
          <TabsContent value="context" className="pt-2">
            {location.page === "context" && fileView()}
          </TabsContent>
          <TabsContent value="resolved" className="pt-2">
            {location.page === "resolved" &&
              (scope.data ? (
                <ResolvedContextView data={scope.data} />
              ) : (
                waitForScope()
              ))}
          </TabsContent>
          {location.id && (
            <TabsContent value="export" className="pt-2">
              {location.page === "export" && (
                <ExportWorkspace
                  key={location.id + ":" + viewRefresh}
                  id={location.id}
                  targets={scope.data?.targets ?? []}
                />
              )}
            </TabsContent>
          )}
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
    if (!scope.data) return waitForScope();
    if (location.page === "skills")
      return (
        <SkillsPage
          data={scope.data}
          goSettings={() => navigate({ ...location, page: "settings" })}
        />
      );
    return (
      <section className="flex flex-col gap-4">
        <Targets targets={scope.data.targets} fallback={Boolean(location.id)} />
        <div className="flex flex-wrap gap-2">
          <Button
            variant="outline"
            onClick={() => navigate({ ...location, page: "settings" })}
          >
            Edit Agent Targets
          </Button>
          {location.id && (
            <Button onClick={() => navigate({ ...location, page: "export" })}>
              Export Context
            </Button>
          )}
        </div>
      </section>
    );
  }

  function waitForScope() {
    return scope.error ? (
      <div className="flex flex-col items-start gap-3">
        <InlineError>{scope.error}</InlineError>
        <Retry action={reloadView} />
      </div>
    ) : (
      <LoadingPanel label="Loading project data" />
    );
  }

  const label =
    !location.id && location.page === "context"
      ? "Global Context"
      : !location.id && location.page === "skills"
        ? "Skills Library"
        : pageNames[location.page];
  const title = record && location.page === "overview" ? record.name : label;
  const description =
    location.page === "overview"
      ? record
        ? "Manage context, profiles, and exports for this project."
        : "Manage local projects, context documents, and agent integrations."
      : location.page === "context"
        ? location.id
          ? "Edit instructions owned by this project."
          : "Edit instructions shared across projects that inherit global context."
        : location.page === "resolved"
          ? "Inspect the generated context and trace which sources contributed."
          : location.page === "export"
            ? "Review generated agent files before writing to disk."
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
      if (activeId === record.id) setActiveId("");
      if (location.id === record.id) setLocation(overview);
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
          reload={reloadRegistry}
        />
        <SidebarInset className="min-w-0 overflow-hidden">
          <header className="flex h-13 shrink-0 items-center justify-between gap-3 border-b bg-card px-3 sm:px-5">
            <div className="flex min-w-0 items-center gap-2">
              <SidebarTrigger aria-label="Toggle workspace sidebar" />
              <Breadcrumb className="min-w-0">
                <BreadcrumbList className="flex-nowrap text-xs">
                  <BreadcrumbItem>
                    <Button
                      variant="ghost"
                      size="xs"
                      onClick={() => navigate(overview)}
                    >
                      Workspace
                    </Button>
                  </BreadcrumbItem>
                  <BreadcrumbSeparator />
                  {record && (
                    <>
                      <BreadcrumbItem className="hidden min-w-0 sm:inline-flex">
                        <Button
                          size="xs"
                          variant="ghost"
                          className="max-w-48"
                          onClick={() =>
                            navigate({ id: record.id, page: "overview" })
                          }
                        >
                          <span className="truncate">{record.name}</span>
                        </Button>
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
            <Button
              size="icon-sm"
              variant="ghost"
              aria-label={dark ? "Use light theme" : "Use dark theme"}
              onClick={() => setDark(!dark)}
            >
              {dark ? <Sun /> : <Moon />}
            </Button>
          </header>
          <div
            ref={content}
            className="min-h-0 flex-1 overflow-auto"
            inert={switching}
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
                {location.page === "overview" && !record && (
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
            added={(created) => {
              setRecords((current) => [...current, created]);
              setDialog(undefined);
              reloadView();
              void open({ id: created.id, page: "overview" }, created);
              toast.add({ title: "Project registered", type: "success" });
            }}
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
        {dialog?.type === "document" && (
          <NewDocumentDialog
            projectId={location.id}
            close={() => setDialog(undefined)}
            created={(path) => {
              setDialog(undefined);
              reloadView();
              void open({ id: location.id, page: "context", file: path });
              toast.add({ title: "Document created", type: "success" });
            }}
          />
        )}
        <AlertDialog
          open={Boolean(afterReview)}
          onOpenChange={(open) => {
            if (!open) setAfterReview(undefined);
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
                onClick={() => setAfterReview(undefined)}
              >
                Cancel
              </Button>
              <Button
                variant="destructive"
                onClick={() => {
                  const next = afterReview;
                  setAfterReview(undefined);
                  draft.current?.discard();
                  setDirty(false);
                  next?.();
                }}
              >
                Discard
              </Button>
              <Button
                onClick={() => {
                  const next = afterReview;
                  setAfterReview(undefined);
                  if (next) draft.current?.review(next);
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
