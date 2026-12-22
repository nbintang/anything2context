import { Folder, FolderUp } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";

export function SkillFolderBrowser({
  folders,
  busy,
  browse,
}: {
  folders: { directory: string; parent: string; children: string[] };
  busy: boolean;
  browse: (path: string) => void;
}) {
  return (
    <ScrollArea className="rounded-md border [&>[data-slot=scroll-area-viewport]]:max-h-40">
      <div className="flex min-w-0 flex-col p-2">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="justify-start"
          disabled={busy || folders.parent === folders.directory}
          onClick={() => browse(folders.parent)}
        >
          <FolderUp data-icon="inline-start" /> Parent Folder
        </Button>
        {folders.children.map((path) => (
          <Button
            key={path}
            type="button"
            variant="ghost"
            size="sm"
            className="justify-start"
            disabled={busy}
            onClick={() => browse(path)}
          >
            <Folder data-icon="inline-start" />
            <span className="truncate">{path.split(/[\\/]/).at(-1)}</span>
          </Button>
        ))}
      </div>
    </ScrollArea>
  );
}
