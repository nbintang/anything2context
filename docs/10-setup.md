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

Workspace berisi `@contextant/core`, `@contextant/storage`, `@contextant/server`, `@contextant/ui`, dan `contextant`. Hanya `contextant` yang disiapkan untuk publikasi ke npm.

Parser konteks di `core` menggunakan `yaml` untuk membaca frontmatter dan `zod` untuk memvalidasinya. Tes parser bisa dijalankan dengan `pnpm test packages/core/test/parse-context.test.ts`.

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

Untuk mengatur password dashboard, memulihkan akses atau menjalankan server di balik reverse proxy HTTPS, ikuti [panduan keamanan dashboard](13-dashboard-security.md).

Hono menyajikan build UI dan API dari alamat loopback yang sama. API memakai revisi file untuk mencegah penimpaan perubahan yang dibuat setelah dokumen dibuka.

## 6. MCP (saat fase MCP tiba)

```bash
pnpm add --filter @contextant/mcp @modelcontextprotocol/sdk
```

## 7. Instal paket alpha

Paket CLI memerlukan Node.js minimal 26.13.0 dalam seri 26.x. Distribusi npm mendukung Windows dan Linux. Paket masih mengecualikan macOS. Jalankan perintah berikut saat tag `alpha` sudah tersedia di npm.

```bash
npm install -g contextant@alpha
ctxt --version
ctxt setup
cd my-project
ctxt init
ctxt ui
```

Gunakan `npx contextant@alpha` untuk menjalankan CLI tanpa instalasi global. Dukungan MCP dan distribusi Docker mengikuti [roadmap](06-roadmap.md).

## 8. Pengemasan dan rilis

- Satu paket npm `contextant` berisi CLI, server lokal, dan hasil build UI.
- `tsup` membundel semua package internal ke dalam paket itu.
- `package.json` paket rilis:

```json
{ "bin": { "contextant": "dist/cli.js", "ctxt": "dist/cli.js" } }
```

- GitHub memakai `README.md` di root. npm memakai `packages/contextant/README.md` dan menyertakan changelog serta lisensi bundel.
- Changesets mengelola seri prerelease `alpha`. Untuk perubahan berikutnya, tambahkan changeset lalu jalankan `pnpm changeset version`. Untuk keluar dari seri prerelease, gunakan `pnpm changeset pre exit` sebelum membuat versi stabil.
- Periksa tag registry dengan `npm view contextant dist-tags --json`. Kemas dengan `pnpm --filter contextant pack`, lalu coba instal arsip di direktori terpisah. Jalankan smoke test CLI pada Node.js 26.13.0 di Windows dan Linux.
- Publikasikan arsip yang sudah diperiksa dengan `npm publish ./contextant-<version>.tgz --tag alpha`. Verifikasi dengan `npm view contextant@alpha version`.

### Enhancement AI (pengembangan v0.4)

Di Settings global, buka **Manage AI provider settings**, lalu **Edit configuration**. Tinjau diff sebelum menyimpan ke `ai/providers.yaml`. Pengaturan AI proyek berada di `.contextant/ai.yaml`. Jika file AI belum ada, editor membaca `settings.ai` dari konfigurasi umum. Contoh untuk server model pada mesin yang sama:

```yaml
schema_version: 1
settings:
  ai:
    policy: local-only
    provider: local
    model: example-model
    providers:
      local:
        endpoint: http://127.0.0.1:1234/v1
```

Isi `model` dengan ID persis dari endpoint, termasuk alias kustom. Gunakan **Test connection and list models** di pengaturan proyek untuk melihat ID. HTTP `localhost` terhubung ke `127.0.0.1`. Untuk endpoint eksternal gunakan HTTPS dan kebijakan `ask`. Tambahkan `credential_env` pada entri provider jika perlu autentikasi. Nilainya nama variabel lingkungan proses CLI. Kebijakan `trusted` memerlukan ID provider dalam daftar global `settings.ai.trusted`. Proyek dapat memilih provider, model dan mempersempit kebijakan.

Buka dokumen proyek yang sudah disimpan. Pilih teks dalam mode Markdown atau gunakan seluruh dokumen. Tinjau tujuan, model dan teks sebelum **Approve and send**. **Apply reviewed changes** menyimpan hasil melalui pemeriksaan revisi editor. **Cancel** membuang proposal. Setelah pengiriman, provider mungkin sudah memproses permintaan. Simpan salinan dokumen sebelum menerapkan perubahan jika memerlukan pemulihan setelah simpan.

### Builder, drift dan handoff offline (pengembangan v0.5)

Buka dokumen proyek, pilih **Review repository evidence**, lalu **Suggest Memory Bank update**. Hasil menjadi draf Markdown. Tinjau diff editor dan simpan untuk mencatat baseline. **Ignore** dan **Mark as intentional** mengikat keputusan ke fingerprint bukti. Perubahan bukti membuka temuan kembali.

Jalankan `ctxt handoff --dir <proyek> --objective "Tujuan" --summary "Ringkasan disetujui"` untuk mencetak Markdown. Tanpa Git atau ringkasan, bagian terkait menunjukkan data yang belum tersedia.
