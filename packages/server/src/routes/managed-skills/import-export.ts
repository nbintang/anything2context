import type { Context, Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import {
  exportManagedSkills,
  maxProjectImportBytes,
  type ImportDecision,
} from "@anything2context/storage";
import { bad, jsonLimit } from "@/routes/managed-skills/validation";
import type { ImportSource, SkillImportService } from "@/services/skill-import";
import { skillFileRequest, skillFileResponse } from "@/shared/skill-file";

async function importSource(c: Context): Promise<ImportSource> {
  if (c.req.header("content-type") === "application/zip")
    return {
      type: "archive",
      archive: new Uint8Array(await c.req.arrayBuffer()),
    };
  const input = await c.req.json().catch(() => null);
  if (
    input?.type === "agent-sources" &&
    Array.isArray(input.ids) &&
    input.ids.every((id: unknown) => typeof id === "string") &&
    (input.projectId === undefined || typeof input.projectId === "string")
  )
    return {
      type: "agent-sources",
      ids: input.ids,
      projectId: input.projectId,
    };
  if (input?.type === "registry") {
    if (typeof input.id !== "string" || typeof input.commit !== "string")
      bad("Invalid catalog package reference.");
    return { type: "registry", id: input.id, commit: input.commit };
  }
  if (input?.type === "folder" && typeof input.path === "string")
    return { type: "folder", path: input.path };
  if (
    input?.type !== "github" ||
    typeof input.url !== "string" ||
    (input.kind !== undefined &&
      !["branch", "tag", "commit"].includes(input.kind)) ||
    (input.ref !== undefined && typeof input.ref !== "string") ||
    (input.directory !== undefined && typeof input.directory !== "string")
  )
    bad();
  return input;
}

export function registerImportExport(
  api: Hono,
  home: string,
  imports: SkillImportService,
) {
  api.post("/export", jsonLimit, async (c) => {
    const input = await c.req.json().catch(() => null);
    if (
      !input ||
      (input.names !== undefined &&
        (!Array.isArray(input.names) ||
          input.names.length > 5000 ||
          input.names.some((name: unknown) => typeof name !== "string")))
    )
      bad();
    const { zip, omitted } = await exportManagedSkills(
      home,
      input.names,
      input.includeProvenance === true,
    );
    c.header("Content-Type", "application/zip");
    c.header(
      "Content-Disposition",
      'attachment; filename="anything2context-skills.zip"',
    );
    c.header("X-Contextant-Omitted", String(omitted.length));
    return c.body(new Uint8Array(zip));
  });
  api.post(
    "/import",
    bodyLimit({ maxSize: maxProjectImportBytes }),
    async (c) => c.json(await imports.preview(() => importSource(c))),
  );
  api.delete("/import", (c) => {
    imports.discardPreview(c.req.query("id"));
    return c.json({ discarded: true });
  });
  api.get("/import/resource", (c) => {
    const { id, candidate } = c.req.query();
    if (!id || !candidate) bad("Choose an import candidate.");
    return skillFileResponse(
      c,
      imports.resource(id, candidate, skillFileRequest(c)),
    );
  });
  api.put("/import", jsonLimit, async (c) => {
    const input = await c.req.json().catch(() => null);
    if (
      typeof input?.id !== "string" ||
      typeof input.token !== "string" ||
      !Array.isArray(input.decisions) ||
      input.decisions.length > 5000 ||
      input.decisions.some(
        (decision: ImportDecision) =>
          !decision ||
          typeof decision.id !== "string" ||
          !["skip", "import", "overwrite", "duplicate"].includes(
            decision.action,
          ) ||
          (decision.name !== undefined && typeof decision.name !== "string"),
      )
    )
      bad();
    return c.json(await imports.apply(input));
  });
}
