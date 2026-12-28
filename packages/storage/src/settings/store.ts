import { readApplicationFile } from "@/filesystem/application-file";
import { ContextStoreError } from "@/filesystem/errors";
import { writeFileAtomic } from "@/filesystem/file-operations";
import { safePath } from "@/filesystem/paths";
import { projectContextHome } from "@/workspace/context-home";
import {
  aiSettingsForm,
  convertYamlConfiguration,
  generalSettingsForm,
  parseConfiguration,
  policyNames,
  readSettingsForm,
  resolveAiSettings,
  configurationHasSecrets,
  updateSettingsForm,
  type SettingsForm,
} from "@anything2context/core";
import { createHash } from "node:crypto";
import { constants, copyFile } from "node:fs/promises";
import { join } from "node:path";

const initial = "schema_version = 1\n";

function revision(...values: unknown[]) {
  return createHash("sha256").update(JSON.stringify(values)).digest("hex");
}

export function createSettingsStore(home: string) {
  let writes: Promise<unknown> = Promise.resolve();

  function enqueue<T>(write: () => Promise<T>) {
    const operation = writes.then(write);
    writes = operation.catch(() => undefined);
    return operation;
  }

  async function file(root: string, name: string) {
    const current = await readApplicationFile(root, join(root, name));
    return { ...current, name, source: current.source ?? initial };
  }

  function configFile(root: string, ai: boolean) {
    return file(
      root,
      ai ? (root === home ? "ai/providers.toml" : "ai.toml") : "config.toml",
    );
  }

  function read(settingsFile: Awaited<ReturnType<typeof file>>) {
    try {
      return parseConfiguration(settingsFile.source, settingsFile.format)
        .settings;
    } catch {
      throw new ContextStoreError(
        422,
        "Invalid configuration in " + settingsFile.path,
      );
    }
  }

  async function aiFile(root: string) {
    const dedicated = await configFile(root, true);
    if (dedicated.sourcePath) return dedicated;
    const general = await configFile(root, false);
    return read(general).ai === undefined ? dedicated : general;
  }

  async function write(
    root: string,
    current: Awaited<ReturnType<typeof file>>,
    source: string,
  ) {
    if (current.sourcePath && current.format === "toml") {
      await safePath(root, current.path + ".bak");
      await copyFile(
        current.path,
        current.path + ".bak",
        constants.COPYFILE_EXCL,
      ).catch((error) => {
        if (error.code !== "EEXIST") throw error;
      });
    }
    await writeFileAtomic(
      current.path,
      source,
      0o600,
      async () => {
        const latest = await file(root, current.name);
        if (
          latest.sourcePath !== current.sourcePath ||
          latest.source !== current.source
        )
          throw new ContextStoreError(
            412,
            "Configuration changed; reload before saving",
          );
      },
      undefined,
      current.format !== "toml" || !current.sourcePath,
    );
  }

  function rootFor(project?: string) {
    return project ? projectContextHome(project) : home;
  }

  async function readAi(root: string) {
    return read(await aiFile(root));
  }

  async function snapshot(
    project: string | undefined,
    section: SettingsForm["section"],
  ) {
    const root = rootFor(project);
    const current =
      section === "ai" ? await aiFile(root) : await configFile(root, false);
    const global = project && section === "ai" ? await aiFile(home) : undefined;
    const version = (entry: typeof current) => [
      entry.path,
      entry.sourcePath,
      entry.source,
    ];
    return {
      root,
      current,
      global,
      revision: revision(section, version(current), global && version(global)),
    };
  }

  function readForm(
    current: Awaited<ReturnType<typeof file>>,
    section: SettingsForm["section"],
    project: boolean,
  ) {
    try {
      const values = readSettingsForm(
        current.source,
        section,
        project,
        current.format,
      );
      if (configurationHasSecrets(current.source, current.format))
        throw new Error();
      if (values.section === "ai") {
        for (const { endpoint } of Object.values(values.providers ?? {})) {
          const url = URL.parse(endpoint);
          if (url && (url.username || url.password || url.search || url.hash))
            throw new Error();
        }
      }
      return values;
    } catch {
      throw new ContextStoreError(
        422,
        "Check configuration in " + current.path,
      );
    }
  }

  async function prepare(
    project: string | undefined,
    section: SettingsForm["section"],
    input: unknown,
  ) {
    if (
      !input ||
      typeof input !== "object" ||
      !("revision" in input) ||
      typeof input.revision !== "string" ||
      !("values" in input)
    )
      throw new ContextStoreError(
        400,
        "Settings values and revision required.",
      );
    const schema = section === "ai" ? aiSettingsForm : generalSettingsForm;
    const after = schema.safeParse(input.values);
    if (!after.success)
      throw new ContextStoreError(
        422,
        "Invalid settings field: " + after.error.issues[0]?.path.join("."),
      );
    const state = await snapshot(project, section);
    if (state.revision !== input.revision)
      throw new ContextStoreError(
        412,
        "Configuration changed. Copy any edits you want to keep, then reload settings.",
      );
    const before = readForm(state.current, section, !!project);
    try {
      const update = updateSettingsForm(
        state.current.source,
        before,
        after.data,
        !!project,
        state.current.format,
      );
      if (
        configurationHasSecrets(
          update.source,
          update.changes.length ? "toml" : state.current.format,
        )
      )
        throw new Error("Secrets are not allowed in configuration.");
      const format = update.changes.length ? "toml" : state.current.format;
      if (section === "ai") {
        const settings = parseConfiguration(update.source, format).settings;
        if (state.global) resolveAiSettings(read(state.global), settings);
        else resolveAiSettings(settings, {});
      } else {
        parseConfiguration(update.source, format);
      }
      return {
        ...state,
        ...update,
        token: revision(state.revision, update.source),
      };
    } catch (error) {
      if (error instanceof ContextStoreError) throw error;
      throw new ContextStoreError(
        422,
        error instanceof Error
          ? error.message.replace(/^Invalid URL$/, "Invalid provider endpoint")
          : "Invalid configuration.",
      );
    }
  }

  return {
    readAi,
    async getRaw(project: string | undefined, ai: boolean) {
      const current = await configFile(rootFor(project), ai);
      const { source, path, format, name } = current;
      try {
        if (configurationHasSecrets(source, format)) throw new Error();
        const editableSource =
          format === "yaml" ? convertYamlConfiguration(source, name) : source;
        return { source, editableSource, path };
      } catch {
        throw new ContextStoreError(
          422,
          "Check configuration in " + current.sourcePath,
        );
      }
    },
    putRaw(
      project: string | undefined,
      ai: boolean,
      source: string,
      before: string,
    ) {
      return enqueue(async () => {
        const root = rootFor(project);
        try {
          const settings = parseConfiguration(source).settings;
          if (project) resolveAiSettings(await readAi(home), settings);
          else resolveAiSettings(settings, {});
        } catch (error) {
          throw new ContextStoreError(
            422,
            error instanceof Error ? error.message : "Invalid configuration",
          );
        }
        if (configurationHasSecrets(source, "toml"))
          throw new ContextStoreError(
            422,
            "Secrets are not allowed in configuration",
          );
        const current = await configFile(root, ai);
        if (current.source !== before)
          throw new ContextStoreError(
            412,
            "Configuration changed; reload before saving",
          );
        await write(root, current, source);
      });
    },
    async getForm(
      project: string | undefined,
      section: SettingsForm["section"],
    ) {
      const state = await snapshot(project, section);
      const values = readForm(state.current, section, !!project);
      const global = state.global && readForm(state.global, "ai", false);
      return {
        path: state.current.path,
        revision: state.revision,
        values,
        policies: section === "ai" ? policyNames : undefined,
        globalDefaults:
          global?.section === "ai"
            ? {
                policy: global.policy ?? "disabled",
                provider: global.provider,
                model: global.model,
              }
            : undefined,
        globalProviders:
          global?.section === "ai"
            ? Object.keys(global.providers ?? {})
            : undefined,
      };
    },
    async review(
      project: string | undefined,
      section: SettingsForm["section"],
      input: unknown,
    ) {
      const { changes, removedProviders, token, current, source } =
        await prepare(project, section, input);
      return {
        changes,
        removedProviders,
        token,
        before: current.source,
        after: source,
      };
    },
    apply(
      project: string | undefined,
      section: SettingsForm["section"],
      input: unknown,
      token: string | undefined,
    ) {
      return enqueue(async () => {
        const update = await prepare(project, section, input);
        if (token !== update.token)
          throw new ContextStoreError(
            412,
            "Review these settings before saving.",
          );
        if (update.changes.length)
          await write(update.root, update.current, update.source);
      });
    },
  };
}
