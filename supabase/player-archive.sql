-- Chalize scrim player archive
-- Run once in Supabase SQL Editor. Existing sessions and box scores are not changed.

create table if not exists public.scrim_player_archives (
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  player_key text not null check (length(trim(player_key)) > 0),
  display_name text not null default '',
  role_snapshot text not null default '',
  archived_at timestamptz not null default now(),
  primary key (workspace_id, player_key)
);

alter table public.scrim_player_archives enable row level security;

revoke all on public.scrim_player_archives from anon;
grant select, insert, update, delete on public.scrim_player_archives to authenticated;

drop policy if exists "Workspace members can view player archives"
  on public.scrim_player_archives;
create policy "Workspace members can view player archives"
on public.scrim_player_archives
for select
to authenticated
using (private.workspace_role(workspace_id) is not null);

drop policy if exists "Owners and editors can archive players"
  on public.scrim_player_archives;
create policy "Owners and editors can archive players"
on public.scrim_player_archives
for insert
to authenticated
with check (private.workspace_role(workspace_id) in ('owner', 'editor'));

drop policy if exists "Owners and editors can update player archives"
  on public.scrim_player_archives;
create policy "Owners and editors can update player archives"
on public.scrim_player_archives
for update
to authenticated
using (private.workspace_role(workspace_id) in ('owner', 'editor'))
with check (private.workspace_role(workspace_id) in ('owner', 'editor'));

drop policy if exists "Owners and editors can restore players"
  on public.scrim_player_archives;
create policy "Owners and editors can restore players"
on public.scrim_player_archives
for delete
to authenticated
using (private.workspace_role(workspace_id) in ('owner', 'editor'));
