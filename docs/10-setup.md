# 10 — Setup dan Instalasi

Perintah dan versi library bisa berubah. Jika ada error, cek dokumentasi resmi versi terbarunya.

## Prasyarat

- Node.js 26 LTS (26.13 atau versi patch yang lebih baru)
- pnpm 11.22.0 (sesuai `packageManager` di root `package.json`)
- Git

## 1. Instal workspace

```bash
git clone https://github.com/nbintang/contextant.git
cd contextant
pnpm install --frozen-lockfile
```

## 2. Jalankan pemeriksaan lokal

```bash
pnpm lint
pnpm typecheck
pnpm test
pnpm build
node packages/contextant/dist/cli.js --version
```

Gunakan `pnpm format` untuk merapikan file workspace. GitHub Actions menjalankan pemeriksaan di atas hingga `pnpm build` pada pull request dan push ke `main`.

## 3. Package untuk MVP

Workspace berisi `@contextant/core`, `@contextant/adapters`, dan `contextant`. Hanya `contextant` yang disiapkan untuk publikasi ke npm.

Parser konteks di `core` menggunakan `yaml` untuk membaca frontmatter dan `zod` untuk memvalidasinya. Tes parser bisa dijalankan dengan `pnpm test packages/core/test/parse-context.test.ts`.

Saat adapter pertama mengimpor `core`, hubungkan package lewat workspace:

```bash
pnpm add --filter @contextant/adapters @contextant/core --workspace
```

## 4. Gabungkan UI ke workspace (saat fase v0.2 tiba)

Scaffold React, Vite, Tailwind, dan shadcn/ui di `packages/ui` memakai lockfile sendiri. Komponen shadcn/ui tersedia di `src/components/ui` dengan preset Base UI Nova. Untuk menjalankan UI, masuk ke `packages/ui` lalu jalankan `pnpm install --ignore-workspace --frozen-lockfile` dan `pnpm dev`.

Saat v0.2 dimulai, hapus pengecualian `packages/ui` di `pnpm-workspace.yaml` beserta lockfile UI agar pnpm memakai lockfile root. Setelah itu jalankan dari root:

```bash
pnpm install
pnpm --filter ./packages/ui dev      # http://localhost:5173
```

Router, data, editor:

```bash
cd packages/ui
pnpm add @tanstack/react-router @tanstack/react-query
pnpm add @blocknote/core @blocknote/react @blocknote/mantine   # atau Tiptap
```

Urutan: Vite → Tailwind → shadcn → editor → router/query (saat halaman sudah lebih dari satu).

## 5. Server (saat fase UI/server tiba)

```bash
pnpm add --filter @contextant/server hono
```

## 6. MCP (saat fase MCP tiba)

```bash
pnpm add --filter @contextant/mcp @modelcontextprotocol/sdk
```

## 7. Cara pengguna memasang (rencana distribusi)

```bash
npx contextant init      # buat ~/.contextant
npx contextant ui        # buka UI di localhost
npm i -g contextant      # instal global; perintah: contextant atau ctxt
```

Hubungkan ke agent lewat MCP (stdio):

```bash
claude mcp add contextant -- npx -y contextant mcp
```

Klien lain:

```json
{
  "mcpServers": {
    "contextant": { "command": "npx", "args": ["-y", "contextant", "mcp"] }
  }
}
```

Self-host dengan Docker:

```bash
docker run -p 3000:3000 -v ~/.contextant:/data ghcr.io/<org>/contextant
```

## 8. Pengemasan dan rilis

- Satu paket npm `contextant` berisi CLI, server, MCP, dan hasil build UI.
- `tsup` membundel semua package internal ke dalam paket itu.
- `package.json` paket rilis:

```json
{ "bin": { "contextant": "dist/cli.js", "ctxt": "dist/cli.js" } }
```

- Versi dikelola dengan Changesets: `pnpm changeset` lalu `pnpm changeset version` dan publish.
- Sebelum rilis pertama: cek `npm view contextant`. Jika nama terpakai, pakai scope seperti `@namamu/contextant`.
- Pastikan `npx contextant` jalan di Windows, macOS, dan Linux.
