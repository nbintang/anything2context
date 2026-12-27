import { randomBytes } from "node:crypto";
import type { createDashboardAuthStore } from "@anything2context/storage";

export type AuthStore = ReturnType<typeof createDashboardAuthStore>;
export type AuthState = Awaited<ReturnType<AuthStore["read"]>>;
type Session = { revision: string; expiresAt: number };

export function createSessions() {
  const sessions = new Map<string, Session>();

  function remove(token?: string) {
    if (token) sessions.delete(token);
  }

  function start(state: AuthState, previous?: string) {
    remove(previous);
    const token = randomBytes(32).toString("base64url");
    const maxAge = state.sessionMinutes * 60;
    if (sessions.size >= 64) sessions.delete(sessions.keys().next().value!);
    sessions.set(token, {
      revision: state.revision,
      expiresAt: Date.now() + maxAge * 1000,
    });
    return { token, maxAge };
  }

  function read(state: AuthState, token?: string) {
    const now = Date.now();
    for (const [id, entry] of sessions)
      if (entry.expiresAt <= now) sessions.delete(id);
    const entry = token ? sessions.get(token) : undefined;
    return entry?.revision === state.revision ? entry : undefined;
  }

  return { start, read, remove, clear: () => sessions.clear() };
}
export type Sessions = ReturnType<typeof createSessions>;
