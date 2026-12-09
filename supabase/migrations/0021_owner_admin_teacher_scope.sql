-- Pemisahan wewenang owner, admin, guru, dan murid.
--
-- Aturan:
--   owner   : satu-satunya yang boleh menulis soal, kunci, media soal, PDF tes.
--   admin   : mengelola tes, penugasan, pengguna, hasil, dan membaca soal.
--   teacher : hanya membaca tes yang ditugaskan dan membuka materi.
--   student : hanya mengerjakan tes yang tersedia.
--
-- Jalankan setelah 0020_performance_hotpaths.sql.

-- ---------------------------------------------------------------------------
-- 1. Helper role
-- ---------------------------------------------------------------------------
create or replace function public.is_owner()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = (select auth.uid())
      and p.role = 'owner'
      and p.is_active = true
  );
$$;

create or replace function public.is_manager()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = (select auth.uid())
      and p.role in ('owner', 'admin')
      and p.is_active = true
  );
$$;

-- Nama lama tetap tersedia agar pemanggil lama tidak rusak.
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.is_manager();
$$;

create or replace function public.is_teacher()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = (select auth.uid())
      and p.role = 'teacher'
      and p.is_active = true
  );
$$;

create or replace function public.is_staff()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.is_manager() or public.is_teacher();
$$;

