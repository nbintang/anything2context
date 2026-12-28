import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/lib/utils";
import { ContextRequestError, contextRequest } from "@/context-api";
import { managedApi } from "@/workspace";

const pageSize = 24;

export function VirtualSkillList<T extends { id: string }>({
  skills,
  grid,
  label,
  scrollRef,
  refreshInventory,
  renderSkill,
  compact = false,
}: {
  skills: { id: string; snapshot: string }[];
  grid: boolean;
  label: string;
  scrollRef: RefObject<HTMLDivElement | null>;
  refreshInventory: () => void;
  renderSkill: (skill: T) => ReactNode;
  compact?: boolean;
}) {
  const list = useRef<HTMLDivElement>(null);
  const [geometry, setGeometry] = useState({ width: 0, offset: 0 });
  const { width, offset } = geometry;
  const [limit, setLimit] = useState(pageSize);
  const [entries, setEntries] = useState<T[]>([]);
  const [attempt, setAttempt] = useState(0);
  const [error, setError] = useState<Error>();
  const visibleCount = entries.length;
  const requestBody =
    visibleCount < Math.min(limit, skills.length)
      ? JSON.stringify(
          skills
            .slice(visibleCount, limit)
            .map(({ id, snapshot }) => ({ id, snapshot })),
        )
      : undefined;
  useEffect(() => {
    if (!requestBody) return;
    const controller = new AbortController();
    void contextRequest<T[]>(managedApi("/inventory-page"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: requestBody,
      signal: controller.signal,
    })
      .then((page) => {
        if (!controller.signal.aborted)
          setEntries((current) => [...current, ...page]);
      })
      .catch((cause: Error) => {
        if (!controller.signal.aborted) setError(cause);
      });
    return () => controller.abort();
  }, [requestBody, attempt]);
  const columns =
    !grid || width < (compact ? 360 : 600) ? 1 : width < 1000 ? 2 : 3;
  const getItemKey = useCallback(
    (index: number) =>
      columns +
      ":" +
      skills
        .slice(index * columns, (index + 1) * columns)
        .map((skill) => skill.id)
        .join(","),
    [columns, skills],
  );
  const rowCount = Math.ceil(visibleCount / columns);
  const rows = useVirtualizer({
    count: rowCount,
    getScrollElement: () => scrollRef.current,
    scrollMargin: offset,
    getItemKey,
    estimateSize: () => (compact ? 57 : grid ? 180 : 128),
    overscan: 4,
  });

  const virtualRows = rows.getVirtualItems();
  const lastRow = virtualRows.at(-1)?.index;
  useEffect(() => {
    if (
      !requestBody &&
      lastRow === rowCount - 1 &&
      visibleCount < skills.length
    ) {
      setLimit((current) => (current === limit ? current + pageSize : current));
    }
  }, [lastRow, rowCount, visibleCount, skills.length, limit, requestBody]);

  useLayoutEffect(() => {
    const element = list.current;
    const viewport = scrollRef.current;
    if (!element || !viewport) return;
    const measure = () => {
      const { width, top } = element.getBoundingClientRect();
      const offset =
        top - viewport.getBoundingClientRect().top + viewport.scrollTop;
      setGeometry((current) =>
        current.width === width && current.offset === offset
          ? current
          : { width, offset },
      );
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    observer.observe(viewport);
    if (viewport.firstElementChild)
      observer.observe(viewport.firstElementChild);
    return () => observer.disconnect();
  }, [scrollRef]);

  return (
    <>
      <div
        ref={list}
        role="list"
        aria-label={label}
        className="relative min-w-0"
        style={{ height: rows.getTotalSize() }}
      >
        {virtualRows.map((row) => {
          const first = row.index * columns;
          return (
            <div
              key={row.key}
              ref={rows.measureElement}
              data-index={row.index}
              role="presentation"
              className={cn(
                "absolute inset-x-0 top-0 grid",
                compact ? "gap-2 pb-1" : grid ? "gap-4 pb-4" : "pb-2",
                columns === 2 && "grid-cols-2",
                columns === 3 && "grid-cols-3",
              )}
              style={{
                transform: `translateY(${row.start - offset}px)`,
              }}
            >
              {entries
                .slice(first, Math.min(first + columns, visibleCount))
                .map((skill, index) => (
                  <div
                    role="listitem"
                    aria-posinset={first + index + 1}
                    aria-setsize={skills.length}
                    className="min-w-0 [&>[data-slot=card]]:h-full"
                    key={skill.id}
                  >
                    {renderSkill(skill)}
                  </div>
                ))}
            </div>
          );
        })}
      </div>
      {error ? (
        <Alert variant="destructive">
          <AlertDescription>
            {error.message}
            {error instanceof ContextRequestError && error.status === 412 ? (
              <Button variant="outline" size="sm" onClick={refreshInventory}>
                Refresh inventory
              </Button>
            ) : (
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setError(undefined);
                  setAttempt((current) => current + 1);
                }}
              >
                Retry loading skills
              </Button>
            )}
          </AlertDescription>
        </Alert>
      ) : (
        requestBody && (
          <p
            role="status"
            className="flex items-center justify-center gap-2 py-3 text-sm text-muted-foreground"
          >
            <Spinner aria-hidden="true" />
            {visibleCount ? "Loading more skills…" : "Loading skills…"}
          </p>
        )
      )}
    </>
  );
}
