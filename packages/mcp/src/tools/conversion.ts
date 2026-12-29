import {
  CLIENT_CAPABILITIES_META_KEY,
  inputRequired,
  type McpServer,
} from "@modelcontextprotocol/server";
import { nativeInstruction } from "@anything2context/core";
import {
  generatedContextDocument,
  generatedContextProposal,
} from "@anything2context/core/project-context";
import {
  ContextStoreError,
  assertConversionRoot,
  conversionInventory,
  prepareProjectContext,
  prepareGeneratedInstruction,
  startProjectAnalysis,
  type ProjectAnalysis,
  type ProjectContextReview,
} from "@anything2context/storage";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import skill from "../../skills/project-to-context/SKILL.md";
import { encode, report } from "@/responses";
import { serveLocalReview } from "@/local-review";
import type { ProjectData } from "@/project-data";

const id = z.string().uuid();
const analysisInput = z.strictObject({
  analysisId: id.optional(),
  projectRoot: z.string().min(1).max(4096).optional(),
  stage: z.enum(["structure", "evidence"]).optional(),
  topic: z.string().max(120).optional(),
  module: z.string().max(240).optional(),
  requests: z
    .array(
      z.strictObject({
        id: z.string().regex(/^[a-f0-9]{24}$/),
        topic: z.string().max(120).optional(),
        line: z.number().int().min(1).max(262144).optional(),
      }),
    )
    .min(1)
    .max(4)
    .optional(),
});
const saveInput = z.strictObject({
  analysisId: id,
  documents: generatedContextProposal.optional(),
  instruction: z
    .strictObject({
      path: z.string().min(1).max(1024),
      draft: generatedContextDocument,
    })
    .optional(),
  review: z.enum(["local", "client"]).optional(),
});
const result = (value: unknown) => ({
  content: [{ type: "text" as const, text: encode(value) }],
});
const ttl = 5 * 60_000;
const uri = "a2c://builtins/skills/project-to-context";

