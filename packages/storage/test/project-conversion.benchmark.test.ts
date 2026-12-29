import { expect, test } from "vitest";
import {
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { estimateContextTokens } from "@anything2context/core/project-context";
import { prepareProjectContext, startProjectAnalysis } from "../src/index";

test.skipIf(!process.env.A2C_BENCHMARK)(
  "measure conversion on a reproducible repository",
  async () => {
    const samples: Record<string, Array<Record<string, number>>> = {};
    const skill = await readFile(
      new URL("../../mcp/skills/project-to-context/SKILL.md", import.meta.url),
      "utf8",
    );
    const root = await mkdtemp(join(tmpdir(), "a2c-analysis-benchmark-"));
    try {
      for (const size of [16, 300, 2000]) {
        for (let iteration = 0; iteration < 5; iteration++) {
          const project = join(root, "fixture-" + size + "-" + iteration);
          const home = project + "-home";
          await mkdir(join(project, "src"), { recursive: true });
          const manifest = join(project, "package.json");
          const code =
            "export function launch() { return 'example'; }\n" +
            Array.from(
              { length: 80 },
              (_, i) => "// implementation detail " + i,
            ).join("\n");
          await writeFile(
            manifest,
            '{"name":"fixture","scripts":{"test":"node --test"}}',
          );
          for (let index = 0; index < size; index++)
            await writeFile(
              join(
                project,
                "src",
                index ? "module-" + index + ".ts" : "main.ts",
              ),
              code,
            );
          async function sample(
            label: string,
            run: () => Promise<Record<string, number>>,
          ) {
            const started = performance.now();
            const metrics = await run();
            (samples[size + " " + label] ??= []).push({
              ms: performance.now() - started,
              workerPeakKiB: process.resourceUsage().maxRSS,
              ...metrics,
            });
          }
          await sample("direct selected reads", async () => {
            const listing = JSON.stringify(await readdir(join(project, "src")));
            const facts = await readFile(manifest, "utf8");
            const entry = await readFile(
              join(project, "src", "main.ts"),
              "utf8",
            );
            expect(facts).toContain("node --test");
            expect(entry).toContain("launch");
            return {
              calls: 3,
              reads: 2,
              bytes: Buffer.byteLength(facts + entry),
              responseBytes: Buffer.byteLength(listing + facts + entry),
              estimatedTokens: estimateContextTokens(listing + facts + entry),
            };
          });
          const analyze = async (save: boolean, focus: boolean) => {
            const analysis = await startProjectAnalysis(home, project);
            const overview = analysis.overview(skill, {});
            if (!("evidence" in overview) || !("candidates" in overview))
              throw new Error("Overview incomplete");
            const lists = (
              overview as { candidates: { id: string; path: string }[] }
            ).candidates;
            const pkg = overview.evidence.find(
              ({ path }) => path === "package.json",
            )!;
            expect(pkg.facts?.scripts).toContain("test");
            let payload = JSON.stringify(overview);
            let calls = 1;
            if (focus) {
              const candidate = lists.find(
                ({ path }) => path === "src/main.ts",
              )!;
              const evidence = await analysis.evidence([
                { id: candidate.id, topic: "launch" },
              ]);
              expect(JSON.stringify(evidence)).toContain("launch");
              payload += JSON.stringify(evidence);
              calls++;
            }
            if (save) {
              const review = await prepareProjectContext(home, analysis, [
                {
                  name: "development",
                  title: "Development",
                  facts: [
                    {
                      text: "Run the manifest's test script.",
                      evidence: [pkg.id],
                    },
                  ],
                },
              ]);
              await review.apply(review.digest);
              calls++;
            }
            return {
              ...analysis.metrics(),
              calls,
              responseBytes: Buffer.byteLength(payload),
            };
          };
          await sample("cold progressive and save", () => analyze(true, true));
          await sample("warm overview", () => analyze(false, false));
          await writeFile(
            join(project, "src", "main.ts"),
            code.replace("'example'", "'updated'"),
          );
          await sample("incremental progressive", () => analyze(false, true));
        }
      }
      for (const [name, values] of Object.entries(samples)) {
        const sorted = values.map(({ ms }) => ms!).sort((a, b) => a - b);
        const sample = values.at(-1)!;
        console.log(
          JSON.stringify({
            name,
            medianMs: +sorted[2]!.toFixed(2),
            p95Ms: +sorted.at(-1)!.toFixed(2),
            ...Object.fromEntries(
              Object.entries(sample).filter(([key]) => key !== "ms"),
            ),
          }),
        );
      }
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  },
  120_000,
);
