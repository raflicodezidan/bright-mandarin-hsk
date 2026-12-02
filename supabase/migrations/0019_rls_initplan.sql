-- Optimasi RLS: bungkus auth.uid() dengan subquery agar Postgres menghitungnya
-- sekali per query (initplan), bukan sekali per baris. Semantik policy tidak
-- berubah; hanya bentuk ekspresinya yang lebih efisien saat data bertambah.

alter policy attempt_answers_student_select_own on public.attempt_answers
  using (
    exists (
      select 1
      from public.attempts a
      where a.id = attempt_answers.attempt_id
        and a.student_id = (select auth.uid())
        and a.status = 'in_progress'
    )
  );

alter policy profiles_select_own on public.profiles
  using (id = (select auth.uid()));

alter policy profiles_teacher_select on public.profiles
  using (
    public.is_teacher()
    and ((id = (select auth.uid())) or public.is_teacher_of_student(id))
  );

alter policy teacher_students_student_select on public.teacher_students
  using (student_id = (select auth.uid()));

alter policy teacher_students_teacher_select on public.teacher_students
  using (public.is_teacher() and teacher_id = (select auth.uid()));

alter policy test_assignments_teacher_select on public.test_assignments
  using (public.is_teacher() and teacher_id = (select auth.uid()));

alter policy tests_teacher_delete on public.tests
  using (public.is_teacher() and created_by = (select auth.uid()));

alter policy tests_teacher_insert on public.tests
  with check (public.is_teacher() and created_by = (select auth.uid()));

alter policy tests_teacher_update on public.tests
  using (public.is_teacher() and created_by = (select auth.uid()))
  with check (public.is_teacher() and created_by = (select auth.uid()));
