import {
  ProtocolError,
  ProtocolErrorCode,
  ResourceNotFoundError,
  ResourceTemplate,
  type McpServer,
} from "@modelcontextprotocol/server";
import type { z } from "zod";
import type { ProjectData } from "@/project-data";
import { encode, report } from "@/responses";
import { context } from "@/tools/contexts";
import { overview, projectInput } from "@/tools/projects";
import { skillInput, skillPackage, skills } from "@/tools/skills";

const mimeType = "application/json";

export function registerProjectResources(server: McpServer, data: ProjectData) {
  const base = "a2c://projects";
  function resource<I extends z.ZodObject, O extends z.ZodObject>(
    name: string,
    pattern: string,
    input: I,
    output: O,
    read: (args: z.output<I>) => Promise<z.input<O>>,
    enumerate: (
      projectId: string,
    ) => Promise<{ uri: string; name: string; mimeType: string }[]>,
  ) {
    server.registerResource(
      name,
      new ResourceTemplate(base + pattern, {
        list: async () => {
          try {
            const { projects } = await data.list();
            const resources = [];
            for (const project of projects)
              if (project.available)
                resources.push(...(await enumerate(project.id)));
            encode(resources);
            return { resources };
          } catch (error) {
            const { code, message } = report(error, "resources/list");
            throw new ProtocolError(ProtocolErrorCode.InternalError, message, {
              code,
            });
          }
        },
      }),
      { mimeType },
      async (uri, vars) => {
        const args = input.safeParse(vars);
        if (!args.success)
          throw new ProtocolError(
            ProtocolErrorCode.InvalidParams,
            "Invalid resource identifier.",
          );
        try {
          const text = encode(output.parse(await read(args.data)));
          return { contents: [{ uri: uri.href, mimeType, text }] };
        } catch (error) {
          const { code, message } = report(error, "resources/read");
          if (code === "project_not_found" || code === "skill_not_found")
            throw new ResourceNotFoundError(uri.href, message);
          const status =
            code === "storage_error"
              ? ProtocolErrorCode.InternalError
              : ProtocolErrorCode.InvalidParams;
          throw new ProtocolError(status, message, { code });
        }
      },
    );
  }

  const perProject = (suffix: string, name: string) => async (id: string) => [
    { uri: `${base}/${id}/${suffix}`, name: `${name} (${id})`, mimeType },
  ];
  resource(
    "Project overview",
    "/{projectId}/overview",
    projectInput,
    overview,
    data.overview,
    perProject("overview", "Project overview"),
  );
  resource(
    "Resolved context",
    "/{projectId}/context",
    projectInput,
    context,
    data.resolved,
    perProject("context", "Resolved context"),
  );
  resource(
    "Project skills",
    "/{projectId}/skills",
    projectInput,
    skills,
    data.inventory,
    perProject("skills", "Project skills"),
  );
  resource(
    "Skill package",
    "/{projectId}/skills/{skillId}",
    skillInput,
    skillPackage,
    data.read,
    async (id) => {
      try {
        const { skills } = await data.inventory({ projectId: id });
        return skills.map((skill) => ({
          uri: `${base}/${id}/skills/${skill.id}`,
          name: `${skill.name} (${id})`,
          mimeType,
        }));
      } catch (error) {
        report(error, "list skill resources");
        return [];
      }
    },
  );
}
