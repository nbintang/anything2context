# 10 — Setup dan Instalasi

Perintah dan versi library bisa berubah. Jika ada error, cek dokumentasi resmi versi terbarunya.

## Prasyarat

- Node.js 26.14.0 untuk development dan CI, minimum 26.13.0 untuk paket CLI
- pnpm 11.22.0 (sesuai `packageManager` di root `package.json`)
- Git

## 1. Instal workspace

```bash
git clone https://github.com/nbintang/anything2context.git
cd anything2context
node scripts/check-runtime.mjs
pnpm install --frozen-lockfile
```

## 2. Jalankan pemeriksaan lokal

```bash
pnpm lint
pnpm typecheck
pnpm test
pnpm build
node packages/anything2context/dist/cli.js --version
```

Gunakan `pnpm format` untuk merapikan file workspace. GitHub Actions menjalankan pemeriksaan di atas hingga `pnpm build` pada pull request dan push ke `main`.

## 3. Package untuk MVP

Workspace berisi `@anything2context/core`, `@anything2context/storage`, `@anything2context/server`, `@anything2context/ui`, dan `anything2context`. Hanya `anything2context` yang disiapkan untuk publikasi ke npm.

Parser konteks di `core` menggunakan `yaml` untuk membaca frontmatter dan `zod` untuk memvalidasinya. Tes parser bisa dijalankan dengan `pnpm test packages/core/test/parse-context.test.ts`.

## 4. UI lokal

UI Vite + React memakai Tailwind dan komponen shadcn/ui Base Nova. Jalankan dari root workspace:

```bash
pnpm install --frozen-lockfile
pnpm --filter anything2context... run build
node packages/anything2context/dist/cli.js setup
pnpm ui
```

`pnpm ui` membangun paket lalu menjalankan `anything2context ui`. Buka URL yang dicetak, biasanya `http://127.0.0.1:3210`, lalu pilih file di `~/.a2c/`. Sumber ini sama untuk checkout lokal, npx, dan instalasi npm global. Gunakan `--home <path>` untuk sumber alternatif dan `--port` untuk mengganti port. `--dir` memilih proyek atau tujuan ekspor. `anything2context init` membuat konfigurasi proyek; setup global terpisah lewat `anything2context setup`. Jalankan tes browser dengan `pnpm exec playwright install chromium`, lalu `pnpm test:ui` setelah build.

## 5. Server lokal

Untuk mengatur password dashboard, memulihkan akses atau menjalankan server di balik reverse proxy HTTPS, ikuti [panduan keamanan dashboard](13-dashboard-security.md).

Hono menyajikan build UI dan API dari alamat loopback yang sama. API memakai revisi file untuk mencegah penimpaan perubahan yang dibuat setelah dokumen dibuka.

## 6. MCP (saat fase MCP tiba)

```bash
pnpm add --filter @anything2context/mcp @modelcontextprotocol/sdk
```

## 7. Instal paket alpha

Paket CLI memerlukan Node.js minimal 26.13.0 dalam seri 26.x. Distribusi npm mendukung Windows dan Linux. Paket masih mengecualikan macOS. Jalankan perintah berikut saat tag `alpha` sudah tersedia di npm.

```bash
npm install -g anything2context@alpha
a2c --version
a2c setup
cd my-project
a2c init
a2c ui
```

Gunakan `npx anything2context@alpha` untuk menjalankan CLI tanpa instalasi global. Dukungan MCP dan distribusi Docker mengikuti [roadmap](06-roadmap.md).

## 8. Pengemasan dan rilis

Changesets mengelola versi dan changelog. GitHub Actions memvalidasi tarball Windows dan Linux serta memublikasikan paket melalui npm Trusted Publishing. Ikuti [panduan rilis](17-release.md) untuk bootstrap, konfigurasi OIDC, dan pemulihan.

### Enhancement AI (pengembangan v0.4)

Di Settings global, buka **Manage AI provider settings**, lalu **Edit configuration**. Tinjau diff sebelum menyimpan ke `ai/providers.yaml`. Pengaturan AI proyek berada di `.a2c/ai.yaml`. Jika file AI belum ada, editor membaca `settings.ai` dari konfigurasi umum. Contoh untuk server model pada mesin yang sama:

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

### Handoff offline

Jalankan `a2c handoff --dir <proyek> --objective "Tujuan" --summary "Ringkasan disetujui"` untuk mencetak Markdown. Tanpa Git atau ringkasan, bagian terkait menunjukkan data yang belum tersedia.
