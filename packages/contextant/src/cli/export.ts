import { join, resolve } from "node:path";
import {
  parseContext,
  renderDiff,
  resolveProjectContext,
  scanSecrets,
  type ContextDocument,
  type ResolvedContext,
} from "@contextant/core";
import { exportAdapters, type ExportAdapter } from "@contextant/adapters";
import type { Io } from "./io.js";
import {
  findMarkdownFiles,
  INIT_DIR,
  isInside,
  readTextFile,
  writeFileAtomic,
} from "./fs.js";

export interface ExportOptions {
  readonly dir?: string;
  /** ID adapter yang dipilih; undefined = semua. */
  readonly targets?: readonly string[];
  readonly assumeYes?: boolean;
}

interface PendingWrite {
  readonly absPath: string;
  readonly relPath: string;
  readonly content: string;
  readonly isNew: boolean;
  readonly diff: string;
}

async function confirm(io: Io, question: string): Promise<boolean> {
  io.stdout(`${question} [y/N] `);
  try {
    const answer = (await io.readLine()).trim().toLowerCase();
    return answer === "y" || answer === "yes";
  } catch {
    return false;
  }
}

async function loadDocuments(root: string): Promise<ContextDocument[]> {
  const sources = await findMarkdownFiles(join(root, INIT_DIR));
  const documents: ContextDocument[] = [];
  for (const path of sources) {
    try {
      documents.push(parseContext(await readTextFile(path)));
    } catch (error) {
      throw new Error(
        `${path}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }
  return documents;
}

function selectAdapters(targets?: readonly string[]): ExportAdapter[] {
  if (!targets || targets.length === 0) return [...exportAdapters];
  const wanted = new Set(targets);
  const selected = exportAdapters.filter((adapter) => wanted.has(adapter.id));
  const unknown = targets.filter(
    (id) => !exportAdapters.some((adapter) => adapter.id === id),
  );
  if (unknown.length > 0) {
    throw new Error(
      `Target tidak dikenal: ${unknown.join(", ")}. Tersedia: ${exportAdapters
        .map((adapter) => adapter.id)
        .join(", ")}`,
    );
  }
  return selected;
}

export async function runExport(
  io: Io,
  options: ExportOptions = {},
): Promise<number> {
  const root = resolve(options.dir ?? process.cwd());

  let documents: ContextDocument[];
  try {
    documents = await loadDocuments(root);
  } catch (error) {
    io.stderr(
      `Gagal membaca konteks: ${error instanceof Error ? error.message : String(error)}\n`,
    );
    return 1;
  }

  if (documents.length === 0) {
    io.stderr(
      "Tidak ada file konteks (.contextant/*.md). Jalankan `contextant init` dulu.\n",
    );
    return 1;
  }

  let resolved: ResolvedContext;
  try {
    resolved = resolveProjectContext(documents);
  } catch (error) {
    io.stderr(
      `Konteks tidak valid: ${error instanceof Error ? error.message : String(error)}\n`,
    );
    return 1;
  }

  const adapters = selectAdapters(options.targets);

  // Kumpulkan semua output lalu periksa secret sebelum menulis apa pun.
  const pending: PendingWrite[] = [];
  const seen = new Set<string>();
  for (const adapter of adapters) {
    for (const file of adapter.render(resolved)) {
      const relPath = file.path;
      if (seen.has(relPath)) {
        io.stderr(`Konflik path output: ${relPath} (adapter ${adapter.id})\n`);
        return 1;
      }
      seen.add(relPath);
      const absPath = join(root, ...relPath.split("/"));
      if (!isInside(root, absPath)) {
        io.stderr(`Path output di luar root ditolak: ${relPath}\n`);
        return 1;
      }
      let oldContent = "";
      let isNew = true;
      try {
        oldContent = await readTextFile(absPath);
        isNew = false;
      } catch (error) {
        if (!(
          error instanceof Error &&
          "code" in error &&
          error.code === "ENOENT"
        )) {
          io.stderr(
            `Gagal membaca tujuan ekspor ${relPath}: ${String(error)}\n`,
          );
          return 1;
        }
      }
      const findings = scanSecrets(file.content);
      if (findings.length > 0) {
        io.stderr(
          `Secret terdeteksi di ${relPath}; ekspor dibatalkan. Periksa sumber konteks.\n`,
        );
        return 1;
      }
      if (!isNew && oldContent === file.content) continue;
      pending.push({
        absPath,
        relPath,
        content: file.content,
        isNew,
        diff: renderDiff(oldContent, file.content),
      });
    }
  }

  if (pending.length === 0) {
    io.stdout("Tidak ada perubahan.\n");
    return 0;
  }

  // Tampilkan diff sebelum menimpa.
  for (const item of pending) {
    io.stdout(
      `\n=== ${item.relPath} ${item.isNew ? "(baru)" : "(diubah)"} ===\n`,
    );
    if (item.isNew) {
      io.stdout(item.diff || item.content);
      if (!item.content.endsWith("\n")) io.stdout("\n");
    } else {
      io.stdout(item.diff || "(Perubahan akhir baris)");
      io.stdout("\n");
    }
  }

  const overwrites = pending.filter((item) => !item.isNew);
  if (!options.assumeYes) {
    const question =
      overwrites.length > 0
        ? `Tulis ${pending.length} file (${overwrites.length} menimpa file yang ada)?`
        : `Tulis ${pending.length} file baru?`;
    if (!(await confirm(io, question))) {
      io.stdout("Dibatalkan. Tidak ada file yang ditulis.\n");
      return 1;
    }
  }

  const written: string[] = [];
  try {
    for (const item of pending) {
      await writeFileAtomic(item.absPath, item.content);
      written.push(item.relPath);
    }
  } catch (error) {
    io.stderr(
      `Gagal menulis file: ${error instanceof Error ? error.message : String(error)}\n`,
    );
    // Jangan hapus file yang sudah tertulis; laporkan apa adanya.
    if (written.length > 0) {
      io.stderr(`Sudah tertulis: ${written.join(", ")}\n`);
    }
    return 1;
  }

  for (const rel of written) io.stdout(`Ditulis ${rel}\n`);

  return 0;
}
