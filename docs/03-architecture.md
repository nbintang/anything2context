# 03 — Architecture

## Gambaran

```
        ┌───────────┬────────────┬────────────┐
        │    CLI    │   Web UI   │ MCP Server │
        └─────┬─────┴──────┬─────┴──────┬─────┘
              └────────────┼────────────┘
                    ┌──────▼──────┐
                    │ Core Library│  parsing, layering,
                    │             │  export, lint
                    └──────┬──────┘
                    ┌──────▼──────┐
                    │ Storage     │  local / git / S3 /
                    │ Adapter     │  WebDAV / synced folder
                    └─────────────┘
```

## Aturan arsitektur

1. Semua logika bisnis ada di `core`. CLI, UI, dan MCP tidak boleh menduplikasinya.
2. `core` tidak tahu soal storage. Ia bicara lewat antarmuka storage adapter.
3. Menambah backend storage atau target ekspor tidak boleh mengubah `core`.
4. SQLite adalah cache indeks. Menghapusnya tidak boleh menghilangkan data.

## Antarmuka adapter ekspor (sketsa)

```ts
interface ExportAdapter {
  id: string;                       // "agents-md", "claude", "cursor", ...
  targetPaths(project: Project): string[];
  render(resolved: ResolvedContext): FileOutput[];
  parseBack?(files: FileInput[]): ContextPatch;  // untuk sinkron dua arah
}
```

## Antarmuka storage adapter (sketsa)

```ts
interface StorageAdapter {
  id: string;                       // "local", "git", "s3", "webdav"
  read(path: string): Promise<Uint8Array>;
  write(path: string, data: Uint8Array): Promise<void>;
  list(prefix: string): Promise<string[]>;
  remove(path: string): Promise<void>;
  sync?(): Promise<SyncResult>;
}
```

## Alur resolusi layer

1. Muat layer sesuai scope: global → workspace → project → folder → task.
2. Gabungkan; layer bawah menimpa kunci/bagian yang sama.
3. Hasilnya `ResolvedContext` yang diberikan ke adapter ekspor, lint, dan MCP.

Di MVP, `resolveProjectContext(documents)` menerima dokumen hasil `parseContext` dengan `scope: project`. Hasilnya menyimpan urutan input, Markdown, dan `visibility` tiap dokumen. ID ganda dan scope lain menghasilkan error. Layer kosong menghasilkan daftar kosong.

## Sinkron dua arah

- Simpan hash isi terakhir yang diekspor per target.
- Saat sinkron, bandingkan file target dengan hash. Jika berubah, parse balik jadi patch dan tampilkan diff untuk disetujui.
- Konflik diselesaikan lewat Git merge lebih dulu. CRDT hanya dipertimbangkan nanti untuk kolaborasi real-time.

## MCP server

- Ekspos: daftar konteks, baca konteks per scope, daftar dan muat skill, pencarian.
- Transport: stdio (lokal) dan Streamable HTTP dengan token (remote).
- Operasi tulis harus eksplisit dan terbatas, tidak boleh menimpa tanpa persetujuan.
