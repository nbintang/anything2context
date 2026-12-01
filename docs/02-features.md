# 02 — Features

Setiap modul punya fase rilis di `06-roadmap.md`. Kerjakan sesuai fase aktif.

## A. Context Manager (inti)

- Editor WYSIWYG dengan toggle ke raw markdown.
- Form khusus untuk bagian umum: tech stack, konvensi, larangan, perintah build/test.
- Layering: **Global → Workspace → Project → Folder → Task**. Layer lebih bawah menimpa layer atas (seperti CSS).
- Template bawaan (mis. pola Memory Bank: `projectbrief`, `activeContext`, `progress`).

**Kriteria selesai:** pengguna bisa membuat konteks tanpa menulis markdown sama sekali, lalu melihat hasil gabungan layer-nya.

## B. Export dan Sync

- Kompilasi ke `AGENTS.md`, `CLAUDE.md`, `.cursor/rules/*.mdc`, `GEMINI.md`, `.github/copilot-instructions.md`.
- Sinkron dua arah: edit manual di file hasil ekspor terbaca balik.
- Ekspor sebagai database: JSON/JSONL, SQLite, `.zip`.
- Tampilkan diff sebelum menimpa file yang sudah ada.

**Kriteria selesai:** satu perubahan di sumber menghasilkan file yang benar untuk semua target terpilih, dan round-trip tidak merusak isi.

## C. Skills Manager

- Library skills dengan tag, versi, dan dependensi.
- Validasi format `SKILL.md` (frontmatter `name` dan `description`).
- Install dari registry komunitas (repo GitHub berisi indeks, bisa banyak sumber).
- Aturan aktivasi agar skill hanya dimuat saat relevan.

## D. Model Routing (terinspirasi 9router)

- Aturan: jenis tugas → model + profil konteks.
- Pelacakan token dan biaya.
- Catatan: boleh dipisah menjadi modul/proyek sendiri.

## E. Kualitas Konteks

- Token counter per file per model (perkiraan, beri disclaimer).
- Lint: instruksi duplikat, kontradiksi, konteks terlalu panjang.
- Usulan update dari agent setelah sesi, disetujui pengguna seperti pull request.
- Scan repo untuk membuat draft konteks awal (stack, struktur folder, perintah test).

## F. Integrasi

- **MCP server**: stdio untuk lokal, HTTP + token untuk remote. Agent menarik konteks secara dinamis.
- **CLI**: `contextant` dengan alias `ctxt`: `init | pull | push | export | lint`.
- **Web UI** lokal, bisa di-host sendiri.

## G. Keamanan

- Secret scanner sebelum push/ekspor.
- Flag `visibility: private | shared | public` per file.
- Enkripsi sisi klien opsional (mis. age atau passphrase) untuk storage pihak ketiga.

`scanSecrets(markdown)` di `@contextant/core` memindai teks sumber, termasuk frontmatter. Scanner mendeteksi header private key, token GitHub, OpenAI, dan Anthropic dengan prefiks yang dikenali, serta nilai kredensial literal pada satu baris. Hasilnya berisi aturan, nomor baris, dan kolom mulai dari 1. Untuk alur push atau ekspor, caller perlu memeriksa temuan sebelum menulis atau mengirim file.
