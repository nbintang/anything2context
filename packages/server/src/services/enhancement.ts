import {
  prepareMarkdownEnhancement,
  enhancementResponseInstruction,
  assembleEnhancedSections,
  applyTextChanges,
  textChanges,
  type TextChange,
  reviewMarkdownEnhancement,
  scanSecrets,
} from "@anything2context/core";
import {
  ContextStoreError,
  createAIProvider,
  type AIRequest,
  aiHistory,
  type AiEvent,
} from "@anything2context/storage";
import { randomUUID } from "node:crypto";
import { resolveProject, type ProjectSelection } from "@/services/projects";

import type { AiProviderService } from "@/services/ai-provider";
import { preview } from "@/services/diff";
import { requireContextPath, type ContextService } from "@/services/context";
export type EnhancementTarget = {
  project: ProjectSelection;
  path?: string;
  revision?: string;
};
export function createEnhancementService(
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
      start: number;
      end: number;
      expires: number;
      state: "preview" | "running" | "review";
      controller: AbortController;
      proposal?: string;
      changes?: TextChange[];
      editorPrompt?: string;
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
  async function prepareAi(
    request: EnhancementTarget,
    start?: number,
    end?: number,
    mode: AiEvent["mode"] = start === undefined ? "document" : "selection",
    editorPrompt?: string,
  ) {
    const project = (await resolveProject(contextHome, request.project))?.path;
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
      await context.getStore(await resolveProject(contextHome, request.project))
    ).readVersion(path, revision);
    const provider = createAIProvider(
      String(ai.id),
      ai.provider,
      credential?.apiKey,
    );
    const capabilities = provider.getCapabilities(ai.model);
    const basePayload = {
      model: ai.model,
      ...(capabilities.streaming ? { stream: true as const } : {}),
      temperature: ai.provider.temperature,
      maxOutputTokens: ai.provider.maxOutputTokens,
    };
    const a = start ?? 0,
      b = end ?? doc.body.length;
    const prepared = (
      payload: AIRequest & { stream?: true },
      sections: ReturnType<typeof prepareMarkdownEnhancement>["sections"],
    ) => ({
      project,
      id,
      path,
      revision,
      start: a,
      end: b,
      mode,
      ai,
      provider,
      sections,
      body: doc.body,
      payload,
      binding: JSON.stringify([ai, payload, credential?.revision]),
    });
    if (editorPrompt !== undefined) {
      if (scanSecrets(editorPrompt).length || scanSecrets(doc.body).length)
        throw new ContextStoreError(422, "Secret detected.");
      return prepared(
        {
          ...basePayload,
          messages: [
            {
              role: "system",
              content:
                "You are a writing assistant. Reply with only the Markdown to insert or use as replacement. Match the document language unless instructed otherwise.",
            },
            { role: "user", content: editorPrompt },
          ],
        },
        [],
      );
    }
    if (
      !Number.isSafeInteger(a) ||
      !Number.isSafeInteger(b) ||
      a < 0 ||
      b <= a ||
      b > doc.body.length
    )
      throw new ContextStoreError(400, "Invalid selection.");
    const content = doc.body.slice(a, b);
    // Retain surrounding assignment syntax when only a credential value is selected.
    const lineStart =
      Math.max(
        doc.body.lastIndexOf("\n", a - 1),
        doc.body.lastIndexOf("\r", a - 1),
      ) + 1;
    const nextBreak = doc.body.slice(b).search(/[\r\n]/);
    if (
      scanSecrets(
        doc.body.slice(lineStart, nextBreak === -1 ? undefined : b + nextBreak),
      ).length ||
      scanSecrets(content).length
    )
      throw new ContextStoreError(422, "Secret detected.");
    const editing = prepareMarkdownEnhancement(
      doc.body,
      { start: a, end: b },
      mode,
    );
    if (!editing.content.trim())
      throw new ContextStoreError(
        422,
        "No editable prose in this selection or document. Select text around the code or links.",
      );
    if (
      editing.sections.some(
        ({ start, end }) => scanSecrets(doc.body.slice(start, end)).length,
      )
    )
      throw new ContextStoreError(422, "Secret detected.");
    const payload: AIRequest & { stream?: true } = {
      ...basePayload,
      responseFormat: capabilities.structuredOutput
        ? "json-schema"
        : "json-text",
      messages: [
        {
          role: "system",
          content: editing.instruction + "\n" + enhancementResponseInstruction,
        },
        { role: "user", content: editing.content },
      ],
    };
    return prepared(payload, editing.sections);
  }

  function hasCapacity() {
    expireAi();
    return pending.size < 32;
  }
  async function preflight(
    request: EnhancementTarget,
    startAt?: number,
    endAt?: number,
    editorPrompt?: string,
  ) {
    const {
      project,
      id,
      path,
      revision,
      start,
      end,
      mode,
      ai,
      payload,
      binding,
      sections,
    } = await prepareAi(request, startAt, endAt, undefined, editorPrompt);
    if (!hasCapacity())
      throw new ContextStoreError(429, "Too many pending requests.");
    const token = randomUUID();
    pending.set(token, {
      project,
      id,
      path,
      revision,
      start,
      end,
      binding,
      editorPrompt,
      event: {
        requestId: token,
        projectId: id,
        provider: String(ai.id),
        model: payload.model,
        mode,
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
      exclusions: [
        "Other documents",
        ...(mode === "selection" ? ["Unselected text"] : []),
        ...(sections.some(({ protection }) => protection)
          ? ["Protected Markdown code and links"]
          : []),
      ],
      payload,
      estimatedTokens: Math.ceil(JSON.stringify(payload).length / 4),
      estimatedCost: null,
      secretFindings: 0,
    };
  }

  async function findProposal(request: EnhancementTarget, token: string) {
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
  async function prepareProposal(request: EnhancementTarget, token: string) {
    const row = await findProposal(request, token);
    const p = await prepareAi(
      request,
      row.start,
      row.end,
      row.event.mode,
      row.editorPrompt,
    );
    return { row, p };
  }
  function assertCurrent(
    token: string,
    row: NonNullable<ReturnType<typeof pending.get>>,
    binding: string,
  ) {
    if (row.binding !== binding || pending.get(token) !== row)
      throw new ContextStoreError(412, "Review configuration again.");
  }
  async function cancel(request: EnhancementTarget, token: string) {
    const row = await findProposal(request, token);
    row.controller.abort();
    pending.delete(token);
  }
  async function apply(
    request: EnhancementTarget,
    token: string,
    readReview: () => Promise<unknown>,
  ) {
    const { row, p } = await prepareProposal(request, token);
    assertCurrent(token, row, p.binding);
    if (
      row.editorPrompt !== undefined ||
      row.state !== "review" ||
      row.proposal === undefined ||
      !row.changes?.length
    )
      throw new ContextStoreError(412, "Review required.");
    const input = await readReview();
    let proposal = row.proposal;
    if (input !== undefined) {
      if (!input || typeof input !== "object" || Array.isArray(input))
        throw new ContextStoreError(400, "Invalid review.");
      if (Object.keys(input).length) {
        const selected = "changes" in input ? input.changes : undefined;
        const changes = row.changes;
        if (
          !Array.isArray(selected) ||
          selected.length === 0 ||
          selected.length > changes.length ||
          !selected.every(
            (index: unknown) =>
              typeof index === "number" &&
              Number.isSafeInteger(index) &&
              index >= 0 &&
              index < changes.length,
          ) ||
          new Set(selected).size !== selected.length
        )
          throw new ContextStoreError(400, "Select valid reviewed changes.");
        const indices = new Set<number>(selected);
        proposal = applyTextChanges(
          p.body,
          changes.filter((_, index) => indices.has(index)),
        );
        const review = reviewMarkdownEnhancement(
          p.body,
          proposal,
          { start: 0, end: p.body.length },
          "selection",
        );
        if ("error" in review) throw new ContextStoreError(422, review.error);
      }
    }
    if (pending.get(token) !== row)
      throw new ContextStoreError(412, "Expired or stale request.");
    pending.delete(token);
    if (scanSecrets(proposal).length)
      throw new ContextStoreError(422, "Secret detected.");
    const revision = await context.recordContextWrite(
      await resolveProject(contextHome, request.project),
      row.path,
      row.revision,
      proposal,
    );
    await aiHistory(contextHome, row.id, {
      event: { ...row.event, status: "applied", timestamp: Date.now() },
    });
    return { revision };
  }

  async function generate(
    request: EnhancementTarget,
    token: string,
    requestSignal: AbortSignal,
  ) {
    const { row, p } = await prepareProposal(request, token);
    assertCurrent(token, row, p.binding);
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
      const authorized = await prepareAi(
        request,
        row.start,
        row.end,
        row.event.mode,
        row.editorPrompt,
      );
      if (authorized.binding !== row.binding)
        throw new ContextStoreError(412, "Request changed.");
      signal.throwIfAborted();
      const generate = authorized.payload.stream
        ? authorized.provider.stream
        : authorized.provider.generate;
      const { text, output, usage, provider, model } = await generate(
        authorized.payload,
        signal,
      );
      row.event.usage = usage;
      row.event.costEstimated = false;
      const current = await prepareAi(
        request,
        row.start,
        row.end,
        row.event.mode,
        row.editorPrompt,
      );
      if (
        signal.aborted ||
        pending.get(token) !== row ||
        current.binding !== row.binding
      )
        throw new ContextStoreError(412, "Request changed.");
      if (row.editorPrompt !== undefined) {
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
      }
      if (!output)
        throw new ContextStoreError(
          422,
          "Invalid proposal: missing model output.",
        );
      const replacement = p.sections.length
        ? assembleEnhancedSections(p.body, p.sections, output.edits)
        : output.edits.length === 1
          ? output.edits[0]
          : undefined;
      if (replacement === undefined)
        throw new ContextStoreError(
          422,
          "Invalid proposal: the provider did not preserve the editable sections or protected Markdown markers. Try Enhance selection on a paragraph or choose a different model.",
        );
      const review = reviewMarkdownEnhancement(
        p.body,
        replacement,
        p.sections.length ? { start: 0, end: p.body.length } : row,
        row.event.mode,
      );
      if ("error" in review) throw new ContextStoreError(422, review.error);
      const { proposal } = review;
      const { summary, recommendations, warnings, conflicts } = output;
      if (
        [proposal, summary, ...recommendations, ...warnings, ...conflicts].some(
          (value) => scanSecrets(value).length,
        )
      )
        throw new ContextStoreError(422, "Secret detected in proposal.");
      row.proposal = proposal;
      const changes = textChanges(p.body, proposal);
      row.changes = changes;
      await record("review");
      signal.throwIfAborted();
      row.state = "review";
      return {
        diff: preview(p.body, proposal),
        changes: changes.map(({ start, end, replacement }) =>
          preview(p.body.slice(start, end), replacement),
        ),
        summary,
        recommendations,
        warnings,
        conflicts,
        usage,
        provider,
        model,
      };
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
                  /Invalid proposal|Invalid provider response|too large/i.test(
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
  return { hasCapacity, preflight, cancel, apply, generate };
}
export type EnhancementService = ReturnType<typeof createEnhancementService>;
