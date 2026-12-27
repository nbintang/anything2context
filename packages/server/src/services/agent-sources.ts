import {
  ContextStoreError,
  agentSourceLibrary,
} from "@anything2context/storage";
import type { SkillInventory } from "@/services/skill-inventory";

export function createAgentSourceService(
  home: string,
  inventory: SkillInventory,
): {
  scan(
    projectId?: string,
    sourceId?: string,
  ): ReturnType<ReturnType<typeof agentSourceLibrary>["scan"]>;
  library: ReturnType<typeof agentSourceLibrary>;
} {
  const agentSources = agentSourceLibrary(home);
  let activeScan:
    { key: string; result: ReturnType<typeof agentSources.scan> } | undefined;

  async function scan(
    projectId?: string,
    sourceId?: string,
  ): ReturnType<typeof agentSources.scan> {
    const key = JSON.stringify([projectId, sourceId]);
    if (activeScan?.key === key) return activeScan.result;
    if (activeScan)
      throw new ContextStoreError(
        412,
        "A source scan is running. Try again shortly.",
      );
    const result = inventory
      .projectInventory(projectId)
      .then(async ({ projectPackages, unavailable }) => {
        const data = await agentSources.scan(
          projectPackages,
          sourceId,
          !!unavailable.length,
        );
        if (unavailable.length)
          data.diagnostics.push(
            "The active project inventory could not be checked.",
          );
        return data;
      });
    activeScan = { key, result };
    try {
      return await result;
    } finally {
      activeScan = undefined;
    }
  }
  return { scan, library: agentSources };
}
export type AgentSourceService = ReturnType<typeof createAgentSourceService>;
