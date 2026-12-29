# 06 — Roadmap

Kerjakan berurutan. Jangan mulai fase berikutnya sebelum kriteria selesai fase aktif terpenuhi. Detail setup ada di `10-setup.md`, struktur di `09-project-structure.md`, aturan kerja di `11-conventions.md`.

## Gerbang rilis

Fase aktif: **v0.3**. MVP dan v0.2 sudah tersedia. Setiap baris berikut adalah target, bukan klaim dukungan. Prioritas P0–P3 berlaku di dalam fase. Fitur A–I tetap tercantum di [spesifikasi](02-features.md).

| Rilis | Hasil pengguna | Syarat lulus |
|---|---|---|
| v0.3 | Sidebar multi-proyek, Add Project, tujuh profil, blok reusable dengan pin versi | Uji registrasi persisten, pilih direktori, init, ganti proyek, rename, relokasi, hapus registrasi tanpa menghapus file, restart, isolasi, dan konflik revisi. |
| v0.4 | Provider Manager dan enhancement seleksi/dokumen melalui endpoint OpenAI-compatible lokal atau eksternal | BYOK/BYOM, pre-flight, diff dan persetujuan, uji pembatalan, timeout, rate limit, kredensial salah, respons rusak dan revisi stale. |
| v0.5 | Builder Wizard, template Memory Bank, drift deterministik dan handoff dasar | Fixture scanner lintas stack, lima status drift, review sebelum tulis dan handoff offline. |
| v0.6 | Lima layer, Import Assistant, Git/snapshot lokal, history, branching dan rollback | Provenance, isolasi worktree, import terklasifikasi dan pemulihan per blok teruji. |
| v0.7 | Selective sync, push/pull tiga arah, lockfile serta JSON/JSONL dan SQLite | Baseline sinkron menghasilkan proposal per blok. Uji round-trip dan recovery apply parsial. |
| v0.8 | MCP HTTP baca saja di belakang reverse proxy HTTPS | Token per proyek, akses berdasarkan proyek dan otorisasi token, paritas resolver dan penolakan akses lintas proyek. |
| v0.9 | Registry skills komunitas, dependensi, pin commit/versi/checksum | Uji replay lockfile, konflik, siklus dan instalasi terputus. |
| v0.10 | Context tests, Playground, budget, Health Dashboard, Review Center dan alat produktivitas bagian H | Uji paritas CLI/UI, prioritas required, expiry, watcher, bulk edit dan recovery. |
| v1.0 | Stabilitas, kompatibilitas, paket siap instal, backup terenkripsi age dan restore | Lulus upgrade rumah data lama, rollback, restore, isolasi proyek, privasi AI dan matriks platform. |

Swarm, intelligence lanjutan, provider tambahan, A/B dan Model Routing memiliki gerbang mandiri. Model Routing opsional. Verifikasi kemampuan tiap provider dengan fixture protokol dan smoke test endpoint sebelum mencantumkan dukungan.

### Status dan batas keamanan

