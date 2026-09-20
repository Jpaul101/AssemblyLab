-- =====================================================================
-- seed-demo.sql — Defense demo seed (run AFTER 020 in Supabase SQL editor)
-- Creates: BSIT 3-A section (unclaimed -> professor claims in UI),
-- then verify. Lessons/Series/Quizzes are created via UI (need created_by).
-- Replace the 3 student emails + professor email with your test accounts.
-- =====================================================================

-- 1. Ensure demo section exists (professor_id null until claimed)
insert into public.classes (title, program, year_level)
values ('BSIT 3-A', 'BSIT', '3rd')
on conflict do nothing;

-- If your classes table has a unique constraint on title, use this instead:
-- insert into public.classes (title, program, year_level)
-- values ('BSIT 3-A', 'BSIT', '3rd')
-- on conflict (title) do nothing;

-- 2. Find user IDs for enrollment (run first, copy UUIDs)
-- select id, email, firstname, lastname from public.user_profiles
-- where email in ('student1@test.com','student2@test.com','student3@test.com','prof@test.com');

-- 3. Enroll students (paste UUIDs from step 2)
-- insert into public.class_students (class_id, student_id)
-- select c.id, u.id from public.classes c, public.user_profiles u
-- where c.title = 'BSIT 3-A'
-- and u.email in ('student1@test.com','student2@test.com','student3@test.com')
-- on conflict (class_id, student_id) do nothing;

-- 4. Professor claims the section (or click Claim in professor-sections.html)
-- update public.classes set professor_id = (select id from public.user_profiles where email = 'prof@test.com')
-- where title = 'BSIT 3-A';

-- 5. Verify (want: 1 class, 3 members, then assignments after UI posting)
-- select c.title, c.professor_id, count(cs.student_id) as members
-- from public.classes c left join public.class_students cs on cs.class_id = c.id
-- where c.title = 'BSIT 3-A' group by c.id, c.title, c.professor_id;

-- UI flow after seed:
--  a. Prof: teacherLesson-create.html -> Generate Draft (registers, 3 bites) -> Publish x3
--  b. Prof: teacherLesson.html -> New Series -> add 3 lessons in order -> Publish
--  c. Prof: professor-sections.html -> Claim BSIT 3-A -> Post series + quiz
--  d. Prof: open series -> Generate Quiz (add 1 code-output: ADD AX,BX, cases 2+3=5, 10+7=17, 0+0=0) -> Publish -> Post to BSIT 3-A
--  e. Student: studentLesson.html My Section feed -> series-take.html (L2 locked) -> complete L1 -> L2 unlocks
--  f. Student: studentQuiz.html feed -> quiz-take (3/3 cases) -> teacher review per-case
