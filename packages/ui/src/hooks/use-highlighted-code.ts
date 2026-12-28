import { useEffect, useMemo, useState } from "react";
import type { loadHighlighter } from "@/lib/highlighter";

export function useHighlightedCode(code: string, language?: string | null) {
  const [loaded, setLoaded] = useState<{
    language: string;
    highlighter: Awaited<ReturnType<typeof loadHighlighter>>;
  }>();
  useEffect(() => {
    if (!language) return;
    let cancelled = false;
    void import("@/lib/highlighter")
      .then(({ loadHighlighter }) => loadHighlighter(language))
      .then((highlighter) => {
        if (!cancelled) setLoaded({ language, highlighter });
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [language]);

  const highlighter =
    loaded?.language === language ? loaded?.highlighter : null;
  return useMemo(() => {
    try {
      return highlighter?.highlight(code).lines;
    } catch {
      return undefined;
    }
  }, [code, highlighter]);
}
