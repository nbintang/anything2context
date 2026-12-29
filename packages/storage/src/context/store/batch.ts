import { makeRevision } from "@/context/store/access";
import type { contextQueries } from "@/context/store/queries";
import { readProjectContextSource } from "@/context/sources";
import { ContextStoreError } from "@/filesystem/errors";
import { readBoundedFile, writeFileAtomic } from "@/filesystem/file-operations";
import { exists, safePath } from "@/filesystem/paths";
import { renderDiff } from "@anything2context/core";
import { safeProjectText } from "@anything2context/core/project-context";
import { lstat, readdir, unlink } from "node:fs/promises";
import { dirname, join } from "node:path";
import { z } from "zod";

const changeSchema = z.strictObject({
  name: z
    .string()
    .regex(/^generated\/[a-z0-9]+(?:-[a-z0-9]+)*\.md$/)
    .max(86),
  before: z.string().optional(),
  after: z.string(),
  mode: z.number().int().min(0).max(0o777),
});
const journalSchema = z.strictObject({
  schema_version: z.literal(1),
  changes: z.array(changeSchema).min(1).max(12),
});
export type ContextBatchChange = z.infer<typeof changeSchema>;

const stale = () =>
  new ContextStoreError(412, "Context changed. Review a new proposal.");
const fold = (value: string) => value.normalize("NFC").toLowerCase();

export function contextBatch(
  root: string,
  mutate: <T>(change: () => Promise<T>) => Promise<T>,
  { read }: ReturnType<typeof contextQueries>,
) {
  const journalPath = () =>
    safePath(root, join(root, "private", "project-context-pending.json"));

  async function current(name: string) {
    const path = await safePath(root, join(root, name));
    const parent = dirname(path);
    if (
      (await readdir(root)).some(
        (entry) => fold(entry) === "generated" && entry !== "generated",
      )
    )
      throw stale();
    if (!(await exists(parent))) return;
    if (
      (await readdir(parent)).some(
        (entry) =>
          fold(entry) === fold(name.slice(10)) && entry !== name.slice(10),
      )
    )
      throw stale();
    if (!(await exists(path))) return;
    const stat = await lstat(path);
    if (!stat.isFile() || stat.nlink !== 1) throw stale();
    const info = await read(name);
    return info.prefix + info.body;
  }

  async function readJournal() {
    const path = await journalPath();
    if (!(await exists(path))) return;
    return journalSchema.parse(
      JSON.parse(
        (
          await readBoundedFile(path, 2 * 1024 * 1024, {
            tooLarge: "Recovery journal too large.",
            changed: "Recovery journal changed.",
          })
        ).toString("utf8"),
      ),
    );
  }

  async function rollback(changes: ContextBatchChange[]) {
    for (const change of [...changes].reverse()) {
      const source = await current(change.name);
      if (source === change.before) continue;
      if (source !== change.after) throw stale();
      const path = await safePath(root, join(root, change.name));
      const check = async () => {
        if ((await current(change.name)) !== change.after) throw stale();
      };
      if (change.before === undefined) {
        await check();
        await unlink(path);
      } else await writeFileAtomic(path, change.before, change.mode, check);
    }
    await unlink(await journalPath());
  }

  return {
    async hasInterruptedBatch() {
      return exists(await journalPath());
    },
    async previewBatchRecovery() {
      const journal = await readJournal();
      if (!journal)
        throw new ContextStoreError(404, "No interrupted context conversion.");
      const diff = [];
      for (const change of journal.changes) {
        const source = await current(change.name);
        if (source === change.before) continue;
        if (source !== change.after) throw stale();
        diff.push(change.name + "\n" + renderDiff(source, change.before ?? ""));
      }
      return {
        diff: diff.join("\n\n"),
        revision: makeRevision(JSON.stringify(journal)),
      };
    },
    recoverBatch(revision: string) {
      return mutate(async () => {
        const journal = await readJournal();
        if (!journal || makeRevision(JSON.stringify(journal)) !== revision)
          throw stale();
        await rollback(journal.changes);
      });
    },
    applyReviewedBatch(
      changes: ContextBatchChange[],
      validate: () => Promise<void>,
    ) {
      return mutate(async () => {
        if (await readJournal())
          throw new ContextStoreError(
            412,
            "Recover the interrupted context conversion first.",
          );
        await validate();
        if (!changes.length) return;
        for (const change of changes) {
          changeSchema.parse(change);
          if (
            !safeProjectText(change.after) ||
            Buffer.byteLength(change.after) > 512 * 1024
          )
            throw new ContextStoreError(
              422,
              "Generated context is unsafe or too large.",
            );
          readProjectContextSource(
            Buffer.from(change.after),
            change.name,
            new Date(),
          );
          if ((await current(change.name)) !== change.before) throw stale();
        }
        const journal = JSON.stringify({ schema_version: 1, changes });
        if (Buffer.byteLength(journal) > 2 * 1024 * 1024)
          throw new ContextStoreError(
            413,
            "Recovery journal exceeds conversion limits.",
          );
        await writeFileAtomic(
          await journalPath(),
          journal,
          0o600,
          undefined,
          undefined,
          true,
        );
        const written: ContextBatchChange[] = [];
        try {
          for (const change of changes) {
            const path = await safePath(root, join(root, change.name));
            await writeFileAtomic(
              path,
              change.after,
              change.mode,
              async () => {
                if ((await current(change.name)) !== change.before)
                  throw stale();
              },
              undefined,
              change.before === undefined,
            );
            written.push(change);
          }
          await unlink(await journalPath());
        } catch (error) {
          try {
            await rollback(written);
          } catch {
            throw new ContextStoreError(
              412,
              "Context write stopped. Recover the interrupted context conversion.",
            );
          }
          throw error;
        }
      });
    },
  };
}