export function registerConversion(
  server: McpServer,
  home: string,
  root: string,
  data: ProjectData,
  lifetime: AbortSignal,
  clientReview: boolean,
) {
  let analysis: ProjectAnalysis | undefined;
  let busy = false;
  let local: Awaited<ReturnType<typeof serveLocalReview>> | undefined;
  let pending:
    | {
        state: string;
        input: string;
        review: ProjectContextReview;
        expires: number;
      }
    | undefined;

  function selected(analysisId: string) {
    if (analysis?.id !== analysisId)
      throw new ContextStoreError(412, "Start a fresh project analysis.");
    analysis.ensureActive();
    return analysis;
  }

  async function run<T>(name: string, action: () => Promise<T>) {
    if (busy)
      return {
        isError: true as const,
        ...result({
          code: "busy",
          message: "A conversion operation is already running.",
        }),
      };
    busy = true;
    try {
      return await action();
    } catch (error) {
      const { code, message } =
        error instanceof ContextStoreError
          ? { code: "conversion_" + error.status, message: error.message }
          : error instanceof z.ZodError
            ? {
                code: "invalid_proposal",
                message: "Check the proposal fields and limits.",
              }
            : report(error, name);
      return { isError: true as const, ...result({ code, message }) };
    } finally {
      busy = false;
    }
  }

  async function verified(
    save: Awaited<ReturnType<ProjectContextReview["apply"]>>,
  ) {
    const expected = [...save.changed, ...save.unchanged]
      .filter((path) => path.startsWith("generated/"))
      .map((file) => file.slice(0, -3));
    if (!expected.length) return save;
    try {
      const actual = await data.resolved({ projectId: save.projectId });
      if (expected.every((id) => actual.context.some((doc) => doc.id === id)))
        return save;
    } catch {
      /* Surface a verification warning without misreporting the write. */
    }
    return {
      ...save,
      diagnostics: [
        ...save.diagnostics,
        "MCP resolution could not confirm every generated document.",
      ],
    };
  }

  server.registerResource(
    "Project to Context skill",
    uri,
    { mimeType: "text/markdown" },
    async (resource) => ({
      contents: [
        { uri: resource.href, mimeType: "text/markdown", text: skill },
      ],
    }),
  );

  server.registerTool(
    "analyze_project",
    {
      description:
        "Analyze the authorized repository. Start with the intended absolute projectRoot, then use analysisId to request focused evidence.",
      inputSchema: analysisInput,
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async (args, ctx) =>
      run("analyze_project", async () => {
        const signal = AbortSignal.any([lifetime, ctx.mcpReq.signal]);
        if (!args.analysisId) {
          if (args.stage || args.requests || args.topic || args.module)
            throw new ContextStoreError(
              400,
              "Start with projectRoot and no discovery stage.",
            );
          local?.close();
          pending = undefined;
          analysis = undefined;
          await assertConversionRoot(home, root, args.projectRoot);
          analysis = await startProjectAnalysis(home, root, signal);
          return result(
            analysis.overview(skill, {
              ...(await conversionInventory(home, analysis)),
              instructions: analysis.state.files
                .filter((item) => item.kind === "instruction")
                .slice(0, 5)
                .map(({ path }) => ({
                  path,
                  agentIds: nativeInstruction(path)?.agentIds ?? [],
                })),
            }),
          );
        }
        if (args.projectRoot !== undefined)
          await assertConversionRoot(home, root, args.projectRoot);
        const session = selected(args.analysisId);
        if (args.stage === "structure" && !args.requests)
          return result(session.structure(args.topic ?? "", args.module ?? ""));
        if (args.stage === "evidence" && args.requests)
          return result(await session.evidence(args.requests, signal));
        throw new ContextStoreError(
          400,
          "Select a discovery stage and provide its arguments.",
        );
      }),
  );

  server.registerTool(
    "save_project_context",
    {
      description:
        "Validate and review one evidence-backed proposal for Context documents or one native instruction.",
      inputSchema: saveInput,
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    async (args, ctx) =>
      run("save_project_context", async () => {
        const request = ctx.mcpReq;
        const signal = AbortSignal.any([request.signal, lifetime]);
        const session = selected(args.analysisId);
        const input = JSON.stringify(args);
        const state = request.requestState();
        if (state !== undefined || request.inputResponses !== undefined) {
          const current = pending;
          if (
            !current ||
            current.state !== state ||
            current.input !== input ||
            current.expires <= Date.now()
          )
            throw new ContextStoreError(
              412,
              "Review expired or the proposal changed.",
            );
          pending = undefined;
          const approval = z
            .object({
              action: z.literal("accept"),
              content: z.object({ decision: z.literal("apply") }),
            })
            .safeParse(request.inputResponses?.confirmation);
          if (!approval.success) return result({ status: "cancelled" });
          return result(
            await verified(
              await current.review.apply(current.review.digest, signal),
            ),
          );
        }

        pending = undefined;
        local?.close();
        if (Boolean(args.documents) === Boolean(args.instruction))
          throw new ContextStoreError(
            400,
            "Choose Context documents or one native instruction per review.",
          );
        const review = args.instruction
          ? await prepareGeneratedInstruction(
              home,
              session,
              args.instruction.path,
              args.instruction.draft,
              signal,
            )
          : await prepareProjectContext(home, session, args.documents, signal);
        if (review.noop) return result(review.noop);
        const onDevice = async () => {
          signal.throwIfAborted();
          local = await serveLocalReview(
            home,
            {
              ...review,
              apply: async (digest, terminalSignal) => {
                if (busy)
                  throw new ContextStoreError(
                    412,
                    "Another conversion operation is running.",
                  );
                busy = true;
                try {
                  return await verified(
                    await review.apply(digest, terminalSignal),
                  );
                } finally {
                  busy = false;
                }
              },
            },
            lifetime,
          );
          return result({
            status: "local_review_required",
            proposalId: local.id,
            command: ["a2c", "review", local.id],
            expiresInSeconds: ttl / 1000,
          });
        };

        const modern = request.envelope !== undefined;
        const capabilities = modern
          ? (request.envelope as Record<string, unknown> | undefined)?.[
              CLIENT_CAPABILITIES_META_KEY
            ]
          : server.server.getClientCapabilities();
        const readable = z
          .object({ elicitation: z.record(z.string(), z.unknown()).optional() })
          .safeParse(capabilities);
        const forms = readable.success ? readable.data.elicitation : undefined;
        const canReview =
          forms && (forms.form || Object.keys(forms).length === 0);
        if (
          !clientReview ||
          args.review === "local" ||
          !canReview ||
          Buffer.byteLength(review.review) > 2400 ||
          review.review.split("\n").length > 48
        )
          return onDevice();
        const message =
          review.review + "\n\nChoose apply to write this proposal.";
        const requestedSchema = {
          type: "object" as const,
          properties: {
            decision: { type: "string" as const, enum: ["apply", "cancel"] },
          },
          required: ["decision"],
        };
        if (modern) {
          const state = randomUUID();
          pending = { state, input, review, expires: Date.now() + ttl };
          return inputRequired({
            requestState: state,
            inputRequests: {
              confirmation: inputRequired.elicit({ message, requestedSchema }),
            },
          });
        }
        let reply;
        try {
          reply = await request.elicitInput(
            { message, requestedSchema },
            { signal, timeout: ttl },
          );
        } catch {
          if (signal.aborted) return result({ status: "cancelled" });
          // An unsupported handler can still route the same proposal to terminal review.
          return onDevice();
        }
        if (reply.action !== "accept" || reply.content?.decision !== "apply")
          return result({ status: "cancelled" });
        return result(
          await verified(await review.apply(review.digest, signal)),
        );
      }),
  );
}
