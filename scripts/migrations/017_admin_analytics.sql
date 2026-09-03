-- ---------------------------------------------------------------------
-- 017: Admin analytics functions
-- Powers /api/admin-analytics (admin-only) with server-side aggregation
-- of quiz_attempts, quizzes, and user_profiles.
--
-- Notes:
--   * quiz_attempts carries parallel snake_case/camelCase columns from
--     migration 014; every query coalesces both variants.
--   * All functions return jsonb so the service-role client can pass the
--     payload straight through to the dashboard.
--   * Daily buckets use the database timezone (UTC on Supabase).
--   * Execution is restricted to service_role; the API layer additionally
--     enforces requireAdmin before calling.
-- ---------------------------------------------------------------------

-- ---------------------------------------------------------------------
-- Headline numbers for the Overview tab
-- ---------------------------------------------------------------------
create or replace function public.admin_analytics_overview(p_days int default 30)
returns jsonb
language sql
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'attempts', (
      select count(*) from public.quiz_attempts a
      where coalesce(a.created_at, a."startedAt", a."submittedAt")
        >= now() - make_interval(days => p_days)
    ),
    'unique_students', (
      select count(distinct coalesce(a.user_id, a."userId")) from public.quiz_attempts a
      where coalesce(a.user_id, a."userId") is not null
        and coalesce(a.created_at, a."startedAt", a."submittedAt")
          >= now() - make_interval(days => p_days)
    ),
    'avg_percent', (
      select round(avg(a.percent), 1) from public.quiz_attempts a
      where a.percent is not null
        and coalesce(a.created_at, a."startedAt", a."submittedAt")
          >= now() - make_interval(days => p_days)
    ),
    'pending_reviews', (
      select count(*) from public.quiz_attempts a
      where a.status = 'pending_review'
    ),
    'published_quizzes', (
      select count(*) from public.quizzes q
      where q.status = 'published'
        and coalesce(q.is_archived, false) = false
    )
  );
$$;

-- ---------------------------------------------------------------------
-- Top performing quizzes (title + author) with per-quiz metrics
-- Rows are ordered by attempt_count desc; the client applies its own
-- metric ranking (avg score with a minimum-attempts threshold, or attempts).
-- ---------------------------------------------------------------------
create or replace function public.admin_analytics_top_quizzes(p_days int default 30, p_limit int default 50)
returns jsonb
language sql
security definer
set search_path = public
as $$
  select coalesce(jsonb_agg(row_to_json(t) order by t.attempt_count desc, t.last_attempt_at desc nulls last), '[]'::jsonb)
  from (
    select
      attempts.quiz_id,
      attempts.title,
      attempts.author_name,
      attempts.author_email,
      count(*)::bigint as attempt_count,
      count(*) filter (where attempts.status = 'submitted')::bigint as submitted_count,
      count(*) filter (where attempts.status = 'pending_review')::bigint as pending_count,
      round(avg(attempts.percent), 1) as avg_percent,
      round(avg(attempts.duration_seconds), 0) as avg_duration_seconds,
      max(attempts.attempt_at) as last_attempt_at
    from (
      select
        coalesce(a.quiz_id, a."quizId") as quiz_id,
        coalesce(q.title, a."quizTitle", 'Untitled quiz') as title,
        coalesce(q."createdByName", a."quizAuthorName", q."createdByEmail", a."quizAuthorEmail", 'Unknown author') as author_name,
        coalesce(q."createdByEmail", a."quizAuthorEmail") as author_email,
        a.status,
        a.percent,
        a."durationSeconds" as duration_seconds,
        coalesce(a.created_at, a."startedAt", a."submittedAt") as attempt_at
      from public.quiz_attempts a
      left join public.quizzes q
        on q.id = coalesce(a.quiz_id, a."quizId")
      where coalesce(a.created_at, a."startedAt", a."submittedAt")
          >= now() - make_interval(days => p_days)
        and not (coalesce(q.is_archived, false) or coalesce(q.status, '') = 'archived')
    ) attempts
    group by attempts.quiz_id, attempts.title, attempts.author_name, attempts.author_email
    order by count(*) desc, max(attempts.attempt_at) desc nulls last
    limit least(greatest(p_limit, 1), 100)
  ) t;
$$;

-- ---------------------------------------------------------------------
-- Attempts per day (gap-free via generate_series), with unique students
-- ---------------------------------------------------------------------
create or replace function public.admin_analytics_attempts_over_time(p_days int default 30)
returns jsonb
language sql
security definer
set search_path = public
as $$
  select coalesce(jsonb_agg(row_to_json(t) order by t.day), '[]'::jsonb)
  from (
    select
      d::date as day,
      count(a.attempt_at)::bigint as attempts,
      count(distinct a.student_id)::bigint as unique_students
    from generate_series(
      date_trunc('day', now()) - make_interval(days => greatest(p_days, 1) - 1),
      date_trunc('day', now()),
      interval '1 day'
    ) d
    left join (
      select
        coalesce(user_id, "userId") as student_id,
        coalesce(created_at, "startedAt", "submittedAt") as attempt_at
      from public.quiz_attempts
      where coalesce(created_at, "startedAt", "submittedAt")
        >= date_trunc('day', now()) - make_interval(days => greatest(p_days, 1) - 1)
    ) a on date_trunc('day', a.attempt_at) = d
    group by d
  ) t;
