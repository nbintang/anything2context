import { mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import {
  parseConfiguration,
  parseToml,
  serializeToml,
} from "@anything2context/core";
import { initialize, registerProject } from "@anything2context/storage";
import { createApp } from "../src/index.js";

const host = "http://127.0.0.1:3210";
let root: string;
let home: string;
let project: string;
let app: ReturnType<typeof createApp>;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "anything2context-settings-"));
  home = join(root, "home");
  project = join(root, "project");
  await initialize(home, "global");
  await initialize(join(project, ".a2c"), "project");
  await registerProject(home, project);
  app = createApp(home, root);
});

afterEach(() => rm(root, { recursive: true, force: true }));

function form(section: string, path?: string) {
  return (
    host +
    "/api/settings/form?" +
    new URLSearchParams({ section, ...(path && { project: path }) })
  );
}

function request(url: string, method: string, body: unknown, token?: string) {
  return app.request(url, {
    method,
    headers: {
      "Content-Type": "application/json",
      Origin: host,
      ...(token && { "If-Match": token }),
    },
    body: JSON.stringify(body),
  });
}

it("explains why switching to a cloud provider is blocked before Ask AI sends a request", async () => {
  const records = await (
    await app.request(host + "/api/project-records")
  ).json();
  const query = new URLSearchParams({
    projectId: records.projects[0].id,
    path: "project.md",
  });
  const { revision } = await (
    await app.request(host + "/api/context?" + query)
  ).json();
  const endpoint = "https://generativelanguage.googleapis.com/v1beta/openai/";
  const settings = {
    policy: "trusted",
    model: "gemini-4-hydrogen",
    providers: { gemini: { endpoint } },
  };
  const configure = (overrides: object = {}) =>
    writeFile(
      join(home, "config.toml"),
      serializeToml({
        schema_version: 1,
        settings: { ai: { ...settings, ...overrides } },
      }),
    );
  const explain = async (expected: string) => {
    for (const route of ["editor/preflight", "models"]) {
      const response = await request(
        host + "/api/ai/" + route + "?" + query,
        "POST",
        { prompt: "Improve this draft." },
        revision,
      );
      expect(response.status).toBe(422);
      expect((await response.json()).error).toBe(expected);
    }
  };
  await configure();
  await explain(
    "Select a provider in Global Settings or Project Settings under AI Providers.",
  );
  await configure({ provider: "gemini" });
  await explain(
    "Trusted Providers excludes this provider. Add it to the trusted provider list in Global Settings.",
  );
  await configure({ provider: "gemini", policy: "ask", model: undefined });
  const missingModel = await request(
    host + "/api/ai/editor/preflight?" + query,
    "POST",
    { prompt: "Improve this draft." },
    revision,
  );
  expect((await missingModel.json()).error).toBe(
    "Set a default model in Global Settings or a model override in Project Settings.",
  );
  await configure({ provider: "gemini", policy: "ask" });
  await writeFile(
    join(project, ".a2c", "ai.toml"),
    'schema_version = 1\n[settings.ai]\npolicy = "local-only"\n',
  );
  await explain(
    "Local Only blocks this external provider. Check the Global and Project AI privacy policies.",
  );
  await writeFile(join(project, ".a2c", "ai.toml"), "schema_version = 1\n");
  await configure({
    provider: "gemini",
    policy: "ask",
    providers: {
      gemini: {
        endpoint:
          "https://generativelanguage.googleapis.com/v1beta/interactions",
      },
    },
  });
  await explain(
    "Gemini Interactions cannot be used as an OpenAI-compatible base URL. Use https://generativelanguage.googleapis.com/v1beta/openai/.",
  );
});

it("reviews exact setting changes and reviews normalization and preserves custom fields and original source", async () => {
  const file = join(project, ".a2c", "config.toml");
  const initial = [
    "schema_version = 1",
    "# Keep this project note",
    'targets = ["agents-md", "agents-md", "custom-agent"]',
    'private_extension = "keep" # Keep this extension',
    "[settings.custom]",
    "nested = [false, 2]",
    "[skills.review]",
    "enabled = false",
    'custom = "keep"',
    "",
  ].join("\r\n");
  await writeFile(file, initial);
  const url = form("general", project);
  const snapshot = await (await app.request(url)).json();
  expect(snapshot).not.toHaveProperty("source");
  expect(snapshot.values).not.toHaveProperty("targets");
  const draft = {
    revision: snapshot.revision,
    values: {
      ...snapshot.values,
      inherit_global: false,
      skills: { review: { enabled: true, version: "2.0.0" } },
    },
  };
  expect((await request(url, "PUT", draft)).status).toBe(412);
  const review = await (await request(url, "POST", draft)).json();
  expect(review.changes).toContainEqual({
    field: "Inherit shared settings and skills",
    before: "On",
    after: "Off",
  });
  expect(await readFile(file, "utf8")).toBe(initial);
  expect((await request(url, "PUT", draft, review.token)).status).toBe(200);
  expect((await request(url, "PUT", draft, review.token)).status).toBe(412);
  const updated = await readFile(file, "utf8");
  expect(review.before).toBe(initial);
  expect(review.after).toBe(updated);
  expect(parseToml(updated)).toMatchObject({
    private_extension: "keep",
    targets: ["agents-md", "agents-md", "custom-agent"],
    skills: { review: { custom: "keep" } },
  });
  expect(parseConfiguration(updated)).toMatchObject({
    inherit_global: false,
    settings: { custom: { nested: [false, 2] } },
    skills: { review: { enabled: true, version: "2.0.0" } },
  });
  expect(await readFile(file + ".bak", "utf8")).toBe(initial);
  expect(
    parseConfiguration(await readFile(join(home, "config.toml"), "utf8"))
      .inherit_global,
  ).toBe(true);
});

