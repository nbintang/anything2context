export function skillSourceLabel(source: string) {
  if (source === ".agents" || source === ".agents/skills") return "Agents";
  if (source === ".claude" || source === ".claude/skills") return "Claude";
  return source;
}

export function skillSourceOption(path: string) {
  const label = skillSourceLabel(path);
  return { value: path, label, badge: label !== path };
}
