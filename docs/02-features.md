# 02 — Features

## Backup & Restore

- Backup ZIP proyek mencakup konteks, konfigurasi, profil, paket skill terpilih, dan blok global yang dirujuk jika dipilih.
- Backup ZIP penuh mencakup data global dan proyek terdaftar. Proyek yang tidak tersedia dilaporkan sebelum pengguna menyetujui backup parsial.
- CLI dan Web UI menggunakan restore plan bersama. Pemetaan proyek, konflik, dan diff ditinjau sebelum konfirmasi. Lihat [panduan backup dan migrasi](14-backup-restore.md).

Anything2Context dirancang sebagai *open-source context engineering platform* untuk mengembangkan, memelihara, memvalidasi, mendistribusikan, dan mengevaluasi konteks lintas AI agent (*Bring your own AI. Own your context. Use any agent*). Seluruh fitur inti berjalan secara *local-first* tanpa mewajibkan API key atau layanan cloud terpusat; kemampuan AI bersifat opsional dengan pendekatan BYOK/BYOM.

Urutan implementasi dan status rilis mengikuti [roadmap](06-roadmap.md). Foundation multi-proyek, profil dan blok reusable masuk v0.3. Provider Manager dan enhancement dasar masuk v0.4. Wizard, drift dan handoff dasar masuk v0.5. Swarm, evaluasi A/B, intelligence lanjutan dan Model Routing memiliki gerbang terpisah dari kesiapan produksi v1.0.

## Cakupan paket alpha

