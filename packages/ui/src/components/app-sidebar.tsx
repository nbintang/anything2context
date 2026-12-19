import { useMemo, useState } from "react";
import { ChevronRightIcon, FileIcon, FolderIcon } from "lucide-react";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import {
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSub,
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
  onSelect: (path: string) => void;
};

export function ContextFiles({
  files,
  selected,
  onSelect,
}: FileSelection & { files: string[] }) {
  const tree = useMemo(() => buildTree(files), [files]);
  return (
    <SidebarMenu>
      {foldersFirst(tree).map((item) => (
        <Tree
          key={item.path}
          item={item}
          selected={selected}
          onSelect={onSelect}
        />
      ))}
    </SidebarMenu>
  );
}

function Tree({
  item,
  selected,
  onSelect,
}: FileSelection & { item: TreeItem }) {
  const { name, path, children } = item;
  const [initiallyOpen] = useState(
    () => selected?.startsWith(path + "/") ?? false,
  );
  if (!children.size) {
    return (
      <SidebarMenuItem>
        <SidebarMenuButton
          aria-label={path}
          aria-current={path === selected ? "page" : undefined}
          title={path}
          isActive={path === selected}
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
                onSelect={onSelect}
              />
            ))}
          </SidebarMenuSub>
        </CollapsibleContent>
      </Collapsible>
    </SidebarMenuItem>
  );
}
