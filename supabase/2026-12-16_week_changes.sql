-- Week-only changes. The site stores them in schedule_store.data.weeks, keyed by the Monday of the week:
--   { "2026-12-21": { "removed": [ {day, name, start} ], "added": [ {day, name, cat, start, dur, was?} ] } }
-- schedule_for_day now applies them, so one-off overrides record what they really displaced.
create or replace function public.schedule_for_day(d date)
returns table (name text, cat text, start_hour numeric, end_hour numeric)
language sql stable
set search_path = public
as $$
  with store as (
    select s.data from schedule_store s where s.id = 'main'
  ), ver as (
    select v
    from store,
         jsonb_array_elements(
           case when jsonb_typeof(store.data->'versions') = 'array' and jsonb_array_length(store.data->'versions') > 0
                then store.data->'versions'
                else jsonb_build_array(jsonb_build_object('start', null, 'schedule', store.data->'schedule')) end
         ) v
    where (v->>'start' is null or (v->>'start')::date <= d)
    order by coalesce(v->>'start', '0001-01-01') desc
    limit 1
  ), wk as (
    select store.data->'weeks'->to_char(d - (extract(isodow from d)::int - 1), 'YYYY-MM-DD') as w from store
  ), dayname as (select to_char(d, 'FMDay') as dn)
  select x.name, x.cat, x.start_hour, x.end_hour from (
    select e->>'name' as name, e->>'cat' as cat, (e->>'start')::numeric as start_hour,
           (e->>'start')::numeric + (e->>'dur')::numeric as end_hour
    from ver, dayname, jsonb_array_elements(coalesce(ver.v->'schedule'->dayname.dn, '[]'::jsonb)) e
    where not exists (
      select 1 from wk, jsonb_array_elements(coalesce(wk.w->'removed', '[]'::jsonb)) r
      where r->>'day' = dayname.dn and r->>'name' = e->>'name' and (r->>'start')::numeric = (e->>'start')::numeric)
    union all
    select a->>'name', a->>'cat', (a->>'start')::numeric, (a->>'start')::numeric + (a->>'dur')::numeric
    from wk, dayname, jsonb_array_elements(coalesce(wk.w->'added', '[]'::jsonb)) a
    where a->>'day' = dayname.dn
  ) x
  order by 3;
$$;

-- Check-in rows can now come from a week-only activity too.
alter table public.activity_checkins drop constraint if exists activity_checkins_source_check;
alter table public.activity_checkins add constraint activity_checkins_source_check
  check (source in ('schedule', 'week', 'override'));
