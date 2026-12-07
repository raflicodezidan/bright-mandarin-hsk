-- Optimasi hot path ujian: akses siswa, mulai/simpan jawaban, dan pembacaan
-- halaman tes. Aman dijalankan berulang pada project yang sudah memakai 0019.

-- ---------------------------------------------------------------------------
-- 1. Helper akses: hitung auth.uid() sekali (initplan), bukan per baris.
--    Semantik akses tidak berubah.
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
      and p.role in ('owner', 'admin')
      and p.is_active = true
  );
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

create or replace function public.has_active_attempt(p_test_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.attempts a
    where a.test_id = p_test_id
      and a.student_id = (select auth.uid())
      and a.status = 'in_progress'
      and now() <= a.expires_at + interval '5 seconds'
  );
$$;

create or replace function public.has_active_attempt_for_question(p_question_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.questions q
    join public.attempts a on a.test_id = q.test_id
    where q.id = p_question_id
      and a.student_id = (select auth.uid())
      and a.status = 'in_progress'
      and now() <= a.expires_at + interval '5 seconds'
  );
$$;

create or replace function public.student_can_access_test(p_test_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.attempts a
    where a.test_id = p_test_id
      and a.student_id = (select auth.uid())
  )
  or exists (
    select 1
    from public.tests t
    where t.id = p_test_id
      and t.status = 'open'
      and (
        exists (
          select 1
          from public.test_assignments ta
          join public.teacher_students ts on ts.teacher_id = ta.teacher_id
          join public.profiles tp on tp.id = ta.teacher_id and tp.is_active = true
          where ta.test_id = t.id
            and ts.student_id = (select auth.uid())
            and ts.ended_at is null
        )
        or exists (
          select 1
          from public.teacher_students ts
          join public.profiles tp on tp.id = ts.teacher_id and tp.is_active = true
          where ts.student_id = (select auth.uid())
            and ts.teacher_id = t.created_by
            and ts.ended_at is null
        )
        or (
          not exists (
            select 1 from public.test_assignments ta where ta.test_id = t.id
          )
          and (
            t.created_by is null
            or exists (
              select 1 from public.profiles p
              where p.id = t.created_by and p.role in ('owner', 'admin')
            )
          )
        )
      )
  );
$$;

-- ---------------------------------------------------------------------------
-- 2. Mulai attempt tanpa lock baris attempt pada jalur normal.
--    Double-click/race ditangani unique (test_id, student_id) + on conflict.
-- ---------------------------------------------------------------------------
create or replace function public.start_attempt(p_test_id uuid)
returns table (attempt_id uuid, attempt_expires_at timestamptz, server_now timestamptz)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_student_id uuid := auth.uid();
  v_duration integer;
  v_existing public.attempts%rowtype;
  v_attempt_id uuid;
  v_expires_at timestamptz;
  v_now timestamptz := now();