Source saat ini menyiapkan `anything2context@0.4.0-alpha.2`. Paket membawa CLI dan UI lokal untuk Windows dan Linux dengan Node.js 26.13.0 atau lebih baru di seri 26.x. Lihat [npm](https://www.npmjs.com/package/anything2context) untuk ketersediaan tag `alpha`.

- **Context** — kelola beberapa proyek, buat atau ganti nama dokumen dan folder dengan format otomatis, dan edit lewat mode Preview atau Markdown. Tinjau diff sebelum simpan. Penghapusan yang dikonfirmasi masuk ke Trash lokal.
- **Skills** — deteksi sumber, cari dan filter paket, edit Markdown, dan tinjau konflik satu batch saat impor ZIP. Overwrite menyimpan backup saat penggantian tersedia. Tambah Duplikat membuat salinan nonaktif.
- **ZIP** — impor dan ekspor Context serta Skills sebagai resource yang bisa dipilih terpisah. Ekspor mengecualikan konten privat secara default dan melewati temuan secret scanner.
- **AI opsional** — pilih endpoint OpenAI-compatible dan model di Settings proyek. Kunci proyek disimpan terpisah dari TOML dan terikat pada endpoint yang disimpan. Tinjau tujuan dan isi sebelum mengirim, lalu tinjau diff sebelum menerapkan hasil.
- **Alur offline** — gunakan `a2c handoff` untuk membuat serah terima Markdown lokal.

Menu tindakan proyek, Context, dan skill memakai tombol tiga titik, klik kanan, serta `Shift+F10`. `F2` membuka penggantian nama file atau folder yang dapat diubah. Pemindahan menampilkan folder tujuan dalam pohon Context atau paket skill yang sama. Duplikat dokumen Context mendapat ID tersendiri. Menu `SKILL.md` di akar paket menyediakan **Open** dan **Copy Path**.

Bagian berikut mencakup fitur yang sudah tersedia dan spesifikasi lanjutan. [Panduan instalasi](10-setup.md) menjelaskan penggunaan paket alpha.

---

## Siklus Hidup Konteks dan Pembagian Modul

Anything2Context mengelola enam tahapan siklus hidup konteks: **Develop → Organize → Validate → Distribute → Evaluate → Maintain**.

| Modul | Tanggung Jawab Utama |
|---|---|
| **Context Manager** | Menyimpan, menyusun, me-layer, dan mengelola versi konteks |
| **Context Distribution (Export & Sync)** | Mengunduh Markdown proyek dan menyiapkan sinkronisasi konteks |
| **Skills Manager** | Mengelola library, validasi, dan aktivasi skill lintas scope |
| **Context Quality & Maintenance** | Memvalidasi konsistensi, mendeteksi drift, mengelola budget, dan mengevaluasi konteks |
| **Context Intelligence** | Mengembangkan dan meningkatkan kualitas konteks menggunakan AI (opsional) |
| **AI Provider Manager** | Mengelola koneksi, kredensial, dan privasi ke berbagai provider model AI |
| **Swarm Context Management** | Mengatur konteks berbasis peran, isolasi, handoff, dan snapshot multi-agent |
| **Model Routing** | Menentukan model dan profil konteks berdasarkan kebijakan tugas |

---

## A. Context Manager (Inti)

### Pembuatan dan Struktur Konteks
- Nama folder dan dokumen Context diformat otomatis saat dibuat atau diganti. Contoh `Desain API.md` disimpan sebagai `desain-api.md`.
- Editor WYSIWYG dengan toggle ke raw Markdown. Toolbar ringkas menyediakan gaya teks, format, daftar, tautan, dan menu **+ Insert**. Ketik `/` di awal blok atau setelah spasi untuk membuka menu yang sama. Pilih teks untuk membuka menu format dan **Ask AI** pada dokumen proyek.
- **+ Insert** menyediakan **Emoji** dan **Embed** untuk gambar, audio, video HTTPS, dan YouTube. Media baru dimuat setelah diklik. **Ask AI** di editor Context proyek memakai provider proyek. Pilih sebagian teks atau seluruh dokumen di **Preview** untuk direvisi. Tinjau prompt sebelum mengirim, lalu terima atau buang balasan di draf. Tinjau diff Markdown untuk menyimpan ke disk.
- Gunakan `Alt+F10` untuk fokus ke toolbar atau menu format seleksi. Kontrol yang melampaui lebar toolbar tersedia di **More formatting**. Pilihan **File** menyisipkan tautan dengan path relatif terhadap folder dokumen.
- Pilih **Subscript** atau **Superscript** dari **More formatting**. Markdown menyimpan format ini sebagai `<sub>` dan `<sup>`.
- Form khusus untuk bagian umum: tech stack, konvensi, larangan, perintah build/test.
- Layering: **Global → Workspace → Project → Folder → Task**. Layer lebih bawah menimpa layer atas (seperti CSS).
- Template bawaan (mis. pola Memory Bank: `projectbrief`, `activeContext`, `progress`).
- **Context Builder Wizard (P0):** onboarding interaktif untuk proyek baru (pertanyaan terarah mengenai tujuan, bahasa pemrograman, arsitektur, database, message broker, strategi testing, deployment, dan konvensi) yang digabungkan dengan hasil repository scanner untuk menghasilkan draft konteks siap tinjau.
- **Context Snippets & Reusable Blocks (P0):** blok konteks modular dengan metadata `id`, `name`, `version`, dan `tags` yang dapat direferensikan lintas proyek melalui `includes` (mis. `golang-error-handling@1.0.0`), lengkap dengan notifikasi ketersediaan versi terbaru.
- **Context Import Assistant (P1):** deteksi dan impor otomatis dari `AGENTS.md`, `CLAUDE.md`, `GEMINI.md`, `.cursor/rules/`, `.github/copilot-instructions.md`, `README.md`, `CONTRIBUTING.md`, dan Architecture Decision Records (ADR). Hasil impor dikelompokkan menjadi *unique*, *duplicate*, *conflicting*, *suggested global rules*, dan *suggested project rules* untuk dipilih pengguna sebelum disimpan.

### Profil, Versi, dan Relasi Konteks
- **Context Profiles (P0):** profil konteks per jenis pekerjaan (*Development*, *Debugging*, *Code Review*, *Testing*, *Refactoring*, *Deployment*, *Documentation*) yang dapat diaktifkan tanpa mengubah instruksi utama (mis. `a2c profile use debugging`).
- **Context Version History & Rollback (P1):** pencatatan versi beserta sumber perubahan (*User*, *Agent Proposal*, *Repository Scan*, *Import*), author, alasan perubahan, perbandingan antar-versi (*compare*), pembuatan snapshot, serta pemulihan penuh atau per blok konteks (memanfaatkan Git jika tersedia atau snapshot lokal).
- **Context Expiration & Review Reminder (P1):** dukungan metadata `createdAt`, `expiresAt`, dan `reviewInterval` untuk menandai instruksi sementara (seperti aturan migrasi, sprint, debugging, atau task) agar ditinjau ulang saat masa berlakunya habis.
- **Context Dependency Graph & Impact Analysis (P2):** visualisasi hubungan ketergantungan antar-konteks sehingga pengguna dapat melihat jumlah proyek, blok konteks, dan profil aktif yang terdampak sebelum perubahan diterapkan.

**Kriteria selesai:** pengguna bisa membuat, mengimpor, dan mengelola konteks terstruktur tanpa wajib menulis Markdown secara manual, lalu melihat hasil gabungan layer, profil, dan riwayat versinya dengan jelas.

---

## B. Export dan Sync

- **Download ZIP** di Settings proyek dan CLI `a2c export` mendukung Context, Skills, atau keduanya. Context berada di `.a2c/` dan paket skill di `.agents/skills/`.
- Impor ZIP resource mendukung pemilihan konteks dan skill secara terpisah.
- Pemindaian rahasia memeriksa nilai kredensial literal. Unduhan melewati Markdown atau paket skill yang berpotensi mengandung rahasia.
- Jika file berubah saat ZIP disiapkan, ulangi unduhan setelah file selesai disimpan.
- Sinkron dua arah masih direncanakan.
- **Selective Sync:** menentukan konteks tertentu saja yang disinkronkan per proyek.
- **Context Lockfile:** mengunci versi blok konteks dan skills yang digunakan agar hasil ekspor deterministik.
- JSON/JSONL dan SQLite direncanakan untuk alur sinkron.
- Unduhan ZIP tidak menulis atau menimpa file sumber. Operasi sinkron yang mengubah file menampilkan diff.

**Kriteria selesai:** ZIP portabel mempertahankan berkas terpilih dalam direktori project context dan skills yang terpisah. Ekspor melewati file dengan temuan rahasia.

---

## C. Skills Manager

- Pilih berkas pendukung dari Explorer di Project Skills, My Skills, Agent Sources, Discover, atau review impor My Skills. Markdown bisa dirender, skrip dan konfigurasi diberi pewarnaan sintaks secara lokal, dan gambar raster yang didukung tampil langsung. Berkas biner atau yang melampaui batas 1 MiB menampilkan detail dan opsi unduh jika diizinkan. Pratinjau skrip bersifat baca-saja. Pilih **Edit source** untuk berkas teks yang sebelumnya sudah bisa diedit.

- **Skills Library → My Skills** mengelola paket internal di direktori `skills/` dalam Anything2Context home, termasuk hasil impor dari GitHub dan Agent Sources. Inventaris juga menampilkan skill dari semua proyek terdaftar dan sumber global yang dikonfigurasi. Gunakan **All scopes** untuk memilih skill **Global** atau **Project** saat keduanya tersedia. Skill proyek dibuka di editor proyek asal. Inventaris juga mendukung pencarian, filter kategori dan tag, pilihan list/grid, validasi, dan operasi massal. List menampilkan metadata di samping deskripsi pada layar lebar. Grid dan layar sempit menampilkannya di bawah deskripsi.
- Editor paket mencakup file pendukung, diff sebelum simpan, pemeriksaan revisi, dan pemulihan dari Trash. Pratinjau paket yang sudah diimpor dari GitHub memakai tata letak detail skill proyek, termasuk Explorer, tampilan Markdown, dan Properties. Impor ZIP, folder lokal, dan repositori GitHub publik memakai pratinjau serta pemeriksaan konflik yang sama. Ekspor ZIP tersedia untuk satu paket, pilihan, atau seluruh library.
- **Skills Library → Agent Sources** mendeteksi executable dan direktori skill pengguna secara terpisah. Kelola direktori lokal melalui **Manage Sources**, periksa paket dalam pratinjau baca-saja, lalu tinjau impor ke My Skills untuk satu atau beberapa paket. Penghapusan sumber hanya menghapus referensinya.

- **Skills Library → Discover** mencari katalog publik melalui indeks lokal.
  Katalog yang sudah disinkronkan tetap dapat dicari saat offline. Pratinjau
  paket dan impor yang ditinjau mengambil revisi GitHub yang tercatat.
  Discover menyinkronkan katalog GitHub Pages tanpa token. Tombol **Sync**
  memeriksa pembaruan. **Unreviewed** menunjukkan status tinjauan keamanan.

- Toolbar Skills proyek menyatukan pencarian dengan filter status, serta pilihan sumber dengan pengurutan. Workspace Skills juga menyediakan pengaturan sumber dan tautan langsung ke editor paket.
- Editor menyimpan Markdown asli melalui tinjauan diff dan pemeriksaan revisi. Frontmatter dan aktivasi dikelola terpisah.
- Panel **Properties** pada detail Project Skill menampilkan status aktivasi Anything2Context, aksi Rename, deskripsi yang bisa diedit, scope, sumber, waktu perubahan, dan hasil validasi.
  Pada layout tiga kolom, Properties dan Explorer tetap terlihat di bawah header editor saat halaman digulir.
- Paket lengkap dapat disalin, diimpor, atau diunduh sebagai ZIP. Operasi rename dan pemindahan ke trash menampilkan preview berkas.
- Daftar Skills proyek menampilkan kalimat pertama deskripsi serta badge sumber agent dan status. Pilih **Add Skills** untuk membuat skill atau mengimpor ZIP lewat dialog. Area impor ZIP juga tersedia langsung saat daftar kosong.
- Daftar skill proyek dapat difilter berdasarkan aktivasi. File pendukung, termasuk `SKILL.md` di subfolder, dapat dibuka sebagai file biasa. Dashboard menampilkan pesan kesalahan format saat operasi gagal. Aktivasi, impor, dan ekspor tetap menjalankan pemeriksaan keamanan.
- Explorer editor Skills menampilkan pohon paket, termasuk subfolder dan berkas pendukung. Gunakan toolbar ikon, klik kanan, atau menu tiga titik untuk melihat tindakan yang tersedia. Tombol panah menavigasi pohon, Enter membuka berkas atau folder, dan F2 mengganti nama jika diizinkan. Refresh memperbarui isi pohon dan mempertahankan draf. Di proyek, subfolder dapat dibuat, diganti nama, dipindah, atau dikirim ke Trash privat setelah review. Trash menyimpan isi folder dan path asalnya untuk pemulihan manual. My Skills juga mendukung pengelolaan berkas pendukung. Header editor proyek tetap terlihat saat digulir, dengan pilihan **Visual**, **Markdown**, dan **Preview** dalam satu grup.
- Jika ada nama skill yang sudah terdeteksi atau folder tujuan yang sudah terisi, satu modal meninjau semua konflik ZIP sebelum paket apa pun ditulis. Timpa menampilkan diff `SKILL.md` dan perubahan berkas pendukung, serta menyimpan paket lama di `.agents/private/skill-backups/`. Timpa memerlukan satu target yang dapat ditulis dan versi yang sesuai dengan pin aktif. Tambah Duplikat memakai nama unik dan membiarkan salinan nonaktif. Jika paket berubah saat ditinjau, pilih ulang ZIP untuk memperbarui review.

- **Detected Skill Sources** memindai direktori agent di root proyek dan sumber kustom. Hasil menampilkan paket valid, duplikat, konflik, dan paket invalid.
- Pilih satu sumber untuk dipakai di tempatnya, gabungkan semua atau sebagian sumber, pilih paket individual, atau lewati skills.
- Konsolidasi menyalin paket lengkap ke `.agents/skills/` setelah pengguna menyetujui preview. Sumber tetap tersedia. Versi tujuan yang diganti disimpan di backup privat.
- Skills global tetap di scope global. Dukungan agent terhadap direktori bersama bergantung pada agent dan versinya.

- Library skills dengan tag, versi, dan dependensi.
- Validasi format `SKILL.md` (frontmatter `name` dan `description`).
- Install dari registry komunitas (repo GitHub berisi indeks, bisa banyak sumber).
- Aturan aktivasi agar skill hanya dimuat saat relevan (berdasarkan scope, profil, atau peran agent).

---

## D. Kualitas, Pemeliharaan, dan Evaluasi Konteks

### Validasi, Drift, dan Kesehatan Konteks
- **Context Drift Detection (P0):** deteksi deterministik (tanpa membutuhkan LLM) saat dokumentasi konteks berbeda dengan kondisi aktual repository berdasarkan `package.json`, `go.mod`, `pom.xml`, `Dockerfile`, `docker-compose.yml`, lockfile, struktur direktori, konfigurasi CI/CD, dan Git diff. Menampilkan status (*Valid*, *Outdated*, *Conflict*, *Missing*, *Invalid*) dengan tindakan *Review Changes*, *Suggest Update*, *Ignore*, dan *Mark as Intentional*.
- **Lint Konteks:** mendeteksi instruksi duplikat, kontradiksi, referensi rusak (*broken references*), dan konteks terlalu panjang.
- **Context Health Dashboard (P1):** indikator kesehatan per proyek dengan formula skor transparan yang menggabungkan hasil linter, drift detection, validasi referensi, deteksi secret, estimasi token, dan waktu peninjauan terakhir.
- **Repo Scanner & Usulan Agent:** scan repository untuk membuat draft konteks awal (stack, struktur folder, perintah test) serta mekanisme usulan update dari agent setelah sesi yang disetujui pengguna seperti pull request.

### Simulasi dan Manajemen Token
- **Token Counter & Context Budget Manager (P1):** estimasi token per file per model (perkiraan, disertai disclaimer), pengaturan batas `maxTokens`, dan prioritas blok (`required`, `high`, `medium`, `low`). Ketika budget terlampaui, sistem memberi rekomendasi (hapus duplikat, nonaktifkan konteks tak relevan, pindahkan dokumentasi panjang ke referensi, buat versi ringkas untuk ditinjau, atau gunakan MCP *on-demand*) tanpa pernah menghapus instruksi wajib (`required`) secara otomatis.
- **Context Playground (P1):** simulator resolusi konteks berdasarkan parameter *Project*, *Agent*, *Profile*, *Working directory*, *Task*, dan *Token budget*. Menampilkan konteks yang *Included/Excluded*, alasan aktivasi, aturan yang mengalami override, estimasi konsumsi token, dan preview final. Hasil merupakan simulasi resolusi Anything2Context; konteks aktual yang dibaca agent bergantung pada integrasi/telemetry agent.

### Evaluasi Konteks
- **Context Unit Testing (P1):** pengujian deklaratif untuk memverifikasi hasil *Context Resolution Engine* lewat `a2c test` (`includes`, `excludes`, `maxTokens`, `secretsAllowed`). Pengujian memvalidasi konfigurasi resolusi konteks, bukan menjamin kepatuhan model AI.
- **Context A/B Testing (P3):** membandingkan dua versi konteks pada kumpulan task evaluasi yang sama (rata-rata input token, *passing tasks*, pelanggaran konvensi, estimasi biaya) untuk tahap lanjutan.

---

## E. Context Intelligence (AI Enhancement — Opsional, BYOK/BYOM)

Modul opsional untuk mengembangkan dan meningkatkan kualitas konteks menggunakan model AI pilihan pengguna sendiri (*Bring Your Own Model / Bring Your Own Key*).

### Rencana Pengembangan Context Intelligence
- **AI Context Enhancement (P0):** memperbaiki dan menyusun ulang konteks sambil memisahkan secara eksplisit fakta yang berasal dari pengguna dengan *Suggested Additional Guidelines* yang memerlukan persetujuan agar AI tidak mengarang fakta arsitektur proyek.
- **Enhance Modes:** `Enhance` (tingkatkan kejelasan), `Refine` (perbaiki kalimat tanpa ubah makna), `Expand` (kembangkan instruksi sederhana), `Compress` (kurangi token), `Restructure` (rapikan hierarki), `Generate` (draft dari repository), `Translate`, `Analyze` (analisis kelemahan), `Deduplicate`, `Resolve Conflicts`, `Update` (sesuaikan dengan perubahan repo), dan `Custom`.
- **Cakupan Enhancement:** *selected text*, *current section*, *current context file*, *multiple context files*, *entire project context*, *global context*, dan *resolved context* sebagai preview.
- **Diff Preview & Approval (P0):** setiap hasil enhancement ditampilkan dalam format diff dengan aksi *Accept All*, *Reject All*, *Accept Individual Changes*, *Regenerate*, *Edit Suggestion*, *Compare with Another Model* (P2), dan *Save as New Version*.
- **Custom AI Instructions & Templates (P1):** aturan enhancement kustom yang dapat disimpan, dibagikan, dan digunakan ulang layaknya skills (template bawaan: *Senior Software Engineer*, *Concise Context*, *Enterprise Project*, *Startup MVP*, *Security Focused*, *Token Optimized*, *Swarm Ready*).
- **AI-Powered Swarm Context (P2):** usulan pemecahan master context berukuran besar menjadi konteks teroptimasi per peran agent sambil menjaga instruksi wajib dan shared contracts.

### AI Provider Manager (BYOK/BYOM)
- **Abstraksi Provider (P0):** core Anything2Context menggunakan interface `AIProvider` (`id`, `name`, `testConnection`, `listModels`, `generate`, `stream`, `getCapabilities`) agar tidak bergantung langsung pada SDK tertentu.
- **Target Integrasi Provider:** prioritas utama pada **OpenAI-compatible endpoint** (P0), diikuti adapter untuk OpenAI, Anthropic, Google Gemini, OpenRouter, Groq, DeepSeek, Mistral, Ollama (lokal), LM Studio (lokal), vLLM (self-hosted), 9Router, dan Custom Provider.
- **Konfigurasi Hybrid:**
  - Global (`~/.a2c/ai/providers.toml`): definisi provider, `baseUrl`, `apiKeyRef`, model default, parameter opsional (`temperature`, `maxOutputTokens`, `timeout`, `streaming`), serta aksi *Test Connection* dan *Fetch Models*.
  - Project (`.a2c/ai.toml`): mereferensikan provider global (`inheritGlobal`), kebijakan enhancement (`preserveMeaning`, `requireApproval`, `allowNewSuggestions`, `language`), dan kebijakan privasi proyek.

### AI Privacy Controls
- Empat mode privasi: **AI Disabled** (seluruh fungsi dasar berjalan tanpa AI), **Local Only** (hanya model lokal), **Ask Before Sending** (persetujuan sebelum kirim ke provider eksternal), dan **Trusted Providers** (hanya provider yang disetujui).
- **Pre-flight Review:** sebelum request dikirim, tampilkan provider tujuan, model, file yang dikirim, estimasi token, estimasi biaya (jika tersedia), hasil secret scanning, dan informasi yang dikecualikan.
- Larangan fallback otomatis dari model lokal ke cloud tanpa persetujuan eksplisit pengguna.

Editor memakai **Ask AI** untuk revisi dokumen dan seleksi. Setiap permintaan mengikuti kebijakan privasi provider, pemindaian rahasia, dan persetujuan kirim. Pratinjau permintaan menampilkan konteks yang dikirim, termasuk kode atau tautan yang tercakup. Hasil yang diterima masuk ke draf. Tinjauan diff memakai alur simpan Context. `AIProvider` di storage memakai Vercel AI SDK untuk Chat Completions OpenAI-compatible. Listing memakai `/models`.

**Kriteria selesai:** pengguna dapat menghubungkan provider lokal maupun cloud lewat satu pengaturan, merevisi teks melalui Ask AI dengan pemindaian rahasia sebelum kirim, meninjau diff sebelum menyimpan, dan memakai seluruh fungsi dasar saat AI dinonaktifkan.

---

## F. Swarm Context Management (Multi-Agent)

Menyediakan manajemen konteks untuk alur kerja multi-agent paralel, sementara eksekusi agent dan kontrol akses filesystem tetap ditangani oleh runtime agent masing-masing.

- **Context Handoff (P0):** membuat ringkasan terstruktur (*Objective*, *Completed*, *Current Status*, *Modified Files*, *Decisions*, *Known Issues*, *Next Steps*) berdasarkan Git diff, metadata task, dan ringkasan agent yang disetujui pengguna untuk melanjutkan pekerjaan lintas agent (mis. Claude Code → Codex → Gemini CLI), ekspor Markdown, atau disimpan sebagai task context tanpa merekam seluruh percakapan secara otomatis.
- **Agent Role-Based Context (P2):** pemetaan konteks dan skills per peran (mis. *Architect*, *Backend*, *Frontend*, *QA*, *DevOps*) agar setiap agent hanya menerima konteks yang relevan dengan tanggung jawabnya.
- **Shared Context Board (P2):** papan informasi bersama lintas agent (*API contracts*, *database schema*, keputusan teknis, dependensi, *known issues*, progres, *blockers*, *acceptance criteria*) lengkap dengan pemilik (*owner*), status review, dan pelacakan sumber.
- **Agent Context Isolation (P2):** area konteks terisolasi per agent agar perubahan sementara tidak langsung menimpa konteks utama; perubahan masuk melalui mekanisme *Update Proposal → Review (Approved / Rejected / Keep Private)*.
- **Context Snapshot untuk Parallel Agents (P2):** snapshot versi konteks tetap untuk sesi multi-agent paralel dan Git worktree, disertai notifikasi jika konteks utama berubah saat agent masih berjalan (*stale snapshot*).

---

## G. Model Routing (Opsional, Terinspirasi 9router)

- Aturan: jenis tugas → model + profil konteks.
- Pelacakan token dan biaya.
- Catatan: prioritas berada di bawah Context Intelligence dan boleh dipisah menjadi modul atau proyek tersendiri.

---

## H. Integrasi, Web UI, dan Developer Tools

### Integrasi Utama
- **MCP Server:** stdio untuk lokal, HTTP + token untuk remote agar agent menarik konteks secara dinamis (*on-demand*).
- **CLI (`anything2context` dengan alias `a2c`):** `init | pull | push | export | lint | test | profile | handoff`.
- **Web UI Lokal:** dapat di-host sendiri dengan struktur navigasi terpadu:
  - **General:** Overview, Skills Library, Templates & Reusable Blocks. Overview menampilkan jumlah proyek terdaftar, dokumen konteks proyek, dan skill unik, serta tautan ke setiap proyek. Gunakan **Add project** di header untuk mendaftarkan proyek.
  - **Recent activity** di Overview menampilkan hingga lima operasi terakhir yang tercatat, termasuk perubahan dokumen, impor dan aktivasi skill, inisialisasi proyek, serta validasi dari `a2c lint`. Riwayat disimpan secara lokal.
  - **Projects:** daftar proyek lokal (submenu proyek tampil saat proyek dibuka: Overview, Context, Skills, Settings). Di pohon Context, tombol buka/tutup hanya muncul pada folder yang berisi dokumen Markdown, termasuk di subfoldernya.
  - Menu tiga titik pada Markdown dan subfolder Context menyediakan **Rename** dan **Delete**. Rename mempertahankan isi file. Delete memindahkan item ke Trash lokal setelah konfirmasi.
  - **Intelligence:** Enhance Context, Context Playground, Context Health, Enhancement History.
  - **Collaboration (Swarm):** Agent Roles, Context Handoff, Shared Context Board, Snapshots.
  - **Review Center:** Drift, Conflicts, Update Proposals.
  - **Settings:** General (termasuk Context Profile untuk proyek), AI Providers, dan unduhan ZIP untuk proyek.

### Developer Tools Pendukung
- **Navigasi & Pencarian:** *Context Search* (pencarian instruksi lintas proyek) dan *Context Command Palette* (`Ctrl + K`).
- **Workflow & Git:** *Context Branching* (eksperimen tanpa mengubah versi utama), *Worktree Context* (konteks terpisah per Git worktree), *Context Watcher* (deteksi perubahan file lokal), *Git Hooks* (validasi pre-commit), dan *CI/CD Integration*.
- **Tata Kelola & Produktivitas:** *Context Favorites*, *Bulk Edit* lintas proyek, *Context Ownership*, *Context Changelog*, *Context Archive*, dan *Context Provenance* (pelacakan asal instruksi, pembuat, dan alasan perubahan).

---

## I. Keamanan

- Password administrator tunggal untuk Dashboard dan API. Mode lokal mendukung penggunaan loopback tanpa password. Mode remote mewajibkan password dan reverse proxy HTTPS terkonfigurasi. CLI lokal menyediakan pemulihan. Lihat [dashboard security](13-dashboard-security.md).

- Secret scanner dijalankan sebelum push, ekspor, maupun pengiriman request ke provider AI.
- Enkripsi sisi klien opsional (mis. `age` atau passphrase) untuk storage pihak ketiga.
- Penyimpanan API key AI melalui OS keychain atau environment variable; konfigurasi proyek tidak boleh mengalihkan kredensial global ke endpoint lain secara otomatis.

`scanSecrets(markdown)` di `@anything2context/core` memindai teks sumber, termasuk frontmatter. Scanner mendeteksi header private key, token GitHub, OpenAI, dan Anthropic dengan prefiks yang dikenali, serta nilai kredensial literal pada satu baris. Hasilnya berisi aturan, nomor baris, dan kolom mulai dari 1. Untuk alur push, ekspor, atau enhancement AI, caller perlu memeriksa temuan sebelum menulis atau mengirim file.

---

## Ringkasan Prioritas Pengembangan Lanjutan

Lima kapabilitas pembeda utama setelah fondasi hybrid: **Context Drift Detection**, **Context Handoff**, **Context Profiles**, **Context Unit Testing**, dan **Swarm Context Management**, diperkuat oleh **Context Intelligence (BYOK/BYOM)**.

| Prioritas | Core Lifecycle & Swarm | Context Intelligence (AI) |
|---|---|---|
| **P0** | Context Drift Detection, Context Handoff, Context Profiles, Reusable Context Blocks, Context Builder Wizard | AI Provider Abstraction, OpenAI-compatible Endpoint, BYOK/BYOM, Local Model Support, Enhance Selected Text & Document, Diff Preview & Approval, Pre-request Secret Scanning |
| **P1** | Context Import Assistant, Context Health Dashboard, Context Playground, Version History & Rollback, Context Budget Manager, Context Unit Testing, Context Expiration | Custom Enhancement Prompts/Templates, Multiple Provider Config, Enhancement History, Token & Cost Estimation, Repository-aware Enhancement |
| **P2** | Agent Role-Based Context, Shared Context Board, Context Dependency Graph, Agent Context Isolation, Parallel Agent Snapshots | AI Model Comparison, AI Context Compression, Swarm Context Generation, Automatic Drift Suggestions |
| **P3** | Context A/B Testing | — |

---

## Status Hybrid yang Sudah Diimplementasikan

- Setup global dan init proyek idempotent; home dapat diganti lewat environment atau CLI.
- Resolusi Markdown proyek, pewarisan pengaturan dan aktivasi skill, diagnostik dan sumber dokumen.
- Discovery dan aktivasi skills per scope, pemilihan sumber, konflik paket lengkap, dan pin versi eksak.
- Unduhan ZIP Markdown proyek, pemindaian rahasia dan pengecualian symlink.
- Satu UI lokal untuk pemilih proyek, editor, inspeksi resolusi/skills, konfigurasi dan unduhan proyek dari Settings.
- Migrasi layout dengan preview, penyalinan aman, dan cleanup opsional ke Trash. Detail di `04-data-model.md`.