- Project to Context menambah analisis repositori dan penyimpanan Markdown melalui MCP STDIO dengan scope satu proyek per proses dan persetujuan pengguna. Lihat [panduan MCP](18-mcp.md#project-to-context).

- MVP [MCP STDIO lokal](18-mcp.md) dimajukan dari v0.8. Klien lokal dapat membaca konten yang memenuhi syarat dari semua proyek terdaftar.

- Backup ZIP proyek dan aplikasi tersedia dengan pratinjau restore, pemetaan ulang directory dan snapshot lokal. Lihat [panduan backup](14-backup-restore.md). Enkripsi tetap direncanakan untuk rilis berikutnya.

- Dashboard dilindungi autentikasi administrator tunggal. Mode loopback tetap kompatibel dengan home lama. Deployment remote memerlukan konfigurasi HTTPS dan proxy tepercaya. Lihat [dashboard security](13-dashboard-security.md).

- Sudah tersedia: resolver Global/Project, unduhan dan impor ZIP Markdown proyek, editor lokal, registrasi proyek melalui path, discovery skills dan migrasi sumber lama.
- Sidebar editor mendukung registrasi dan inisialisasi dari path, pergantian proyek, rename, relokasi, dan penghapusan registrasi. Pilihan aktif disimpan per home berdasarkan ID proyek. Tujuh profil didukung melalui UI dan CLI. Blok reusable memakai pin versi eksak dan notifikasi versi pada sidebar proyek. Rilis menunggu verifikasi matriks platform.
- Windows dan Ubuntu 24.04 (WSL) sudah lulus suite Node 26.14.0 dan skenario editor Playwright. Paket CLI juga berjalan pada Node 26.13.0 di kedua platform. Hasil macOS masih diperlukan untuk menutup gerbang v0.3.
- Pengembangan v0.4 dan v0.5 berjalan sebelum verifikasi macOS v0.3 atas permintaan pengguna. Editor memiliki preflight AI, persetujuan pengiriman dan diff, riwayat lokal, serta draf Memory Bank dari bukti repositori. CLI menyediakan handoff Markdown offline. Pengujian fixture tidak menggantikan smoke test model nyata atau matriks rilis.
- v0.4 bergantung pada identitas proyek, akses sumber dan revisi editor. AI Disabled adalah default. Local Only, Ask Before Sending dan Trusted Providers dijalankan di server. Kredensial berasal dari referensi global. Proyek tidak dapat mengganti tujuan kredensial.
- Approval mengikat provider, model, payload dan revisi. Retry generasi memerlukan tindakan pengguna. Abaikan respons terlambat setelah timeout/cancel. Jangan terapkan proposal stale.
- Repo, hasil impor, skills dan output AI adalah data pasif. Enhancement tidak punya akses shell, arbitrary file, konfigurasi provider atau tool eksekusi. Perubahan melalui diff dan approval. Secret scanner berjalan sebelum kirim dan apply.
- Riwayat AI default hanya metadata lokal: ID permintaan/proyek, provider/model, mode, waktu, status, kategori error, usage dan penanda estimasi biaya. Maksimum 30 hari atau 500 entri per proyek, mana yang tercapai lebih dahulu. Sediakan disable, hapus satu dan bersihkan semua. Payload, kredensial dan respons mentah tidak disimpan.

## Fase 0 — Setup

- [x] Cek ketersediaan nama (npm, GitHub, domain) dan putuskan nama final
- [x] Putuskan lisensi
- [x] `git init`, pnpm workspace, `tsconfig.base.json`
- [x] Oxlint, Prettier, Vitest, Changesets terpasang
- [x] Skrip root: `lint`, `format`, `typecheck`, `test`, `build`
- [x] CI GitHub Actions berjalan hijau
- [x] Package awal: `core` dan `anything2context`
- [x] README awal dan `AGENTS.md` di root repo

## Checklist MVP

- [x] `core`: parsing markdown + frontmatter, validasi `zod`
- [x] `core`: model dokumen dan resolusi satu layer (project)
- [x] `core`: secret scanner dasar
- [x] Unduhan ZIP Markdown dari Settings proyek
- [x] CLI: `init`, `export`
- [x] Tampilkan diff sebelum menimpa file
- [x] Uji isi ZIP, privasi, dan isolasi proyek
- [x] Rilis `0.1.0` ke npm (`npx anything2context init` jalan)

## v0.2 — UI

- [x] `server` (Hono): API baca/tulis konteks, menyajikan build UI
- [x] `ui`: Vite + React + Tailwind + shadcn/ui
- [x] Editor Tiptap dengan toggle Markdown
- [x] Form khusus: tech stack, konvensi, larangan, perintah build/test
- [x] CLI: `anything2context ui`

## Setelah itu

Ikuti gerbang rilis di atas. Checklist hybrid berikut mencatat fondasi yang sudah ada.

## Refaktor hybrid — implementasi saat ini

Refaktor ini dikerjakan atas instruksi eksplisit pengguna setelah implementasi global-only. Bagian awal v0.3 dan discovery skills lokal maju bersama fondasi hybrid; ini tidak menyatakan semua fase berikutnya selesai.

- [x] Global setup, project init, environment override dan discovery parent terdekat
- [x] Global + Project resolution, settings merge, provenance, explicit override, conflict/duplicate diagnostics
- [x] Project registry dan satu UI multi-proyek dengan inspeksi resolusi, settings, dan unduhan ZIP
- [x] Global/project skills discovery, explicit activation/deactivation dan exact version pins
- [x] Preserved authored Markdown, path/link guards dan migration preview/copy
- [ ] Workspace, Folder dan Task layers
- [ ] Versioning Git dan sinkronisasi dua arah
- [x] MCP STDIO baca saja
- [ ] Registry networking dan dependency installation untuk skills
- [ ] UI khusus templates/registry dan visualisasi inheritance berbentuk graf
- [ ] Deteksi kontradiksi bahasa alami lengkap
