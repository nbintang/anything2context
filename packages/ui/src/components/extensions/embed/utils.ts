import type { EmbedKind } from "./types";

const EXTENSIONS: Record<Exclude<EmbedKind, "youtube">, RegExp> = {
  audio: /\.(?:mp3|wav|ogg|oga|m4a|aac|flac|opus)$/i,
  image: /\.(?:png|jpe?g|gif|webp|avif|svg|bmp)$/i,
  video: /\.(?:mp4|webm|ogv|mov|m4v)$/i,
};

export const getYouTubeId = (url: string): string | null => {
  const parsed = URL.parse(url);
  if (!parsed) return null;
  const host = parsed.hostname;
  const [, first, second] = parsed.pathname.split("/");
  const id =
    host === "youtu.be"
      ? first
      : [
            "youtube.com",
            "www.youtube.com",
            "m.youtube.com",
            "www.youtube-nocookie.com",
            "youtube-nocookie.com",
          ].includes(host)
        ? first === "watch"
          ? parsed.searchParams.get("v")
          : ["embed", "shorts", "live"].includes(first ?? "")
            ? second
            : null
        : null;
  return id && /^[\w-]{11}$/.test(id) ? id : null;
};

export const parseEmbedUrl = (value: string): string | null => {
  try {
    const url = new URL(value.trim());
    return url.protocol === "https:" && !url.username && !url.password
      ? url.toString()
      : null;
  } catch {
    return null;
  }
};

export const detectEmbedKind = (url: string): EmbedKind | null => {
  if (getYouTubeId(url)) {
    return "youtube";
  }
  const { pathname } = new URL(url);
  for (const [kind, pattern] of Object.entries(EXTENSIONS)) {
    if (pattern.test(pathname)) {
      return kind as EmbedKind;
    }
  }
  return null;
};
