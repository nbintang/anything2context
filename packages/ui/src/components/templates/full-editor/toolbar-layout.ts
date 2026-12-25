import type { KeyboardEvent } from "react";
import type { Editor } from "@tiptap/react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";

export function useToolbarLayout(editor: Editor) {
  const slot = useRef<HTMLDivElement>(null);
  const toolbar = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(Infinity);
  const [dock, setDock] = useState<"header" | "keyboard">();

  useLayoutEffect(() => {
    const element = slot.current!;
    const measure = () => setWidth(element.clientWidth);
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    measure();
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const viewport = window.visualViewport;
    const touch = window.matchMedia("(pointer: coarse)");
    if (!viewport) return;
    const projectHeader = slot.current
      ?.closest('section[aria-label="Skill editor"]')
      ?.querySelector("[data-project-skill-header]");
    const editorSurface = slot.current?.closest(".full-editor");
    let editorEngaged = false;
    const update = () => {
      const element = slot.current;
      if (!element) return;
      const active = document.activeElement;
      if (editor.view.dom.contains(active)) editorEngaged = true;
      const keyboard =
        touch.matches &&
        Math.abs(viewport.scale - 1) < 0.01 &&
        window.innerHeight - viewport.height > 120;
      if (!keyboard) editorEngaged = editor.view.dom.contains(active);
      const rect = element.getBoundingClientRect();
      const headerBottom = projectHeader?.getBoundingClientRect().bottom;
      const belowHeader =
        headerBottom !== undefined &&
        rect.top < headerBottom &&
        (editorSurface?.getBoundingClientRect().bottom ?? 0) >
          headerBottom + element.offsetHeight;
      const nextDock = keyboard && editorEngaged ? "keyboard"
        : belowHeader ? "header" : undefined;
      element.style.setProperty(
        "--editor-dock-left",
        `${Math.max(rect.left, viewport.offsetLeft)}px`,
      );
      element.style.setProperty(
        "--editor-dock-width",
        `${Math.min(rect.width, viewport.width)}px`,
      );
      element.style.setProperty(
        "--editor-dock-top",
        `${nextDock === "header" ? headerBottom : viewport.offsetTop + viewport.height}px`,
      );
      setDock(nextDock);
    };
    viewport.addEventListener("resize", update);
    viewport.addEventListener("scroll", update);
    window.addEventListener("resize", update);
    window.addEventListener("scroll", update, true);
    document.addEventListener("focusin", update);
    const headerObserver = projectHeader && new ResizeObserver(update);
    if (projectHeader && headerObserver) headerObserver.observe(projectHeader);
    update();
    return () => {
      viewport.removeEventListener("resize", update);
      viewport.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
      window.removeEventListener("scroll", update, true);
      document.removeEventListener("focusin", update);
      headerObserver?.disconnect();
    };
  }, [editor]);

  return { slot, toolbar, width, dock };
}

export function moveToolbarFocus(event: KeyboardEvent<HTMLElement>) {
  if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
  const target = event.target;
  const buttons = [
    ...event.currentTarget.querySelectorAll<HTMLButtonElement>(
      "button:not(:disabled)",
    ),
  ];
  const index = buttons.findIndex((button) => button === target);
  if (index < 0) return;
  const next =
    event.key === "Home"
      ? 0
      : event.key === "End"
        ? buttons.length - 1
        : (index + (event.key === "ArrowRight" ? 1 : -1) + buttons.length) %
          buttons.length;
  event.preventDefault();
  buttons[next]?.focus();
}
