import { McpServer } from "@modelcontextprotocol/server";
import { projectData } from "@/project-data";
import { registerProjectResources } from "@/resources/projects";
import { registerContextTools } from "@/tools/contexts";
import { registerProjectTools } from "@/tools/projects";
import { toolRegistrar } from "@/tools/register";
import { registerSkillTools } from "@/tools/skills";

export function createServer(home: string, version: string) {
  const server = new McpServer({ name: "anything2context", version });
  const data = projectData(home);
  const tool = toolRegistrar(server);
  registerProjectTools(tool, data);
  registerContextTools(tool, data);
  registerSkillTools(tool, data);
  registerProjectResources(server, data);
  return server;
}
