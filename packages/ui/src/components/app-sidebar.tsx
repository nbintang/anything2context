import { useMemo, useState } from "react";
import {
  ChevronRightIcon,
  FileIcon,
  FolderIcon,
  RefreshCwIcon,
} from "lucide-react";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupAction,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSub,
  SidebarRail,
  useSidebar,
} from "@/components/ui/sidebar";

type TreeItem = {
  name: string;
  path: string;
  children: Map<string, TreeItem>;
};

function buildTree(files: string[]) {
  const root = new Map<string, TreeItem>();
  for (const path of files) {
    const parts = path.split("/");
    let branch = root;
    for (const [index, name] of parts.entries()) {
      let item = branch.get(name);
      if (!item) {
        item = {
          name,
          path: parts.slice(0, index + 1).join("/"),
          children: new Map(),
        };
        branch.set(name, item);
      }
      branch = item.children;
    }
  }
  return root;
}

function foldersFirst(items: Map<string, TreeItem>) {
  return [...items.values()].sort(
    (a, b) => Number(b.children.size > 0) - Number(a.children.size > 0),
  );
}

type FileSelection = {
  selected: string | undefined;
  dirty: boolean;
  onSelect: (path: string) => void;
};

export function AppSidebar({
  files,
  error,
  onRefresh,
  onSelect,
  dirty,
  selected,
}: FileSelection & {
  files: string[] | undefined;
  error: string;
  onRefresh: () => void;
}) {
  const { setOpenMobile } = useSidebar();
  const tree = useMemo(() => buildTree(files ?? []), [files]);

  function openFile(path: string) {
    if (dirty && selected !== path) return;
    onSelect(path);
    setOpenMobile(false);
  }

  return (
    <Sidebar variant="inset">
      <SidebarContent>
        {dirty && selected !== undefined && (
          <SidebarGroup>
            <SidebarGroupLabel>Perubahan</SidebarGroupLabel>
            <SidebarGroupContent>
              <SidebarMenu>
                <SidebarMenuItem>
                  <SidebarMenuButton onClick={() => openFile(selected)}>
                    <FileIcon aria-hidden="true" />
                    <span>{selected}</span>
                  </SidebarMenuButton>
                  <SidebarMenuBadge>Draf</SidebarMenuBadge>
                </SidebarMenuItem>
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        )}
        <SidebarGroup role="navigation" aria-label="File konteks">
          <SidebarGroupLabel>.contextant</SidebarGroupLabel>
          <SidebarGroupAction
            aria-label="Muat ulang explorer"
            title="Muat ulang explorer"
            disabled={dirty}
            onClick={onRefresh}
          >
            <RefreshCwIcon aria-hidden="true" />
          </SidebarGroupAction>
          <SidebarGroupContent>
            {tree.size ? (
              <SidebarMenu>
                {foldersFirst(tree).map((item) => (
                  <Tree
                    key={item.path}
                    item={item}
                    selected={selected}
                    dirty={dirty}
                    onSelect={openFile}
                  />
                ))}
              </SidebarMenu>
            ) : (
              <p className="px-2 text-sm text-muted-foreground">
                {error
                  ? "Daftar tidak tersedia."
                  : files
                    ? "Belum ada file."
                    : "Memuat file…"}
              </p>
            )}
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>
      <SidebarRail aria-label="Ubah lebar sidebar" title="Ubah lebar sidebar" />
    </Sidebar>
  );
}

function Tree({
  item,
  selected,
  dirty,
  onSelect,
}: FileSelection & { item: TreeItem }) {
  const { name, path, children } = item;
  const [initiallyOpen] = useState(() => selected?.startsWith(path + "/") ?? false);
  if (!children.size) {
    return (
      <SidebarMenuItem>
        <SidebarMenuButton
          aria-label={path}
          aria-current={path === selected ? "page" : undefined}
          title={path}
          isActive={path === selected}
          disabled={dirty && path !== selected}
          onClick={() => onSelect(path)}
        >
          <FileIcon aria-hidden="true" />
          <span>{name}</span>
        </SidebarMenuButton>
      </SidebarMenuItem>
    );
  }

  return (
    <SidebarMenuItem>
      <Collapsible defaultOpen={initiallyOpen}>
        <SidebarMenuButton
          render={<CollapsibleTrigger />}
          className="[&[data-panel-open]>svg:first-child]:rotate-90"
        >
          <ChevronRightIcon
            aria-hidden="true"
            className="transition-transform"
          />
          <FolderIcon aria-hidden="true" />
          <span>{name}</span>
        </SidebarMenuButton>
        <CollapsibleContent>
          <SidebarMenuSub className="mr-0 pr-0">
            {foldersFirst(children).map((child) => (
              <Tree
                key={child.path}
                item={child}
                selected={selected}
                dirty={dirty}
                onSelect={onSelect}
              />
            ))}
          </SidebarMenuSub>
        </CollapsibleContent>
      </Collapsible>
    </SidebarMenuItem>
  );
}
