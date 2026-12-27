import { createAgentSourceService } from "@/services/agent-sources";
import { createSkillImportService } from "@/services/skill-import";
import { Hono } from "hono";
import {
  discoverRegistry,
  registryPackagePreview,
} from "@anything2context/storage";
import { createSkillInventory } from "@/services/skill-inventory";
import { registerDiscover } from "@/routes/managed-skills/discover";
import { registerLibrary } from "@/routes/managed-skills/library";
import { registerProjectInventory } from "@/routes/managed-skills/project-skills";
import { registerAgentSources } from "@/routes/managed-skills/agent-sources";
import { registerTrash } from "@/routes/managed-skills/trash";
import { registerImportExport } from "@/routes/managed-skills/import-export";
export function managedSkillRoutes(home: string) {
  const api = new Hono();
  const registry = discoverRegistry(home);
  const registryPackage = registryPackagePreview(registry);
  const inventory = createSkillInventory(home);
  const agentSources = createAgentSourceService(home, inventory);
  registerDiscover(api, home, registry, registryPackage);
  registerLibrary(api, home, inventory);
  registerProjectInventory(api, home, inventory);
  registerAgentSources(api, agentSources, inventory);
  registerTrash(api, home);
  registerImportExport(
    api,
    home,
    createSkillImportService(
      home,
      agentSources.library,
      registryPackage,
      inventory,
    ),
  );
  return api;
}
