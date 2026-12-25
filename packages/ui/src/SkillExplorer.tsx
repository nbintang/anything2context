import {
  memo,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";
import {
  ChevronRight,
  Code,
  File,
  FilePlus,
  FileText,
  Folder,
  FolderOpen,
  FolderPlus,
  Image,
} from "lucide-react";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import {
  DropdownMenuCheckboxItem,
  DropdownMenuGroup,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
} from "@/components/ui/dropdown-menu";
import { ResourceMenu } from "./ResourceMenu";
import {
  copyResourcePath,
  resourceActions,
  resourceMenuItemClass,
  type ResourceHandlers,
} from "./resource-actions";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { resourceParent } from "./skill-resource-path";
export type SkillResourceAction =
  | { operation: "file" | "folder"; parent: string }
  | {
      operation: "move" | "remove" | "copy";
      from: string;
      folder: boolean;
      destination?: string;
    };
function resourceName(path: string) {
  return path.slice(path.lastIndexOf("/") + 1);
}
const order = new Intl.Collator(undefined, {
  sensitivity: "base",
});
function indexResources(
  files: string[],
  directories: string[],
  descending: boolean,
  foldersFirst: boolean,
) {
  const children = new Map<string, string[]>();
  const folders = new Set(["", ...directories]);
  for (const path of [...directories, ...files]) {
    const parent = resourceParent(path);
    const siblings = children.get(parent) ?? [];
    siblings.push(path);
    children.set(parent, siblings);
  }
  for (const siblings of children.values())
    siblings.sort(
      (a, b) =>
        (foldersFirst ? Number(folders.has(b)) - Number(folders.has(a)) : 0) ||
        Number(b === "SKILL.md") - Number(a === "SKILL.md") ||
        order.compare(a, b) * (descending ? -1 : 1),
    );
  return { children, folders };
}
function resourceIcon(path: string) {
  if (/\.(md|markdown|txt)$/i.test(path)) return FileText;
  if (/\.(png|jpe?g|gif|svg|webp|ico)$/i.test(path)) return Image;
  if (/\.(js|ts|py|sh|ps1|json|ya?ml|toml|html|css|xml|rs|go|rb)$/i.test(path))
    return Code;
  return File;
}
const iconButton = <Button variant="ghost" size="icon-sm" />;
export const SkillExplorer = memo(function SkillExplorer({
  name,
  files,
  openableFiles,
  directories,
  current,
  expanded,
  setExpanded,
  packagePath,
  packageHandlers,
  descending,
  foldersFirst,
  sort,
  setFoldersFirst,
  canManage,
  busy,
  dirty,
  open,
  refresh,
  act,
  report,
}: {
  name: string;
  files: string[];
  openableFiles: string[];
  directories: string[];
  current: string;
  expanded: ReadonlySet<string>;
  setExpanded: (paths: Set<string>) => void;
  packagePath: string;
  packageHandlers: ResourceHandlers;
  descending: boolean;
  foldersFirst: boolean;
  sort: (descending: boolean) => void;
  setFoldersFirst: (first: boolean) => void;
  canManage: boolean;
  busy: boolean;
  dirty: boolean;
  open: (path: string) => void;
  refresh: () => void;
  act: (action: SkillResourceAction) => void;
  report: (message: string, error?: boolean) => void;
}) {
  const { children, folders } = useMemo(
    () => indexResources(files, directories, descending, foldersFirst),
    [files, directories, descending, foldersFirst],
  );
  const openable = useMemo(() => new Set(openableFiles), [openableFiles]);
  const [selection, setSelection] = useState(current);
  const [focused, setFocused] = useState(current);
  const [renaming, setRenaming] = useState<{ path: string; value: string }>();
  const [renameError, setRenameError] = useState("");
  const tree = useRef<HTMLDivElement>(null);
  const renameId = useId();
  const visible = useMemo(() => {
    const rows: {
      path: string;
      level: number;
      position: number;
      size: number;
    }[] = [];
    function visit(paths: string[], level: number) {
      paths.forEach((path, index) => {
        rows.push({ path, level, position: index + 1, size: paths.length });
        const nested = children.get(path);
        if (nested && expanded.has(path)) visit(nested, level + 1);
      });
    }
    visit([""], 1);
    return rows;
  }, [children, expanded]);
  const visiblePaths = useMemo(
    () => new Set(visible.map(({ path }) => path)),
    [visible],
  );
  function visibleAncestor(path: string) {
    while (path && !visiblePaths.has(path)) path = resourceParent(path);
    return path;
  }
  const tabPath = visibleAncestor(focused);
  const selected = visibleAncestor(selection);
  const target = folders.has(selected) ? selected : resourceParent(selected);
  const expandable = (path: string) => !!children.get(path)?.length;
  function focusRow(path: string) {
    rowElement(path)?.focus();
  }
  function rowElement(path: string) {
    return tree.current?.querySelector<HTMLElement>(
      `[data-path="${CSS.escape(path)}"]`,
    );
  }
  function toggle(path: string) {
    if (!expandable(path)) return;
    const next = new Set(expanded);
    if (next.has(path)) next.delete(path);
    else next.add(path);
    setExpanded(next);
  }
  function activate(path: string) {
    setSelection(path);
    if (folders.has(path)) toggle(path);
    else if (path !== current && openable.has(path)) open(path);
  }
  function wouldDiscardDraft(path: string) {
    return dirty && (current === path || current.startsWith(path + "/"));
  }
  function beginRename(path: string) {
    setRenameError("");
    setRenaming({ path, value: resourceName(path) });
  }
  function onRowKeyDown(
    event: KeyboardEvent<HTMLDivElement>,
    path: string,
    index: number,
  ) {
    if (event.target !== event.currentTarget) return;
    let next: string | undefined;
    switch (event.key) {
      case "ArrowUp":
        next = visible[index - 1]?.path;
        break;
      case "ArrowDown":
        next = visible[index + 1]?.path;
        break;
      case "ArrowRight":
        if (expanded.has(path)) next = children.get(path)?.[0];
        else toggle(path);
        break;
      case "ArrowLeft":
        if (expandable(path) && expanded.has(path)) toggle(path);
        else if (path) next = resourceParent(path);
        break;
      case "Home":
        next = "";
        break;
      case "End":
        next = visible.at(-1)?.path;
        break;
      case "Enter":
      case " ":
        activate(path);
        break;
      default:
        return;
    }
    event.preventDefault();
    if (next !== undefined) focusRow(next);
  }
  function create(operation: "file" | "folder", parent: string) {
    act({ operation, parent });
  }
  function rowActions(path: string): ResourceHandlers {
    const folder = folders.has(path);
    const locked = busy || wouldDiscardDraft(path);
    return {
      ...(!folder && openable.has(path)
        ? { open: { run: () => activate(path) } }
        : {}),
      ...(folder && canManage
        ? {
            newFile: { run: () => create("file", path), disabled: busy },
            newFolder: { run: () => create("folder", path), disabled: busy },
          }
        : {}),
      ...(canManage && path && path !== "SKILL.md"
        ? {
            rename: { run: () => beginRename(path), disabled: locked },
            move: {
              run: () => act({ operation: "move", from: path, folder }),
              disabled: locked,
            },
            trash: {
              run: () => act({ operation: "remove", from: path, folder }),
              disabled: locked,
            },
            ...(!folder
              ? {
                  duplicate: {
                    run: () => act({ operation: "copy", from: path, folder }),
                    disabled: busy,
                  },
                }
              : {}),
          }
        : {}),
      copyPath: {
        run: copyResourcePath(
          path ? packagePath + "/" + path : packagePath,
          report,
        ),
      },
      ...(!path ? packageHandlers : {}),
    };
  }
  return (
    <aside
      id="skill-explorer"
      aria-label="Explorer"
      className="flex h-full min-h-0 flex-col rounded-lg border border-border bg-card"
    >
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-x-1 border-b px-2 py-1">
        <h3 className="text-xs font-semibold">Explorer</h3>
        <div
          className="flex items-center gap-0.5"
          role="group"
          aria-label="Explorer actions"
        >
          {[
            ...(canManage
              ? [
                  {
                    label: "New File",
                    icon: FilePlus,
                    run: () => create("file", target),
                  },
                ]
              : []),
            ...(canManage
              ? [
                  {
                    label: "New Folder",
                    icon: FolderPlus,
                    run: () => create("folder", target),
                  },
                ]
              : []),
          ].map(({ label, icon: Icon, run }) => (
            <Tooltip key={label}>
              <TooltipTrigger
                render={iconButton}
                aria-label={label}
                disabled={busy}
                onClick={run}
              >
                <Icon aria-hidden="true" />
              </TooltipTrigger>
              <TooltipContent>{label}</TooltipContent>
            </Tooltip>
          ))}
          <ResourceMenu
            kind="explorer"
            name="Explorer"
            label="More Explorer actions"
            showHeader={false}
            handlers={{
              expand: { run: () => setExpanded(new Set(children.keys())) },
              collapse: { run: () => setExpanded(new Set()) },
              sort: { run: () => {} },
              refreshExplorer: { run: refresh, disabled: busy },
            }}
            sort={
              <DropdownMenuSub>
                <DropdownMenuSubTrigger className={resourceMenuItemClass}>
                  <resourceActions.sort.icon aria-hidden="true" /> {resourceActions.sort.label}
                </DropdownMenuSubTrigger>
                <DropdownMenuSubContent className="w-48">
                  <DropdownMenuRadioGroup
                    value={descending ? "desc" : "asc"}
                    onValueChange={(value) => sort(value === "desc")}
                  >
                    <DropdownMenuRadioItem
                      className={resourceMenuItemClass}
                      value="asc"
                    >
                      Name (A–Z)
                    </DropdownMenuRadioItem>
                    <DropdownMenuRadioItem
                      className={resourceMenuItemClass}
                      value="desc"
                    >
                      Name (Z–A)
                    </DropdownMenuRadioItem>
                  </DropdownMenuRadioGroup>
                  <DropdownMenuSeparator />
                  <DropdownMenuGroup>
                    <DropdownMenuCheckboxItem
                      className={resourceMenuItemClass}
                      checked={foldersFirst}
                      onCheckedChange={setFoldersFirst}
                    >
                      Folders First
                    </DropdownMenuCheckboxItem>
                  </DropdownMenuGroup>
                </DropdownMenuSubContent>
              </DropdownMenuSub>
            }
          />
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-auto p-1">
        <div ref={tree} role="tree" aria-label="Skill package files">
          {visible.map(({ path, level, position, size }, index) => {
            const folder = folders.has(path);
            const hasChildren = expandable(path);
            const isExpanded = expanded.has(path);
            const label = path ? resourceName(path) : name;
            const entryPoint = path === "SKILL.md";
            const Icon = folder
              ? isExpanded && hasChildren
                ? FolderOpen
                : Folder
              : resourceIcon(path);
            return (
              <ResourceMenu
                key={path}
                kind={
                  !path
                    ? "skill"
                    : entryPoint
                      ? "entryPoint"
                      : folder
                        ? "folder"
                        : "file"
                }
                name={label}
                handlers={rowActions(path)}
                tabIndex={tabPath === path ? 0 : -1}
                trigger={
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    className="opacity-0 group-focus-within/row:opacity-100 group-hover/row:opacity-100 group-data-selected/row:opacity-100 aria-expanded:opacity-100 pointer-coarse:opacity-100"
                  />
                }
              >
                {(row, trigger) => (
                  <div
                    {...row}
                    role="treeitem"
                    aria-label={label}
                    aria-level={level}
                    aria-posinset={position}
                    aria-setsize={size}
                    aria-expanded={hasChildren ? isExpanded : undefined}
                    aria-selected={selected === path}
                    aria-current={path === current ? "page" : undefined}
                    aria-description={
                      entryPoint
                        ? "Skill entry point"
                        : folder && !hasChildren
                          ? "Empty folder"
                          : undefined
                    }
                    data-path={path}
                    data-selected={selected === path || undefined}
                    tabIndex={tabPath === path ? 0 : -1}
                    className="group/row flex min-h-8 min-w-0 cursor-default flex-wrap items-center rounded-md pr-0.5 text-[0.8125rem] outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring data-selected:bg-accent data-selected:text-accent-foreground"
                    style={{
                      paddingInlineStart: 4 + Math.min(level - 1, 6) * 16,
                    }}
                    onFocus={(event) => {
                      if (event.target === event.currentTarget)
                        setFocused(path);
                    }}
                    onClick={(event) => {
                      if (!event.currentTarget.contains(event.target as Node))
                        return;
                      if ((event.target as HTMLElement).closest("button, form"))
                        return;
                      event.currentTarget.focus();
                      activate(path);
                    }}
                    onKeyDown={(event) => {
                      row.onKeyDown?.(event);
                      if (!event.defaultPrevented)
                        onRowKeyDown(event, path, index);
                    }}
                  >
                    <div className="flex min-w-0 flex-1 items-center gap-1.5">
                      <span
                        className="grid size-3.5 shrink-0 place-items-center"
                        aria-hidden="true"
                      >
                        {hasChildren && (
                          <ChevronRight
                            className={cn(
                              "size-3.5",
                              isExpanded && "rotate-90",
                            )}
                          />
                        )}
                      </span>
                      <Icon
                        className={cn(
                          "size-4 shrink-0 text-muted-foreground",
                          entryPoint && "text-primary",
                        )}
                        aria-hidden="true"
                      />
                      {renaming?.path === path ? (
                        <form
                          className="min-w-0 flex-1"
                          onSubmit={(event) => {
                            event.preventDefault();
                            const value = renaming.value;
                            if (
                              !value.trim() ||
                              /[/\\]/.test(value) ||
                              value === "." ||
                              value === ".."
                            ) {
                              setRenameError("Enter a file or folder name.");
                              return;
                            }
                            if (value !== label) {
                              const parent = resourceParent(path);
                              act({
                                operation: "move",
                                from: path,
                                folder,
                                destination: parent
                                  ? parent + "/" + value
                                  : value,
                              });
                            }
                            setRenaming(undefined);
                            focusRow(path);
                          }}
                        >
                          <Field data-invalid={!!renameError}>
                            <FieldLabel htmlFor={renameId} className="sr-only">
                              Rename {label}
                            </FieldLabel>
                            <Input
                              id={renameId}
                              aria-invalid={!!renameError}
                              aria-describedby={
                                renameError ? renameId + "-error" : undefined
                              }
                              className="h-7 min-w-0"
                              value={renaming.value}
                              ref={(input) => {
                                if (input && document.activeElement !== input) {
                                  input.focus();
                                  input.select();
                                }
                              }}
                              onChange={(event) => {
                                setRenaming({
                                  path,
                                  value: event.target.value,
                                });
                                setRenameError("");
                              }}
                              onKeyDown={(event) => {
                                if (event.key !== "Escape") return;
                                event.preventDefault();
                                setRenaming(undefined);
                                focusRow(path);
                              }}
                            />
                          </Field>
                        </form>
                      ) : (
                        <span
                          className={cn(
                            "truncate",
                            (entryPoint || !path) && "font-semibold",
                          )}
                          title={label}
                        >
                          {label}
                        </span>
                      )}
                    </div>
                    {trigger}
                    {renaming?.path === path && renameError && (
                      <FieldError id={renameId + "-error"} className="w-full">
                        {renameError}
                      </FieldError>
                    )}
                  </div>
                )}
              </ResourceMenu>
            );
          })}
        </div>
      </div>
      <div className="shrink-0 border-t px-2 py-1.5 text-xs text-muted-foreground">
        {!files.length && !directories.length
          ? "Empty package"
          : selected && folders.has(selected) && !expandable(selected)
            ? "Empty folder"
            : `${files.length} ${files.length === 1 ? "file" : "files"} · ${directories.length} ${directories.length === 1 ? "folder" : "folders"}`}
        {!canManage && " · Read only"}
      </div>
    </aside>
  );
});
