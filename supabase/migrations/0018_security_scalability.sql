-- Hardening keamanan dan skalabilitas.
-- Aman dijalankan berulang (idempotent) pada project yang sudah memakai 0017.

-- ---------------------------------------------------------------------------
-- 1. score_attempt hanya boleh dipanggil dari fungsi security definer lain
--    (start_attempt, submit_attempt, finalize_expired_attempts). Murid tidak
--    boleh memanggilnya langsung untuk attempt mana pun.
-- ---------------------------------------------------------------------------
revoke execute on function public.score_attempt(uuid, public.attempt_status) from public;
revoke execute on function public.score_attempt(uuid, public.attempt_status) from anon;
revoke execute on function public.score_attempt(uuid, public.attempt_status) from authenticated;

-- ---------------------------------------------------------------------------
-- 2. Finalisasi attempt kedaluwarsa dibatasi:
--    - staff boleh memfinalisasi semua attempt (dashboard admin),
--    - murid hanya attempt miliknya sendiri,
--    - maksimal 500 attempt per pemanggilan agar tidak ada lock/scan panjang.
-- ---------------------------------------------------------------------------
create or replace function public.finalize_expired_attempts()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_attempt record;
  v_count integer := 0;
begin
  for v_attempt in
    select a.id
    from public.attempts a
    where a.status = 'in_progress'
      and now() > a.expires_at
      and (public.is_staff() or a.student_id = auth.uid())
    order by a.expires_at
    limit 500
    for update skip locked
  loop
    perform public.score_attempt(v_attempt.id, 'expired');
    v_count := v_count + 1;
  end loop;

  return v_count;
end;
$$;

revoke execute on function public.finalize_expired_attempts() from public;
revoke execute on function public.finalize_expired_attempts() from anon;
grant execute on function public.finalize_expired_attempts() to authenticated;

-- ---------------------------------------------------------------------------
-- 3. Ringkasan banyak tes dalam satu panggilan (menghindari N+1 di /tests).
-- ---------------------------------------------------------------------------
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
      public.is_owner()
      or public.teacher_can_access_test(t.id)
      or public.student_can_access_test(t.id)
    )
  group by t.id;
$$;

revoke execute on function public.get_test_summaries(uuid[]) from public;
revoke execute on function public.get_test_summaries(uuid[]) from anon;
grant execute on function public.get_test_summaries(uuid[]) to authenticated;

-- ---------------------------------------------------------------------------
-- 4. Index untuk query panas: daftar hasil, monitoring, dan finalisasi.
-- ---------------------------------------------------------------------------
create index if not exists attempts_student_status_submitted_idx
  on public.attempts (student_id, status, submitted_at desc);
create index if not exists attempts_status_started_idx
  on public.attempts (status, started_at desc);
create index if not exists attempts_submitted_at_idx
  on public.attempts (submitted_at desc);
create index if not exists attempts_test_status_idx
  on public.attempts (test_id, status);
create index if not exists profiles_role_active_idx
  on public.profiles (role, is_active);

-- Pencarian nama/username memakai ILIKE '%kata%'; index trigram membuatnya
-- tetap cepat saat jumlah murid bertambah besar.
create extension if not exists pg_trgm;
create index if not exists profiles_full_name_trgm_idx
  on public.profiles using gin (full_name gin_trgm_ops);
create index if not exists profiles_username_trgm_idx
  on public.profiles using gin (username gin_trgm_ops);
