# 01 — Overview

## Masalah

- Tiap agent punya format sendiri: `CLAUDE.md`, `AGENTS.md`, `.cursor/rules`, `GEMINI.md`, `.github/copilot-instructions.md`.
- Ganti model atau tool berarti konteks ditulis ulang atau disalin manual.
- Konteks project terputus dari konteks global (preferensi, gaya coding).
- Menulis markdown tidak nyaman bagi yang terbiasa WYSIWYG.
- Skills tersebar dan sulit dikelola.
- Belum ada cara mudah mengekspor konteks sebagai data terstruktur.

## Visi

Konteks AI coding adalah file milik pengguna, bisa dibawa ke model, tool, dan perangkat mana pun.

Preferensi pribadi disimpan di `~/.contextant/`; tiap proyek boleh memiliki `.contextant/` yang terversi. Instal sekali, kelola secara global, lalu sesuaikan per proyek. Global dan Project digabung oleh resolver bersama dengan provenance, override eksplisit, dan perlindungan konteks privat. Ekspor portabel mengemas konteks dan paket skill sebagai resource terpisah dalam ZIP.

## Prinsip

Backup ZIP dapat membawa satu proyek atau seluruh data portabel Contextant. Proses restore menampilkan perubahan dan memungkinkan pemetaan ulang lokasi proyek. Lihat [panduan backup dan migrasi](14-backup-restore.md).

| Prinsip           | Artinya                                                |
| ----------------- | ------------------------------------------------------ |
| Open source       | Kode terbuka berlisensi MIT                            |
| Decentralized     | Tanpa server pusat wajib, self-hosted dan portable     |
| File-first        | Folder markdown/YAML biasa, tanpa lock-in              |
| Agent-agnostic    | Markdown dapat dibawa ke agent mana pun                       |
| Ramah pemula      | Editor visual, bukan hanya raw markdown                |
| Dimiliki pengguna | Konteks milik pengguna, dipakai bersama agent mana pun |

## Arti "decentralized" di proyek ini

- Tidak ada server pusat yang wajib.
- Data dalam format terbuka, dipegang pengguna.
- Penyimpanan bisa: folder lokal, Git remote, folder sinkron (Syncthing/Dropbox), S3/WebDAV, atau server self-host (Docker).
- Berbagi lewat repo atau `.zip`. Registry skills berupa repo GitHub, siapa pun bisa membuat registry sendiri.
- Bukan blockchain dan bukan P2P. Jangan menambahkannya.

## Target pengguna

- Vibe coder pemula: butuh editor visual dan template.
- Developer yang sering ganti tool: butuh sinkronisasi lintas agent.
- Tim kecil: butuh konteks bersama yang terversi.
- Pembuat skills: butuh tempat mengelola dan membagikan skills.

## Bukan tujuan (non-goals)

- Bukan agent atau chatbot.
- Bukan layanan cloud terpusat.
- Bukan pengganti Git atau IDE.
- Bukan memori percakapan otomatis. Hanya konteks yang sengaja disimpan.
