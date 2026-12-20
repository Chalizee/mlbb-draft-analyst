-- New records only. Existing team memberships and scrim rows are untouched.
create table public.coaching_items (
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  item_id text not null check (length(item_id) between 1 and 400),
  revision integer not null default 1 check (revision > 0),
  payload jsonb not null check (
    jsonb_typeof(payload) = 'object'
    and payload ? 'kind' and payload ? 'id'
    and coalesce(payload->>'kind', '') in ('plan','review','brief')
    and coalesce(payload->>'id', '') = item_id
    and octet_length(payload::text) <= 131072
  ),
  primary key (workspace_id, item_id)
);

alter table public.coaching_items enable row level security;
revoke all on public.coaching_items from public, anon, authenticated;
grant select, insert on public.coaching_items to authenticated;
grant update (payload, revision) on public.coaching_items to authenticated;

create policy "Staff read own workspace" on public.coaching_items
  for select to authenticated
  using (private.workspace_role(workspace_id) in ('owner','editor'));
create policy "Staff create in own workspace" on public.coaching_items
  for insert to authenticated
  with check (private.workspace_role(workspace_id) in ('owner','editor') and revision = 1);
create policy "Staff edit in own workspace" on public.coaching_items
  for update to authenticated
  using (private.workspace_role(workspace_id) in ('owner','editor'))
  with check (private.workspace_role(workspace_id) in ('owner','editor'));
