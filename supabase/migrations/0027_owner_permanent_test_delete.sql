-- Hapus permanen tes berpenghargaan: izinkan khusus owner.
--
-- Trigger lama (0006) menolak semua penghapusan tes yang punya pengerjaan.
-- Penghapusan permanen kini hanya dilakukan owner lewat dialog khusus
-- (setelah arsip/backup dipertimbangkan di aplikasi), jadi guard database
-- diselaraskan: pengerjaan tidak lagi memblokir owner, tetapi tetap
-- memblokir non-owner sebagai lapisan kedua.
--
-- Jalankan setelah 0026_test_list_stats.sql.

create or replace function public.tests_delete_guard()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if exists (select 1 from public.attempts a where a.test_id = old.id)
     and not public.is_owner() then
    raise exception using
      errcode = 'P0001',
      message = 'Tes tidak dapat dihapus karena sudah ada pengerjaan.';
  end if;

  return old;
end;
$$;
