import { ContextStoreError } from "@/filesystem/errors";
import { safePath } from "@/filesystem/paths";
import { mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

export async function withProjectRegistryLock<T>(
  home: string,
  run: () => Promise<T>,
  recoverInterrupted = false,
) {
  return withFileLock(home, "projects.yaml.lock", run, recoverInterrupted);
}

export async function withFileLock<T>(
  home: string,
  name: string,
  run: () => Promise<T>,
  recoverInterrupted = false,
) {
  await safePath(home);
  await mkdir(home, { recursive: true });
  const lock = await safePath(home, join(home, name));
  for (let attempt = 0; ; attempt++) {
    try {
      await writeFile(lock, JSON.stringify({ pid: process.pid }), {
        flag: "wx",
        mode: 0o600,
      });
      break;
    } catch (error) {
      if (!(
        error instanceof Error &&
        "code" in error &&
        error.code === "EEXIST"
      ))
        throw error;
      if (recoverInterrupted) {
        const original = await readFile(
          await safePath(home, lock),
          "utf8",
        ).catch(() => "");
        const owner = /^\{"pid":([1-9]\d{0,9})\}$/.exec(original);
        if (owner) {
          let exited = false;
          try {
            process.kill(Number(owner[1]), 0);
          } catch (failure) {
            exited =
              failure instanceof Error &&
              "code" in failure &&
              failure.code === "ESRCH";
          }
          if (exited) {
            const recovery = await safePath(home, lock + ".recover");
            await writeFile(recovery, "", { flag: "wx", mode: 0o600 });
            try {
              if (
                (await readFile(await safePath(home, lock), "utf8")) !==
                original
              )
                throw new ContextStoreError(
                  400,
                  "Project registry lock changed. Try recovery again.",
                );
              const result = await run();
              await unlink(lock);
              return result;
            } finally {
              await unlink(recovery);
            }
          }
        }
      }
      if (attempt >= 80)
        throw new ContextStoreError(
          400,
          "Project registry is busy. Retry once the other operation finishes.",
        );
      await delay(25);
    }
  }
  try {
    return await run();
  } finally {
    await unlink(lock);
  }
}
