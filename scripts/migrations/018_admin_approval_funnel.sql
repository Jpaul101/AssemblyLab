-- =====================================================================
-- 018_admin_approval_funnel.sql
-- Approval conversion funnel for the admin dashboard.
-- Powers the "Approval Funnel" chart card (replacing the old Score
-- Distribution card) via /api/admin-analytics?resource=approval-funnel.
--
-- The funnel tracks teacher onboarding conversion through four stages:
--   1. Teacher Signups   — role requested within the date window
--   2. Pending Approval   — not yet approved or rejected
--   3. Approved           — approved within the date window
--   4. Rejected           — rejected within the date window
--
-- pct is the count as a percentage of the first stage (Teacher Signups),
-- so you can see the overall conversion and rejection rates.
-- =====================================================================

create or replace function public.admin_analytics_approval_funnel(p_days int default 30)
returns jsonb
language sql
security definer
set search_path = public
as $$
  with bounds as (
    select (now() - make_interval(days => greatest(p_days, 1))) as cutoff
  ),
  stage_totals as (
    select
      (select count(*)
       from public.user_profiles up
       cross join bounds b
       where up.role in ('teacher', 'professor')
         and up.created_at >= b.cutoff) as signups,
      (select count(*)
       from public.user_profiles up
       cross join bounds b
       where up.role in ('teacher', 'professor')
         and up.created_at >= b.cutoff
         and (up.approved is not true and up.rejected is not true)) as pending,
      (select count(*)
       from public.user_profiles up
       cross join bounds b
       where up.role in ('teacher', 'professor')
         and up.created_at >= b.cutoff
         and up.approved is true) as approved,
      (select count(*)
       from public.user_profiles up
       cross join bounds b
       where up.role in ('teacher', 'professor')
         and up.created_at >= b.cutoff
         and up.rejected is true) as rejected
  )
  select coalesce(jsonb_agg(row_to_json(t) order by t.sort_order), '[]'::jsonb)
  from (
    select
      1 as sort_order,
      'Teacher Signups' as stage,
      (select signups from stage_totals) as count,
      round(100.0 * (select signups from stage_totals)
            / nullif((select signups from stage_totals), 0), 1) as pct
    from stage_totals
    union all
    select
      2 as sort_order,
      'Pending Approval' as stage,
      (select pending from stage_totals) as count,
      round(100.0 * (select pending from stage_totals)
            / nullif((select signups from stage_totals), 0), 1) as pct
    from stage_totals
    union all
    select
      3 as sort_order,
      'Approved' as stage,
      (select approved from stage_totals) as count,
      round(100.0 * (select approved from stage_totals)
            / nullif((select signups from stage_totals), 0), 1) as pct
    from stage_totals
    union all
    select
      4 as sort_order,
      'Rejected' as stage,
      (select rejected from stage_totals) as count,
      round(100.0 * (select rejected from stage_totals)
            / nullif((select signups from stage_totals), 0), 1) as pct
    from stage_totals
  ) t;
$$;

-- Lock execution down to the service role used by /api/admin-analytics
-- ---------------------------------------------------------------------
revoke execute on function public.admin_analytics_approval_funnel(int)
  from public, anon, authenticated;
grant execute on function public.admin_analytics_approval_funnel(int)
  to service_role;