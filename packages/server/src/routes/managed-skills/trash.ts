import { Hono } from "hono";
import {
  changeMySkill,
  listMySkillTrash,
  restoreMySkill,
} from "@anything2context/storage";
import { bad, jsonLimit } from "@/routes/managed-skills/validation";
export function registerTrash(api: Hono, home: string) {
  api.get("/trash", async (c) => c.json(await listMySkillTrash(home)));
  for (const method of ["post", "put"] as const) {
    api[method]("/action", jsonLimit, async (c) => {
      const input = await c.req.json().catch(() => null);
      if (
        typeof input?.name !== "string" ||
        ![
          "rename",
          "duplicate",
          "trash",
          "file",
          "folder",
          "move",
          "remove",
          "copy",
          "restore",
        ].includes(input.operation) ||
        (input.from !== undefined && typeof input.from !== "string") ||
        (input.to !== undefined && typeof input.to !== "string") ||
        (method === "put" && (typeof input.token !== "string" || !input.token))
      )
        bad();
      const token = method === "put" ? input.token : undefined;
      return c.json(
        input.operation === "restore"
          ? await restoreMySkill(home, input.name, token)
          : await changeMySkill(
              home,
              input.name,
              input.operation,
              input.from,
              input.to,
              token,
            ),
      );
    });
  }
}
