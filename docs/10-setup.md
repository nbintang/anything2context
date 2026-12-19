# 10 — Setup dan Instalasi

Perintah dan versi library bisa berubah. Jika ada error, cek dokumentasi resmi versi terbarunya.

## Prasyarat

- Node.js 26.14.0 untuk development dan CI, minimum 26.13.0 untuk paket CLI
- pnpm 11.22.0 (sesuai `packageManager` di root `package.json`)
- Git

## 1. Instal workspace

```bash
git clone https://github.com/nbintang/contextant.git
cd contextant
node scripts/check-runtime.mjs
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

## 4. UI lokal

UI Vite + React memakai Tailwind dan komponen shadcn/ui Base Nova. Jalankan dari root workspace:

```bash
pnpm install --frozen-lockfile
pnpm --filter contextant... run build
node packages/contextant/dist/cli.js setup
pnpm ui
```

`pnpm ui` membangun paket lalu menjalankan `contextant ui`. Buka URL yang dicetak, biasanya `http://127.0.0.1:3210`, lalu pilih file di `~/.contextant/`. Sumber ini sama untuk checkout lokal, npx, dan instalasi npm global. Gunakan `--home <path>` untuk sumber alternatif dan `--port` untuk mengganti port. `--dir` memilih proyek atau tujuan ekspor. `contextant init` membuat konfigurasi proyek; setup global terpisah lewat `contextant setup`. Jalankan tes browser dengan `pnpm exec playwright install chromium`, lalu `pnpm test:ui` setelah build.

## 5. Server lokal

Hono menyajikan build UI dan API dari alamat loopback yang sama. API memakai revisi file untuk mencegah penimpaan perubahan yang dibuat setelah dokumen dibuka.

## 6. MCP (saat fase MCP tiba)

```bash
pnpm add --filter @contextant/mcp @modelcontextprotocol/sdk
```

## 7. Cara pengguna memasang (rencana distribusi)

```bash
npx contextant setup     # buat ~/.contextant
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
