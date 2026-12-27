import { isAbsolute, join, relative, sep } from "node:path";
import { isExcludedArchiveSegment, scanSecrets } from "@anything2context/core";
import {
  ContextStoreError,
  findRegisteredProject,
  loadWorkspace,
  projectContextHome,
  projectRecords,
  readSelectedProjectSkill,
  registeredProjects,
} from "@anything2context/storage";

export class ReadError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

const clean = (...fields: string[]) =>
  fields.every((field) => scanSecrets(field).length === 0);

function within(root: string, path: string) {
  const rest = relative(root, path);
  return !isAbsolute(rest) && rest !== ".." && !rest.startsWith(`..${sep}`);
}

function eligiblePath(path: string) {
  return path.split("/").every((part) => !isExcludedArchiveSegment(part));
}

export function projectData(home: string) {
  async function projects() {
    return (await projectRecords(home)).map(({ id, name, available }) => ({
      id,
      name: clean(name) ? name : "Registered project",
      available,
    }));
  }

  async function selected(id: string) {
    const project = await findRegisteredProject(home, { id });
    if (!project)
      throw new ReadError("project_not_found", "Project is not registered.");
    if (!project.available)
      throw new ReadError(
        "project_unavailable",
        "Registered project is unavailable.",
      );
    const nested = (await registeredProjects(home)).filter(
      (path) =>
        relative(project.path, path) !== "" && within(project.path, path),
    );
    const workspace = await loadWorkspace({ home, dir: project.path });
    if (!workspace.project || relative(project.path, workspace.project) !== "")
      throw new ReadError(
        "project_unavailable",
        "Registered project is unavailable.",
      );
    return {
      project: {
        id,
        name: clean(project.name) ? project.name : "Registered project",
      },
      path: project.path,
      workspace,
      inProject: (path: string) =>
        within(project.path, path) &&
        !nested.some((other) => within(other, path)),
    };
  }

  type Selection = Awaited<ReturnType<typeof selected>>;

  function context(selection: Selection) {
    const { workspace, project, path, inProject } = selection;
    const excluded = { private: 0, restricted: 0 };
    const provenance: {
      id: string;
      sourceId: string;
      source: string;
      scope: "global" | "project";
      blocks: string[];
    }[] = [];
    const visibleSources = new Map<string, string>();
    const contextRoot = projectContextHome(path);
    for (const layer of workspace.layers) {
      for (const entry of layer.entries) {
        const root = entry.scope === "global" ? home : contextRoot;
        const source = relative(root, entry.source).split(sep).join("/");
        const { frontmatter, body } = entry.document;
        if (
          frontmatter.visibility !== "private" &&
          within(root, entry.source) &&
          eligiblePath(source) &&
          (entry.scope === "global" || inProject(entry.source)) &&
          clean(source, body, JSON.stringify(frontmatter))
        )
          visibleSources.set(entry.source, source);
      }
    }
    const documents = workspace.resolution.entries.flatMap((entry, index) => {
      if (entry.document.frontmatter.visibility === "private") {
        excluded.private++;
        return [];
      }
      const source = visibleSources.get(entry.source);
      if (source === undefined) {
        excluded.restricted++;
        return [];
      }
      const { id } = workspace.resolution.documents[index]!.frontmatter;
      const { frontmatter, body } = entry.document;
      const title =
        typeof frontmatter.title === "string"
          ? frontmatter.title
          : (/^#{1,6}\s+(.+)$/m.exec(body)?.[1] ?? frontmatter.id);
      provenance.push({
        id,
        sourceId: frontmatter.id,
        source,
        scope: entry.scope,
        blocks: Array.isArray(frontmatter.includes)
          ? frontmatter.includes.filter(
              (pin): pin is string => typeof pin === "string",
            )
          : [],
      });
      return [{ id, title, content: body }];
    });
    const diagnostics = workspace.resolution.diagnostics.flatMap(
      (diagnostic) =>
        diagnostic.sources.every((source) => visibleSources.has(source)) &&
        clean(diagnostic.message)
          ? [
              {
                ...diagnostic,
                sources: diagnostic.sources.map((source) =>
                  visibleSources.get(source)!,
                ),
              },
            ]
          : [],
    );
    return {
      project,
      profile: workspace.profile,
      context: documents,
      provenance,
      diagnostics,
      excluded,
    };
  }

  function skills({ workspace, path, inProject }: Selection) {
    return workspace.skills.flatMap((skill) => {
      const source = relative(path, skill.source).split(sep).join("/");
      if (
        !inProject(skill.source) ||
        !eligiblePath(source) ||
        skill.metadata.visibility === "private" ||
        !clean(source, skill.body, JSON.stringify(skill.metadata))
      )
        return [];
      return [
        {
          id: skill.name,
          name: skill.name,
          description: skill.description,
          source: source.split("/").slice(0, -2).join("/"),
          active: skill.active,
        },
      ];
    });
  }

  const list = async () => {
    const rows = await projects();
    return { projects: rows, total: rows.length };
  };
  const overview = async ({ projectId }: { projectId: string }) => {
    const selection = await selected(projectId);
    return {
      ...selection.project,
      contextAvailable: context(selection).context.length > 0,
      skillsAvailable: skills(selection).length > 0,
    };
  };
  const resolved = async ({ projectId }: { projectId: string }) => {
    const result = context(await selected(projectId));
    if (
      result.context.some(
        ({ content }) => Buffer.byteLength(content) > 512 * 1024,
      )
    )
      throw new ReadError(
        "response_too_large",
        "Resolved context document exceeds 512 KiB.",
      );
    return result;
  };
  const inventory = async ({ projectId }: { projectId: string }) => {
    const rows = skills(await selected(projectId));
    return { skills: rows, total: rows.length };
  };
  const read = async ({
    projectId,
    skillId,
  }: {
    projectId: string;
    skillId: string;
  }) => {
    const selection = await selected(projectId);
    if (!selection.workspace.skills.some((skill) => skill.name === skillId))
      throw new ReadError(
        "skill_not_found",
        "Skill is unavailable for this project.",
      );
    if (!skills(selection).some((skill) => skill.id === skillId))
      throw new ReadError("access_denied", "Skill is restricted.");
    try {
      const pkg = await readSelectedProjectSkill(selection.path, skillId);
      const root = join(selection.path, pkg.path);
      if (
        !selection.inProject(root) ||
        ![...pkg.files, ...pkg.omitted].every(
          ({ path }) => selection.inProject(join(root, path)) && clean(path),
        )
      )
        throw new ReadError(
          "access_denied",
          "Skill package contains restricted files.",
        );
      return {
        skill: {
          id: skillId,
          name: pkg.skill.name,
          description: pkg.skill.description,
        },
        files: pkg.files,
        omitted: pkg.omitted
          .filter(({ reason }) => reason === "binary")
          .map(({ path }) => ({ path, reason: "binary" as const })),
        privateFilesOmitted: pkg.omitted.filter(
          ({ reason }) => reason === "private",
        ).length,
      };
    } catch (error) {
      if (error instanceof ContextStoreError) {
        if (error.status === 404)
          throw new ReadError(
            "skill_not_found",
            "Skill is unavailable for this project.",
          );
        if (error.status === 413)
          throw new ReadError(
            "response_too_large",
            "Skill file exceeds 512 KiB.",
          );
        if (error.status === 422)
          throw new ReadError(
            "access_denied",
            "Skill package contains restricted files.",
          );
      }
      throw error;
    }
  };
  return { list, overview, resolved, inventory, read };
}

export type ProjectData = ReturnType<typeof projectData>;
