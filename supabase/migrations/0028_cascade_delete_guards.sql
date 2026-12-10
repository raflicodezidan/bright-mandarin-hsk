-- Hapus permanen tes berpenghargaan: guard cascade pada tabel anak.
--
-- Saat sebuah tes dihapus, baris questions/question_options/answer_keys ikut
-- terhapus lewat cascade. Trigger guard lama menjalankan
-- assert_test_editable() pada setiap DELETE anak sehingga penghapusan induk
-- ikut tertolak bila tes sudah memiliki pengerjaan.
--
-- Perbaikan: pada operasi DELETE, bila tes induk sudah tidak ada (sedang
-- terhapus lewat cascade), guard tidak lagi menolak. Penghapusan satuan
-- soal/opsi/kunci oleh owner tetap terkunci selama induknya masih ada.
-- Izin menghapus induk sendiri diatur tests_delete_guard (0027).
--
-- Jalankan setelah 0027_owner_permanent_test_delete.sql.

create or replace function public.questions_guard()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_test_id uuid;
begin
  v_test_id := coalesce(new.test_id, old.test_id);
  if tg_op = 'DELETE'
     and not exists (select 1 from public.tests t where t.id = v_test_id) then
    return old;
  end if;
  perform public.assert_test_editable(v_test_id);
  return coalesce(new, old);
end;
$$;

create or replace function public.question_options_guard()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_test_id uuid;
begin
  select q.test_id into v_test_id
  from public.questions q
  where q.id = coalesce(new.question_id, old.question_id);

  if tg_op = 'DELETE'
     and not exists (select 1 from public.tests t where t.id = v_test_id) then
    return old;
  end if;

  perform public.assert_test_editable(v_test_id);
  return coalesce(new, old);
end;
$$;

create or replace function public.answer_keys_guard()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_test_id uuid;
begin
  select q.test_id into v_test_id
  from public.questions q
  where q.id = coalesce(new.question_id, old.question_id);

  if tg_op = 'DELETE'
     and not exists (select 1 from public.tests t where t.id = v_test_id) then
    return old;
  end if;

  perform public.assert_test_editable(v_test_id);
  return coalesce(new, old);
end;
$$;
