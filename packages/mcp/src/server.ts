import { McpServer } from "@modelcontextprotocol/server";
import { projectData } from "@/project-data";
import { registerProjectResources } from "@/resources/projects";
import { registerInstructionTool } from "@/tools/instructions";
import { registerContextTools } from "@/tools/contexts";
import { registerProjectTools } from "@/tools/projects";
import { toolRegistrar } from "@/tools/register";
import { registerSkillTools } from "@/tools/skills";
import { registerConversion } from "@/tools/conversion";

export function createServer(
  home: string,
  version: string,
  conversion?: {
    root: string;
    lifetime: AbortSignal;
    clientReview: boolean;
  },
) {
  const server = new McpServer({ name: "anything2context", version });
  const data = projectData(home);
  const tool = toolRegistrar(server);
  registerProjectTools(tool, data);
  registerContextTools(tool, data);
  registerInstructionTool(tool, home);
  registerSkillTools(tool, data);
  registerProjectResources(server, data);
  if (conversion)
    registerConversion(
      server,
      home,
      conversion.root,
      data,
      conversion.lifetime,
      conversion.clientReview,
    );
  return server;
}
