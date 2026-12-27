import { useEffect, useState } from "react";
import type { WorkspaceActivity } from "@anything2context/core";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";

const descriptions: Record<WorkspaceActivity["kind"], string> = {
  "context-created": "Context document created",
  "context-updated": "Context document updated",
  "context-deleted": "Context document deleted",
  "skill-imported": "Skill imported",
  "skill-activated": "Skill activated",
  "skill-deactivated": "Skill deactivated",
  "project-initialized": "Project initialized",
  "validation-completed": "Context validation completed",
};

const relative = new Intl.RelativeTimeFormat("en", { numeric: "auto" });

function timeAgo(timestamp: number, now: number) {
  const minutes = Math.floor(Math.max(0, now - timestamp) / 60_000);
  if (minutes === 0) return "Just now";
  if (minutes < 60) return relative.format(-minutes, "minute");
  if (minutes < 1440) return relative.format(-Math.floor(minutes / 60), "hour");
  return relative.format(-Math.floor(minutes / 1440), "day");
}

export function RecentActivity({
  events,
  loading,
  unavailable,
}: {
  events: WorkspaceActivity[];
  loading: boolean;
  unavailable: boolean;
}) {
  const [now, setNow] = useState(Date.now);
  const hasEvents = events.length > 0;
  useEffect(() => {
    if (!hasEvents) return;
    const timer = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, [hasEvents]);
  return (
    <section
      className="flex flex-col gap-3"
      aria-labelledby="recent-activity-heading"
    >
      <h2 id="recent-activity-heading" className="text-base font-semibold">
        Recent activity
      </h2>
      <Card className="gap-0 py-0">
        <CardContent className="px-0">
          {hasEvents ? (
            <ol className="divide-y">
              {events.map((event) => (
                <li key={event.id} className="flex items-start gap-3 px-4 py-3">
                  <span
                    aria-hidden="true"
                    className="mt-2 size-1.5 shrink-0 rounded-full bg-primary"
                  />
                  <div className="grid min-w-0 flex-1 gap-x-4 gap-y-1 sm:grid-cols-[minmax(0,1fr)_auto]">
                    <span className="text-sm font-medium">
                      {descriptions[event.kind]}
                    </span>
                    <span className="break-words text-xs text-muted-foreground">
                      {event.project?.name ?? "Workspace"}
                      {event.subject && <> · {event.subject}</>}
                    </span>
                    <time
                      className="text-xs text-muted-foreground sm:col-start-2 sm:row-start-1 sm:self-center"
                      dateTime={new Date(event.timestamp).toISOString()}
                      title={new Date(event.timestamp).toLocaleString()}
                    >
                      {timeAgo(event.timestamp, now)}
                    </time>
                  </div>
                </li>
              ))}
            </ol>
          ) : loading ? (
            <div className="flex flex-col gap-2 px-4 py-3" role="status">
              <span className="sr-only">Loading recent activity</span>
              <Skeleton className="h-4 w-36" />
              <Skeleton className="h-3 w-24" />
            </div>
          ) : (
            <p className="px-4 py-3 text-sm text-muted-foreground">
              {unavailable
                ? "Recent activity is unavailable."
                : "No recent activity yet."}
            </p>
          )}
        </CardContent>
      </Card>
    </section>
  );
}
