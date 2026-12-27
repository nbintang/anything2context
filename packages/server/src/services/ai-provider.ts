import {
  projectContextHome,
  ContextStoreError,
  createSettingsStore,
  createAIProvider,
  globalAiCredential,
  projectAiCredential,
} from "@anything2context/storage";
import { resolveAiSettings } from "@anything2context/core";

export function createAiProviderService(
  contextHome: string,
  settings: ReturnType<typeof createSettingsStore>,
) {
  async function aiConfig(
    project?: string,
    globalProvider?: string,
  ): Promise<ReturnType<typeof resolveAiSettings>> {
    try {
      return resolveAiSettings(
        await settings.readAi(contextHome),
        project
          ? await settings.readAi(projectContextHome(project))
          : globalProvider === undefined
            ? {}
            : { ai: { provider: globalProvider } },
      );
    } catch {
      throw new ContextStoreError(422, "Invalid AI configuration.");
    }
  }
  function aiAccessError(ai: ReturnType<typeof resolveAiSettings>) {
    if (ai.enabled) return undefined;
    if (ai.policies.includes("disabled"))
      return "AI is disabled. Check the Global and Project AI privacy policies.";
    if (!ai.provider)
      return "Select a provider in Global Settings or Project Settings under AI Providers.";
    if (ai.policies.includes("local-only") && !ai.provider.local)
      return "Local Only blocks this external provider. Check the Global and Project AI privacy policies.";
    return "Trusted Providers excludes this provider. Add it to the trusted provider list in Global Settings.";
  }
  function matchingCredential(
    ai: ReturnType<typeof resolveAiSettings>,
    credential: Awaited<ReturnType<typeof projectAiCredential>>,
  ) {
    if (
      credential &&
      credential.provider === ai.id &&
      credential.endpoint === ai.provider?.endpoint
    )
      return credential;
  }
  async function aiCredentials(
    ai: ReturnType<typeof resolveAiSettings>,
    projectId?: string,
  ): Promise<{
    projectKey: Awaited<ReturnType<typeof projectAiCredential>>;
    activeProjectKey: Awaited<ReturnType<typeof projectAiCredential>>;
    globalKey: Awaited<ReturnType<typeof globalAiCredential>>;
    activeGlobalKey: Awaited<ReturnType<typeof globalAiCredential>>;
    active: Awaited<ReturnType<typeof projectAiCredential>>;
  }> {
    const projectKey = projectId
      ? await projectAiCredential(contextHome, projectId)
      : undefined;
    const activeProjectKey = matchingCredential(ai, projectKey);
    const globalKey =
      !activeProjectKey && typeof ai.id === "string"
        ? await globalAiCredential(contextHome, ai.id)
        : undefined;
    const activeGlobalKey = matchingCredential(ai, globalKey);
    return {
      projectKey,
      activeProjectKey,
      globalKey,
      activeGlobalKey,
      active: activeProjectKey ?? activeGlobalKey,
    };
  }

  async function models(
    project: string,
    id: string | undefined,
    signal: AbortSignal,
  ) {
    const ai = await aiConfig(project);
    if (!ai.enabled || !ai.provider)
      throw new ContextStoreError(422, aiAccessError(ai) ?? "AI disabled.");
    const { active: credential } = await aiCredentials(ai, id);
    const provider = createAIProvider(
      String(ai.id),
      ai.provider,
      credential?.apiKey,
    );
    return {
      models: await provider.listModels(
        AbortSignal.any([AbortSignal.timeout(15000), signal]),
      ),
      capabilities: {
        modelListing: "verified",
        generation: "unknown",
        streaming: "unknown",
      },
    };
  }
  async function status(
    project?: string,
    projectId?: string,
    provider?: string,
  ) {
    const ai = await aiConfig(project, provider);
    const { projectKey, activeProjectKey, globalKey, activeGlobalKey } =
      await aiCredentials(ai, project ? projectId : undefined);
    return {
      enabled: ai.enabled,
      disabledReason: aiAccessError(ai),
      requiresApproval: ai.requiresApproval,
      endpoint: ai.provider?.endpoint,
      providerId: ai.id,
      hasProjectKey: !!projectKey,
      projectKeyActive: !!activeProjectKey,
      hasGlobalKey: !!globalKey,
      keySource: activeProjectKey
        ? "project"
        : activeGlobalKey
          ? "global"
          : ai.provider?.credentialEnv && process.env[ai.provider.credentialEnv]
            ? "environment"
            : undefined,
      model: ai.model,
    };
  }
  async function saveCredential(
    project: string | undefined,
    id: string | undefined,
    provider: string | undefined,
    input: { apiKey: string; provider?: unknown; endpoint?: unknown },
  ) {
    const ai = await aiConfig(project, provider);
    if (
      typeof ai.id !== "string" ||
      !ai.provider ||
      input.provider !== ai.id ||
      input.endpoint !== ai.provider.endpoint
    )
      throw new ContextStoreError(
        412,
        "Provider changed. Reload settings before saving the API key.",
      );
    const change = {
      provider: ai.id,
      endpoint: ai.provider.endpoint,
      apiKey: input.apiKey,
    };
    if (project && id) await projectAiCredential(contextHome, id, change);
    else await globalAiCredential(contextHome, ai.id, change);
  }
  async function removeCredential(
    project: string | undefined,
    id: string | undefined,
    provider?: string,
  ) {
    if (project) {
      if (!id) throw new ContextStoreError(400, "Select a registered project.");
      await projectAiCredential(contextHome, id, "remove");
    } else {
      const ai = await aiConfig(undefined, provider);
      if (typeof ai.id !== "string")
        throw new ContextStoreError(400, "Select a global provider.");
      await globalAiCredential(contextHome, ai.id, "remove");
    }
  }
  return {
    aiConfig,
    aiAccessError,
    aiCredentials,
    models,
    status,
    saveCredential,
    removeCredential,
  };
}
export type AiProviderService = ReturnType<typeof createAiProviderService>;
