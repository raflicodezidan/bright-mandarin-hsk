-- Migration 0016: Catatan Guru / Evaluasi untuk Pengerjaan Siswa (Attempts)
alter table public.attempts
add column if not exists teacher_notes text,
add column if not exists teacher_notes_updated_at timestamptz;

-- Policy untuk mengizinkan guru dan owner mengupdate catatan pengerjaan
create or replace function public.update_attempt_teacher_notes(
  p_attempt_id uuid,
  p_notes text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_student_id uuid;
  v_caller_id uuid := auth.uid();
  v_role public.user_role;
begin
  select a.student_id into v_student_id
  from public.attempts a
  where a.id = p_attempt_id;

  if v_student_id is null then
    raise exception using errcode = 'P0001', message = 'Pengerjaan tidak ditemukan.';
  end if;

  select role into v_role from public.profiles where id = v_caller_id;

  -- Boleh jika owner/admin, atau guru yang sedang mengampu murid ini
  if not (
    v_role in ('owner', 'admin')
    or (
      v_role = 'teacher'
      and exists (
        select 1 from public.teacher_students ts
        where ts.teacher_id = v_caller_id
          and ts.student_id = v_student_id
          and ts.ended_at is null
      )
    )
  ) then
    raise exception using errcode = 'P0001', message = 'Anda tidak memiliki hak untuk memberikan catatan pada murid ini.';
  end if;

  update public.attempts
  set
    teacher_notes = p_notes,
    teacher_notes_updated_at = now()
  where id = p_attempt_id;
end;
$$;
