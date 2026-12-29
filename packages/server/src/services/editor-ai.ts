import { scanSecrets } from "@anything2context/core";
import { estimateContextTokens } from "@anything2context/core/project-context";
import {
  ContextStoreError,
  createAIProvider,
  aiHistory,
  type AiEvent,
} from "@anything2context/storage";
import { randomUUID } from "node:crypto";
import { resolveProject, type ProjectSelection } from "@/services/projects";

import type { AiProviderService } from "@/services/ai-provider";
import { requireContextPath, type ContextService } from "@/services/context";
export type EditorAiTarget = {
  project: ProjectSelection;
  path?: string;
  revision?: string;
};
export function createEditorAiService(
  contextHome: string,
  context: ContextService,
  { aiConfig, aiAccessError, aiCredentials }: AiProviderService,
) {
  const pending = new Map<
    string,
    {
      project: string;
      id: string;
      path: string;
      revision: string;
      binding: string;
      expires: number;
      state: "preview" | "running";
      controller: AbortController;
      prompt: string;
      event: AiEvent;
    }
  >();
  function expireAi() {
    for (const [token, row] of pending)
      if (row.expires <= Date.now()) {
        row.controller.abort();
        pending.delete(token);
      }
  }
  async function prepareAi(request: EditorAiTarget, prompt: string) {
    const record = await resolveProject(contextHome, request.project);
    const project = record?.path;
    const id = request.project.id;
    if (!project || !id)
      throw new ContextStoreError(400, "Select a registered project.");
    const ai = await aiConfig(project);
    if (!ai.enabled || !ai.provider)
      throw new ContextStoreError(422, aiAccessError(ai) ?? "AI disabled.");
    if (!ai.model)
      throw new ContextStoreError(
        422,
        "Set a default model in Global Settings or a model override in Project Settings.",
      );
    const { active: credential } = await aiCredentials(ai, id);
    const path = requireContextPath(request.path);
    const revision = request.revision ?? "";
    const doc = await (
      await context.getStore(record)
    ).readVersion(path, revision);
    if (scanSecrets(prompt).length || scanSecrets(doc.body).length)
      throw new ContextStoreError(422, "Secret detected.");
    const provider = createAIProvider(
      String(ai.id),
      ai.provider,
      credential?.apiKey,
    );
    const payload = {
      model: ai.model,
      ...(provider.getCapabilities(ai.model).streaming
        ? { stream: true as const }
        : {}),
      temperature: ai.provider.temperature,
      maxOutputTokens: ai.provider.maxOutputTokens,
      messages: [
        {
          role: "system" as const,
          content:
            "You are a writing assistant. Reply with only the Markdown to insert or use as replacement. Match the document language unless instructed otherwise.",
        },
        { role: "user" as const, content: prompt },
      ],
    };
    return {
      project,
      id,
      path,
      revision,
      ai,
      provider,
      payload,
      binding: JSON.stringify([ai, payload, credential?.revision]),
    };
  }

  function hasCapacity() {
    expireAi();
    return pending.size < 32;
  }
  async function preflight(request: EditorAiTarget, prompt: string) {
    const { project, id, path, revision, ai, payload, binding } =
      await prepareAi(request, prompt);
    if (!hasCapacity())
      throw new ContextStoreError(429, "Too many pending requests.");
    const token = randomUUID();
    pending.set(token, {
      project,
      id,
      path,
      revision,
      binding,
      prompt,
      event: {
        requestId: token,
        projectId: id,
        provider: String(ai.id),
        model: payload.model,
        mode: "document",
        timestamp: Date.now(),
        status: "running",
      },
      state: "preview",
      expires: Date.now() + 300000,
      controller: new AbortController(),
    });
    setTimeout(expireAi, 300001).unref();
    return {
      token,
      path,
      revision,
      endpoint: ai.provider?.endpoint,
      exclusions: ["Other documents"],
      payload,
      estimatedTokens: estimateContextTokens(JSON.stringify(payload)),
      estimatedCost: null,
      secretFindings: 0,
    };
  }

  async function findProposal(request: EditorAiTarget, token: string) {
    expireAi();
    const row = pending.get(token);
    if (
      !row ||
      row.id !== request.project.id ||
      row.project !==
        (await resolveProject(contextHome, request.project))?.path ||
      row.path !== requireContextPath(request.path) ||
      row.revision !== request.revision
    )
      throw new ContextStoreError(412, "Expired or stale request.");
    return row;
  }
  function assertCurrent(
    token: string,
    row: NonNullable<ReturnType<typeof pending.get>>,
    binding: string,
  ) {
    if (row.binding !== binding || pending.get(token) !== row)
      throw new ContextStoreError(412, "Review configuration again.");
  }
  async function cancel(request: EditorAiTarget, token: string) {
    const row = await findProposal(request, token);
    row.controller.abort();
    pending.delete(token);
  }
  async function generate(
    request: EditorAiTarget,
    token: string,
    requestSignal: AbortSignal,
  ) {
    const row = await findProposal(request, token);
    const prepared = await prepareAi(request, row.prompt);
    assertCurrent(token, row, prepared.binding);
    if (row.state !== "preview")
      throw new ContextStoreError(412, "Fresh preflight required.");
    row.state = "running";
    const record = (status: AiEvent["status"]) =>
      aiHistory(contextHome, row.id, {
        event: { ...row.event, timestamp: Date.now(), status },
      });

    const signal = AbortSignal.any([
      row.controller.signal,
      AbortSignal.timeout(30000),
      requestSignal,
    ]);
    try {
      await record("running");
      const authorized = await prepareAi(request, row.prompt);
      assertCurrent(token, row, authorized.binding);
      signal.throwIfAborted();
      const generate = authorized.payload.stream
        ? authorized.provider.stream
        : authorized.provider.generate;
      const { text, usage } = await generate(authorized.payload, signal);
      row.event.usage = usage;
      row.event.costEstimated = false;
      const current = await prepareAi(request, row.prompt);
      if (
        signal.aborted ||
        pending.get(token) !== row ||
        current.binding !== row.binding
      )
        throw new ContextStoreError(412, "Request changed.");
      if (!text.trim())
        throw new ContextStoreError(
          422,
          "The provider returned an empty response.",
        );
      if (scanSecrets(text).length)
        throw new ContextStoreError(422, "Secret detected in proposal.");
      await record("review");
      signal.throwIfAborted();
      pending.delete(token);
      return { text };
    } catch (error) {
      pending.delete(token);
      row.event.errorCategory = signal.aborted
        ? signal.reason?.name === "TimeoutError"
          ? "timeout"
          : "cancelled"
        : error instanceof ContextStoreError && error.status === 412
          ? "stale"
          : error instanceof Error && /credentials/i.test(error.message)
            ? "credentials"
            : error instanceof Error && /rate limit/i.test(error.message)
              ? "rate-limit"
              : error instanceof Error &&
                  /Invalid provider response|empty response|too large/i.test(
                    error.message,
                  )
                ? "invalid-response"
                : error instanceof Error && /transport/i.test(error.message)
                  ? "transport"
                  : "provider";
      await record(
        signal.aborted
          ? signal.reason?.name === "TimeoutError"
            ? "timeout"
            : "cancelled"
          : error instanceof ContextStoreError && error.status === 412
            ? "stale"
            : "failed",
      );
      if (signal.aborted)
        throw new ContextStoreError(
          422,
          signal.reason?.name === "TimeoutError"
            ? "Provider did not finish within 30 seconds."
            : "Request cancelled.",
        );
      throw error;
    }
  }
  return { hasCapacity, preflight, cancel, generate };
}
export type EditorAiService = ReturnType<typeof createEditorAiService>;
