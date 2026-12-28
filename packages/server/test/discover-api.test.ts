import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import { createApp } from "../src/index.js";
import {
  fixtureArchive,
  fixtureCommit,
  fixtureManifest,
  fixtureSkill,
  writeRegistryFixture,
} from "../../storage/test/registry-fixture.js";

it("imports the exact catalog revision through existing authenticated review and records its relationship", async () => {
  const root = await mkdtemp(join(tmpdir(), "anything2context-discover-api-"));
  const home = join(root, "home");
  const directory = join(root, "registry");
  const skill = fixtureSkill();
  const initial = await writeRegistryFixture(directory, [skill]);
  vi.stubEnv("A2C_DEV_REGISTRY_DIR", directory);
  const fetcher = vi.fn<typeof fetch>(async (input) => {
    const url = new URL(String(input));
    expect(url.origin).toBe("https://api.github.com");
    if (url.pathname === "/repos/owner/skills/commits/" + fixtureCommit)
      return Response.json({ sha: fixtureCommit });
    if (url.pathname === "/repos/owner/skills/zipball/" + fixtureCommit)
      return new Response(new Uint8Array(fixtureArchive));
    throw new Error("Unexpected URL.");
  });
  vi.stubGlobal("fetch", fetcher);
  const app = createApp(home, root);
  const base = "http://127.0.0.1:3210/api/managed-skills";
  const request = (
    path: string,
    data: unknown,
    method = "POST",
    origin = "http://127.0.0.1:3210",
  ) =>
    app.request(base + path, {
      method,
      headers: { Origin: origin, "Content-Type": "application/json" },
      body: JSON.stringify(data),
    });
  try {
    expect(
      (await request("/discover/sync", {}, "POST", "http://invalid.test"))
        .status,
    ).toBe(403);
    expect((await request("/discover/sync", {})).status).toBe(200);
    const browse = async (query = "") =>
      (await (await app.request(base + "/discover?" + query)).json()).results;
    expect((await browse("q=react")).rows[0]).toMatchObject({
      relationship: "Not imported",
      name: skill.name,
    });
    expect(
      (
        await browse(
          "q=react&category=Design&repository=owner&tag=frontend&license=MIT&imported=Not+imported",
        )
      ).total,
    ).toBe(1);
    expect(
      (await browse("q=react&category=Development&tag=frontend")).total,
    ).toBe(0);
    expect(fetcher).not.toHaveBeenCalled();
    const selection = { id: skill.id, commit: fixtureCommit };
    const details = (input: Record<string, string> = {}) =>
      app.request(
        base +
          "/discover/package?" +
          new URLSearchParams({ ...selection, ...input }),
      );
    expect((await details({ commit: "b".repeat(40) })).status).toBe(412);
    expect((await details({ file: "../private.txt" })).status).toBe(422);
    expect((await (await details()).json()).text).toBe(fixtureManifest);
    expect(
      (await (await details({ file: "assets/palette.bin" })).json()).bytes,
    ).toBe(3);
    expect(fetcher).toHaveBeenCalledTimes(2);
    const reviewResponse = await request("/import", {
      type: "registry",
      ...selection,
    });
    expect(reviewResponse.status).toBe(200);
    const review = await reviewResponse.json();
    expect(review.rows[0].origin).toMatchObject({
      commit: fixtureCommit,
      sourceId: skill.id,
      catalogVersion: initial.manifest.catalogVersion,
      packageLicense: "MIT",
    });
    expect(review.rows[0].validation).not.toHaveProperty("skill");
    const decisions = [{ id: review.rows[0].id, action: "import" }];
    expect(
      (
        await request(
          "/import",
          { id: review.id, token: "outdated", decisions },
          "PUT",
        )
      ).status,
    ).toBe(412);
    const fresh = await (
      await request("/import", { type: "registry", ...selection })
    ).json();
    await writeRegistryFixture(directory, [skill, fixtureSkill(1)]);
    expect((await request("/discover/sync", {})).status).toBe(200);
    expect(
      await (
        await request(
          "/import",
          { id: fresh.id, token: fresh.token, decisions },
          "PUT",
        )
      ).json(),
    ).toEqual([{ name: skill.name, status: "completed" }]);
    expect(
      await readFile(
        join(home, "skills", skill.name, "references", "notes.txt"),
        "utf8",
      ),
    ).toBe("Review component accessibility.");
    expect((await browse("imported=Imported")).rows[0]).toMatchObject({
      relationship: "Imported",
      managedName: skill.name,
    });
    expect(
      await readFile(
        join(home, "managed-skill-metadata", skill.name + ".toml"),
        "utf8",
      ),
    ).toContain(initial.manifest.catalogVersion);
    const duplicate = await (
      await request("/import", { type: "registry", ...selection })
    ).json();
    expect(duplicate.rows[0].status).toBe("duplicate");
    const newRevision = {
      ...skill,
      source: { ...skill.source, commit: "b".repeat(40) },
    };
    await writeRegistryFixture(directory, [newRevision]);
    await request("/discover/sync", {});
    expect((await browse()).rows[0].relationship).toBe(
      "Different revision available",
    );

    const githubResponse = await request("/import", {
      type: "github",
      url: "https://github.com/owner/skills",
      kind: "commit",
      ref: fixtureCommit,
    });
    expect(githubResponse.status).toBe(200);
    const github = await githubResponse.json();
    const name = "frontend-design-from-github";
    const imported = await request(
      "/import",
      {
        id: github.id,
        token: github.token,
        decisions: [{ id: github.rows[0].id, action: "duplicate", name }],
      },
      "PUT",
    );
    expect(await imported.json()).toEqual([{ name, status: "completed" }]);
    const managed = await app.request(base + "?view=index");
    expect(await managed.json()).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          name,
          origin: expect.objectContaining({
            type: "github",
            commit: fixtureCommit,
          }),
        }),
      ]),
    );
  } finally {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    await rm(root, { recursive: true, force: true });
  }
});
