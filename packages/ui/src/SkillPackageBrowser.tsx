import { useState } from "react";
import { Folder } from "lucide-react";
import type { SkillPackagePreview } from "@anything2context/core/file-preview";
import { Button } from "@/components/ui/button";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import { FilePreview } from "@/FilePreview";
import { previewFileIcon } from "@/file-preview-icon";
import { resourceParent } from "@/skill-resource-path";
import { useResource } from "@/workspace";

export function SkillPackageBrowser({
  urlFor,
  initialFile = "SKILL.md",
}: {
  urlFor: (file: string) => string;
  initialFile?: string;
}) {
  const [file, setFile] = useState(initialFile);
  const [refresh, setRefresh] = useState(0);
  const [tree, setTree] = useState<SkillPackagePreview>();
  const url = urlFor(file);
  const state = useResource<SkillPackagePreview>(url, refresh);
  if (state.data && state.data !== tree) setTree(state.data);
  return (
    <div className="grid min-w-0 gap-3 pt-3 sm:grid-cols-[11rem_minmax(0,1fr)]">
      {tree && (
        <div className="max-h-80 overflow-auto" aria-label="Package files">
          <SkillFiles
            files={tree.files}
            directories={tree.directories}
            current={file}
            open={setFile}
          />
        </div>
      )}
      <div className={tree ? "min-w-0" : "min-w-0 sm:col-span-2"}>
        <FilePreview
          data={state.data?.resource}
          url={url}
          loading={!state.data && !state.error}
          error={state.error}
          retry={() => setRefresh(refresh + 1)}
        />
      </div>
    </div>
  );
}

function SkillFiles({
  files,
  directories,
  current,
  open,
}: {
  files: string[];
  directories: string[];
  current: string;
  open: (path: string) => void;
}) {
  function tree(folder: string) {
    return (
      <ul className="flex min-w-0 flex-col gap-0.5">
        {directories
          .filter((path) => resourceParent(path) === folder)
          .map((path) => (
            <li key={path}>
              <Collapsible defaultOpen={current.startsWith(path + "/")}>
                <CollapsibleTrigger
                  render={
                    <Button
                      variant="ghost"
                      size="sm"
                      className="h-auto w-full justify-start text-left whitespace-normal wrap-anywhere"
                    />
                  }
                >
                  <Folder data-icon="inline-start" aria-hidden="true" />
                  {path.split("/").at(-1)}
                </CollapsibleTrigger>
                <CollapsibleContent className="border-l pl-2">
                  {tree(path)}
                </CollapsibleContent>
              </Collapsible>
            </li>
          ))}
        {files
          .filter((path) => resourceParent(path) === folder)
          .map((path) => {
            const Icon = previewFileIcon(path);
            return (
              <li key={path}>
                <Button
                  variant={path === current ? "secondary" : "ghost"}
                  size="sm"
                  className="h-auto w-full justify-start text-left"
                  aria-current={path === current ? "page" : undefined}
                  onClick={() => open(path)}
                >
                  <Icon data-icon="inline-start" />
                  <span className="break-all">{path.split("/").at(-1)}</span>
                </Button>
              </li>
            );
          })}
      </ul>
    );
  }
  return tree("");
}
