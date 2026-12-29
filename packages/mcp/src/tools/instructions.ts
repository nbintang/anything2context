import { instructionForAgent } from "@anything2context/core";
import { z } from "zod";
import {
  findRegisteredProject,
  instructionStore,
} from "@anything2context/storage";
import { ReadError } from "@/project-data";
import type { RegisterTool } from "@/tools/register";
import { projectId } from "@/tools/projects";

const file = z.object({
  path: z.string(),
  agentIds: z.array(z.string()),
  scope: z.enum(["root", "directory"]),
  format: z.enum(["markdown", "mdc"]),
});

export function registerInstructionTool(tool: RegisterTool, home: string) {
  tool(
    "get_project_instructions",
    "List a registered project's native agent instructions or read one listed path. Use agent to focus the inventory.",
    z.strictObject({
      projectId,
      path: z.string().min(1).max(1024).optional(),
      agent: z.string().max(40).optional(),
      offset: z.number().int().min(0).max(20000).optional(),
    }),
    z.object({
      files: z.array(file).optional(),
      nextOffset: z.number().optional(),
      gaps: z.array(z.string()).optional(),
      instruction: file.extend({ content: z.string() }).optional(),
    }),
    async ({ projectId, path, agent, offset = 0 }) => {
      const project = await findRegisteredProject(home, { id: projectId });
      if (!project?.available)
        throw new ReadError(
          "project_unavailable",
          "Choose an available registered project.",
        );
      const store = await instructionStore(home, project.path);
      if (path) {
        const doc = await store.read(path, true).catch(() => {
          throw new ReadError(
            "instruction_unavailable",
            "The instruction is unavailable for this project.",
          );
        });
        if (agent && !doc.agentIds.includes(agent))
          throw new ReadError(
            "instruction_unavailable",
            "The instruction is unavailable for this agent.",
          );
        return {
          instruction: { ...doc, content: instructionForAgent(doc.content) },
        };
      }
      const inventory = await store.list(true);
      const files = agent
        ? inventory.files.filter((file) => file.agentIds.includes(agent))
        : inventory.files;
      const visible = [];
      for (const item of files.slice(offset, offset + 40)) {
        if (await store.read(item.path, true).catch(() => undefined))
          visible.push(item);
      }
      return {
        files: visible,
        nextOffset: offset + 40 < files.length ? offset + 40 : undefined,
        gaps: inventory.gaps,
      };
    },
  );
}
