-- Tipe soal karangan (menulis berdasarkan gambar) dan koreksi manual per jawaban.
--
-- - question_type baru: 'writing'. Jawaban murid disimpan sebagai payload
--   { "text": "..." } lewat save_interactive_answer; skornya manual.
-- - attempt_answers.manual_points: poin koreksi manual (null = pakai skor
--   otomatis). score_attempt menghormati override ini saat menghitung ulang.
-- - set_manual_answer_score: RPC koreksi oleh owner/admin atau guru murid
--   tersebut (can_manage_attempt), poin 0..bobot soal.
-- - Validasi matching pada save_interactive_question kini sadar gambar:
--   item boleh hanya berisi gambar; keunikan item kanan dihitung dari
--   teks atau imagePath.
--
-- Jalankan setelah 0022_test_management_owner_only.sql.

alter type public.question_type add value if not exists 'writing';

alter table public.attempt_answers
  add column if not exists manual_points integer
  check (manual_points is null or manual_points >= 0);

-- Baris manual-only (dinilai tanpa jawaban murid) boleh berpayload kosong:
-- cabang ketiga tetap menjaga invariant satu bentuk payload untuk baris lain.
alter table public.attempt_answers
  drop constraint if exists attempt_answers_single_payload_check;

alter table public.attempt_answers
  add constraint attempt_answers_single_payload_check check (
    (selected_option_id is not null and answer_payload = '{}'::jsonb)
    or (selected_option_id is null and answer_payload <> '{}'::jsonb)
    or (
      manual_points is not null
      and selected_option_id is null
      and answer_payload = '{}'::jsonb
    )
  );

-- ---------------------------------------------------------------------------
-- Penilaian: poin manual (bila ada) menimpa hasil otomatis per soal.
-- ---------------------------------------------------------------------------
create or replace function public.score_attempt(p_attempt_id uuid, p_status public.attempt_status)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_test_id uuid;
  v_total integer;
  v_correct integer;
  v_listening_total integer;
  v_listening_correct integer;
  v_reading_total integer;
  v_reading_correct integer;
begin
  select a.test_id into v_test_id from public.attempts a where a.id = p_attempt_id;
  if v_test_id is null then return; end if;

  with scored as (
    select
      q.section,
      q.weight,
      coalesce(
        aa.manual_points,
        case
          when q.question_type = 'multiple_choice' then
            case when aa.selected_option_id = k.correct_option_id then q.weight else 0 end
          when q.question_type = 'matching' then
            case when aa.answer_payload->'matches' = ik.answer->'matches' then q.weight else 0 end
          when q.question_type = 'hanzi_blank' then
            case when aa.answer_payload->>'selectedLabel' = ik.answer->>'correctLabel' then q.weight else 0 end
          when q.question_type = 'rearrange_sentence' then
            case when aa.answer_payload->'order' = ik.answer->'order' then q.weight else 0 end
          else 0
        end
      ) as earned
    from public.questions q
    left join public.attempt_answers aa on aa.attempt_id = p_attempt_id and aa.question_id = q.id
    left join public.answer_keys k on k.question_id = q.id
    left join public.interactive_answer_keys ik on ik.question_id = q.id
    where q.test_id = v_test_id
  )
  select
    coalesce(sum(weight), 0)::integer,
    coalesce(sum(earned), 0)::integer,
    coalesce(sum(weight) filter (where section = 'listening'), 0)::integer,
    coalesce(sum(earned) filter (where section = 'listening'), 0)::integer,
    coalesce(sum(weight) filter (where section = 'reading'), 0)::integer,
    coalesce(sum(earned) filter (where section = 'reading'), 0)::integer
  into v_total, v_correct, v_listening_total, v_listening_correct, v_reading_total, v_reading_correct
  from scored;

  update public.attempts a set status = p_status,
      submitted_at = coalesce(a.submitted_at, now()), correct_count = coalesce(v_correct, 0),
      total_count = v_total, listening_correct = coalesce(v_listening_correct, 0),
      listening_total = coalesce(v_listening_total, 0), reading_correct = coalesce(v_reading_correct, 0),
      reading_total = coalesce(v_reading_total, 0)
  where a.id = p_attempt_id;
end;
$$;

