import { useState } from "react";
import {
  Archive,
  BookOpen,
  Boxes,
  ChevronRight,
  Ellipsis,
  FileText,
  FileArchive,
  Folder,
  FolderOpen,
  Globe2,
  Layers3,
  LayoutDashboard,
  ListChecks,
  Pencil,
  Plus,
  RefreshCw,
  Settings2,
  Trash2,
  Download,
  SlidersHorizontal,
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
  DropdownMenuSeparator,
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
import type { Location, Page, ProjectAction, ProjectRecord } from "./workspace";

const general = [
  ["overview", "Overview", LayoutDashboard],
  ["context", "Global Context", Globe2],
  ["skills", "Skills Library", Boxes],
  ["templates", "Templates & Blocks", BookOpen],
] as const;
const projectPages = [
  ["overview", "Overview", LayoutDashboard],
  ["context", "Context Editor", FileText],
  ["profiles", "Profiles", SlidersHorizontal],
  ["skills", "Skills", Boxes],
  ["rules", "Rules", ListChecks],
  ["settings", "Settings", Settings2],
] as const;

export interface ProjectControls {
  navigate: (location: Location) => void;
  action: (record: ProjectRecord, action: ProjectAction) => void;
  refresh: (record: ProjectRecord) => void;
}

export function ProjectMenu({
  record,
  navigate,
  action,
  refresh,
  sidebar,
}: ProjectControls & { record: ProjectRecord; sidebar?: boolean }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label={"Actions for " + record.name}
        render={
          sidebar ? (
            <SidebarMenuAction />
          ) : (
            <Button variant="ghost" size="icon-sm" />
          )
        }
      >
        <Ellipsis aria-hidden="true" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-48">
        <DropdownMenuGroup>
          <DropdownMenuItem
            onClick={() => navigate({ id: record.id, page: "overview" })}
          >
            <FolderOpen /> Open Project
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => action(record, "rename")}>
            <Pencil /> Rename Project
          </DropdownMenuItem>
          <DropdownMenuItem
            disabled={!record.available}
            onClick={() => navigate({ id: record.id, page: "settings" })}
          >
            <Settings2 /> Project Settings
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => action(record, "relocate")}>
            <Archive /> Relocate Project
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => refresh(record)}>
            <RefreshCw /> Refresh Project
          </DropdownMenuItem>
          <DropdownMenuItem
            disabled={!record.available}
            onClick={() =>
              navigate({
                id: record.id,
                page: "settings",
                settingsTab: "export",
              })
            }
          >
            <Download /> Export Markdown
          </DropdownMenuItem>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuGroup>
          <DropdownMenuItem
            variant="destructive"
            onClick={() => action(record, "remove")}
          >
            <Trash2 /> Remove from Contextant
          </DropdownMenuItem>
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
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
  },
) {
  const [search, setSearch] = useState("");
  const { state, isMobile, setOpenMobile } = useSidebar();
  const collapsed = !isMobile && state === "collapsed";
  const { location, records } = props;
  function open(next: Location) {
    setOpenMobile(false);
    props.navigate(next);
  }
  function add() {
    setOpenMobile(false);
    props.add();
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
        <DropdownMenuContent
          align={compact ? "end" : "start"}
          className="min-w-48"
        >
          <DropdownMenuGroup>
            <DropdownMenuItem onClick={add}>
              <FolderOpen /> Add local project
            </DropdownMenuItem>
            <DropdownMenuItem
              onClick={() => {
                setOpenMobile(false);
                props.importProject();
              }}
            >
              <FileArchive /> Import ZIP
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
      (location.page === page ||
        (page === "context" && location.page === "resolved"));
    return (
      <SidebarMenuItem key={page}>
        <SidebarMenuButton
          size="sm"
          isActive={active}
          tooltip={label}
          aria-label={label}
          aria-current={active ? "page" : undefined}
          className={cn(child && "pl-3")}
          onClick={() => open({ id, page })}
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
    <Sidebar collapsible="icon" aria-label="Workspace sidebar">
      <SidebarHeader className="h-13 justify-center border-b border-sidebar-border px-3">
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton
              tooltip="Contextant Overview"
              aria-label="Contextant Overview"
              onClick={() => open({ id: "", page: "overview" })}
            >
              <span className="workspace-mark">
                <Layers3 aria-hidden="true" />
              </span>
              <span className="font-semibold tracking-tight">Contextant</span>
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
            {projectOptions(true)}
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
                      <div className="relative">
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
                          {expanded ? <FolderOpen /> : <Folder />}
                          <span>{record.name}</span>
                          {!collapsed && (
                            <ChevronRight
                              className={cn("ml-auto", expanded && "rotate-90")}
                            />
                          )}
                        </SidebarMenuButton>
                        <ProjectMenu
                          {...props}
                          navigate={open}
                          record={record}
                          sidebar
                        />
                      </div>
                      {expanded && (
                        <SidebarMenu
                          aria-label={record.name + " pages"}
                          className="my-1 ml-3 w-auto border-l border-sidebar-border pl-1"
                        >
                          {projectPages
                            .filter(
                              ([page]) =>
                                record.available || page === "overview",
                            )
                            .map(([page, label, icon]) =>
                              link(record.id, page, label, icon, true),
                            )}
                        </SidebarMenu>
                      )}
                    </SidebarMenuItem>
                  );
                })}
                <SidebarMenuItem>{projectOptions(false)}</SidebarMenuItem>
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
