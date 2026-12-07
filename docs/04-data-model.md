# 04 — Data Model

## Struktur folder

```
~/.contextant/
├── config.yaml
├── global/
│   ├── preferences.md
│   └── style.md
├── skills/
│   └── nama-skill/
│       └── SKILL.md
├── projects/
│   └── nama-project/
│       ├── context.md
│       ├── architecture.md
│       └── modules/
└── .index.sqlite        # cache, bisa dibuat ulang
```

Konteks per-repo juga boleh disimpan di folder `.contextant/` di dalam repo.

## Frontmatter standar

```yaml
---
id: ctx-001
type: context # context | skill | rule | template
scope: project # global | workspace | project | folder | task
tags: [backend, nestjs]
visibility: private # private | shared | public
schema_version: 1
updated_at: 2026-11-30
---
```

## Field

| Field            | Wajib                     | Keterangan                                         |
| ---------------- | ------------------------- | -------------------------------------------------- |
| `id`             | ya                        | Unik dan stabil, tidak berubah saat file dipindah  |
| `type`           | ya                        | `context`, `skill`, `rule`, atau `template`        |
| `scope`          | ya untuk `context`/`rule` | Menentukan posisi di layering                      |
| `tags`           | tidak                     | Untuk filter dan pencarian                         |
| `visibility`     | ya                        | Mengendalikan apa yang boleh di-push atau diekspor |
| `schema_version` | ya                        | Dipakai migrator                                   |
| `updated_at`     | ya                        | Tanggal ISO                                        |

## Aturan

- Validasi frontmatter dengan `zod`. File tidak valid ditandai, bukan dibuang.
- `parseContext` di `@contextant/core` menerima teks Markdown dengan frontmatter YAML untuk `type: context` dan `schema_version: 1`. Hasilnya bertipe `ContextDocument` dan berisi `frontmatter` tervalidasi serta `body` Markdown utuh. Input yang tidak valid menghasilkan error.
- `visibility: private` tidak boleh ikut ke push publik atau ekspor bersama tanpa konfirmasi.
- Perubahan format harus menaikkan `schema_version` dan menyertakan migrator.

## Skills

Ikuti format `SKILL.md` dengan frontmatter `name` dan `description`. Aturan aktivasi disimpan sebagai field tambahan opsional (mis. `activate_on`), dan aplikasi tidak boleh merusak field yang tidak dikenalnya.

## Ekspor database

| Format     | Isi                                             |
| ---------- | ----------------------------------------------- |
| JSON/JSONL | Satu record per file: frontmatter + body + path |
| SQLite     | Tabel `documents`, `tags`, `links`              |
| `.zip`     | Salinan folder lengkap, bisa di-import ulang    |
