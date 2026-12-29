import { instructionStore } from "@/instructions/index";
import { createContextStore } from "@/context/store/index";
import { readProjectContextSource } from "@/context/sources";
import type { ContextBatchChange } from "@/context/store/batch";
import { ContextStoreError } from "@/filesystem/errors";
import {
  legacyContextDirectory,
  projectContextHome,
} from "@/workspace/context-home";
import { loadLayer } from "@/workspace/loader";
import { recordWorkspaceActivity } from "@/workspace/activity";
import { expandBlocks } from "@/context/blocks";
import {
  addProject,
  findRegisteredProject,
  projectRoot,
} from "@/projects/registry/store";
import { withProjectRegistryLock } from "@/projects/registry/lock";
import {
  contextProfiles,
  isExcludedArchiveSegment,
  legacyPrivateMarkdown,
  portableInstruction,
  renderDiff,
  resolveContext,
  serializeYaml,
  type ContextLayer,
} from "@anything2context/core";
import {
  generatedContextProposal,
  generatedContextDocument,
  projectContextLimits as limits,
  projectContextProvenance,
  safeProjectText,
  type GeneratedContextDocument,
} from "@anything2context/core/project-context";
import { basename, isAbsolute, relative, resolve, sep } from "node:path";
import { exists, safePath } from "@/filesystem/paths";
import { digest } from "@/projects/conversion/repository";
import {
  startProjectAnalysis,
  workflowVersion,
  type ProjectAnalysis,
} from "@/projects/conversion/analysis";

export { startProjectAnalysis };
export type { ProjectAnalysis };
const conflict = (message: string) => new ContextStoreError(412, message);
const cleanMarkdown = (text: string) =>
  safeProjectText(text) && !legacyPrivateMarkdown(text);

export async function conversionRoot(home: string, input: string) {
  const root = await projectRoot(home, input);
  const relation = relative(root, home);
  if (
    relation === "" ||
    root
      .split(sep)
      .some(
        (part) =>
          part.toLowerCase() === ".a2c" ||
          part.toLowerCase() === legacyContextDirectory,
      )
  )
    throw new ContextStoreError(
      403,
      "Choose a repository outside application storage.",
    );
  if (!isAbsolute(input))
    throw new ContextStoreError(400, "Choose an absolute project root.");
  return root;
}

export async function assertConversionRoot(
  home: string,
  authorized: string,
  requested?: string,
) {
  if (!requested)
    throw new ContextStoreError(
      400,
      "Supply the intended absolute repository root as projectRoot. Use the project root from your client, not the MCP process directory.",
    );
  if (!isAbsolute(requested) || relative(authorized, resolve(requested)) !== "")
    throw new ContextStoreError(
      403,
      "The selected repository does not match the MCP launch root. Check projectRoot and reconnect with the matching --project-root.",
    );
  let selected;
  try {
    selected = await conversionRoot(home, requested);
  } catch {
    /* Use the same diagnostic for unauthorized and unavailable paths. */
  }
  if (!selected || relative(authorized, selected) !== "")
    throw new ContextStoreError(
      403,
      "The selected repository does not match the MCP launch root. Check projectRoot and reconnect with the matching --project-root.",
    );
}

async function conversionLayers(home: string, root: string) {
  const budget = {
    bytes: limits.readBytes,
    entries: 2000,
    privateSources: new Set<string>(),
  };
  const context = await loadLayer(projectContextHome(root), "project", budget);
  const global =
    context.config.inherit_global !== false
      ? await loadLayer(home, "global", budget)
      : undefined;
  return { context, global, privateSources: budget.privateSources };
}

export async function conversionInventory(
  home: string,
  analysis: ProjectAnalysis,
) {
  const { context, global, privateSources } = await conversionLayers(
    home,
    analysis.root,
  );
  const entries = [...context.entries, ...(global?.entries ?? [])];
  const outputs = [];
  for (const entry of entries) {
    const name = relative(
      entry.scope === "project" ? projectContextHome(analysis.root) : home,
      entry.source,
    )
      .split(sep)
      .join("/");
    const { body, frontmatter } = entry.document;
    if (
      privateSources.has(entry.source) ||
      name.split("/").some(isExcludedArchiveSegment) ||
      !safeProjectText(name + JSON.stringify(frontmatter)) ||
      !safeProjectText(body)
    )
      continue;
    const generated = projectContextProvenance.safeParse(
      frontmatter.generated_by,
    );
    const affected =
      generated.success &&
      (generated.data.version !== workflowVersion ||
        generated.data.evidence.some(
          ({ path }) =>
            analysis.touched.has(path) || !analysis.eligiblePaths.has(path),
        ));
    outputs.push({
      path: name,
      scope: entry.scope,
      generated: generated.success,
      affected,
    });
  }
  return {
    totalEligible: outputs.length,
    documents: outputs.slice(0, 8),
    affected: outputs.filter((doc) => doc.affected).length,
  };
}

