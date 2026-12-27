import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import type { DetectedPackage } from "@/AgentSources";

export function AgentSkillDetails({
  item,
  agents,
  review,
  reviewDisabled,
  preview,
  view,
}: {
  item: DetectedPackage;
  agents: string;
  review?: () => void;
  reviewDisabled: boolean;
  preview: () => void;
  view?: () => void;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-4 p-4">
      <div className="flex flex-col gap-2">
        <h3 className="text-lg leading-tight font-semibold tracking-tight [overflow-wrap:anywhere]">
          {item.name}
        </h3>
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          <span className="[overflow-wrap:anywhere]">{item.sourceName}</span>
          <Badge variant="outline">{item.importStatus}</Badge>
          {item.validation === "invalid" && (
            <Badge variant="destructive">Invalid package</Badge>
          )}
        </div>
      </div>
      <p className="text-sm whitespace-pre-wrap [overflow-wrap:anywhere]">
        {item.description || "No description available."}
      </p>
      <Separator />
      <dl className="flex flex-col gap-3 text-sm">
        {agents && (
          <div className="flex flex-col gap-1">
            <dt className="text-xs text-muted-foreground">Used by</dt>
            <dd>{agents}</dd>
          </div>
        )}
        {(item.fileCount !== undefined || item.bytes !== undefined) && (
          <div className="flex flex-col gap-1">
            <dt className="text-xs text-muted-foreground">Package</dt>
            <dd>
              {[
                item.fileCount === undefined
                  ? ""
                  : `${item.fileCount} ${item.fileCount === 1 ? "file" : "files"}`,
                item.bytes === undefined
                  ? ""
                  : `${item.bytes.toLocaleString()} bytes`,
              ]
                .filter(Boolean)
                .join(" · ")}
            </dd>
          </div>
        )}
        {item.modified && (
          <div className="flex flex-col gap-1">
            <dt className="text-xs text-muted-foreground">Last modified</dt>
            <dd>
              <time dateTime={item.modified}>
                {new Date(item.modified).toLocaleDateString()}
              </time>
            </dd>
          </div>
        )}
        <div className="flex flex-col gap-1">
          <dt className="text-xs text-muted-foreground">Source location</dt>
          <dd className="rounded-md bg-muted/50 p-2">
            <code className="text-xs [overflow-wrap:anywhere]">
              {item.path}
            </code>
          </dd>
        </div>
      </dl>
      <div className="flex flex-wrap items-center gap-2">
        {review && (
          <Button disabled={reviewDisabled} onClick={review}>
            Review Import
          </Button>
        )}
        {view && <Button onClick={view}>View in My Skills</Button>}
        <Button variant="outline" onClick={preview}>
          Preview
        </Button>
      </div>
    </div>
  );
}
