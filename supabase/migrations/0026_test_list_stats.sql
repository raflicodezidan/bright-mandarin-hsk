-- Skalabilitas halaman daftar tes: hitung soal/pengerjaan per tes di database
-- (sebelumnya halaman mengambil seluruh baris questions dan attempts),
-- serta index untuk filter penugasan aktif yang dipakai berulang.
--
-- Jalankan setelah 0025_result_email_rounds.sql.

create or replace function public.get_test_list_stats(p_test_ids uuid[])
returns table (
  test_id uuid,
  question_count integer,
  attempt_count integer
)
language sql
stable
security definer
set search_path = public
as $$
  select
    t.id,
    (select count(*)::integer from public.questions q where q.test_id = t.id),
    case
      when public.is_manager() then
        (select count(*)::integer from public.attempts a where a.test_id = t.id)
      else
        (select count(*)::integer
         from public.attempts a
         where a.test_id = t.id
           and public.is_teacher_of_student(a.student_id))
    end
  from public.tests t
  where t.id = any(p_test_ids)
    and (
      public.is_manager()
      or public.teacher_can_access_test(t.id)
      or public.teacher_can_review_test(t.id)
      or public.student_can_access_test(t.id)
    );
$$;

revoke execute on function public.get_test_list_stats(uuid[]) from public;
grant execute on function public.get_test_list_stats(uuid[]) to authenticated;

create index if not exists questions_test_position_idx
  on public.questions (test_id, position);

create index if not exists teacher_students_active_teacher_idx
  on public.teacher_students (teacher_id)
  where ended_at is null;

create index if not exists teacher_students_active_student_idx
  on public.teacher_students (student_id)
  where ended_at is null;

create index if not exists test_assignments_teacher_idx
  on public.test_assignments (teacher_id);
