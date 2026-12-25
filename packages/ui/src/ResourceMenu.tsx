import {
  useId,
  useState,
  Fragment,
  type HTMLAttributes,
  type ReactElement,
  type ReactNode,
} from "react";
import { Menu } from "@base-ui/react/menu";
import { Ellipsis } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  resolveResourceActions,
  resourceMenuItemClass,
  type ResourceHandlers,
  type ResourceMenuKind,
} from "./resource-actions";

export function ResourceMenu({
  kind,
  name,
  handlers,
  trigger = <Button variant="ghost" size="icon-sm" />,
  label = `Actions for ${name}`,
  tabIndex,
  align = "end",
  showHeader = true,
  sort,
  children,
}: {
  kind: ResourceMenuKind;
  name: string;
  handlers: ResourceHandlers;
  trigger?: ReactElement;
  label?: string;
  tabIndex?: number;
  align?: "start" | "end";
  showHeader?: boolean;
  sort?: ReactNode;
  children?: (
    row: Pick<HTMLAttributes<HTMLElement>, "onContextMenu" | "onKeyDown">,
    trigger: ReactNode,
  ) => ReactNode;
}) {
  const id = useId();
  const [handle] = useState(() => Menu.createHandle());
  const [point, setPoint] = useState<DOMRect>();
  const [returnFocus, setReturnFocus] = useState<HTMLElement | null>(null);
  const groups = resolveResourceActions(kind, handlers);
  const rename = groups.flat().find((action) => action.shortcut === "F2");
  const button = (
    <DropdownMenuTrigger
      id={id}
      render={trigger}
      aria-label={label}
      tabIndex={tabIndex}
      onPointerDown={() => {
        setPoint(undefined);
        setReturnFocus(null);
      }}
      onKeyDown={() => {
        setPoint(undefined);
        setReturnFocus(null);
      }}
      onClick={(event) => event.stopPropagation()}
    >
      <Ellipsis aria-hidden="true" />
    </DropdownMenuTrigger>
  );
  return (
    <DropdownMenu handle={handle}>
      {children
        ? children(
            {
              onContextMenu(event) {
                const target = event.target as HTMLElement;
                if (
                  event.defaultPrevented ||
                  target.closest("input, textarea, select, [contenteditable]")
                )
                  return;
                if (!event.currentTarget.contains(target)) return;
                event.preventDefault();
                event.stopPropagation();
                setReturnFocus(
                  target.closest<HTMLElement>("button, a, [tabindex]") ??
                    event.currentTarget.querySelector<HTMLElement>(
                      "button, a, [tabindex]",
                    ),
                );
                setPoint(
                  event.clientX || event.clientY
                    ? new DOMRect(event.clientX, event.clientY)
                    : undefined,
                );
                handle.open(id);
              },
              onKeyDown(event) {
                const target = event.target as HTMLElement;
                if (
                  event.defaultPrevented ||
                  !event.currentTarget.contains(target) ||
                  target.closest("input, textarea, select, [contenteditable]")
                )
                  return;
                if (event.key === "F2" && rename && !rename.disabled) {
                  event.preventDefault();
                  rename.run();
                } else if (
                  event.key === "ContextMenu" ||
                  (event.key === "F10" && event.shiftKey)
                ) {
                  event.preventDefault();
                  setReturnFocus(target);
                  setPoint(undefined);
                  handle.open(id);
                }
              },
            },
            groups.length ? button : null,
          )
        : button}
      {!!groups.length && (
        <DropdownMenuContent
          align={point ? "start" : align}
          anchor={point ? { getBoundingClientRect: () => point } : undefined}
          finalFocus={() => returnFocus ?? true}
          onClick={(event) => event.stopPropagation()}
          aria-label={label}
          className="w-56 max-w-(--available-width)"
        >
          {showHeader && (
            <>
              <DropdownMenuGroup>
                <DropdownMenuLabel className="truncate px-2" title={name}>
                  {name}
                </DropdownMenuLabel>
                {kind === "entryPoint" && (
                  <p className="px-2 pb-1 text-xs text-muted-foreground">
                    Required entry point
                  </p>
                )}
              </DropdownMenuGroup>
              <DropdownMenuSeparator />
            </>
          )}
          {groups.map((group, index) => (
            <Fragment key={group[0].id}>
              {index > 0 && <DropdownMenuSeparator />}
              <DropdownMenuGroup>
                {group.map(
                  ({
                    id,
                    label,
                    icon: Icon,
                    run,
                    disabled,
                    destructive,
                    shortcut,
                  }) =>
                    id === "sort" ? (
                      <Fragment key={id}>{sort}</Fragment>
                    ) : (
                      <DropdownMenuItem
                        key={id}
                        data-resource-action={id}
                        className={cn(
                          resourceMenuItemClass,
                          shortcut && "pr-2",
                        )}
                        variant={destructive ? "destructive" : "default"}
                        disabled={disabled}
                        onClick={run}
                        aria-keyshortcuts={shortcut}
                      >
                        <Icon aria-hidden="true" />
                        {label}
                        {shortcut && (
                          <DropdownMenuShortcut aria-hidden="true">
                            {shortcut}
                          </DropdownMenuShortcut>
                        )}
                      </DropdownMenuItem>
                    ),
                )}
              </DropdownMenuGroup>
            </Fragment>
          ))}
        </DropdownMenuContent>
      )}
    </DropdownMenu>
  );
}
