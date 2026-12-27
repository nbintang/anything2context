# 11 — Conventions

Aturan kerja harian untuk manusia dan agent.

## Kode

- TypeScript `strict`. Hindari `any`; gunakan `unknown` lalu persempit dengan `zod`.
- Fungsi murni di `core`. I/O (disk, jaringan) hanya lewat antarmuka storage.
- Ekspor lewat `index.ts` tiap package. Jangan mengimpor file internal package lain.
- Impor antar package memakai nama workspace (`@anything2context/core`), bukan path relatif.
- Impor dan ekspor ulang modul di dalam package memakai `@/` dari direktori `src` package itu, tanpa ekstensi TypeScript atau JavaScript. Pertahankan ekstensi aset seperti CSS dan JSON.
- `pnpm typecheck` memakai TypeScript project references untuk memeriksa batas package. Deklarasi internal tersimpan di `node_modules/.a2c-types`. Vite, Vitest, dan tsup membaca alias dari konfigurasi package. Jalankan CLI dan registry dengan berkas hasil build.
- Satu file satu tanggung jawab. Pecah file yang terlalu panjang.
- Komentar menjelaskan _kenapa_, bukan _apa_.

## Lint dan format

- Oxlint untuk lint (`pnpm lint`), Prettier untuk format (`pnpm format`).
- ESLint hanya ditambahkan bila butuh aturan yang belum tersedia di Oxlint; gunakan `eslint-plugin-oxlint` agar tidak ada aturan ganda.
- Pre-commit: jalankan lint dan format pada file yang berubah.

## Test

- Vitest untuk unit dan snapshot; Playwright untuk UI.
- Uji ekspor memeriksa isi ZIP, isolasi proyek, dan pengecualian private.
- Tiap perubahan skema punya tes migrasi.
- Fitur baru tanpa tes tidak dianggap selesai.
- `core` harus bisa dites tanpa disk sungguhan (pakai storage in-memory).

## Commit dan versi

- Conventional Commits: `feat:`, `fix:`, `docs:`, `refactor:`, `test:`, `chore:`.
- Satu commit satu perubahan logis.
- Setiap perubahan yang memengaruhi pengguna disertai Changeset (`pnpm changeset`).

## CI (GitHub Actions)

Berjalan pada tiap pull request:

1. `pnpm install --frozen-lockfile`
2. `pnpm lint`
3. `pnpm typecheck`
4. `pnpm test`
5. `pnpm build`

## Definition of done

Sebuah tugas selesai bila:

- [ ] Kriteria selesai di `02-features.md` terpenuhi
- [ ] Lint, typecheck, dan test lulus
- [ ] Ada tes untuk perilaku baru
- [ ] Format file yang diubah memakai `schema_version` yang benar
- [ ] Tidak menambah dependensi tanpa alasan
- [ ] Dokumentasi terkait (`docs/`, README) diperbarui
- [ ] Changeset ditambahkan bila memengaruhi pengguna

## Keamanan

- Jangan commit rahasia. Jalankan secret scanner sebelum push.
- Hormati `visibility` pada tiap file saat ekspor dan push.
- Jangan menimpa file pengguna tanpa menampilkan diff dan meminta konfirmasi.
- Jangan menambahkan telemetri atau panggilan jaringan ke layanan pusat di jalur utama.

## Dependensi

- Tambahkan dependensi hanya bila perlu. Utamakan yang kecil dan terawat.
- Periksa lisensi dependensi agar kompatibel dengan lisensi proyek.
- Kunci versi lewat `pnpm-lock.yaml` dan commit file itu.