begin
  if v_student_id is null then
    raise exception using errcode = 'P0001', message = 'Anda belum masuk.';
  end if;

  if not exists (
    select 1 from public.profiles p
    where p.id = v_student_id and p.role = 'student' and p.is_active = true
  ) then
    raise exception using errcode = 'P0001', message = 'Akun tidak aktif. Hubungi guru atau owner.';
  end if;

  if not public.student_can_access_test(p_test_id) then
    raise exception using errcode = 'P0001', message = 'Tes tidak tersedia.';
  end if;

  -- Jalur cepat tanpa lock: sebagian besar permintaan adalah attempt baru.
  select * into v_existing
  from public.attempts a
  where a.test_id = p_test_id and a.student_id = v_student_id;

  if found then
    if v_existing.status = 'in_progress' and v_now <= v_existing.expires_at then
      return query select v_existing.id, v_existing.expires_at, v_now;
      return;
    end if;

    if v_existing.status = 'in_progress' then
      perform public.score_attempt(v_existing.id, 'expired');
      return query select v_existing.id, v_existing.expires_at, v_now;
      return;
    end if;

    raise exception using
      errcode = 'P0001',
      message = 'Tes ini sudah pernah dikerjakan.';
  end if;

  select t.duration_minutes into v_duration
  from public.tests t
  where t.id = p_test_id and t.status = 'open';

  if v_duration is null then
    raise exception using errcode = 'P0001', message = 'Tes tidak tersedia.';
  end if;

  -- Cegah tes dihapus saat attempt dibuat, tanpa mengunci update kolom lain.
  perform 1 from public.tests t where t.id = p_test_id for key share;

  insert into public.attempts (test_id, student_id, started_at, expires_at, status)
  values (
    p_test_id,
    v_student_id,
    v_now,
    v_now + make_interval(mins => v_duration),
    'in_progress'
  )
  on conflict (test_id, student_id) do nothing
  returning id, attempts.expires_at into v_attempt_id, v_expires_at;

  if v_attempt_id is not null then
    return query select v_attempt_id, v_expires_at, v_now;
    return;
  end if;

  -- Permintaan lain menang balapan; kembalikan attempt yang sudah ada.
  select * into v_existing
  from public.attempts a
  where a.test_id = p_test_id and a.student_id = v_student_id;

  if v_existing.status = 'in_progress' and v_now <= v_existing.expires_at then
    return query select v_existing.id, v_existing.expires_at, v_now;
    return;
  end if;

  if v_existing.status = 'in_progress' then
    perform public.score_attempt(v_existing.id, 'expired');
    return query select v_existing.id, v_existing.expires_at, v_now;
    return;
  end if;

  raise exception using
    errcode = 'P0001',
    message = 'Tes ini sudah pernah dikerjakan.';
end;
$$;

