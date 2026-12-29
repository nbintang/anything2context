import type { ComponentProps } from "react";
import { useState } from "react";
import { Link } from "@tanstack/react-router";
import {
  BookOpen,
  Boxes,
  ChevronRight,
  Upload,
  FileText,
  Folder,
  FolderOpen,
  LayoutDashboard,
  Plus,
  Settings2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
} from "@/components/ui/dropdown-menu";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupAction,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuAction,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarRail,
  SidebarTrigger,
  useSidebar,
} from "@/components/ui/sidebar";
import { cn } from "@/lib/utils";
import { ContextFiles } from "@/components/app-sidebar";
import { toast } from "@/components/ui/toast";
import { ResourceMenu } from "@/ResourceMenu";
import { copyResourcePath } from "@/resource-actions";
import { isContextPage, workspaceLink } from "@/routes";
import type { ContextFilesData, Location, Page, ProjectAction, ProjectRecord } from "@/workspace";

const general = [
  ["overview", "Overview", LayoutDashboard],
  ["skills", "Skills Library", Boxes],
  ["templates", "Templates & Blocks", BookOpen],
] as const;
const projectPages = [
  ["skills", "Skills", Boxes],
  ["settings", "Settings", Settings2],
] as const;

export interface ProjectControls {
  navigate: (location: Location) => void;
  action: (record: ProjectRecord, action: ProjectAction) => void;
}

export function ProjectMenu({
  record,
  navigate,
  action,
  sidebar,
  children,
}: ProjectControls & {
  record: ProjectRecord;
  sidebar?: boolean;
  children?: ComponentProps<typeof ResourceMenu>["children"];
}) {
  return (
    <ResourceMenu
      kind="project"
      name={record.name}
      align={sidebar ? "start" : undefined}
      trigger={sidebar ? <SidebarMenuAction className="opacity-0 group-hover/resource:opacity-100 group-focus-within/resource:opacity-100 group-data-selected/resource:opacity-100 aria-expanded:opacity-100 pointer-coarse:opacity-100" /> : undefined}
      handlers={{
        overview: sidebar
          ? { run: () => navigate({ id: record.id, page: "overview" }) }
          : undefined,
        settings: {
          run: () => navigate({ id: record.id, page: "settings" }),
          disabled: !record.available,
        },
        rename: { run: () => action(record, "rename") },
        copyPath: { run: copyResourcePath(record.path, (title, error) => toast.add({ title, type: error ? "error" : "success" })) },
        exportProject: { run: () => navigate({ id: record.id, page: "settings", settingsTab: "backup" }), disabled: !record.available },
        unregister: { run: () => action(record, "remove") },
      }}
    >
      {children}
    </ResourceMenu>
  );
}

