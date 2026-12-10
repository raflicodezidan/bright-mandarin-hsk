-- Longgarkan label opsi pilihan ganda sampai F.
--
-- Soal sumber (mis. HSK 3 Mock Test 1) memakai 6 opsi (A-F) pada sebagian
-- soal, sedangkan constraint lama hanya mengizinkan A-E. Renderer dan
-- penilaian tidak bergantung pada jumlah opsi.
--
-- Jalankan setelah 0023_writing_manual_scoring.sql.

alter table public.question_options
  drop constraint if exists question_options_label_check;

alter table public.question_options
  add constraint question_options_label_check
  check (label in ('A', 'B', 'C', 'D', 'E', 'F'));