-- Perbarui recalc pada edit teks soal agar tetap menghormati poin manual.
create or replace function public.update_question_text(
  p_test_id uuid,
  p_question_id uuid,
  p_prompt text,
  p_options jsonb,
  p_correct_label text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_question_test_id uuid;
  v_item jsonb;
  v_label text;
  v_text text;
  v_updated integer;
  v_expected integer;
  v_correct_option_id uuid;
begin
  if not public.is_admin() then
    raise exception using errcode = 'P0001', message = 'Akses ditolak.';
  end if;

  select q.test_id into v_question_test_id
  from public.questions q
  where q.id = p_question_id;

  if v_question_test_id is null or v_question_test_id <> p_test_id then
    raise exception using errcode = 'P0001', message = 'Soal tidak ditemukan pada tes ini.';
  end if;

  if not exists (select 1 from public.attempts a where a.test_id = p_test_id) then
    raise exception using errcode = 'P0001', message = 'Gunakan penyimpanan soal biasa untuk tes tanpa pengerjaan.';
  end if;

  if char_length(trim(p_prompt)) not between 1 and 4000
     or jsonb_typeof(p_options) <> 'array' then
    raise exception using errcode = 'P0001', message = 'Teks soal tidak valid.';
  end if;

  v_expected := jsonb_array_length(p_options);
  if v_expected < 2 or v_expected > 5 then
    raise exception using errcode = 'P0001', message = 'Soal harus memiliki 2 sampai 5 opsi.';
  end if;

  for v_item in select * from jsonb_array_elements(p_options)
  loop
    v_label := upper(trim(v_item ->> 'label'));
    v_text := trim(coalesce(v_item ->> 'text', ''));
    if v_label not in ('A', 'B', 'C', 'D', 'E') then
      raise exception using errcode = 'P0001', message = 'Label opsi tidak valid.';
    end if;
    if v_text = '' then
      raise exception using errcode = 'P0001', message = 'Teks opsi wajib diisi.';
    end if;
  end loop;

  if not (upper(trim(p_correct_label)) in (select upper(trim(x ->> 'label')) from jsonb_array_elements(p_options) x)) then
    raise exception using errcode = 'P0001', message = 'Kunci jawaban tidak valid.';
  end if;

  update public.questions
  set prompt = trim(p_prompt)
  where id = p_question_id;

  for v_item in select * from jsonb_array_elements(p_options)
  loop
    v_label := upper(trim(v_item ->> 'label'));
    v_text := trim(coalesce(v_item ->> 'text', ''));
    update public.question_options
    set text = v_text
    where question_id = p_question_id and label = v_label;
    get diagnostics v_updated = row_count;
    if v_updated = 0 then
      raise exception using errcode = 'P0001', message = 'Label opsi tidak sesuai dengan soal.';
    end if;
    if v_label = upper(trim(p_correct_label)) then
      select o.id into v_correct_option_id
      from public.question_options o
      where o.question_id = p_question_id and o.label = v_label;
    end if;
  end loop;

  update public.answer_keys
  set correct_option_id = v_correct_option_id
  where question_id = p_question_id;

  update public.attempts a
  set correct_count = scores.correct_count,
      total_count = scores.total_count,
      listening_correct = scores.listening_correct,
      listening_total = scores.listening_total,
      reading_correct = scores.reading_correct,
      reading_total = scores.reading_total
  from (
    select a.id,
      coalesce(sum(q.weight), 0)::integer as total_count,
      coalesce(sum(coalesce(aa.manual_points, case when aa.selected_option_id = k.correct_option_id then q.weight else 0 end)), 0)::integer as correct_count,
      coalesce(sum(q.weight) filter (where q.section = 'listening'), 0)::integer as listening_total,
      coalesce(sum(coalesce(aa.manual_points, case when aa.selected_option_id = k.correct_option_id then q.weight else 0 end)) filter (where q.section = 'listening'), 0)::integer as listening_correct,
      coalesce(sum(q.weight) filter (where q.section = 'reading'), 0)::integer as reading_total,
      coalesce(sum(coalesce(aa.manual_points, case when aa.selected_option_id = k.correct_option_id then q.weight else 0 end)) filter (where q.section = 'reading'), 0)::integer as reading_correct
    from public.attempts a
    join public.questions q on q.test_id = a.test_id
    left join public.attempt_answers aa on aa.attempt_id = a.id and aa.question_id = q.id
    left join public.answer_keys k on k.question_id = q.id
    where a.test_id = p_test_id and a.status in ('submitted', 'expired')
    group by a.id
  ) scores
  where a.id = scores.id;
end;
$$;

-- ---------------------------------------------------------------------------
-- Simpan jawaban interaktif: tambah validasi karangan { text }.
-- ---------------------------------------------------------------------------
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
  elsif v_type = 'writing' then
    v_valid := jsonb_typeof(p_answer->'text') = 'string'
      and char_length(trim(p_answer->>'text')) between 1
        and least(greatest(coalesce((v_config->>'maxChars')::integer, 1000), 50), 5000);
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
  set selected_option_id = null, answer_payload = excluded.answer_payload, answered_at = now(),
      manual_points = null;
end;
$$;

-- ---------------------------------------------------------------------------
-- Simpan soal interaktif: cabang karangan + item matching boleh bergambar.
-- ---------------------------------------------------------------------------
create or replace function public.save_interactive_question(
  p_test_id uuid,
  p_question_id uuid,
  p_section public.question_section,
  p_type public.question_type,
  p_prompt text,
  p_config jsonb,
  p_answer_key jsonb,
  p_weight integer default null
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid;
  v_position integer;
  v_count integer;
  v_ids text[];
  v_row record;
  v_has_key boolean;
  v_weight integer := coalesce(p_weight, 1);
begin
  if p_type = 'multiple_choice' then
    raise exception using errcode = 'P0001', message = 'Gunakan form pilihan ganda biasa.';
  end if;
  if not public.teacher_owns_test(p_test_id) then
    raise exception using errcode = 'P0001', message = 'Akses ditolak.';
  end if;
  perform public.assert_test_editable(p_test_id);
  if char_length(trim(p_prompt)) not between 1 and 4000 or jsonb_typeof(p_config) <> 'object' or jsonb_typeof(p_answer_key) <> 'object' then
    raise exception using errcode = 'P0001', message = 'Isi soal interaktif tidak valid.';
  end if;

  if p_type = 'matching' then
    if jsonb_typeof(p_config->'leftItems') <> 'array'
       or jsonb_typeof(p_config->'rightItems') <> 'array'
       or jsonb_array_length(p_config->'leftItems') not between 2 and 10
       or jsonb_array_length(p_config->'rightItems') not between 2 and 10 then
      raise exception using errcode = 'P0001', message = 'Data matching harus memiliki 2–10 item di setiap kolom.';
    end if;
    select array_agg(x->>'id') into v_ids from jsonb_array_elements(p_config->'leftItems') x;
    if cardinality(v_ids) <> jsonb_array_length(p_config->'leftItems') then
      raise exception using errcode = 'P0001', message = 'Setiap item matching kiri perlu memiliki ID.';
    end if;
    if array_length(v_ids, 1) <> (select count(distinct x) from unnest(v_ids) x)
       or exists (select 1 from unnest(v_ids) x where x is null or x = '') then
      raise exception using errcode = 'P0001', message = 'ID item matching kiri harus unik.';
    end if;
    select array_agg(x->>'id') into v_ids from jsonb_array_elements(p_config->'rightItems') x;
    if cardinality(v_ids) <> jsonb_array_length(p_config->'rightItems') then
      raise exception using errcode = 'P0001', message = 'Setiap item matching kanan perlu memiliki ID.';
    end if;
    if array_length(v_ids, 1) <> (select count(distinct x) from unnest(v_ids) x)
       or exists (select 1 from unnest(v_ids) x where x is null or x = '') then
      raise exception using errcode = 'P0001', message = 'ID item matching kanan harus unik.';
    end if;
    if exists (
      select 1 from jsonb_array_elements(p_config->'leftItems') x
      where coalesce(x->>'text', '') = '' and coalesce(x->>'imagePath', '') = ''
    ) or exists (
      select 1 from jsonb_array_elements(p_config->'rightItems') x
      where coalesce(x->>'text', '') = '' and coalesce(x->>'imagePath', '') = ''
    ) then
      raise exception using errcode = 'P0001', message = 'Setiap item matching perlu teks atau gambar.';
    end if;
    if (select count(distinct coalesce(nullif(x->>'text', ''), 'img:' || (x->>'imagePath'))) from jsonb_array_elements(p_config->'rightItems') x) <>
       (select count(*) from jsonb_array_elements(p_config->'rightItems') x) then
      raise exception using errcode = 'P0001', message = 'Item kolom kanan harus unik agar soal matching tidak ambigu.';
    end if;
    if exists (
      select 1 from jsonb_array_elements(p_config->'leftItems') l
      join jsonb_array_elements(p_config->'rightItems') r
        on nullif(l->>'text', '') = nullif(r->>'text', '')
    ) then
      raise exception using errcode = 'P0001', message = 'Teks matching kiri dan kanan tidak boleh sama agar kunci dapat dinilai dengan pasti.';
    end if;
    if jsonb_typeof(p_answer_key->'matches') = 'object'
       and (select count(*) from jsonb_each(p_answer_key->'matches')) > 0 then
      if (select count(*) from jsonb_each(p_answer_key->'matches')) <> jsonb_array_length(p_config->'leftItems')
         or (select count(distinct m.value) from jsonb_each_text(p_answer_key->'matches') m) <> jsonb_array_length(p_config->'leftItems') then
        raise exception using errcode = 'P0001', message = 'Kunci matching harus memasangkan semua item kiri.';
      end if;
      for v_row in select * from jsonb_each_text(p_answer_key->'matches') loop
        if not exists (select 1 from jsonb_array_elements(p_config->'leftItems') x where x->>'id' = v_row.key)
           or not exists (select 1 from jsonb_array_elements(p_config->'rightItems') x where x->>'id' = v_row.value) then
          raise exception using errcode = 'P0001', message = 'Kunci pasangan tidak cocok dengan item.';
        end if;
      end loop;
    end if;
  elsif p_type = 'hanzi_blank' then
    if jsonb_typeof(p_config->'choices') <> 'array'
       or jsonb_array_length(p_config->'choices') not between 2 and 6
       or coalesce(p_config->>'blankCount', '1') <> '1'
       or (length(p_prompt) - length(replace(p_prompt, '{{blank}}', ''))) / length('{{blank}}') <> 1 then
      raise exception using errcode = 'P0001', message = 'Isian Hanzi harus memiliki satu penanda {{blank}} dan 2–6 opsi.';
    end if;
    if (select count(*) from jsonb_array_elements(p_config->'choices') x) <>
       (select count(distinct x->>'label') from jsonb_array_elements(p_config->'choices') x) then
      raise exception using errcode = 'P0001', message = 'Label opsi isian harus unik.';
    end if;
    if exists (select 1 from jsonb_array_elements(p_config->'choices') x where coalesce(x->>'text','') = '') then
      raise exception using errcode = 'P0001', message = 'Teks opsi Hanzi wajib diisi.';
    end if;
    if coalesce(p_answer_key->>'correctLabel','') <> ''
       and not exists (select 1 from jsonb_array_elements(p_config->'choices') x where x->>'label' = p_answer_key->>'correctLabel') then
      raise exception using errcode = 'P0001', message = 'Kunci isian harus memilih opsi yang tersedia.';
    end if;
  elsif p_type = 'writing' then
    if coalesce(p_config->>'maxChars', '') <> ''
       and ((p_config->>'maxChars') !~ '^[0-9]+$'
            or (p_config->>'maxChars')::integer not between 50 and 5000) then
      raise exception using errcode = 'P0001', message = 'Batas karakter karangan harus antara 50 dan 5000.';
    end if;
  elsif p_type = 'rearrange_sentence' then
    if jsonb_typeof(p_config->'tokens') <> 'array'
       or jsonb_array_length(p_config->'tokens') not between 2 and 30
       or jsonb_typeof(p_answer_key->'order') <> 'array'
       or jsonb_array_length(p_answer_key->'order') <> jsonb_array_length(p_config->'tokens') then
      raise exception using errcode = 'P0001', message = 'Susun kalimat harus memiliki 2–30 potongan berurutan.';
    end if;
    select array_agg(x->>'id') into v_ids from jsonb_array_elements(p_config->'tokens') x;
    if cardinality(v_ids) <> jsonb_array_length(p_config->'tokens') then
      raise exception using errcode = 'P0001', message = 'Setiap potongan kalimat harus memiliki ID.';
    end if;
    if array_length(v_ids, 1) <> (select count(distinct x) from unnest(v_ids) x)
       or array_length(v_ids, 1) <> (select count(distinct x) from jsonb_array_elements_text(p_answer_key->'order') x)
       or exists (select 1 from jsonb_array_elements_text(p_answer_key->'order') x where not (x = any(v_ids))) then
      raise exception using errcode = 'P0001', message = 'Urutan kunci harus memakai setiap potongan tepat satu kali.';
    end if;
    if exists (select 1 from jsonb_array_elements(p_config->'tokens') x where coalesce(x->>'text','') = '') then
      raise exception using errcode = 'P0001', message = 'Teks potongan kalimat wajib diisi.';
    end if;
  end if;

  if p_question_id is null then
    select coalesce(max(q.position), 0) + 1 into v_position
    from public.questions q where q.test_id = p_test_id and q.section = p_section;
    insert into public.questions(test_id, section, position, prompt, question_type, interaction_config, weight)
    values (p_test_id, p_section, v_position, trim(p_prompt), p_type, p_config, v_weight)
    returning id into v_id;
  else
    perform 1 from public.questions q where q.id = p_question_id and q.test_id = p_test_id for update;
    if exists (select 1 from public.attempts a where a.test_id = p_test_id) then
      raise exception using errcode = 'P0001', message = 'Soal bertipe interaktif tidak dapat diubah setelah tes memiliki pengerjaan.';
    end if;
    update public.questions q
    set section = p_section, prompt = trim(p_prompt), question_type = p_type,
        interaction_config = p_config,
        weight = coalesce(p_weight, q.weight, 1)
    where q.id = p_question_id and q.test_id = p_test_id
    returning q.id into v_id;
    if v_id is null then
      raise exception using errcode = 'P0001', message = 'Soal tidak ditemukan.';
    end if;
  end if;

  delete from public.question_options o where o.question_id = v_id;
  delete from public.answer_keys k where k.question_id = v_id;

  if p_type = 'matching' then
    v_has_key := jsonb_typeof(p_answer_key->'matches') = 'object'
      and (select count(*) from jsonb_each(p_answer_key->'matches')) > 0;
  elsif p_type = 'hanzi_blank' then
    v_has_key := coalesce(p_answer_key->>'correctLabel','') <> '';
  elsif p_type = 'writing' then
    v_has_key := false;
  else
    v_has_key := true;
  end if;

  if v_has_key then
    insert into public.interactive_answer_keys(question_id, answer, updated_at)
    values (v_id, p_answer_key, now())
    on conflict (question_id) do update set answer = excluded.answer, updated_at = now();
  else
    delete from public.interactive_answer_keys where question_id = v_id;
  end if;
  return v_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- Koreksi manual: tetapkan poin per jawaban lalu hitung ulang skor attempt.
-- ---------------------------------------------------------------------------
create or replace function public.set_manual_answer_score(
  p_attempt_id uuid,
  p_question_id uuid,
  p_points integer
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_weight integer;
  v_status public.attempt_status;
begin
  if not public.can_manage_attempt(p_attempt_id) then
    raise exception using errcode = 'P0001', message = 'Akses ditolak.';
  end if;

  select q.weight, a.status
  into v_weight, v_status
  from public.attempts a
  join public.questions q on q.test_id = a.test_id
  where a.id = p_attempt_id and q.id = p_question_id;

  if v_weight is null then
    raise exception using errcode = 'P0001', message = 'Soal tidak ditemukan pada pengerjaan ini.';
  end if;

  if p_points is null or p_points < 0 or p_points > v_weight then
    raise exception using errcode = 'P0001', message = 'Poin harus antara 0 dan bobot soal.';
  end if;

  insert into public.attempt_answers (attempt_id, question_id, manual_points)
  values (p_attempt_id, p_question_id, p_points)
  on conflict (attempt_id, question_id) do update
  set manual_points = excluded.manual_points;

  perform public.score_attempt(p_attempt_id, v_status);
end;
$$;

revoke execute on function public.set_manual_answer_score(uuid, uuid, integer) from public;
grant execute on function public.set_manual_answer_score(uuid, uuid, integer) to authenticated;
