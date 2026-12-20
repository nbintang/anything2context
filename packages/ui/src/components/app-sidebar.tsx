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

function ContextBranch({
  name,
  root = false,
  active = false,
  collapsible,
  expanded,
  onOpenChange,
  actions,
  children,
}: {
  name: string;
  root?: boolean;
  active?: boolean;
  collapsible: boolean;
  expanded: boolean;
  onOpenChange: (open: boolean) => void;
  actions: React.ReactNode;
  children?: React.ReactNode;
}) {
  const label = (
    <SidebarMenuButton
      size="sm"
      isActive={active}
      render={collapsible ? <CollapsibleTrigger /> : <div />}
      className={collapsible
        ? `${root ? "pr-7 pl-3" : "pr-8"} [&[data-panel-open]>svg:first-child]:rotate-90`
        : `${root ? "pr-7 pl-9" : "pr-8 pl-8"} cursor-default hover:bg-transparent`}
    >
      {collapsible && (
        <ChevronRight aria-hidden="true" className="transition-transform" />
      )}
      <Folder aria-hidden="true" />
      <span className="truncate">{name}</span>
    </SidebarMenuButton>
  );
  const list = children && (
    <SidebarMenuSub
      aria-label={root ? "Context files" : name + " documents"}
      className="mr-0 pr-0"
    >
      {children}
    </SidebarMenuSub>
  );
  return (
    <SidebarMenuItem>
      {collapsible ? (
        <Collapsible open={expanded} onOpenChange={onOpenChange}>
          {label}
          {actions}
          <CollapsibleContent>{list}</CollapsibleContent>
        </Collapsible>
      ) : (
        <>
          {label}
          {actions}
          {list}
        </>
      )}
    </SidebarMenuItem>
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
    api("contexts", projectId),
    refresh,
    true,
  );
  const files = data?.files ?? [];
  const selected = editorOpen ? file ?? defaultContextFile(files) : undefined;
  const folders = data?.folders ?? [];
  const listed = new Set(folders);
  function parentOf(path: string) {
    const parent = path.slice(0, Math.max(0, path.lastIndexOf("/")));
    return listed.has(parent) ? parent : "";
  }
  const filesByFolder = new Map<string, string[]>();
  const foldersByParent = new Map<string, string[]>();
  const foldersWithFiles = new Set<string>();
  for (const path of files) {
    const parent = parentOf(path);
    filesByFolder.set(parent, [...(filesByFolder.get(parent) ?? []), path]);
    for (let folder = parent; folder && !foldersWithFiles.has(folder); folder = parentOf(folder)) {
      foldersWithFiles.add(folder);
    }
  }
  for (const path of folders) {
    const parent = parentOf(path);
    foldersByParent.set(parent, [...(foldersByParent.get(parent) ?? []), path]);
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

  function childrenOf(parent: string): React.ReactNode {
    const folders = foldersByParent.get(parent);
    const files = filesByFolder.get(parent);
    if (!folders && !files) return null;
    return <>
      {folders?.map(folder => (
        <FolderRow key={folder} folder={folder} collapsible={foldersWithFiles.has(folder)} selected={selected} onCreate={onCreate} onChangeItem={onChangeItem}>
          {childrenOf(folder)}
        </FolderRow>
      ))}
      {files?.map(path => fileLink(path, path.split("/").at(-1)!))}
    </>;
  }

  return (
    <ContextBranch
      name="Context"
      root
      active={active}
      collapsible={files.length > 0}
      expanded={expanded}
      onOpenChange={setExpanded}
      actions={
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
      }
    >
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
            {data && !folders.length && !files.length && (
              <li className="px-2 text-sm text-muted-foreground">
                No documents yet
              </li>
            )}
            {childrenOf("")}
    </ContextBranch>
  );
}

function FolderRow({
  folder,
  collapsible,
  selected,
  onCreate,
  onChangeItem,
  children,
}: {
  folder: string;
  collapsible: boolean;
  selected?: string;
  onCreate: CreateItem;
  onChangeItem: ChangeItem;
  children: React.ReactNode;
}) {
  const name = folder.split("/").at(-1)!;
  const active = selected?.startsWith(folder + "/") ?? false;
  const [expansion, setExpansion] = useState({ active, open: active });
  const expanded = expansion.open || (active && !expansion.active);
  const setExpanded = (open: boolean) => setExpansion({ active, open });
  return (
    <ContextBranch
      name={name}
      collapsible={collapsible}
      expanded={expanded}
      onOpenChange={setExpanded}
      actions={
        <Actions label={name + " folder actions"}>
          <DropdownMenuItem
            onClick={() => {
              setExpanded(true);
              onCreate("document", folder);
            }}
          >
            New Document
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => {
            setExpanded(true);
            onCreate("folder", folder);
          }}>New Folder</DropdownMenuItem>
          <ItemActions change={(action) => onChangeItem(action, "folder", folder, selected)} />
        </Actions>
      }
    >
      {children}
    </ContextBranch>
  );
}