-- Penulisan isi tes (soal, opsi, kunci, media, PDF) hanya untuk owner.
-- Nama fungsi dipertahankan karena dipakai banyak RPC lama.
create or replace function public.teacher_owns_test(p_test_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.is_owner()
    and exists (select 1 from public.tests t where t.id = p_test_id);
$$;

create or replace function public.can_manage_attempt(p_attempt_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.attempts a
    where a.id = p_attempt_id
      and (
        public.is_manager()
        or (
          public.is_teacher()
          and public.is_teacher_of_student(a.student_id)
        )
      )
  );
$$;

-- ---------------------------------------------------------------------------
-- 2. Fungsi baca yang harus tetap terbuka untuk admin
-- ---------------------------------------------------------------------------
create or replace function public.get_test_summary(p_test_id uuid)
returns table (
  id uuid,
  title text,
  level smallint,
  description text,
  duration_minutes integer,
  listening_count integer,
  reading_count integer,
  total_count integer
)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not exists (
    select 1 from public.tests t
    where t.id = p_test_id
      and (
        public.is_manager()
        or public.teacher_can_access_test(t.id)
        or public.student_can_access_test(t.id)
      )
  ) then
    raise exception using
      errcode = 'P0001',
      message = 'Tes tidak tersedia.';
  end if;

  return query
    select
      t.id,
      t.title,
      t.level,
      t.description,
      t.duration_minutes,
      count(q.id) filter (where q.section = 'listening')::integer,
      count(q.id) filter (where q.section = 'reading')::integer,
      count(q.id)::integer
    from public.tests t
    left join public.questions q on q.test_id = t.id
    where t.id = p_test_id
    group by t.id;
end;
$$;

create or replace function public.get_test_summaries(p_test_ids uuid[])
returns table (
  id uuid,
  title text,
  level smallint,
  description text,
  duration_minutes integer,
  listening_count integer,
  reading_count integer,
  total_count integer
)
language sql
stable
security definer
set search_path = public
as $$
  select
    t.id,
    t.title,
    t.level,
    t.description,
    t.duration_minutes,
    count(q.id) filter (where q.section = 'listening')::integer,
    count(q.id) filter (where q.section = 'reading')::integer,
    count(q.id)::integer
  from public.tests t
  left join public.questions q on q.test_id = t.id
  where t.id = any(p_test_ids)
    and (
      public.is_manager()
      or public.teacher_can_access_test(t.id)
      or public.student_can_access_test(t.id)
    )
  group by t.id;
$$;

-- ---------------------------------------------------------------------------
-- 3. Operasi manajemen: owner + admin
-- ---------------------------------------------------------------------------
create or replace function public.assign_student_to_teacher(
  p_teacher_id uuid,
  p_student_id uuid
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_manager() then
    raise exception using errcode = 'P0001', message = 'Akses ditolak.';
  end if;

  if not exists (
    select 1 from public.profiles p
    where p.id = p_teacher_id and p.role = 'teacher' and p.is_active = true
  ) then
    raise exception using errcode = 'P0001', message = 'Guru tidak ditemukan atau nonaktif.';
  end if;

  if not exists (
    select 1 from public.profiles p
    where p.id = p_student_id and p.role = 'student'
  ) then
    raise exception using errcode = 'P0001', message = 'Murid tidak ditemukan.';
  end if;

  update public.teacher_students
  set ended_at = now(), ended_by = auth.uid()
  where student_id = p_student_id
    and ended_at is null
    and teacher_id <> p_teacher_id;

  insert into public.teacher_students (teacher_id, student_id, assigned_by)
  select p_teacher_id, p_student_id, auth.uid()
  where not exists (
    select 1 from public.teacher_students ts
    where ts.teacher_id = p_teacher_id
      and ts.student_id = p_student_id
      and ts.ended_at is null
  );
end;
$$;

create or replace function public.unassign_student(p_student_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_manager() then
    raise exception using errcode = 'P0001', message = 'Akses ditolak.';
  end if;

  update public.teacher_students
  set ended_at = now(), ended_by = auth.uid()
  where student_id = p_student_id and ended_at is null;
end;
$$;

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
  if not public.is_manager() then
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

create or replace function public.owner_teacher_kpis()
returns table (
  teacher_id uuid,
  full_name text,
  username text,
  is_active boolean,
  student_count bigint,
  attempt_count bigint,
  completed_count bigint,
  avg_percentage numeric,
  weak_student_count bigint,
  last_activity_at timestamptz
)
language plpgsql
stable
security definer
set search_path = public
as $$
#variable_conflict use_column
begin
  if not public.is_manager() then
    raise exception using errcode = 'P0001', message = 'Akses ditolak.';
  end if;

  return query
  with current_students as (
    select ts.teacher_id, ts.student_id
    from public.teacher_students ts
    where ts.ended_at is null
  ),
  student_scores as (
    select
      cs.teacher_id,
      a.student_id,
      avg((a.correct_count::numeric / nullif(a.total_count, 0)) * 100) as avg_pct
    from current_students cs
    join public.attempts a on a.student_id = cs.student_id
    where a.status in ('submitted', 'expired')
      and coalesce(a.total_count, 0) > 0
    group by cs.teacher_id, a.student_id
  ),
  per_teacher as (
    select
      cs.teacher_id,
      count(distinct cs.student_id) as student_count,
      count(a.id) as attempt_count,
      count(a.id) filter (where a.status in ('submitted', 'expired')) as completed_count,
      avg((a.correct_count::numeric / nullif(a.total_count, 0)) * 100)
        filter (where a.status in ('submitted', 'expired') and coalesce(a.total_count, 0) > 0) as avg_pct,
      max(a.submitted_at) as last_activity
    from current_students cs
    left join public.attempts a on a.student_id = cs.student_id
    group by cs.teacher_id
  ),
  weak as (
    select student_scores.teacher_id, count(*) as weak_count
    from student_scores
    where avg_pct < 60
    group by student_scores.teacher_id
  )
  select
    p.id,
    p.full_name,
    p.username,
    p.is_active,
    coalesce(pt.student_count, 0),
    coalesce(pt.attempt_count, 0),
    coalesce(pt.completed_count, 0),
    round(coalesce(pt.avg_pct, 0), 1),
    coalesce(w.weak_count, 0),
    pt.last_activity
  from public.profiles p
  left join per_teacher pt on pt.teacher_id = p.id
  left join weak w on w.teacher_id = p.id
  where p.role = 'teacher'
  order by p.is_active desc, p.full_name;
end;
$$;

-- ---------------------------------------------------------------------------
-- 4. RLS: pemisahan tulis soal dan manajemen tes
-- ---------------------------------------------------------------------------
-- Akun `admin` lama menjadi owner agar tidak kehilangan akses tulis soal.
update public.profiles
set role = 'owner'
where username = 'admin' and role = 'admin';

drop policy if exists profiles_owner_all on public.profiles;
drop policy if exists profiles_manager_all on public.profiles;
drop policy if exists profiles_manager_select on public.profiles;
drop policy if exists profiles_manager_insert on public.profiles;
drop policy if exists profiles_manager_update on public.profiles;
drop policy if exists profiles_manager_delete on public.profiles;

-- Admin boleh melihat semua profil dan mengelola akun murid/guru, tetapi tidak
-- boleh menyentuh baris owner/admin lain atau menaikkan role menjadi owner.
create policy profiles_manager_select on public.profiles
  for select to authenticated
  using (public.is_manager());

create policy profiles_manager_insert on public.profiles
  for insert to authenticated
  with check (public.is_manager() and role in ('student', 'teacher'));

create policy profiles_manager_update on public.profiles
  for update to authenticated
  using (public.is_manager() and role in ('student', 'teacher'))
  with check (public.is_manager() and role in ('student', 'teacher'));

create policy profiles_manager_delete on public.profiles
  for delete to authenticated
  using (public.is_manager() and role in ('student', 'teacher'));

drop policy if exists tests_owner_all on public.tests;
drop policy if exists tests_manager_all on public.tests;
create policy tests_manager_all on public.tests
  for all to authenticated
  using (public.is_manager())
  with check (public.is_manager());

drop policy if exists tests_teacher_insert on public.tests;
drop policy if exists tests_teacher_update on public.tests;
drop policy if exists tests_teacher_delete on public.tests;

drop policy if exists questions_manager_select on public.questions;
create policy questions_manager_select on public.questions
  for select to authenticated
  using (public.is_manager());

drop policy if exists questions_teacher_write on public.questions;

drop policy if exists question_options_manager_select on public.question_options;
create policy question_options_manager_select on public.question_options
  for select to authenticated
  using (public.is_manager());

drop policy if exists question_options_teacher_write on public.question_options;

drop policy if exists answer_keys_manager_select on public.answer_keys;
create policy answer_keys_manager_select on public.answer_keys
  for select to authenticated
  using (public.is_manager());

drop policy if exists answer_keys_teacher_write on public.answer_keys;

drop policy if exists interactive_answer_keys_manager_select on public.interactive_answer_keys;
create policy interactive_answer_keys_manager_select on public.interactive_answer_keys
  for select to authenticated
  using (public.is_manager());

-- Tabel overlay hanya ada di project yang menjalankan 0007 secara utuh;
-- lewati bila tidak ada agar migration tetap bisa dijalankan.
do $$
begin
  if to_regclass('public.pdf_choice_overlays') is not null then
    execute 'drop policy if exists pdf_choice_overlays_manager_select on public.pdf_choice_overlays';
    execute 'create policy pdf_choice_overlays_manager_select on public.pdf_choice_overlays
      for select to authenticated
      using (public.is_manager())';
    execute 'drop policy if exists pdf_choice_overlays_teacher_all on public.pdf_choice_overlays';
  end if;
end $$;

drop policy if exists attempts_owner_all on public.attempts;
drop policy if exists attempts_manager_all on public.attempts;
create policy attempts_manager_all on public.attempts
  for all to authenticated
  using (public.is_manager())
  with check (public.is_manager());

drop policy if exists attempt_answers_owner_all on public.attempt_answers;
drop policy if exists attempt_answers_manager_all on public.attempt_answers;
create policy attempt_answers_manager_all on public.attempt_answers
  for all to authenticated
  using (public.is_manager())
  with check (public.is_manager());

drop policy if exists teacher_students_owner_all on public.teacher_students;
drop policy if exists teacher_students_manager_all on public.teacher_students;
create policy teacher_students_manager_all on public.teacher_students
  for all to authenticated
  using (public.is_manager())
  with check (public.is_manager());

drop policy if exists test_assignments_owner_all on public.test_assignments;
drop policy if exists test_assignments_manager_all on public.test_assignments;
create policy test_assignments_manager_all on public.test_assignments
  for all to authenticated
  using (public.is_manager())
  with check (public.is_manager());

-- Admin boleh membaca media soal untuk verifikasi, tanpa hak tulis.
drop policy if exists question_media_manager_select on storage.objects;
create policy question_media_manager_select on storage.objects
  for select to authenticated
  using (bucket_id = 'question-media' and public.is_manager());

-- ---------------------------------------------------------------------------
-- 5. Materi PDF privat
-- ---------------------------------------------------------------------------
alter table public.profiles add column if not exists email text;

create table if not exists public.materials (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(trim(title)) between 1 and 200),
  description text not null default '',
  level smallint,
  storage_path text not null unique,
  file_name text not null,
  file_size bigint not null default 0,
  uploaded_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.materials enable row level security;

drop policy if exists materials_manager_all on public.materials;
drop policy if exists materials_teacher_select on public.materials;
drop policy if exists materials_staff_select on public.materials;
drop policy if exists materials_owner_write on public.materials;

-- Staf boleh membaca daftar materi; hanya owner yang boleh menulis.
create policy materials_staff_select on public.materials
  for select to authenticated
  using (public.is_manager() or public.is_teacher());

create policy materials_owner_write on public.materials
  for all to authenticated
  using (public.is_owner())
  with check (public.is_owner());

drop trigger if exists materials_updated_at on public.materials;
create trigger materials_updated_at
  before update on public.materials
  for each row execute function public.set_updated_at();

insert into storage.buckets (id, name, public)
values ('materials', 'materials', false)
on conflict (id) do nothing;

drop policy if exists materials_storage_manager_all on storage.objects;
drop policy if exists materials_storage_teacher_select on storage.objects;
drop policy if exists materials_storage_staff_select on storage.objects;
drop policy if exists materials_storage_owner_write on storage.objects;

create policy materials_storage_staff_select on storage.objects
  for select to authenticated
  using (
    bucket_id = 'materials'
    and (public.is_manager() or public.is_teacher())
  );

create policy materials_storage_owner_write on storage.objects
  for all to authenticated
  using (bucket_id = 'materials' and public.is_owner())
  with check (bucket_id = 'materials' and public.is_owner());

-- ---------------------------------------------------------------------------
-- 6. Outbox email hasil tes
-- ---------------------------------------------------------------------------
create table if not exists public.result_email_outbox (
  id uuid primary key default gen_random_uuid(),
  attempt_id uuid not null references public.attempts(id) on delete cascade,
  recipient_role text not null check (recipient_role in ('owner', 'admin', 'teacher')),
  recipient_email text not null,
  recipient_name text not null default '',
  status text not null default 'pending' check (status in ('pending', 'sending', 'sent', 'failed')),
  attempts integer not null default 0,
  last_error text,
  sent_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (attempt_id, recipient_email)
);

alter table public.result_email_outbox enable row level security;

drop policy if exists result_email_outbox_manager_select on public.result_email_outbox;
create policy result_email_outbox_manager_select on public.result_email_outbox
  for select to authenticated
  using (public.is_manager());

drop trigger if exists result_email_outbox_updated_at on public.result_email_outbox;
create trigger result_email_outbox_updated_at
  before update on public.result_email_outbox
  for each row execute function public.set_updated_at();

create index if not exists result_email_outbox_status_idx
  on public.result_email_outbox (status, created_at);

revoke all on public.result_email_outbox from anon;
revoke all on public.result_email_outbox from authenticated;
grant select on public.result_email_outbox to authenticated;

revoke all on public.materials from anon;
grant select, insert, update, delete on public.materials to authenticated;

-- ---------------------------------------------------------------------------
-- 7. Hak eksekusi
-- ---------------------------------------------------------------------------
revoke execute on function public.is_manager() from public;
grant execute on function public.is_manager() to authenticated;
