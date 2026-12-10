-- Pengelolaan tes hanya owner.
--
-- Sebelumnya admin (manager) boleh membuat/mengubah tes dan mengatur
-- penugasan guru. Sekarang:
--   owner : menulis/mengubah/menghapus tes dan mengatur penugasan guru.
--   admin : hanya membaca tes (daftar/detail), tetap mengelola murid/guru
--           dan melihat seluruh hasil.
--   teacher: tidak berubah (membaca tes yang ditugaskan kepadanya).
--
-- Jalankan setelah 0021_owner_admin_teacher_scope.sql.

-- Penugasan guru pada tes khusus owner.
create or replace function public.set_test_assignments(
  p_test_id uuid,
  p_teacher_ids uuid[]
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_ids uuid[] := coalesce(p_teacher_ids, array[]::uuid[]);
begin
  if not public.is_owner() then
    raise exception using errcode = 'P0001', message = 'Akses ditolak.';
  end if;

  if not exists (select 1 from public.tests t where t.id = p_test_id) then
    raise exception using errcode = 'P0001', message = 'Tes tidak ditemukan.';
  end if;

  if exists (
    select 1
    from unnest(v_ids) as t(id)
    where not exists (
      select 1 from public.profiles p where p.id = t.id and p.role = 'teacher'
    )
  ) then
    raise exception using errcode = 'P0001', message = 'Daftar guru tidak valid.';
  end if;

  delete from public.test_assignments ta
  where ta.test_id = p_test_id
    and ta.teacher_id <> all (v_ids);

  insert into public.test_assignments (test_id, teacher_id, assigned_by)
  select p_test_id, t.id, auth.uid()
  from unnest(v_ids) as t(id)
  on conflict (test_id, teacher_id) do nothing;
end;
$$;

drop policy if exists tests_manager_all on public.tests;
drop policy if exists tests_owner_all on public.tests;
drop policy if exists tests_manager_select on public.tests;

create policy tests_owner_all on public.tests
  for all to authenticated
  using (public.is_owner())
  with check (public.is_owner());

create policy tests_manager_select on public.tests
  for select to authenticated
  using (public.is_manager());
