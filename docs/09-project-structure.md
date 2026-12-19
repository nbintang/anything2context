# 09 — Project Structure

## Struktur repo

```
contextant/
├── AGENTS.md
├── README.md
├── LICENSE
├── package.json               # skrip root: lint, format, typecheck, test, build
├── pnpm-workspace.yaml
├── pnpm-lock.yaml
├── tsconfig.base.json
├── .oxlintrc.json
├── .prettierrc
├── .changeset/
├── .github/workflows/         # CI
│
├── docs/                      # 01-overview.md ... 11-conventions.md
│
├── packages/
│   ├── core/                  # logika murni
│   │   ├── src/
│   │   │   ├── document/      # parsing markdown + frontmatter
│   │   │   ├── schema/        # skema zod + migrator schema_version
│   │   │   ├── layering/      # resolusi Global → Task
│   │   │   ├── lint/          # lint konteks, token counter
│   │   │   ├── secrets/       # secret scanner
│   │   │   └── index.ts
│   │   └── test/
│   │
│   ├── adapters/              # ekspor ke format agent
│   │   ├── src/
│   │   │   ├── agents-md.ts
│   │   │   ├── claude.ts
│   │   │   ├── cursor.ts
│   │   │   ├── gemini.ts
│   │   │   └── index.ts       # registry adapter
│   │   └── test/              # snapshot per adapter
│   │
│   ├── storage/               # backend penyimpanan
│   │   └── src/               # local.ts, git.ts, s3.ts, webdav.ts
│   │
│   ├── server/                # API tipis (Hono)
│   │   └── src/
│   │
│   ├── mcp/                   # MCP server (stdio + HTTP)
│   │   └── src/
│   │
│   ├── ui/                    # Vite + React
│   │   ├── index.html
│   │   ├── vite.config.ts
│   │   └── src/
│   │       ├── main.tsx
│   │       ├── routes/        # halaman (TanStack Router)
│   │       ├── components/    # termasuk components/ui (shadcn)
│   │       ├── editor/        # BlockNote/Tiptap + toggle markdown
│   │       ├── lib/           # klien API, util
│   │       └── styles/
│   │
│   └── contextant/            # paket yang dipublikasikan ke npm
│       ├── package.json       # name: "contextant", bin: contextant, ctxt
│       ├── tsup.config.ts
│       └── src/cli/           # init, export, ui, mcp, lint
│
└── examples/                  # contoh folder ~/.contextant untuk uji dan demo
```

## Tanggung jawab tiap package

| Package      | Tugas                                   | Aturan                                                                        |
| ------------ | --------------------------------------- | ----------------------------------------------------------------------------- |
| `core`       | Parsing, skema, layering, lint, secrets | Tidak boleh tahu UI, CLI, atau storage. Harus bisa dites tanpa disk sungguhan |
| `adapters`   | Satu file per target agent              | Menambah target = satu file + satu snapshot test                              |
| `storage`    | Satu file per backend                   | Semua mengikuti antarmuka `StorageAdapter`                                    |
| `server`     | Menyajikan UI dan API                   | Hanya memanggil `core`, tanpa logika sendiri                                  |
| `mcp`        | Mengekspos konteks ke agent             | Lapisan tipis di atas `core`                                                  |
| `ui`         | Antarmuka                               | Bicara ke `server` lewat HTTP                                                 |
| `contextant` | Paket rilis                             | Satu-satunya yang dipublikasikan; membundel yang lain                         |

## Arah ketergantungan

```
contextant → cli / server / mcp / ui → adapters, storage → core
```

- `core` tidak boleh mengimpor dari package lain.
- `adapters` dan `storage` hanya boleh mengimpor `core`.
- Tidak ada impor melingkar. Impor antar package lewat nama workspace (`@contextant/core`), bukan path relatif.

## Penamaan package

| Folder                | Nama workspace         | Dipublikasikan?           |
| --------------------- | ---------------------- | ------------------------- |
| `packages/core`       | `@contextant/core`     | tidak (`"private": true`) |
| `packages/adapters`   | `@contextant/adapters` | tidak                     |
| `packages/storage`    | `@contextant/storage`  | tidak                     |
| `packages/server`     | `@contextant/server`   | tidak                     |
| `packages/mcp`        | `@contextant/mcp`      | tidak                     |
| `packages/ui`         | `@contextant/ui`       | tidak                     |
| `packages/contextant` | `contextant`           | **ya**                    |

## Struktur data pengguna (terpisah dari repo)

Dibuat oleh `contextant setup` di komputer pengguna. `contextant init` membuat `.contextant/` proyek secara terpisah. Detail di `04-data-model.md`.

```
~/.contextant/
├── config.yaml
├── context/
├── skills/
├── projects.yaml
└── cache/              # terpisah dari sumber kanonis
```

## Mulai kecil

Workspace memakai satu lockfile untuk `core`, `adapters`, `storage`, `server`, `ui`, dan `contextant`. Server menyajikan build UI dan mengakses file sumber lewat storage lokal.
