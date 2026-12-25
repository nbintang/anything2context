import { createInterface } from "node:readline";
import { Writable } from "node:stream";
import {
  createDashboardAuthStore,
  verifyDashboardPassword,
} from "@anything2context/storage";
import type { Io } from "./io.js";

export async function readDashboardSecret(prompt: string): Promise<string> {
  if (!process.stdin.isTTY || !process.stderr.isTTY)
    throw new Error("Password input requires an interactive terminal.");
  const output = new Writable({
    write(_chunk, _encoding, callback) {
      callback();
    },
  });
  const terminal = createInterface({
    input: process.stdin,
    output,
    terminal: true,
    historySize: 0,
  });
  process.stderr.write(prompt);
  try {
    return await new Promise<string>((resolve, reject) => {
      terminal.once("close", () =>
        reject(new Error("Password input cancelled.")),
      );
      terminal.once("SIGINT", () => terminal.close());
      terminal.question("", resolve);
    });
  } finally {
    terminal.close();
    process.stderr.write("\n");
  }
}

export async function runDashboardAuth(
  action: string | undefined,
  home: string,
  remote: boolean,
  io: Pick<Io, "stdout">,
  readSecret = readDashboardSecret,
) {
  const store = createDashboardAuthStore(home);
  const state = await store.read();
  switch (action) {
    case "status":
      io.stdout(
        `Dashboard access: ${remote ? "remote" : "local"}\nPassword protection: ${state.enabled ? "enabled" : "disabled"}\nPassword: ${state.password ? "configured" : "unset"}\nSession duration: ${state.sessionMinutes} minutes\n`,
      );
      return 0;
    case "set-password":
    case "change-password":
    case "reset-password": {
      if (action === "set-password" && state.password)
        throw new Error(
          "Password already configured. Use change-password or reset-password.",
        );
      if (
        action === "change-password" &&
        !(await verifyDashboardPassword(
          state,
          await readSecret("Current password: "),
        ))
      )
        throw new Error("Invalid password.");
      const password = await readSecret("New password: ");
      if (password !== (await readSecret("Confirm password: ")))
        throw new Error("Passwords must match.");
      await store.setPassword(state, password);
      io.stdout("Dashboard password saved. Previous sessions revoked.\n");
      return 0;
    }
    case "enable":
      if (remote && !state.password)
        throw new Error("Use a2c auth set-password to prepare remote access.");
      if (!state.enabled) await store.update(state, { enabled: true });
      io.stdout(
        state.password
          ? "Password protection enabled.\n"
          : "Open the local Web UI to set a dashboard password.\n",
      );
      return 0;
    case "disable":
      if (remote)
        throw new Error("Remote access requires password protection.");
      if (state.enabled) await store.update(state, { enabled: false });
      io.stdout(
        "Local password protection disabled. Previous sessions revoked.\n",
      );
      return 0;
    case "revoke-sessions":
      await store.update(state, {});
      io.stdout("Dashboard sessions revoked.\n");
      return 0;
    default:
      throw new Error(
        "Use a2c auth status | set-password | change-password | reset-password | enable | disable | revoke-sessions.",
      );
  }
}
