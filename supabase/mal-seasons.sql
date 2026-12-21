-- Apply once after schema.sql. Tag pre-upgrade rows without changing their
-- scores, order, timestamps or JSON. New inserts default to the active season.
set local lock_timeout = '4s';
alter table public.scrim_sessions
  add column season text not null default 'mal-s6'
  constraint scrim_sessions_season_check check (season in ('mal-s6', 'mal-s7'));
alter table public.scrim_sessions alter column season set default 'mal-s7';

-- Additional restrictions, never a grant. Old browser tabs can still auto-save
-- when a game is opened. Block those writes as well as deletes of archive rows.
create policy "Archived scrims cannot be overwritten"
on public.scrim_sessions as restrictive for update to authenticated
using (season = 'mal-s7') with check (season = 'mal-s7');

create policy "Archived scrims cannot be deleted"
on public.scrim_sessions as restrictive for delete to authenticated
using (season = 'mal-s7');

notify pgrst, 'reload schema';
