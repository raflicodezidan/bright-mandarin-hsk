# Catatan Performa

Diuji pada 7 Desember 2026 terhadap production
`https://bright-mandarin-hsk.vercel.app`, tes `Contoh Soal HSK 1`
(6 soal pilihan ganda, audio 34 KB).

## Perubahan yang diukur

- Migrasi `0020_performance_hotpaths.sql`: helper akses dengan initplan,
  `start_attempt` memakai `on conflict` tanpa lock baris, `save_answer` dan
  `save_interactive_answer` memakai `for key share`, index media, serta RPC baca
  siswa.
- `/tests`, `/tests/[id]`, dan halaman take masing-masing memakai satu RPC.
- Signed URL media di-cache 5 menit dengan dedupe permintaan bersamaan.

## Metode

```bash
npx tsx scripts/load-test.ts --users 30 \
  --base-url https://bright-mandarin-hsk.vercel.app \
  --test-id f6bc2498-c5b2-4454-8973-5ac387071201
```

Untuk 100 user, login dibagi 25 per batch dengan jeda 5,5 menit karena batas
Supabase Auth, lalu seluruh skenario dijalankan bersamaan:

```bash
npx tsx scripts/load-test.ts --users 100 \
  --base-url https://bright-mandarin-hsk.vercel.app \
  --test-id f6bc2498-c5b2-4454-8973-5ac387071201 \
  --login-batch-size 25 --login-batch-delay-ms 330000
```

Akun uji dibuat dan dihapus otomatis. Angka di bawah adalah p95. RPC
`start_attempt`, `save_answer`, dan `submit_attempt` diukur langsung ke Supabase
(bukan melalui Server Action), jadi tidak identik dengan latensi UI.

## Hasil 30 user

| Endpoint | Sebelum | Sesudah run 1 | Sesudah run 2 |
|---|---:|---:|---:|
| `auth: login` | 2,26 s | 2,49 s | 2,27 s |
| `GET /tests` | 1,92 s | 2,43 s | 2,91 s |
| `GET /tests/{id}` | 1,47 s | 1,34 s | 0,65 s |
| `GET /tests/{id}/take` | 1,71 s | 0,90 s | 0,83 s |
| `GET /api/media` | 2,09 s | 2,16 s | 1,92 s |
| `rpc: start_attempt` | 1,41 s | 1,21 s | 2,62 s |
| `rpc: save_answer` | 0,18 s | 0,30 s | 0,17 s |
| `rpc: submit_attempt` | 0,15 s | 0,29 s | 0,20 s |

Semua run: 0 error.

## Hasil 100 user

| Endpoint | Sebelum | Sesudah |
|---|---:|---:|
| `GET /tests` | - | 3,07 s |
| `GET /tests/{id}` | - | 0,95 s |
| `GET /tests/{id}/take` | 4,46 s | 1,07 s |
| `GET /api/media` | - | 2,09 s |
| `rpc: start_attempt` | 6,42 s | 4,10 s |
| `rpc: save_answer` | 0,91 s | 0,35 s |
| `rpc: submit_attempt` | 0,23 s | 0,26 s |

Login 100/100 berhasil dengan 0 error setelah dibagi per batch. Latensi login
tidak dibandingkan karena dipengaruhi throttling Supabase Auth.

## Interpretasi

- Jalur baca halaman ujian membaik paling jelas: take turun dari 4,46 s ke
  1,07 s pada 100 user, dan save turun dari 0,91 s ke 0,35 s.
- `start_attempt` pada 100 user turun dari 6,42 s ke 4,10 s. Sisa latensi
  sebagian besar berasal dari pembentukan koneksi baru 100 klien ke Supabase,
  bukan query.
- Query `get_student_tests` hanya ~20 ms saat warm. Kenaikan p95 `/tests`
  berasal dari cold start dan koneksi pertama, bukan database: uji satu sesi
  berurutan menunjukkan request pertama 3,8 s lalu 0,4-1,0 s pada request
  berikutnya.
- `/api/media` tetap ~2 s karena verifikasi sesi, otorisasi, dan pembuatan
  signed URL. Cache hanya menghindari panggilan Storage berulang pada instance
  yang sama.

## Batas yang tersisa

- **Supabase Auth**: sekitar 30 sign-in per 5 menit per IP. Login 50 paralel
  pernah menghasilkan 20 error `Request rate limit reached`. Mitigasi: login
  bertahap (opsi `--login-batch-size`), naikkan batas di dashboard untuk jendela
  ujian, atau retry/backoff. Jangan menguji 100 login paralel.
- **Cold start Vercel**: request pertama per instance 2-4 s; request berikutnya
  0,4-1,0 s. Pertimbangkan Fluid Compute atau pemanasan instance sebelum ujian.
  Ini batas platform, bukan query database.
- **Region**: function Vercel berjalan di `sin1` (Singapura), Supabase di
  `ap-southeast-2` (Sydney). Menempatkan function di `syd1` dapat memangkas
  round-trip per query, tetapi tidak menghilangkan cold start.
- **Bandwidth media**: audio dan gambar dilayani dari Supabase Storage. Audio
  10 MB per murid membebani jaringan klien dan kuota Storage; elemen audio
  sudah `preload="none"`, jadi hanya diunduh saat diputar.
- **Server Action per simpan jawaban**: setiap simpan menambah satu hop Vercel
  sebelum RPC Supabase. Debounce dan backoff di client sudah membatasi
  frekuensinya; pemeriksaan sesi/role per request tetap dipertahankan.

## Keamanan

Optimasi ini tidak mengubah model keamanan: kunci jawaban dan skor tetap hanya
di database, timer tetap memakai `expires_at` server, RLS tetap aktif, dan RPC
baru memfilter dengan `auth.uid()` serta tidak mengembalikan kolom skor.

## Keepalive Supabase Free

Supabase dapat mem-pause project Free setelah 7 hari aktivitas database rendah.
`vercel.json` menjadwalkan `GET /api/keepalive` sekali sehari pukul 03:00 UTC
(10:00 WIB). Endpoint memeriksa `Authorization: Bearer <CRON_SECRET>` lalu
menjalankan query `tests?select=id&limit=1` memakai anon key. RLS mengembalikan
hasil kosong, tetapi query tetap sampai ke Postgres sehingga tercatat sebagai
aktivitas.

Batas platform:

- Vercel Hobby hanya mengizinkan jadwal sekali per hari dengan presisi
  per jam (±59 menit). Cron hanya berjalan pada deployment Production.
- Keepalive ini mitigasi, bukan jaminan. Project yang sudah paused tidak bisa
  dihidupkan oleh cron dan harus di-resume dari dashboard Supabase (masa
  pemulihan 1 tahun). Supabase Pro adalah satu-satunya jaminan bebas pause.
- Endpoint gagal tertutup: `500` jika `CRON_SECRET` belum diisi, `401` jika
  token salah, dan `502` jika Supabase tidak merespons dengan benar.
