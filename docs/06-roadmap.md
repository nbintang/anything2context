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

- [ ] `core`: parsing markdown + frontmatter, validasi `zod`
- [ ] `core`: model dokumen dan resolusi satu layer (project)
- [ ] `core`: secret scanner dasar
- [ ] Adapter ekspor: `AGENTS.md`
- [ ] Adapter ekspor: `CLAUDE.md`
- [ ] Adapter ekspor: Cursor (`.cursor/rules/*.mdc`)
- [ ] CLI: `init`, `export`
- [ ] Tampilkan diff sebelum menimpa file
- [ ] Snapshot test untuk tiap adapter
- [ ] Rilis `0.1.0` ke npm (`npx contextant init` jalan)

## v0.2 — UI

- [ ] `server` (Hono): API baca/tulis konteks, menyajikan build UI
- [ ] `ui`: Vite + React + Tailwind + shadcn/ui
- [ ] Editor (BlockNote atau Tiptap) dengan toggle markdown
- [ ] Form khusus: tech stack, konvensi, larangan, perintah build/test
- [ ] CLI: `contextant ui`

## Setelah itu

Urutan: layering penuh + Git → MCP → skills → lint. Model routing dikerjakan terakhir, atau dipisah jadi proyek sendiri.
