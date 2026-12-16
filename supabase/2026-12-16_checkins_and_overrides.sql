-- Nightly check-in results and one-off date overrides for the weekly schedule.
-- Times are decimal hours in local time (Asia/Kolkata), like the schedule itself: 18.5 = 6:30 PM.

-- The weekly schedule that applies on a date (picks the schedule version in use that day).
create or replace function public.schedule_for_day(d date)
returns table (name text, cat text, start_hour numeric, end_hour numeric)
language sql stable
set search_path = public
as $$
  with ver as (
    select v
    from schedule_store s,
         jsonb_array_elements(
           case when jsonb_typeof(s.data->'versions') = 'array' and jsonb_array_length(s.data->'versions') > 0
                then s.data->'versions'
                else jsonb_build_array(jsonb_build_object('start', null, 'schedule', s.data->'schedule')) end
         ) v
    where s.id = 'main'
      and (v->>'start' is null or (v->>'start')::date <= d)
    order by coalesce(v->>'start', '0001-01-01') desc
    limit 1
  )
  select e->>'name', e->>'cat', (e->>'start')::numeric, (e->>'start')::numeric + (e->>'dur')::numeric
  from ver, jsonb_array_elements(coalesce(ver.v->'schedule'->to_char(d, 'FMDay'), '[]'::jsonb)) e
  order by 3;
$$;

-- One-off plans for a single date. Anything in the schedule that overlaps the time range is
-- hidden that day and this shows instead. Every other week stays on the normal schedule.
create table if not exists public.schedule_overrides (
  id          bigint generated always as identity primary key,
  day         date not null,
  start_hour  numeric not null check (start_hour >= 0 and start_hour < 24),
  end_hour    numeric not null check (end_hour > start_hour and end_hour <= 24),
  label       text not null,
  cat         text not null default 'personal' check (cat in ('work','learning','fitness','personal','admin')),
  displaced   jsonb not null default '[]'::jsonb,   -- filled in automatically: the activities this replaces
  created_at  timestamptz not null default now()
);
create index if not exists schedule_overrides_day_idx on public.schedule_overrides (day);

create or replace function public.fill_override_displaced()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.displaced := coalesce((
    select jsonb_agg(jsonb_build_object('name', s.name, 'cat', s.cat, 'start_hour', s.start_hour, 'end_hour', s.end_hour) order by s.start_hour)
    from schedule_for_day(new.day) s
    where s.start_hour < new.end_hour and s.end_hour > new.start_hour
  ), '[]'::jsonb);
  return new;
end;
$$;

drop trigger if exists schedule_overrides_displaced on public.schedule_overrides;
create trigger schedule_overrides_displaced
  before insert or update of day, start_hour, end_hour on public.schedule_overrides
  for each row execute function public.fill_override_displaced();

alter table public.schedule_overrides enable row level security;
drop policy if exists "overrides public read" on public.schedule_overrides;
create policy "overrides public read" on public.schedule_overrides for select using (true);

-- Nightly check-in: one row per activity per day.
create table if not exists public.activity_checkins (
  id          bigint generated always as identity primary key,
  day         date not null,
  activity    text not null,
  cat         text,
  start_hour  numeric not null,
  end_hour    numeric not null,
  status      text not null check (status in ('done','missed','displaced')),
  source      text not null default 'schedule' check (source in ('schedule','override')),
  updated_at  timestamptz not null default now(),
  unique (day, activity, start_hour)
);
create index if not exists activity_checkins_day_idx on public.activity_checkins (day);

alter table public.activity_checkins enable row level security;
drop policy if exists "checkins public read" on public.activity_checkins;
drop policy if exists "checkins public insert" on public.activity_checkins;
drop policy if exists "checkins public update" on public.activity_checkins;
create policy "checkins public read" on public.activity_checkins for select using (true);
create policy "checkins public insert" on public.activity_checkins for insert with check (true);
create policy "checkins public update" on public.activity_checkins for update using (true) with check (true);
