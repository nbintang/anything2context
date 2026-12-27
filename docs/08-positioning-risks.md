# 08 — Positioning dan Risiko

## Proyek yang sudah ada

Ruang ini sudah ramai. Detail dari pencarian awal, cek ulang sebelum dijadikan acuan.

| Proyek                             | Sifat                                                                                | Bedanya dengan Anything2Context                                                        |
| ---------------------------------- | ------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------- |
| Contexter                          | Server MCP hosted dan closed-source, konteks bersama lintas ChatGPT/Claude/Telegram  | Anything2Context open source, self-hosted, berbasis file milik pengguna                |
| dreamcontext                       | Konteks lokal markdown/JSON dengan hooks dan web UI, mendukung Claude Code dan Codex | Anything2Context fokus pada ekspor lintas banyak agent, layering, skills manager, lint |
| context.md, awesome-context-engine | Penyeragaman file konteks dan optimasi token                                         | Anything2Context menambah editor visual, skills, dan MCP                               |
| Ruler / rulesync                   | Sinkronisasi aturan ke banyak agent (belum diverifikasi)                             | Anything2Context menambah UI, skills, dan lint                                         |

## Pembeda utama

1. Editor visual dengan toggle markdown.
2. Layering konteks lintas level.
3. Skills manager dengan aturan aktivasi.
4. Lint dan token budget.
5. Ekspor sebagai database.
6. Open source dan sepenuhnya milik pengguna.

## Risiko dan mitigasi

| Risiko                                 | Mitigasi                                                            |
| -------------------------------------- | ------------------------------------------------------------------- |
| Format agent terus berubah             | Adapter ekspor modular, mudah diperbarui komunitas                  |
| Kebocoran secret di konteks            | Secret scanner dan persetujuan pengiriman ke provider AI              |
| Pesaing sudah ada                      | Fokus pada pembeda di atas                                          |
| Nama mirip Contexter                   | README menegaskan open source dan self-hosted; cek merek dan domain |
| Scope terlalu luas                     | Kerjakan MVP dulu, sisanya bertahap                                 |
| Konflik saat sync                      | Git merge dulu, CRDT belakangan jika perlu                          |
| Token counter tidak akurat antar model | Beri label "perkiraan"                                              |

## Pertanyaan terbuka

1. Nama final: tetap Anything2Context atau ganti setelah cek ketersediaan?
2. Bentuk utama: web lokal dulu (disarankan), desktop menyusul?
3. Lisensi: permisif atau AGPL?
4. Apakah model routing masuk proyek ini atau jadi modul terpisah?