it("edits the active AI source and binds project reviews to the global provider revision", async () => {
  const globalFile = join(home, "config.toml");
  const globalSource = serializeToml({
    schema_version: 1,
    settings: {
      ai: {
        policy: "ask",
        provider: "existing",
        model: "default-model",
        providers: { existing: { endpoint: "http://127.0.0.1:4444/v1" } },
      },
    },
  });
  await writeFile(globalFile, globalSource);
  const globalUrl = form("ai");
  const global = await (await app.request(globalUrl)).json();
  expect(global.path).toBe(globalFile);
  expect(global.values).toMatchObject({ policy: "ask", provider: "existing" });
  const update = {
    revision: global.revision,
    values: { ...global.values, model: "changed" },
  };
  const review = await (await request(globalUrl, "POST", update)).json();
  expect((await request(globalUrl, "PUT", update, review.token)).status).toBe(
    200,
  );
  await expect(
    readFile(join(home, "ai", "providers.toml"), "utf8"),
  ).rejects.toMatchObject({ code: "ENOENT" });

  const url = form("ai", project);
  const local = await (await app.request(url)).json();
  expect(local.path).toBe(join(await realpath(project), ".a2c", "ai.toml"));
  expect(local.globalProviders).toEqual(["existing"]);
  expect(local.globalDefaults).toEqual({
    policy: "ask",
    provider: "existing",
    model: "changed",
  });
  expect(local.values).toEqual({ section: "ai" });
  const draft = {
    revision: local.revision,
    values: { ...local.values, provider: "existing", model: "project-model" },
  };
  const invalid = {
    ...draft,
    values: { ...draft.values, providers: global.values.providers },
  };
  expect((await request(url, "POST", invalid)).status).toBe(422);
  const localReview = await (await request(url, "POST", draft)).json();
  await writeFile(globalFile, globalSource + "# manual edit\n");
  expect((await request(url, "PUT", draft, localReview.token)).status).toBe(
    412,
  );
  const refreshed = await (await app.request(url)).json();
  draft.revision = refreshed.revision;
  const refreshedReview = await (await request(url, "POST", draft)).json();
  expect((await request(url, "PUT", draft, refreshedReview.token)).status).toBe(
    200,
  );
  await writeFile(
    join(project, ".a2c", "config.toml"),
    'schema_version = 1\n[settings.ai]\nmodel = "legacy"\n',
  );
  const effective = await (
    await app.request(
      host + "/api/ai/settings?" + new URLSearchParams({ project }),
    )
  ).json();
  expect(effective).toMatchObject({ model: "project-model", enabled: true });
  expect((await (await app.request(url)).json()).values.model).toBe(
    "project-model",
  );
  const configured = await (await app.request(url)).json();
  expect(configured.globalDefaults.model).toBe("default-model");
  const reset = { revision: configured.revision, values: { section: "ai" } };
  const resetReview = await (await request(url, "POST", reset)).json();
  expect(resetReview.changes).toContainEqual({
    field: "Model",
    before: "project-model",
    after: "Use global setting",
  });
  expect((await request(url, "PUT", reset, resetReview.token)).status).toBe(
    200,
  );
  const inherited = await (await app.request(url)).json();
  expect(inherited.values).toEqual({ section: "ai" });
  expect(inherited.globalDefaults.model).toBe("default-model");
  expect(await readFile(globalFile, "utf8")).toBe(
    globalSource + "# manual edit\n",
  );
  expect(
    await (
      await app.request(
        host + "/api/ai/settings?" + new URLSearchParams({ project }),
      )
    ).json(),
  ).toMatchObject({
    providerId: "existing",
    model: "default-model",
    enabled: true,
  });
});

it("validates providers and rejects secrets before generating a preview", async () => {
  const url = form("ai");
  const snapshot = await (await app.request(url)).json();
  expect(snapshot.path).toBe(join(home, "ai", "providers.toml"));
  const input = (endpoint: string, model?: string) => ({
    revision: snapshot.revision,
    values: {
      ...snapshot.values,
      model,
      providers: { local: { endpoint, credential_env: "A2C_TEST_KEY" } },
    },
  });
  expect(
    (await request(url, "POST", input("http://example.test/v1"))).status,
  ).toBe(422);
  const response = await request(
    url,
    "POST",
    input("http://127.0.0.1/v1", "sk-proj-" + "s".repeat(48)),
  );
  expect(response.status).toBe(422);
  expect(await response.json()).toEqual({
    error: "Secrets are not allowed in configuration.",
  });
  await expect(readFile(snapshot.path)).rejects.toMatchObject({
    code: "ENOENT",
  });
});
