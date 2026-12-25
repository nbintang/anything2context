# 05 — Stack

Keputusan: **TypeScript di semua lapisan, satu monorepo, runtime Node.** Core dipakai CLI, UI, dan MCP sekaligus, jadi satu bahasa menghindari penulisan ulang. Versi library berubah cepat; cek dokumentasi terbaru sebelum mengunci versi.

## Tooling

| Hal             | Pilihan                 | Catatan                                                          |
| --------------- | ----------------------- | ---------------------------------------------------------------- |
| Runtime         | Node.js LTS terbaru     | Pengguna menjalankan lewat `npx`, jadi pengembangan juga di Node |
| Package manager | **pnpm** (workspaces)   | Bun tidak dipakai untuk pengembangan                             |
| Bahasa          | TypeScript (strict)     |                                                                  |
| Bundler paket   | `tsup` (atau `tsdown`)  | Membundel CLI, server, MCP, dan hasil build UI jadi satu paket   |
| Lint            | **Oxlint**              | ESLint hanya ditambahkan jika butuh aturan yang belum ada        |
| Format          | Prettier                |                                                                  |
| Test            | Vitest, Playwright (UI) |                                                                  |
| Versi rilis     | Changesets              |                                                                  |
| CI              | GitHub Actions          | lint, typecheck, test, build                                     |

## Aplikasi

| Lapisan          | Pilihan                                                                                  |
| ---------------- | ---------------------------------------------------------------------------------------- |
| Core             | `yaml` dan `zod` untuk frontmatter. `unified`/`remark` jika perlu transformasi Markdown. |
| CLI              | `commander` atau `citty`, `@clack/prompts`                                               |
| Server           | **Hono**, API tipis yang memanggil `core` dan menyajikan build UI                        |
| MCP              | SDK MCP resmi untuk TypeScript (stdio dan Streamable HTTP)                               |
| UI               | **Vite + React**, TanStack Router, TanStack Query, Tailwind, shadcn/ui                   |
| Editor WYSIWYG   | BlockNote (cepat jadi) atau Tiptap (fleksibel); harus bisa simpan ke markdown            |
| Indeks/pencarian | SQLite (`better-sqlite3`), FTS5                                                          |
| Git              | `isomorphic-git` atau memanggil binary `git`                                             |
| Token counter    | `js-tiktoken` (perkiraan, beri label)                                                    |
| Secret scanner   | Aturan ala gitleaks atau regex sendiri                                                   |

## Bentuk aplikasi

- UI adalah **SPA statis**, bukan Next.js. Tidak butuh SSR atau SEO, dan harus ringan dikemas ke paket npm.
- `anything2context ui` menjalankan server Hono di localhost yang menyajikan UI dan API.
- UI yang sama dipakai untuk versi self-host (Docker). Desktop (Tauri) menyusul bila ada permintaan.

## Situs landing dan dokumentasi

Dipisah dari aplikasi. Butuh SEO, jadi pakai **Astro** (atau Next.js bila lebih nyaman). Jangan dicampur ke `packages/ui`.

## Alternatif yang sudah dipertimbangkan

| Opsi           | Alasan tidak dipilih                                                           |
| -------------- | ------------------------------------------------------------------------------ |
| Next.js        | SSR/SEO tidak terpakai, paket dan startup lebih berat                          |
| TanStack Start | Menarik, tapi lebih baru; pantau kestabilan dan kemudahan pengemasan ke CLI    |
| Bun            | Tidak sejalan dengan pengguna yang memakai Node; boleh dicoba untuk eksperimen |
| Rust / Go      | Iterasi awal lebih lambat dan sulit berbagi kode dengan UI                     |
| Python         | Cocok untuk modul lint berbasis AI opsional, bukan fondasi                     |

## Distribusi

- Satu paket npm bernama `anything2context` (bin: `anything2context` dan `a2c`).
- Awal: `npx anything2context` dan `npm i -g anything2context`. Docker untuk self-host.
- Menyusul: binary tunggal (Bun compile atau Node SEA), Homebrew, Tauri.
- **Cek ketersediaan nama di npm** sebelum rilis (`npm view anything2context`).