$$;

-- ---------------------------------------------------------------------
-- Final-score histogram in ten-point buckets (0-9 ... 90-99, 100)
-- ---------------------------------------------------------------------
create or replace function public.admin_analytics_score_distribution(p_days int default 30)
returns jsonb
language sql
security definer
set search_path = public
as $$
  select coalesce(jsonb_agg(row_to_json(t) order by t.bucket_index), '[]'::jsonb)
  from (
    select
      b.bucket_index,
      b.bucket_label,
      count(a.percent)::bigint as attempts
    from (
      select g as bucket_index, (g * 10)::text || '-' || (g * 10 + 9)::text as bucket_label
      from generate_series(0, 9) g
      union all
      select 10, '100'
    ) b
    left join (
      select percent
      from public.quiz_attempts
      where percent is not null
        and coalesce(created_at, "startedAt", "submittedAt")
          >= now() - make_interval(days => p_days)
    ) a
      on a.percent >= b.bucket_index * 10
     and (b.bucket_index = 10 or a.percent < b.bucket_index * 10 + 10)
    group by b.bucket_index, b.bucket_label
  ) t;
$$;

-- ---------------------------------------------------------------------
-- Most active students (leaderboard)
-- ---------------------------------------------------------------------
create or replace function public.admin_analytics_top_students(p_days int default 30, p_limit int default 10)
returns jsonb
language sql
security definer
set search_path = public
as $$
  select coalesce(jsonb_agg(row_to_json(t) order by t.attempt_count desc, t.avg_percent desc nulls last), '[]'::jsonb)
  from (
    select
      p.id as user_id,
      coalesce(nullif(trim(concat_ws(' ', p.firstname, p.lastname)), ''), max(a.student_name), 'Unknown student') as display_name,
      p.email,
      p.program,
      p.section,
      count(*)::bigint as attempt_count,
      round(avg(a.percent), 1) as avg_percent,
      max(a.attempt_at) as last_attempt_at
    from (
      select
        coalesce(user_id, "userId") as student_id,
        nullif(trim(coalesce("studentName", "userEmail", '')), '') as student_name,
        percent,
        coalesce(created_at, "startedAt", "submittedAt") as attempt_at
      from public.quiz_attempts
      where coalesce(created_at, "startedAt", "submittedAt")
        >= now() - make_interval(days => p_days)
    ) a
    left join public.user_profiles p on p.id = a.student_id
    group by p.id, p.firstname, p.lastname, p.email, p.program, p.section
    order by count(*) desc, avg(a.percent) desc nulls last
    limit least(greatest(p_limit, 1), 100)
  ) t;
$$;

-- ---------------------------------------------------------------------
-- Manual-grading backlog (status = 'pending_review'), oldest first
-- ---------------------------------------------------------------------
create or replace function public.admin_analytics_pending_reviews(p_limit int default 10)
returns jsonb
language sql
security definer
set search_path = public
as $$
  select coalesce(jsonb_agg(row_to_json(t) order by t.submitted_at asc nulls last), '[]'::jsonb)
  from (
    select
      a.id,
      coalesce(a."quizTitle", q.title, 'Untitled quiz') as quiz_title,
      coalesce(nullif(trim(a."studentName"), ''), nullif(trim(a."userEmail"), ''), 'Unknown student') as student_name,
      coalesce(q."createdByName", a."quizAuthorName", 'Unknown author') as author_name,
      coalesce(a."submittedAt", a.finished_at, a.created_at) as submitted_at
    from public.quiz_attempts a
    left join public.quizzes q
      on q.id = coalesce(a.quiz_id, a."quizId")
    where a.status = 'pending_review'
    order by coalesce(a."submittedAt", a.finished_at, a.created_at) asc
    limit least(greatest(p_limit, 1), 100)
  ) t;
$$;

-- ---------------------------------------------------------------------
-- Lock execution down to the service role used by /api/admin-analytics
-- ---------------------------------------------------------------------
revoke execute on function public.admin_analytics_overview(int) from public, anon, authenticated;
revoke execute on function public.admin_analytics_top_quizzes(int, int) from public, anon, authenticated;
revoke execute on function public.admin_analytics_attempts_over_time(int) from public, anon, authenticated;
revoke execute on function public.admin_analytics_score_distribution(int) from public, anon, authenticated;
revoke execute on function public.admin_analytics_top_students(int, int) from public, anon, authenticated;
revoke execute on function public.admin_analytics_pending_reviews(int) from public, anon, authenticated;

grant execute on function public.admin_analytics_overview(int) to service_role;
grant execute on function public.admin_analytics_top_quizzes(int, int) to service_role;
grant execute on function public.admin_analytics_attempts_over_time(int) to service_role;
grant execute on function public.admin_analytics_score_distribution(int) to service_role;
grant execute on function public.admin_analytics_top_students(int, int) to service_role;
grant execute on function public.admin_analytics_pending_reviews(int) to service_role;
