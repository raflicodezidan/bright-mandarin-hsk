-- Putaran (round) email hasil: 1 = awal setelah murid selesai,
-- 2 = final setelah semua soal karangan dinilai manual.
--
-- Jalankan setelah 0024_option_label_f.sql.

alter table public.result_email_outbox
  add column if not exists round integer not null default 1;

alter table public.result_email_outbox
  drop constraint if exists result_email_outbox_attempt_id_recipient_email_key;

alter table public.result_email_outbox
  add constraint result_email_outbox_attempt_round_email_key
  unique (attempt_id, recipient_email, round);