-- ---------------------------------------------------------------------------
-- 3. Simpan jawaban: key-share lock agar submit menunggu jawaban yang sedang
--    ditulis, tetapi simpanan ke soal berbeda tidak saling mengunci.
-- ---------------------------------------------------------------------------
create or replace function public.save_answer(
  p_attempt_id uuid,
  p_question_id uuid,
  p_option_id uuid
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_test_id uuid;
begin
  select a.test_id into v_test_id
  from public.attempts a
  where a.id = p_attempt_id
    and a.student_id = (select auth.uid())
    and a.status = 'in_progress'
    and now() <= a.expires_at + interval '5 seconds'
  for key share;

  if v_test_id is null then
    raise exception using
      errcode = 'P0001',
      message = 'Pengerjaan tidak aktif atau waktu sudah habis.';
  end if;

  if not exists (
    select 1
    from public.questions q
    join public.question_options o on o.question_id = q.id
    where q.id = p_question_id
      and q.test_id = v_test_id
      and o.id = p_option_id
  ) then
    raise exception using
      errcode = 'P0001',
      message = 'Soal atau opsi jawaban tidak valid.';
  end if;

  insert into public.attempt_answers
    (attempt_id, question_id, selected_option_id, answer_payload, answered_at)
  values
    (p_attempt_id, p_question_id, p_option_id, '{}'::jsonb, now())
  on conflict (attempt_id, question_id)
  do update set selected_option_id = excluded.selected_option_id,
                answer_payload = excluded.answer_payload,
                answered_at = excluded.answered_at;
end;
$$;

-- Interactive answer: lock yang sama, bukan for update.
create or replace function public.save_interactive_answer(
  p_attempt_id uuid,
  p_question_id uuid,
  p_answer jsonb
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_type public.question_type;
  v_config jsonb;
  v_test_id uuid;
  v_valid boolean := false;
begin
  select a.test_id, q.question_type, q.interaction_config
  into v_test_id, v_type, v_config
  from public.attempts a
  join public.questions q on q.test_id = a.test_id and q.id = p_question_id
  where a.id = p_attempt_id and a.student_id = (select auth.uid())
    and a.status = 'in_progress' and now() <= a.expires_at + interval '5 seconds'
  for key share of a;

  if v_test_id is null or v_type = 'multiple_choice' then
    raise exception using errcode = 'P0001', message = 'Pengerjaan tidak aktif atau tipe soal tidak cocok.';
  end if;
  if jsonb_typeof(p_answer) <> 'object' then
    raise exception using errcode = 'P0001', message = 'Jawaban tidak valid.';
  end if;

  if p_answer = '{}'::jsonb then
    delete from public.attempt_answers aa
    where aa.attempt_id = p_attempt_id and aa.question_id = p_question_id;
    return;
  end if;

  if v_type = 'matching' then
    v_valid := jsonb_typeof(p_answer->'matches') = 'object'
      and (select count(distinct m.value) from jsonb_each_text(p_answer->'matches') m) = (select count(*) from jsonb_each(p_answer->'matches'))
      and not exists (
        select 1 from jsonb_each_text(p_answer->'matches') m
        where not exists (select 1 from jsonb_array_elements(v_config->'leftItems') x where x->>'id' = m.key)
           or not exists (select 1 from jsonb_array_elements(v_config->'rightItems') x where x->>'id' = m.value)
      );
  elsif v_type = 'hanzi_blank' then
    v_valid := exists (select 1 from jsonb_array_elements(v_config->'choices') x where x->>'label' = p_answer->>'selectedLabel');
  elsif v_type = 'rearrange_sentence' then
    v_valid := jsonb_typeof(p_answer->'order') = 'array'
      and jsonb_array_length(p_answer->'order') = jsonb_array_length(v_config->'tokens')
      and (select count(distinct x) from jsonb_array_elements_text(p_answer->'order') x) = jsonb_array_length(v_config->'tokens')
      and not exists (select 1 from jsonb_array_elements_text(p_answer->'order') x where not exists (select 1 from jsonb_array_elements(v_config->'tokens') t where t->>'id' = x));
  end if;
  if not coalesce(v_valid, false) then
    raise exception using errcode = 'P0001', message = 'Format jawaban tidak sesuai dengan soal.';
  end if;

  insert into public.attempt_answers(attempt_id, question_id, selected_option_id, answer_payload, answered_at)
  values (p_attempt_id, p_question_id, null, p_answer, now())
  on conflict (attempt_id, question_id) do update
  set selected_option_id = null, answer_payload = excluded.answer_payload, answered_at = now();
end;
$$;

-- ---------------------------------------------------------------------------
-- 4. Baca halaman siswa dalam satu round-trip.
-- ---------------------------------------------------------------------------
create or replace function public.get_student_tests()
returns table (
  id uuid,
  title text,
  level smallint,
  description text,
  duration_minutes integer,
  test_status public.test_status,
  listening_count integer,
  reading_count integer,
  total_count integer,
  attempt_id uuid,
  attempt_status public.attempt_status,
  attempt_expires_at timestamptz,
  updated_at timestamptz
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
    t.status,
    coalesce(c.listening_count, 0),
    coalesce(c.reading_count, 0),
    coalesce(c.total_count, 0),
    a.id,
    a.status,
    a.expires_at,
    t.updated_at
  from public.tests t
  left join public.attempts a
    on a.test_id = t.id and a.student_id = (select auth.uid())
  left join lateral (
    select
      count(*) filter (where q.section = 'listening')::integer as listening_count,
      count(*) filter (where q.section = 'reading')::integer as reading_count,
      count(*)::integer as total_count
    from public.questions q
    where q.test_id = t.id
  ) c on true
  where exists (
      select 1 from public.profiles p
      where p.id = (select auth.uid()) and p.role = 'student' and p.is_active = true
    )
    and public.student_can_access_test(t.id)
    and (t.status = 'open' or a.status = 'in_progress')
  order by t.updated_at desc;
$$;

create or replace function public.get_student_test_detail(p_test_id uuid)
returns table (
  id uuid,
  title text,
  level smallint,
  description text,
  duration_minutes integer,
  listening_count integer,
  reading_count integer,
  total_count integer,
  attempt_id uuid,
  attempt_status public.attempt_status,
  attempt_expires_at timestamptz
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
    coalesce(c.listening_count, 0),
    coalesce(c.reading_count, 0),
    coalesce(c.total_count, 0),
    a.id,
    a.status,
    a.expires_at
  from public.tests t
  left join public.attempts a
    on a.test_id = t.id and a.student_id = (select auth.uid())
  left join lateral (
    select
      count(*) filter (where q.section = 'listening')::integer as listening_count,
      count(*) filter (where q.section = 'reading')::integer as reading_count,
      count(*)::integer as total_count
    from public.questions q
    where q.test_id = t.id
  ) c on true
  where t.id = p_test_id
    and exists (
      select 1 from public.profiles p
      where p.id = (select auth.uid()) and p.role = 'student' and p.is_active = true
    )
    and public.student_can_access_test(t.id);
$$;

-- Kertas ujian: satu baris per soal, tanpa kunci jawaban/skor.
create or replace function public.get_attempt_paper(p_test_id uuid)
returns table (
  attempt_id uuid,
  attempt_status public.attempt_status,
  attempt_expires_at timestamptz,
  server_now timestamptz,
  test_title text,
  student_pdf_path text,
  question_id uuid,
  section public.question_section,
  question_position integer,
  prompt text,
  image_path text,
  audio_path text,
  question_type public.question_type,
  interaction_config jsonb,
  options jsonb,
  selected_option_id uuid,
  answer_payload jsonb
)
language sql
stable
security definer
set search_path = public
as $$
  select
    a.id,
    a.status,
    a.expires_at,
    now(),
    t.title,
    t.student_pdf_path,
    q.id,
    q.section,
    q.position,
    q.prompt,
    q.image_path,
    q.audio_path,
    q.question_type,
    q.interaction_config,
    opt.options,
    aa.selected_option_id,
    aa.answer_payload
  from public.attempts a
  join public.tests t on t.id = p_test_id
  -- Soal hanya dikirim selama attempt masih aktif. Attempt yang kedaluwarsa
  -- tetap mengembalikan satu baris (q null) agar halaman bisa memfinalisasi.
  left join public.questions q
    on q.test_id = p_test_id
   and a.status = 'in_progress'
   and now() <= a.expires_at + interval '5 seconds'
  left join lateral (
    select coalesce(
      jsonb_agg(
        jsonb_build_object(
          'id', o.id,
          'label', o.label,
          'text', o.text,
          'image_path', o.image_path
        ) order by o.label
      ),
      '[]'::jsonb
    ) as options
    from public.question_options o
    where o.question_id = q.id
  ) opt on true
  left join public.attempt_answers aa
    on aa.attempt_id = a.id and aa.question_id = q.id
  where a.test_id = p_test_id
    and a.student_id = (select auth.uid())
  order by q.section, q.position;
$$;

-- ---------------------------------------------------------------------------
-- 5. Index pendukung media dan daftar tes.
-- ---------------------------------------------------------------------------
create index if not exists questions_image_path_idx
  on public.questions (image_path) where image_path is not null;
create index if not exists questions_audio_path_idx
  on public.questions (audio_path) where audio_path is not null;
create index if not exists question_options_image_path_idx
  on public.question_options (image_path) where image_path is not null;
create index if not exists tests_listening_audio_path_idx
  on public.tests (listening_audio_path) where listening_audio_path is not null;
create index if not exists tests_student_pdf_path_idx
  on public.tests (student_pdf_path) where student_pdf_path is not null;
create index if not exists tests_pdf_path_idx
  on public.tests (pdf_path) where pdf_path is not null;
create index if not exists tests_status_updated_idx
  on public.tests (status, updated_at desc);

-- ---------------------------------------------------------------------------
-- 6. Hak eksekusi RPC baru.
-- ---------------------------------------------------------------------------
revoke execute on function public.get_student_tests() from public;
revoke execute on function public.get_student_tests() from anon;
grant execute on function public.get_student_tests() to authenticated;

revoke execute on function public.get_student_test_detail(uuid) from public;
revoke execute on function public.get_student_test_detail(uuid) from anon;
grant execute on function public.get_student_test_detail(uuid) to authenticated;

revoke execute on function public.get_attempt_paper(uuid) from public;
revoke execute on function public.get_attempt_paper(uuid) from anon;
grant execute on function public.get_attempt_paper(uuid) to authenticated;
