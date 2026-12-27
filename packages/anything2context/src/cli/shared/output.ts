import pc from "picocolors";

const tones = {
  success: "green",
  error: "red",
  warning: "yellow",
  info: "cyan",
  muted: "dim",
  heading: "bold",
  label: "bold",
} as const;

export function style(
  stream: NodeJS.WriteStream,
  tone: keyof typeof tones,
  text: string,
): string {
  const { NO_COLOR, FORCE_COLOR, TERM } = process.env;
  const enabled =
    !NO_COLOR &&
    FORCE_COLOR !== "0" &&
    (Boolean(FORCE_COLOR) || (Boolean(stream.isTTY) && TERM !== "dumb"));
  return pc.createColors(enabled)[tones[tone]](text);
}