export function WorkspaceNav(
  props: ProjectControls & {
    location: Location;
    records: ProjectRecord[];
    loading: boolean;
    error?: string;
    expanded: string[];
    toggle: (id: string) => void;
    add: () => void;
    importProject: () => void;
    reload: () => void;
    contextRefresh: number;
    duplicateContext: (projectId: string, path: string) => void;
    newContextItem: (projectId: string, kind: "document" | "folder", folder?: string) => void;
    changeContextItem: (
      projectId: string,
      action: "rename" | "delete" | "move",
      kind: "document" | "folder",
      path: string,
      inventory: ContextFilesData,
      selected?: string,
    ) => void;
  },
) {
  const [search, setSearch] = useState("");
  const { state, isMobile, setOpenMobile } = useSidebar();
  const collapsed = !isMobile && state === "collapsed";
  const { location, records } = props;
  const globalOverview = !location.id && location.page === "overview";
  function open(next: Location) {
    setOpenMobile(false);
    props.navigate(next);
  }
  function add() {
    setOpenMobile(false);
    props.add();
  }
  function importProject() {
    setOpenMobile(false);
    props.importProject();
  }
  function projectOptions(compact: boolean) {
    return (
      <DropdownMenu>
        <DropdownMenuTrigger
          aria-label={compact ? "Add a project" : "Add Project"}
          render={
            compact ? (
              <SidebarGroupAction />
            ) : (
              <SidebarMenuButton tooltip="Add Project" />
            )
          }
        >
          <Plus aria-hidden="true" />
          {!compact && <span>Add Project</span>}
        </DropdownMenuTrigger>
        <DropdownMenuContent className="min-w-48">
          <DropdownMenuGroup>
            <DropdownMenuItem onClick={add}>
              <FolderOpen /> Add local project
            </DropdownMenuItem>
            <DropdownMenuItem onClick={importProject}>
              <Upload aria-hidden="true" /> Import ZIP
            </DropdownMenuItem>
          </DropdownMenuGroup>
        </DropdownMenuContent>
      </DropdownMenu>
    );
  }
  function link(
    id: string,
    page: Page,
    label: string,
    Icon: typeof Folder,
    child = false,
  ) {
    const active =
      id === location.id &&
      (location.page === page || (page === "context" && isContextPage(location.page)));
    return (
      <SidebarMenuItem key={page}>
        <SidebarMenuButton
          size="sm"
          isActive={active}
          tooltip={label}
          aria-label={label}
          aria-current={active ? "page" : undefined}
          className={cn(child && "pl-9")}
          render={<Link {...workspaceLink({ id, page })} />}
          onClick={() => setOpenMobile(false)}
        >
          <Icon aria-hidden="true" />
          <span>{label}</span>
        </SidebarMenuButton>
      </SidebarMenuItem>
    );
  }
  const visible = records.filter((record) =>
    (record.name + " " + record.path)
      .toLowerCase()
      .includes(search.toLowerCase()),
  );
  return (
    <Sidebar variant="floating" collapsible="icon" aria-label="Workspace sidebar">
      <SidebarHeader className="h-13 justify-center border-b border-sidebar-border px-3 group-data-[collapsible=icon]:px-0">
        <SidebarMenu>
          <SidebarMenuItem className="group-data-[collapsible=icon]:flex group-data-[collapsible=icon]:justify-center">
            <SidebarMenuButton
              tooltip="Anything2Context Overview"
              aria-label="Anything2Context Overview"
              className="group-data-[collapsible=icon]:justify-center"
              render={<Link to="/" />}
              onClick={() => setOpenMobile(false)}
            >
              <span className="workspace-mark">
                <span aria-hidden="true" className="text-xs font-bold">a2c</span>
              </span>
              <span className="font-semibold tracking-tight group-data-[collapsible=icon]:hidden">
                Anything2Context
              </span>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
        {isMobile && (
          <SidebarTrigger
            className="absolute top-3 right-3"
            aria-label="Close navigation"
          />
        )}
      </SidebarHeader>
      <SidebarContent className="gap-2 py-2">
        <nav aria-label="Workspace navigation">
          <SidebarGroup>
            <SidebarGroupLabel>General</SidebarGroupLabel>
            <SidebarGroupContent>
              <SidebarMenu>
                {general.map(([page, label, icon]) =>
                  link("", page, label, icon),
                )}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
          <SidebarGroup>
            <SidebarGroupLabel>Projects</SidebarGroupLabel>
            {!globalOverview && projectOptions(true)}
            <SidebarGroupContent>
              {!collapsed && records.length >= 6 && (
                <Input
                  aria-label="Search projects"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search projects"
                  className="mb-2"
                />
              )}
              {!collapsed && props.loading && (
                <p
                  role="status"
                  className="px-2 py-1 text-xs text-muted-foreground"
                >
                  Loading projects…
                </p>
              )}
              {!collapsed && props.error && (
                <div className="px-2 text-xs" role="alert">
                  {props.error}{" "}
                  <Button size="xs" variant="outline" onClick={props.reload}>
                    Retry
                  </Button>
                </div>
              )}
              {!collapsed &&
                !props.loading &&
                !props.error &&
                !visible.length && (
                  <p className="px-2 py-1 text-xs text-muted-foreground">
                    {records.length
                      ? "No matching projects"
                      : "No projects registered"}
                  </p>
                )}
              <SidebarMenu>
                {visible.map((record) => {
                  const expanded =
                    !collapsed && props.expanded.includes(record.id);
                  return (
                    <SidebarMenuItem key={record.id}>
                      <ProjectMenu {...props} navigate={open} record={record} sidebar>
                        {(row, trigger) => (
                          <div {...row} className="group/resource relative" data-selected={record.id === location.id || undefined}>
                        <SidebarMenuButton
                          isActive={record.id === location.id}
                          tooltip={record.name}
                          aria-label={record.name}
                          aria-expanded={collapsed ? undefined : expanded}
                          className="group-data-[collapsible=icon]:pr-2 pr-8"
                          onClick={() =>
                            collapsed
                              ? open({ id: record.id, page: "overview" })
                              : props.toggle(record.id)
                          }
                        >
                          {!collapsed && (
                            <ChevronRight
                              aria-hidden="true"
                              className={cn(
                                "transition-transform",
                                expanded && "rotate-90",
                              )}
                            />
                          )}
                          {expanded ? <FolderOpen /> : <Folder />}
                          <span>{record.name}</span>
                        </SidebarMenuButton>
                            {trigger}
                          </div>
                        )}
                      </ProjectMenu>
                      {expanded && (
                        <SidebarMenu
                          aria-label={record.name + " pages"}
                          className="my-1 ml-3 w-auto border-l border-sidebar-border pl-1"
                        >
                          {link(record.id, "overview", "Overview", LayoutDashboard, true)}
                          {record.available && <>
                            {link(record.id, "instructions", "Instructions", FileText, true)}
                            <ContextFiles projectId={record.id} refresh={props.contextRefresh}
                              active={location.id === record.id && location.page === "context"}
                              file={location.file}
                              editorOpen={location.id === record.id && location.page === "context"}
                              onNavigate={() => setOpenMobile(false)}
                              onDuplicate={(path) => { setOpenMobile(false); props.duplicateContext(record.id, path); }}
                              onOpen={(file) => open({ id: record.id, page: "context", file })}
                              onCreate={(kind, folder) => { setOpenMobile(false); props.newContextItem(record.id, kind, folder); }}
                              onChangeItem={(action, kind, path, inventory, selected) => {
                                setOpenMobile(false);
                                props.changeContextItem(record.id, action, kind, path, inventory, selected);
                              }}
                            />
                            {projectPages.map(([page, label, icon]) => link(record.id, page, label, icon, true))}
                          </>}
                        </SidebarMenu>
                      )}
                    </SidebarMenuItem>
                  );
                })}
                <SidebarMenuItem>
                  {globalOverview ? (
                    <SidebarMenuButton
                      tooltip="Import ZIP"
                      onClick={importProject}
                    >
                      <Upload aria-hidden="true" />
                      <span>Import ZIP</span>
                    </SidebarMenuButton>
                  ) : (
                    projectOptions(false)
                  )}
                </SidebarMenuItem>
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        </nav>
      </SidebarContent>
      <SidebarFooter className="gap-2 border-t border-sidebar-border pt-2">
        <SidebarMenu>{link("", "settings", "Settings", Settings2)}</SidebarMenu>
        {!collapsed && (
          <div className="px-2 pb-1">
            <Badge variant="outline">
              <span className="size-1.5 rounded-full bg-primary" /> Local
              Workspace
            </Badge>
          </div>
        )}
      </SidebarFooter>
      <SidebarRail aria-label="Toggle workspace navigation" />
    </Sidebar>
  );
}
