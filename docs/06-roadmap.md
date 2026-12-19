# 06 — Roadmap

Kerjakan berurutan. Jangan mulai fase berikutnya sebelum kriteria selesai fase aktif terpenuhi. Detail setup ada di `10-setup.md`, struktur di `09-project-structure.md`, aturan kerja di `11-conventions.md`.

| Fase          | Isi                                                          | Hasil                                |
| ------------- | ------------------------------------------------------------ | ------------------------------------ |
| **0 — Setup** | Repo, monorepo, tooling, CI                                  | Fondasi siap dipakai                 |
| **MVP**       | Format internal + ekspor ke `AGENTS.md`, `CLAUDE.md`, Cursor | Nilai inti terbukti                  |
| **v0.2**      | Server + UI + editor WYSIWYG dengan toggle markdown          | Ramah pemula                         |
| **v0.3**      | Layering penuh + versioning Git                              | Konteks berlapis dan aman diubah     |
| **v0.4**      | MCP server                                                   | Agent menarik konteks secara dinamis |
| **v0.5**      | Skills manager + registry                                    | Ekosistem skills                     |
| **v0.6**      | Lint + token counter + usulan update dari agent              | Kualitas konteks                     |
| **v1.0**      | Model routing, kolaborasi, enkripsi opsional                 | Fitur lengkap                        |

## Fase 0 — Setup

- [x] Cek ketersediaan nama (npm, GitHub, domain) dan putuskan nama final
- [x] Putuskan lisensi
- [x] `git init`, pnpm workspace, `tsconfig.base.json`
- [x] Oxlint, Prettier, Vitest, Changesets terpasang
- [x] Skrip root: `lint`, `format`, `typecheck`, `test`, `build`
- [x] CI GitHub Actions berjalan hijau
- [x] Package awal: `core`, `adapters`, `contextant`
- [x] README awal dan `AGENTS.md` di root repo

## Checklist MVP

- [x] `core`: parsing markdown + frontmatter, validasi `zod`
- [x] `core`: model dokumen dan resolusi satu layer (project)
- [x] `core`: secret scanner dasar
- [x] Adapter ekspor: `AGENTS.md`
- [x] Adapter ekspor: `CLAUDE.md`
- [x] Adapter ekspor: Cursor (`.cursor/rules/*.mdc`)
- [x] CLI: `init`, `export`
- [x] Tampilkan diff sebelum menimpa file
- [x] Snapshot test untuk tiap adapter
- [x] Rilis `0.1.0` ke npm (`npx contextant init` jalan)

## v0.2 — UI

- [x] `server` (Hono): API baca/tulis konteks, menyajikan build UI
- [x] `ui`: Vite + React + Tailwind + shadcn/ui
- [x] Editor Tiptap dengan toggle Markdown
- [x] Form khusus: tech stack, konvensi, larangan, perintah build/test
- [x] CLI: `contextant ui`

## Setelah itu

Urutan: layering penuh + Git → MCP → skills → lint. Model routing dikerjakan terakhir, atau dipisah jadi proyek sendiri.

## Refaktor hybrid — implementasi saat ini

Refaktor ini dikerjakan atas instruksi eksplisit pengguna setelah implementasi global-only. Bagian awal v0.3 dan discovery skills lokal maju bersama fondasi hybrid; ini tidak menyatakan semua fase berikutnya selesai.

- [x] Global setup, project init, environment override dan discovery parent terdekat
- [x] Global + Project resolution, settings merge, provenance, explicit override, conflict/duplicate diagnostics
- [x] Project registry dan satu UI multi-proyek dengan preview resolusi/settings/export
- [x] Global/project skills discovery, explicit activation/deactivation dan exact version pins
- [x] Ekspor Gemini dan Copilot selain tiga target lama
- [x] Private opt-in, preserved authored Markdown, path/link guards dan migration preview/copy
- [ ] Workspace, Folder dan Task layers
- [ ] Versioning Git dan sinkronisasi dua arah
- [ ] MCP server
- [ ] Registry networking dan dependency installation untuk skills
- [ ] UI khusus templates/registry dan visualisasi inheritance berbentuk graf
- [ ] Deteksi kontradiksi bahasa alami lengkap
