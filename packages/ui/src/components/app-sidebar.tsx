import { useState, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { ChevronRight, FileText, Folder } from "lucide-react";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import {
  SidebarMenuAction,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSub,
} from "@/components/ui/sidebar";
import { toast } from "@/components/ui/toast";
import { ResourceMenu } from "../ResourceMenu";
import { copyResourcePath, type ResourceHandlers } from "../resource-actions";
import { downloadResourceZip } from "../resource-download";
import { resourceParent } from "../skill-resource-path";
import {
  api,
  defaultContextFile,
  json,
  useResource,
  type ContextFilesData,
} from "../workspace";
import { workspaceLink } from "../routes";
type CreateItem = (kind: "document" | "folder", folder?: string) => void;
type ChangeItem = (
  action: "rename" | "delete" | "move",
  kind: "document" | "folder",
  path: string,
  inventory: ContextFilesData,
  selected?: string,
) => void;
const trigger = (
  <SidebarMenuAction className="opacity-0 group-hover/resource:opacity-100 group-focus-within/resource:opacity-100 group-data-selected/resource:opacity-100 aria-expanded:opacity-100 pointer-coarse:opacity-100" />
);
export function ContextFiles({
  projectId,
  refresh,
  file,
  editorOpen,
  active,
  onNavigate,
  onDuplicate,
  onOpen,
  onCreate,
  onChangeItem,
}: {
  projectId: string;
  refresh: number;
  file?: string;
  editorOpen: boolean;
  active: boolean;
  onNavigate: () => void;
  onDuplicate: (path: string) => void;
  onOpen: (file?: string) => void;
  onCreate: CreateItem;
  onChangeItem: ChangeItem;
}) {
  const [inventoryRefresh, setInventoryRefresh] = useState(0);
  const [exporting, setExporting] = useState(false);
  const { data, error } = useResource<ContextFilesData>(
    api("contexts", projectId),
    refresh + inventoryRefresh,
    true,
  );
  const files = data?.files ?? [];
  const selected = editorOpen ? (file ?? defaultContextFile(files)) : undefined;
  const folders = data?.folders ?? [];
  const [expansion, setExpansion] = useState(() => new Map<string, boolean>());
  const [previousSelection, setPreviousSelection] = useState({
    active,
    selected,
  });
  if (
    previousSelection.active !== active ||
    previousSelection.selected !== selected
  ) {
    setPreviousSelection({ active, selected });
    if (active) {
      const next = new Map(expansion).set("", true);
      for (
        let parent = resourceParent(selected ?? "");
        parent;
        parent = resourceParent(parent)
      )
        next.set(parent, true);
      setExpansion(next);
    }
  }
  const isExpanded = (path: string) =>
    expansion.get(path) ?? (path ? !!selected?.startsWith(path + "/") : active);
  const setExpanded = (path: string, open: boolean) =>
    setExpansion((current) => new Map(current).set(path, open));
  const listed = new Set(folders);
  const children = new Map<string, { path: string; folder: boolean }[]>();
  for (const path of [...folders, ...files]) {
    const parent = resourceParent(path);
    const group = listed.has(parent) ? parent : "";
    const siblings = children.get(group) ?? [];
    siblings.push({ path, folder: listed.has(path) });
    children.set(group, siblings);
  }
  function report(title: string, error?: boolean) {
    toast.add({ title, type: error ? "error" : "success" });
  }
  async function exportContext() {
    setExporting(true);
    try {
      const headers = await downloadResourceZip(
        api("projects/archive", projectId),
        json("POST", { includePrivate: false, mode: "context" }),
        projectId + ".context.zip",
      );
      const skipped = Number(headers.get("X-Contextant-Skipped-Secrets"));
      report(
        skipped
          ? `Context ZIP downloaded. ${skipped} files with possible secrets were omitted.`
          : "Context ZIP downloaded.",
      );
    } catch (error) {
      report((error as Error).message, true);
    } finally {
      setExporting(false);
    }
  }
  function create(kind: "document" | "folder", folder: string) {
    setExpanded(folder, true);
    onCreate(kind, folder || undefined);
  }
  function change(path: string, kind: "document" | "folder"): ResourceHandlers {
    return {
      rename: {
        run: () =>
          onChangeItem("rename", kind, path, { files, folders }, selected),
      },
      move: {
        run: () =>
          onChangeItem("move", kind, path, { files, folders }, selected),
      },
      trash: {
        run: () =>
          onChangeItem("delete", kind, path, { files, folders }, selected),
      },
    };
  }
  function copyPath(path: string) {
    return {
      run: copyResourcePath(
        path ? ".a2c/" + path : ".a2c",
        report,
      ),
    };
  }
  function fileLink(path: string) {
    const name = path.split("/").at(-1)!;
    return (
      <SidebarMenuItem key={path}>
        <ResourceMenu
          kind="file"
          align="start"
          name={name}
          label={"Actions for " + path}
          trigger={trigger}
          handlers={{
            open: { run: () => onOpen(path) },
            ...change(path, "document"),
            duplicate: { run: () => onDuplicate(path) },
            copyPath: copyPath(path),
          }}
        >
          {(row, actions) => (
            <div
              {...row}
              className="group/resource relative"
              data-selected={path === selected || undefined}
            >
              <SidebarMenuButton
                size="sm"
                aria-label={path}
                title={path}
                isActive={path === selected}
                aria-current={path === selected ? "page" : undefined}
                className="pr-8 pl-8"
                render={
                  <Link
                    {...workspaceLink({
                      id: projectId,
                      page: "context",
                      file: path,
                    })}
                  />
                }
                onClick={onNavigate}
              >
                <FileText aria-hidden="true" />
                <span className="truncate">{name}</span>
              </SidebarMenuButton>
              {actions}
            </div>
          )}
        </ResourceMenu>
      </SidebarMenuItem>
    );
  }
  function branch(path: string, status?: ReactNode) {
    const root = path === "";
    const name = root ? "Context" : path.split("/").at(-1)!;
    const expanded = isExpanded(path);
    const nested = children.get(path);
    const collapsible = !!nested?.length || (root && (!data || !!error));
    return (
      <SidebarMenuItem key={path}>
        <Collapsible
          open={expanded || !collapsible}
          onOpenChange={(open) => setExpanded(path, open)}
        >
          <ResourceMenu
            kind={root ? "context" : "folder"}
            align="start"
            name={name}
            trigger={trigger}
            handlers={{
              newFile: { run: () => create("document", path) },
              newFolder: { run: () => create("folder", path) },
              copyPath: copyPath(path),
              ...(root
                ? {
                    expand: {
                      run: () =>
                        setExpansion(
                          new Map(
                            ["", ...folders].map((folder) => [folder, true]),
                          ),
                        ),
                    },
                    collapse: {
                      run: () =>
                        setExpansion(
                          new Map(
                            ["", ...folders].map((folder) => [folder, false]),
                          ),
                        ),
                    },
                    refresh: {
                      run: () => setInventoryRefresh((value) => value + 1),
                    },
                    exportContext: {
                      run: () => void exportContext(),
                      disabled: exporting,
                    },
                  }
                : change(path, "folder")),
            }}
          >
            {(row, actions) => (
              <div
                {...row}
                className="group/resource relative"
                data-selected={(root && active) || undefined}
              >
                <SidebarMenuButton
                  size="sm"
                  isActive={root && active}
                  render={
                    collapsible ? <CollapsibleTrigger /> : <div tabIndex={0} />
                  }
                  className={
                    root
                      ? collapsible
                        ? "pr-8 pl-3"
                        : "pr-8 pl-9"
                      : collapsible
                        ? "pr-8"
                        : "pr-8 pl-8"
                  }
                >
                  {collapsible && (
                    <ChevronRight
                      aria-hidden="true"
                      className={expanded ? "rotate-90" : undefined}
                    />
                  )}
                  <Folder aria-hidden="true" />
                  <span className="truncate">{name}</span>
                </SidebarMenuButton>
                {actions}
              </div>
            )}
          </ResourceMenu>
          <CollapsibleContent>
            <SidebarMenuSub
              aria-label={root ? "Context files" : name + " documents"}
              className="mr-0 pr-0"
            >
              {status}
              {nested?.map(({ path, folder }) =>
                folder ? branch(path) : fileLink(path),
              )}
            </SidebarMenuSub>
          </CollapsibleContent>
        </Collapsible>
      </SidebarMenuItem>
    );
  }
  return branch(
    "",
    error ? (
      <li role="alert" className="break-words px-2 text-sm">
        {error}
      </li>
    ) : !data ? (
      <li role="status" className="px-2 text-sm">
        Loading Context…
      </li>
    ) : !folders.length && !files.length ? (
      <li className="px-2 text-sm text-muted-foreground">No documents yet</li>
    ) : undefined,
  );
}
