import { resourceParent } from "./skill-resource-path";
import {
  Archive,
  ArrowDownAZ,
  BookOpen,
  Check,
  CirclePlay,
  CircleStop,
  Copy,
  Download,
  Eye,
  FilePen,
  FilePlus,
  Files,
  FolderInput,
  FolderMinus,
  FolderPlus,
  Heart,
  ListCollapse,
  ListTree,
  Pencil,
  RefreshCw,
  Settings,
  SquareCheck,
  Square,
  Trash2,
} from "lucide-react";

export const resourceMenuItemClass = "min-h-8 gap-2 px-2 text-[0.8125rem]";

export const resourceActions = {
  overview: { label: "Open Overview", icon: BookOpen },
  settings: { label: "Project Settings", icon: Settings },
  open: { label: "Open", icon: FilePen },
  newFile: { label: "New File", icon: FilePlus },
  newFolder: { label: "New Folder", icon: FolderPlus },
  rename: { label: "Rename", icon: Pencil },
  duplicate: { label: "Duplicate", icon: Files },
  copyPath: { label: "Copy Path", icon: Copy },
  move: { label: "Move to...", icon: FolderInput },
  expand: { label: "Expand All", icon: ListTree },
  collapse: { label: "Collapse All", icon: ListCollapse },
  refresh: { label: "Refresh", icon: RefreshCw },
  refreshExplorer: { label: "Refresh Explorer", icon: RefreshCw },
  sort: { label: "Sort by", icon: ArrowDownAZ },
  exportProject: { label: "Export Project", icon: Download },
  exportContext: { label: "Export Context", icon: Download },
  exportZip: { label: "Export ZIP", icon: Download },
  trash: { label: "Move to Trash", icon: Trash2, destructive: true },
  unregister: {
    label: "Remove from Workspace",
    icon: FolderMinus,
    destructive: true,
  },
  preview: { label: "Preview", icon: Eye },
  organize: { label: "Organize", icon: Settings },
  favorite: { label: "Add to favorites", icon: Heart },
  unfavorite: { label: "Remove from favorites", icon: Heart },
  validate: { label: "Validate", icon: Check },
  copyEdit: { label: "Copy & Edit", icon: Archive },
  activate: { label: "Activate", icon: CirclePlay },
  deactivate: { label: "Deactivate", icon: CircleStop },
  select: { label: "Select for download", icon: SquareCheck },
  deselect: { label: "Deselect for download", icon: Square },
} as const;

type ActionId = keyof typeof resourceActions;
type Handler = { run: () => void; disabled?: boolean };
export type ResourceHandlers = Partial<Record<ActionId, Handler>>;

const layouts = {
  project: [
    ["overview", "settings"],
    ["rename", "copyPath", "exportProject"],
    ["unregister"],
  ],
  context: [
    ["newFile", "newFolder"],
    ["expand", "collapse", "refresh"],
    ["copyPath", "exportContext"],
  ],
  folder: [["newFile", "newFolder"], ["rename", "copyPath", "move"], ["trash"]],
  file: [["open"], ["rename", "duplicate", "copyPath", "move"], ["trash"]],
  entryPoint: [["open"], ["copyPath"]],
  skill: [
    ["newFile", "newFolder"],
    ["rename", "duplicate", "copyPath", "exportZip"],
    ["trash"],
  ],
  skillInventory: [
    ["open", "preview"],
    [
      "rename",
      "duplicate",
      "copyPath",
      "copyEdit",
      "organize",
      "favorite",
      "unfavorite",
    ],
    ["exportZip", "select", "deselect"],
    ["validate", "activate", "deactivate"],
    ["trash"],
  ],
  explorer: [
    ["expand", "collapse"],
    ["sort", "refreshExplorer"],
  ],
} satisfies Record<string, ActionId[][]>;

export type ResourceMenuKind = keyof typeof layouts;

export function resolveResourceActions(
  kind: ResourceMenuKind,
  handlers: ResourceHandlers,
) {
  return layouts[kind]
    .map((group) =>
      group.flatMap((id) => {
        const handler = handlers[id];
        const action = resourceActions[id];
        if (!handler) return [];
        return [
          {
            id,
            ...action,
            ...handler,
            destructive: "destructive" in action,
            shortcut:
              id === "rename" && (kind === "file" || kind === "folder")
                ? "F2"
                : undefined,
          },
        ];
      }),
    )
    .filter((group) => group.length > 0);
}

export function copyResourcePath(
  path: string,
  report: (message: string, error?: boolean) => void,
) {
  return async () => {
    try {
      await navigator.clipboard.writeText(path);
      report(`Copied path: ${path}`);
    } catch {
      report("Could not copy the path.", true);
    }
  };
}

export function resourcePathKey(path: string) {
  return path.normalize("NFC").toLowerCase();
}

export function resourceDestinations(
  path: string,
  folders: string[],
  files: string[],
) {
  const occupied = new Set([...folders, ...files].map(resourcePathKey));
  const parent = resourceParent(path);
  const leaf = path.split("/").at(-1)!;
  return ["", ...folders].filter(
    (folder) =>
      folder !== parent &&
      folder !== path &&
      !folder.startsWith(path + "/") &&
      !occupied.has(resourcePathKey(folder ? folder + "/" + leaf : leaf)),
  );
}
