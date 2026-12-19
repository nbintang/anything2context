# AGENTS.md — Contextant

> Keep your context, for you and your AI agents.

Contextant adalah tool open source untuk mengelola konteks dan skills AI coding agent sebagai file markdown milik pengguna. Satu sumber, diekspor ke banyak format agent (`AGENTS.md`, `CLAUDE.md`, Cursor, Gemini, dll.).

Nama proyek adalah Contextant. Detail nama, CLI, dan lisensi MIT ada di `docs/07-branding.md`.

## Cara memakai dokumen ini

Baca file sesuai tugas, jangan memuat semuanya sekaligus.

| Kalau tugasmu...                                    | Baca                      |
| --------------------------------------------------- | ------------------------- |
| Memahami tujuan dan batasan proyek                  | `01-overview.md`          |
| Mengerjakan fitur                                   | `02-features.md`          |
| Mengubah arsitektur atau menambah package           | `03-architecture.md`      |
| Menyentuh format file, frontmatter, atau skema      | `04-data-model.md`        |
| Memilih library atau tooling                        | `05-stack.md`             |
| Menentukan apa yang dikerjakan berikutnya           | `06-roadmap.md`           |
| Menulis README, copy, atau nama CLI                 | `07-branding.md`          |
| Menilai pembeda atau risiko                         | `08-positioning-risks.md` |
| Membuat folder/package atau menaruh file baru       | `09-project-structure.md` |
| Menyiapkan repo, memasang dependensi, atau merilis  | `10-setup.md`             |
| Menulis kode, tes, commit, atau menyelesaikan tugas | `11-conventions.md`       |

## Tech stack ringkas

TypeScript (strict), Node.js LTS, **pnpm** workspaces, Vite + React (SPA) untuk UI, Hono untuk server tipis, Vitest, **Oxlint** + Prettier, tsup, Changesets. Detail di `05-stack.md`.

## Aturan kerja (wajib)

1. **File-first.** File markdown/YAML di disk adalah sumber kebenaran. SQLite hanya indeks yang bisa dibangun ulang.
2. **Tanpa server pusat di jalur utama.** Fitur inti harus jalan sepenuhnya lokal. Cloud hanya opsional.
3. **Core dulu.** Logika hidup di `packages/core`. CLI, UI, dan MCP hanya lapisan tipis di atasnya.
4. **Arah ketergantungan satu arah:** `contextant` → `cli/server/mcp/ui` → `adapters/storage` → `core`. `core` tidak boleh mengimpor package lain.
5. **Adapter ekspor modular.** Tiap target agent adalah adapter terpisah dengan antarmuka yang sama.
6. **`schema_version` di setiap file** dan sediakan migrator untuk perubahan format.
7. **Jangan bocorkan rahasia.** Jalankan secret scanner sebelum push atau ekspor, hormati flag `visibility`.
8. **Jangan menimpa file pengguna tanpa diff dan konfirmasi.**
9. **Ubah sedikit, uji, lanjut.** Setiap perubahan disertai tes. Jangan menambah fitur di luar fase roadmap yang aktif, dan jangan membuat package kosong sebelum fasenya tiba.
10. **Jangan menambah dependensi tanpa alasan.**
11. **Selesai berarti memenuhi _definition of done_ di `11-conventions.md`.**

## Status

Fase aktif: **v0.3**. MVP dan v0.2 selesai (lihat `docs/06-roadmap.md`).

## Keputusan yang masih terbuka

- Apakah model routing masuk proyek ini atau modul terpisah
