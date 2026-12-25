# 09 — Project Structure

## Struktur repo

```
anything2context/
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
│   ├── storage/               # backend penyimpanan
│   │   └── src/               # file lokal dan arsip ZIP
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
│   └── anything2context/            # paket yang dipublikasikan ke npm
│       ├── package.json       # name: "anything2context", bin: anything2context, a2c
│       ├── tsup.config.ts
│       └── src/cli/           # init, export, ui, mcp, lint
│
└── examples/                  # contoh folder ~/.a2c untuk uji dan demo
```

## Tanggung jawab tiap package

| Package      | Tugas                                   | Aturan                                                                        |
| ------------ | --------------------------------------- | ----------------------------------------------------------------------------- |
| `core`       | Parsing, skema, layering, lint, secrets | Tidak boleh tahu UI, CLI, atau storage. Harus bisa dites tanpa disk sungguhan |
| `storage`    | Satu file per backend                   | Semua mengikuti antarmuka `StorageAdapter`                                    |
| `server`     | Menyajikan UI dan API                   | Hanya memanggil `core`, tanpa logika sendiri                                  |
| `mcp`        | Mengekspos konteks ke agent             | Lapisan tipis di atas `core`                                                  |
| `ui`         | Antarmuka                               | Bicara ke `server` lewat HTTP                                                 |
| `anything2context` | Paket rilis                             | Satu-satunya yang dipublikasikan; membundel yang lain                         |

## Arah ketergantungan

```
anything2context → cli / server / mcp / ui → storage → core
```

- `core` tidak boleh mengimpor dari package lain.
- `storage` hanya boleh mengimpor `core` dari workspace.
- Tidak ada impor melingkar. Impor antar package lewat nama workspace (`@anything2context/core`), bukan path relatif.

## Penamaan package

| Folder                | Nama workspace         | Dipublikasikan?           |
| --------------------- | ---------------------- | ------------------------- |
| `packages/core`       | `@anything2context/core`     | tidak (`"private": true`) |
| `packages/storage`    | `@anything2context/storage`  | tidak                     |
| `packages/server`     | `@anything2context/server`   | tidak                     |
| `packages/mcp`        | `@anything2context/mcp`      | tidak                     |
| `packages/ui`         | `@anything2context/ui`       | tidak                     |
| `packages/anything2context` | `anything2context`           | **ya**                    |

## Struktur data pengguna (terpisah dari repo)

Dibuat oleh `anything2context setup` di komputer pengguna. `anything2context init` membuat `.a2c/` proyek secara terpisah. Detail di `04-data-model.md`.

```
~/.a2c/
├── config.yaml
├── preferences.md
├── projects.yaml
└── cache/              # terpisah dari sumber kanonis
```

## Mulai kecil

Workspace memakai satu lockfile untuk `core`, `storage`, `server`, `ui`, dan `anything2context`. Server menyajikan build UI dan mengakses file sumber lewat storage lokal.
