import { contextEnvironment } from "@anything2context/storage";
import { isIP, SocketAddress } from "node:net";

export type DashboardAccess = { bind: string; origin?: string; proxy?: string };

export function address(value: string) {
  if (isIP(value) === 6) {
    const normalized = new SocketAddress({ address: value, family: "ipv6" })
      .address;
    const mapped = /^::ffff:([0-9a-f]+):([0-9a-f]+)$/.exec(normalized);
    if (mapped) {
      const high = parseInt(mapped[1]!, 16),
        low = parseInt(mapped[2]!, 16);
      return [high >> 8, high & 255, low >> 8, low & 255].join(".");
    }
    return normalized.replace(/^::ffff:(?=\d+\.)/, "");
  }
  return value;
}

export function dashboardAccess(
  env: NodeJS.ProcessEnv = process.env,
): DashboardAccess {
  const bind = contextEnvironment("BIND", env) ?? "127.0.0.1";
  const remoteOrigin = contextEnvironment("PUBLIC_ORIGIN", env);
  const proxy = contextEnvironment("TRUSTED_PROXY", env);
  if (bind === "127.0.0.1" && !remoteOrigin && !proxy) return { bind };
  const url = URL.canParse(remoteOrigin ?? "")
    ? new URL(remoteOrigin!)
    : undefined;
  if (
    !isIP(bind) ||
    !url ||
    url.protocol !== "https:" ||
    url.href !== url.origin + "/" ||
    !proxy ||
    !isIP(proxy) ||
    ["0.0.0.0", "::"].includes(address(proxy))
  ) {
    throw new Error(
      "Remote UI requires an HTTPS A2C_PUBLIC_ORIGIN and a single A2C_TRUSTED_PROXY IP.",
    );
  }
  return { bind, origin: url.origin, proxy: address(proxy) };
}

export const statusPath = "/api/auth/status";
const publicAuth = new Set([statusPath, "/api/auth/login", "/api/auth/setup"]);

export function allowsHost(
  url: URL,
  host: string | undefined,
  peer: string | undefined,
  publicUrl: URL | "" | undefined,
  proxy?: string,
) {
  return publicUrl
    ? host === publicUrl.host &&
        url.hostname === publicUrl.hostname &&
        peer === proxy
    : url.hostname === "127.0.0.1" && (!host || host === url.host);
}

export function allowsOrigin(
  origin: string | undefined,
  site: string | undefined,
  ownOrigin: string,
  method: string,
  path: string,
  enabled: boolean,
) {
  const mutation = !["GET", "HEAD", "OPTIONS"].includes(method);
  return !(
    (origin && origin !== ownOrigin) ||
    (site && site !== "same-origin" && site !== "none") ||
    (mutation &&
      (enabled || path.startsWith("/api/auth/")) &&
      origin !== ownOrigin)
  );
}

export function allowsAnonymous(path: string) {
  return publicAuth.has(path) || path === "/login";
}
