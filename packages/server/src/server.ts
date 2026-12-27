import { serve } from "@hono/node-server";
import {
  resolveContextHome,
  createDashboardAuthStore,
} from "@anything2context/storage";
import { createApp } from "@/app";
import { dashboardAccess } from "@/auth/access";
export async function startUiServer(
  contextHome: string,
  uiRoot: string,
  port: number,
  access = dashboardAccess(),
  version = "development",
) {
  if (access.bind !== "127.0.0.1" && !access.origin)
    throw new Error("Local UI must bind to 127.0.0.1.");
  if (access.origin) {
    const state = await createDashboardAuthStore(
      resolveContextHome(contextHome),
    ).read();
    if (!state.enabled || !state.password)
      throw new Error(
        "Set a dashboard password with a2c auth set-password before starting remote UI.",
      );
  }
  const app = createApp(contextHome, uiRoot, access, version);
  return new Promise<number>((resolve, reject) => {
    const server = serve(
      { fetch: app.fetch, hostname: access.bind, port },
      (info) => {
        server.off("error", reject);
        resolve(info.port);
      },
    );
    server.once("error", reject);
  });
}
