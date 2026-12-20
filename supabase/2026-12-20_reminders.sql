-- Reminders shown on the schedule site (Reminders page, weekly schedule, Today app).
-- Times are decimal hours in local time (Asia/Kolkata), like the schedule: 14.5 = 2:30 PM.
create table if not exists public.reminders (
  id            uuid primary key default gen_random_uuid(),
  title         text not null,
  note          text not null default '',
  remind_date   date,                -- one-time: the day. Repeating: first day it applies (null = already running)
  remind_time   numeric check (remind_time is null or (remind_time >= 0 and remind_time < 24)),
  repeat        text not null default 'none' check (repeat in ('none','daily','weekdays','weekly')),
  repeat_days   smallint[] not null default '{}',   -- weekly only: 0 = Monday ... 6 = Sunday
  end_date      date,                -- repeating: last day it applies (optional)
  completed     boolean not null default false,     -- one-time reminders
  done_dates    date[] not null default '{}',       -- repeating: days checked off
  skipped_dates date[] not null default '{}',       -- repeating: days removed just once
  important     boolean not null default false,
  sort_order    double precision not null default 0,
  source        text not null default 'site' check (source in ('site','claude')),
  deleted_at    timestamptz,         -- deleted on the site (kept so Claude can see it was removed)
  synced_at     timestamptz,         -- set by Claude when its message reminder matches this row
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index if not exists reminders_date_idx on public.reminders (remind_date);

-- updated_at moves on every real change, but not when Claude only marks a row as synced.
create or replace function public.reminders_touch()
returns trigger language plpgsql set search_path = public as $$
begin
  if (to_jsonb(new) - 'synced_at' - 'updated_at') is distinct from (to_jsonb(old) - 'synced_at' - 'updated_at') then
    new.updated_at := now();
  end if;
  return new;
end; $$;
drop trigger if exists reminders_touch on public.reminders;
create trigger reminders_touch before update on public.reminders for each row execute function public.reminders_touch();

alter table public.reminders enable row level security;
create policy "reminders public read" on public.reminders for select using (true);
create policy "reminders public insert" on public.reminders for insert with check (true);
create policy "reminders public update" on public.reminders for update using (true) with check (true);

-- What Claude still has to match with its message reminders: new, edited or deleted on the site.
--   select * from reminders_needing_sync;   then, once matched:  update reminders set synced_at = now() where id = ...;
create or replace view public.reminders_needing_sync with (security_invoker = true) as
  select * from public.reminders
  where synced_at is null or updated_at > synced_at;