function renderDocument(
  doc: GeneratedContextDocument,
  analysis: ProjectAnalysis,
) {
  const sources = new Map<string, { path: string; digest: string }>();
  const render = ({
    text,
    evidence,
  }: GeneratedContextDocument["facts"][number]) => {
    const references = [...new Set(evidence)].map((id) => {
      const item = analysis.delivered.get(id);
      if (!item?.fingerprint)
        throw new ContextStoreError(
          422,
          "Cite evidence disclosed in this analysis.",
        );
      sources.set(item.path, { path: item.path, digest: item.fingerprint });
      return (
        JSON.stringify(item.path) +
        (item.lines ? "#" + item.lines.join("-") : "")
      );
    });
    return text + "\n\nEvidence — " + references.join(", ");
  };
  const heading = (title: string, values?: string[]) =>
    values?.length ? "\n\n## " + title + "\n\n" + values.join("\n\n") : "";
  const body =
    "\n# " +
    doc.title +
    heading("Verified facts", doc.facts.map(render)) +
    heading("Inferences", doc.inferences?.map(render)) +
    heading("Recommendations", doc.recommendations) +
    "\n";
  return {
    body,
    sources: [...sources.values()].sort((a, b) => a.path.localeCompare(b.path)),
  };
}

export async function prepareProjectContext(
  home: string,
  analysis: ProjectAnalysis,
  proposed: unknown,
  signal?: AbortSignal,
) {
  analysis.ensureActive();
  const documents = generatedContextProposal.parse(proposed);
  if (Buffer.byteLength(JSON.stringify(documents)) > limits.markdownBytes)
    throw new ContextStoreError(
      413,
      "Generated Markdown exceeds the proposal limit.",
    );
  const project = analysis.root;
  const root = projectContextHome(project);
  const store = createContextStore(root);
  if (await store.hasInterruptedBatch())
    throw conflict(
      "Run a2c recover-context --dir for this project before converting again.",
    );
  const date = new Date().toISOString().slice(0, 10);
  const names = new Set<string>();
  const desired = documents.map((doc) => {
    if (names.has(doc.name))
      throw conflict("Generated document names must be unique.");
    names.add(doc.name);
    return { doc, ...renderDocument(doc, analysis) };
  });
  const sources = [
    ...new Map(
      desired.flatMap((doc) =>
        doc.sources.map((item) => [item.path, item] as const),
      ),
    ).values(),
  ];
  await analysis.check(sources, signal, false);

  async function preview() {
    const { context, global, privateSources } = await conversionLayers(
      home,
      project,
    );
    const projected: ContextLayer = {
      ...context,
      entries: [...context.entries],
    };
    const changes: ContextBatchChange[] = [];
    const unchanged: string[] = [];
    for (const { doc, body, sources } of desired) {
      const id = "generated/" + doc.name;
      const name = id + ".md";
      const destination = await safePath(
        root,
        root + sep + name.split("/").join(sep),
      );
      const current = context.entries.find(
        ({ source }) => source === destination,
      );
      const collisions = [
        ...context.entries,
        ...(global?.entries ?? []),
      ].filter(
        (entry) =>
          entry !== current &&
          entry.document.frontmatter.id.normalize("NFC").toLowerCase() === id,
      );
      if (collisions.length)
        throw conflict("A context document already uses a generated ID.");
      const saved = current ? await store.read(name) : undefined;
      if (!saved && (await exists(destination)))
        throw conflict("A generated destination is occupied.");
      const old = saved ? saved.prefix + saved.body : undefined;
      if (saved) {
        const owner = projectContextProvenance.safeParse(
          saved.metadata.generated_by,
        );
        if (
          privateSources.has(destination) ||
          !owner.success ||
          saved.metadata.id !== id ||
          owner.data.body_digest !== digest(saved.body) ||
          !cleanMarkdown(old!)
        )
          throw conflict(
            "A generated destination contains user changes. Preserve it and choose a different name.",
          );
        if (
          saved.body === body &&
          owner.data.version === workflowVersion &&
          JSON.stringify(owner.data.evidence) === JSON.stringify(sources)
        ) {
          unchanged.push(name);
          continue;
        }
      }
      const source =
        "---\n" +
        serializeYaml({
          ...saved?.metadata,
          id,
          type: "context",
          scope: "project",
          schema_version: 2,
          updated_at: date,
          title: doc.title,
          generated_by: {
            workflow: "project-to-context",
            version: workflowVersion,
            evidence: sources,
            body_digest: digest(body),
          },
        }) +
        "---\n" +
        body;
      if (!cleanMarkdown(source))
        throw new ContextStoreError(
          422,
          "Generated context contains restricted text.",
        );
      const { document } = readProjectContextSource(
        Buffer.from(source),
        name,
        new Date(),
      );
      if (current)
        projected.entries.splice(projected.entries.indexOf(current), 1);
      projected.entries.push({
        scope: "project",
        source: destination,
        document,
      });
      changes.push({
        name,
        before: old,
        after: source,
        mode: saved?.mode ?? 0o600,
      });
    }
    for (const profile of contextProfiles) {
      const layers = global ? [global] : [];
      const before = resolveContext([...layers, context], profile);
      const after = resolveContext([...layers, projected], profile);
      const baseline = new Set(
        before.diagnostics.map((item) => JSON.stringify(item)),
      );
      if (
        after.diagnostics.some(
          (item) =>
            !baseline.has(JSON.stringify(item)) &&
            (item.kind === "conflict" ||
              item.message === "Identical document content"),
        )
      )
        throw conflict(
          "Generated context introduces a resolver conflict or duplicate.",
        );
    }
    // Include both input layers in the review revision, including files that aren't overwritten.
    const revisions = [context, global].map(
      (layer) =>
        layer && [
          layer.config,
          layer.entries.map(({ source, document }) => [source, document]),
        ],
    );
    return {
      changes,
      unchanged,
      revision: digest(JSON.stringify([revisions, changes, unchanged])),
    };
  }

  const expected = analysis.state.record;
  const initialized = analysis.state.initialized;
  const details = await preview();
  const name = expected?.name ?? basename(project).slice(0, 120);
  if (!safeProjectText(project) || !safeProjectText(name))
    throw new ContextStoreError(
      422,
      "Project identity contains restricted text.",
    );
  const title =
    "Project to Context\n" +
    project +
    (initialized ? "" : "\nInitialize project settings") +
    (expected ? "" : "\nRegister project " + name);
  const review = [
    title,
    ...details.changes.map(
      (change) =>
        change.name + "\n" + renderDiff(change.before ?? "", change.after),
    ),
  ].join("\n\n");
  if (Buffer.byteLength(review) > limits.reviewBytes)
    throw new ContextStoreError(
      413,
      "Full review exceeds the limit. Submit fewer documents.",
    );
  const proposalDigest = digest(
    JSON.stringify([
      project,
      analysis.state.identity,
      expected,
      initialized,
      sources,
      details.revision,
      review,
    ]),
  );
  let consumed = false;
  return {
    review,
    digest: proposalDigest,
    noop:
      expected && initialized && details.changes.length === 0
        ? {
            status: "unchanged",
            projectId: expected.id,
            changed: [],
            unchanged: details.unchanged,
          }
        : undefined,
    async apply(approvedDigest: string, commitSignal?: AbortSignal) {
      if (consumed || proposalDigest !== approvedDigest)
        throw conflict("Review expired or did not match the proposal.");
      consumed = true;
      commitSignal?.throwIfAborted();
      await analysis.check(sources, commitSignal);
      const current = await findRegisteredProject(home, { path: project });
      if (
        current?.id !== expected?.id ||
        current?.name !== expected?.name ||
        (await exists(await safePath(project, root))) !== initialized ||
        (await preview()).revision !== details.revision
      )
        throw conflict("Project or context changed. Review a new proposal.");
      commitSignal?.throwIfAborted();
      const record =
        current ??
        (await addProject(home, {
          path: project,
          name,
          initialize: true,
          defaultContext: false,
        }));
      const changed = details.changes.map(({ name }) => name);
      try {
        await withProjectRegistryLock(
          home,
          async () => {
            const registered = await findRegisteredProject(home, {
              id: record.id,
              path: project,
            });
            if (!registered?.available || registered.name !== record.name)
              throw conflict("Project registration changed.");
            await store.applyReviewedBatch(details.changes, async () => {
              commitSignal?.throwIfAborted();
              await analysis.check(sources, commitSignal, false);
              const rechecked = await preview();
              if (rechecked.revision !== details.revision)
                throw conflict("Context changed after review.");
            });
          },
          true,
        );
      } catch (error) {
        if (!current && !commitSignal?.aborted)
          throw conflict(
            "Project was registered, but the reviewed context batch did not complete. Start a fresh analysis or recover the interrupted batch.",
          );
        throw error;
      }

      const result = {
        status: "saved",
        projectId: record.id,
        changed,
        unchanged: details.unchanged,
        diagnostics: [] as string[],
      };
      await recordWorkspaceActivity(home, "context-updated", record, changed);
      try {
        const { context, global } = await conversionLayers(home, project);
        const layers = global ? [global, context] : [context];
        await expandBlocks(home, layers, "development");
        for (const profile of contextProfiles) {
          const resolution = resolveContext(layers, profile);
          if (
            ![...changed, ...details.unchanged].every((name) =>
              resolution.entries.some(
                ({ scope, source }) =>
                  scope === "project" &&
                  relative(root, source).split(sep).join("/") === name,
              ),
            )
          )
            result.diagnostics.push(
              "Saved documents are missing from a resolved context profile.",
            );
        }
      } catch {
        result.diagnostics.push(
          "Context was saved. Workspace verification failed.",
        );
      }
      try {
        await analysis.cache();
      } catch {
        result.diagnostics.push("Could not update the analysis cache.");
      }
      return result;
    },
  };
}

