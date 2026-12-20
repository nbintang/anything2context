import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { ChevronRight, Ellipsis, FileText, Folder, Pencil, Trash2 } from "lucide-react";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  SidebarMenuAction,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSub,
} from "@/components/ui/sidebar";
import { api, defaultContextFile, useResource, type ContextFilesData } from "../workspace";
import { workspaceLink } from "../routes";

type CreateItem = (kind: "document" | "folder", folder?: string) => void;
type ChangeItem = (action: "rename" | "delete", kind: "document" | "folder", path: string, selected?: string) => void;

function ItemActions({
  change,
}: {
  change: (action: "rename" | "delete") => void;
}) {
  return (
    <>
      <DropdownMenuItem onClick={() => change("rename")}>
        <Pencil aria-hidden="true" /> Rename
      </DropdownMenuItem>
      <DropdownMenuItem variant="destructive" onClick={() => change("delete")}>
        <Trash2 aria-hidden="true" /> Delete
      </DropdownMenuItem>
    </>
  );
}

function Actions({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger aria-label={label} render={<SidebarMenuAction />}>
        <Ellipsis aria-hidden="true" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start">
        <DropdownMenuGroup>{children}</DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function ContextFiles({
  projectId,
  refresh,
  file,
  editorOpen,
  active,
  onNavigate,
  onOpen,
  onEnhance,
  onCreate,
  onChangeItem,
}: {
  projectId: string;
  refresh: number;
  file?: string;
  editorOpen: boolean;
  active: boolean;
  onNavigate: () => void;
  onOpen: () => void;
  onEnhance: () => void;
  onCreate: CreateItem;
  onChangeItem: ChangeItem;
}) {
  const [expansion, setExpansion] = useState({ active, open: active });
  const expanded = expansion.open || (active && !expansion.active);
  const setExpanded = (open: boolean) => setExpansion({ active, open });
  const { data, error } = useResource<ContextFilesData>(
    expanded ? api("contexts", projectId) : undefined,
    refresh,
    true,
  );
  const files = data?.files ?? [];
  const selected = editorOpen ? file ?? defaultContextFile(files) : undefined;
  const grouped = new Map(
    (data?.folders ?? []).map((path) => [path, [] as string[]]),
  );
  const root: string[] = [];
  for (const file of files) {
    const parts = file.split("/");
    if (parts.length < 3) root.push(file);
    else {
      const folder = parts.slice(0, 2).join("/");
      if (!grouped.has(folder)) grouped.set(folder, []);
      grouped.get(folder)!.push(file);
    }
  }

  function fileLink(path: string, label: string) {
    return (
      <SidebarMenuItem key={path}>
        <SidebarMenuButton
          size="sm"
          aria-label={path}
          title={path}
          isActive={path === selected}
          aria-current={path === selected ? "page" : undefined}
          className="pr-8 pl-8"
          render={<Link {...workspaceLink({ id: projectId, page: "context", file: path })} />}
          onClick={onNavigate}
        >
          <FileText aria-hidden="true" />
          <span className="truncate">{label}</span>
        </SidebarMenuButton>
        <Actions label={"Actions for " + path}>
          <ItemActions change={(action) => onChangeItem(action, "document", path, selected)} />
        </Actions>
      </SidebarMenuItem>
    );
  }

  return (
    <SidebarMenuItem>
      <Collapsible open={expanded} onOpenChange={setExpanded}>
        <SidebarMenuButton
          size="sm"
          isActive={active}
          render={<CollapsibleTrigger />}
          className="pr-7 pl-3 [&[data-panel-open]>svg:first-child]:rotate-90"
        >
          <ChevronRight
            aria-hidden="true"
            className="transition-transform"
          />
          <Folder aria-hidden="true" />
          <span>Context</span>
        </SidebarMenuButton>
        <Actions label="Context actions">
          <DropdownMenuItem
            onClick={() => {
              setExpanded(true);
              onCreate("document");
            }}
          >
            New Document
          </DropdownMenuItem>
          <DropdownMenuItem
            onClick={() => {
              setExpanded(true);
              onCreate("folder");
            }}
          >
            New Folder
          </DropdownMenuItem>
          <DropdownMenuItem
            onClick={() => {
              setExpanded(true);
              onOpen();
            }}
          >
            Open Context Editor
          </DropdownMenuItem>
          <DropdownMenuItem onClick={onEnhance}>
            Enhance Project Context
          </DropdownMenuItem>
        </Actions>
        <CollapsibleContent>
          <SidebarMenuSub aria-label="Context files" className="mr-0 pr-0">
            {error && (
              <li role="alert" className="break-words px-2 text-sm">
                {error}
              </li>
            )}
            {!error && !data && (
              <li role="status" className="px-2 text-sm">
                Loading Context…
              </li>
            )}
            {data && !grouped.size && !root.length && (
              <li className="px-2 text-sm text-muted-foreground">
                No documents yet
              </li>
            )}
            {[...grouped.entries()]
              .sort(([a], [b]) => a.localeCompare(b))
              .map(([folder, paths]) => (
                <FolderRow
                  key={folder}
                  folder={folder}
                  selected={selected}
                  onCreate={onCreate}
                  onChangeItem={onChangeItem}
                >
                  {paths.map((path) =>
                    fileLink(path, path.slice(folder.length + 1)),
                  )}
                </FolderRow>
              ))}
            {root.map((path) => fileLink(path, path.split("/").at(-1)!))}
          </SidebarMenuSub>
        </CollapsibleContent>
      </Collapsible>
    </SidebarMenuItem>
  );
}

function FolderRow({
  folder,
  selected,
  onCreate,
  onChangeItem,
  children,
}: {
  folder: string;
  selected?: string;
  onCreate: CreateItem;
  onChangeItem: ChangeItem;
  children: React.ReactNode;
}) {
  const name = folder.split("/")[1]!;
  const active = selected?.startsWith(folder + "/") ?? false;
  const [expansion, setExpansion] = useState({ active, open: active });
  const expanded = expansion.open || (active && !expansion.active);
  const setExpanded = (open: boolean) => setExpansion({ active, open });
  return (
    <SidebarMenuItem>
      <Collapsible open={expanded} onOpenChange={setExpanded}>
        <SidebarMenuButton
          size="sm"
          render={<CollapsibleTrigger />}
          className="pr-8 [&[data-panel-open]>svg:first-child]:rotate-90"
        >
          <ChevronRight
            aria-hidden="true"
            className="transition-transform"
          />
          <Folder aria-hidden="true" />
          <span className="truncate">{name}</span>
        </SidebarMenuButton>
        <Actions label={name + " folder actions"}>
          <DropdownMenuItem
            onClick={() => {
              setExpanded(true);
              onCreate("document", name);
            }}
          >
            New Document
          </DropdownMenuItem>
          <ItemActions change={(action) => onChangeItem(action, "folder", folder, selected)} />
        </Actions>
        <CollapsibleContent>
          <SidebarMenuSub
            aria-label={name + " documents"}
            className="mr-0 pr-0"
          >
            {children}
          </SidebarMenuSub>
        </CollapsibleContent>
      </Collapsible>
    </SidebarMenuItem>
  );
}