export type ProjectContextReview = Awaited<
  ReturnType<typeof prepareProjectContext>
>;

export async function prepareGeneratedInstruction(
  home: string,
  analysis: ProjectAnalysis,
  path: string,
  draft: GeneratedContextDocument,
  signal?: AbortSignal,
): Promise<ProjectContextReview> {
  analysis.ensureActive();
  if (!portableInstruction(path))
    throw new ContextStoreError(
      422,
      "Select a supported portable native instruction path.",
    );
  const root = analysis.root;
  const generated = renderDocument(
    generatedContextDocument.parse(draft),
    analysis,
  );
  const sources = generated.sources;
  const body = path.endsWith(".mdc")
    ? "---\nalwaysApply: false\n---\n" + generated.body
    : generated.body;
  await analysis.check(sources, signal, false);
  const store = await instructionStore(home, root);
  const destination = await store.check(path);
  const before = (await exists(destination.target))
    ? await store.read(path, true)
    : undefined;
  const expected = analysis.state.record;
  if (before && before.content !== body)
    throw conflict(
      "This instruction already exists. Use the independent editor to review edits to the existing file.",
    );
  const preview = await store.preview(path, body, before?.revision ?? null);
  const name = expected?.name ?? basename(root).slice(0, 120);
  if (!safeProjectText(root + name))
    throw new ContextStoreError(
      422,
      "Project identity contains restricted text.",
    );
  const review =
    "Native instructions\n" +
    root +
    (expected ? "" : "\nRegister project " + name) +
    (analysis.state.initialized ? "" : "\nInitialize project settings") +
    "\n\n" +
    path +
    "\n" +
    preview.diff;
  if (Buffer.byteLength(review) > limits.reviewBytes)
    throw new ContextStoreError(
      413,
      "The full instruction review exceeds the limit.",
    );
  const approval = digest(
    JSON.stringify([analysis.id, expected?.id, preview.token, sources]),
  );
  let consumed = false;
  return {
    review,
    digest: approval,
    noop:
      expected && !preview.changed
        ? {
            status: "unchanged",
            projectId: expected.id,
            changed: [],
            unchanged: [path],
          }
        : undefined,
    async apply(token, commitSignal) {
      if (consumed || token !== approval)
        throw conflict("Review expired or did not match the proposal.");
      consumed = true;
      commitSignal?.throwIfAborted();
      await analysis.check(sources, commitSignal);
      const current = await findRegisteredProject(home, { path: root });
      if (
        current?.id !== expected?.id ||
        current?.name !== expected?.name ||
        (await exists(await safePath(root, projectContextHome(root)))) !==
          analysis.state.initialized
      )
        throw conflict(
          "Project registration changed. Review a fresh proposal.",
        );
      commitSignal?.throwIfAborted();
      const project =
        current ??
        (await addProject(home, {
          path: root,
          name,
          initialize: true,
          defaultContext: false,
        }));
      try {
        return await withProjectRegistryLock(
          home,
          async () => {
            const registered = await findRegisteredProject(home, {
              id: project.id,
              path: root,
            });
            if (!registered?.available)
              throw conflict("Project registration changed.");
            commitSignal?.throwIfAborted();
            const saved = await (
              await instructionStore(home, root)
            ).apply(path, body, preview.revision, preview.token);
            return {
              status: saved.changed ? "saved" : "unchanged",
              projectId: project.id,
              changed: saved.changed ? [path] : [],
              unchanged: saved.changed ? [] : [path],
              diagnostics: [],
            };
          },
          true,
        );
      } catch (error) {
        if (!current)
          throw conflict(
            "Project was registered, but the native instruction was not saved.",
          );
        throw error;
      }
    },
  };
}
