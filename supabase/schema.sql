create table if not exists public.drill_records (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  id text not null check (id ~ '^([0-9a-f]{32}|[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12})$'),
  value text not null check (char_length(value) between 1 and 4096 and left(value, 1) in ('a', 'r', 's')),
  primary key (user_id, id)
);

alter table public.drill_records enable row level security;
revoke all on public.drill_records from public, anon, authenticated;
grant select, insert on public.drill_records to authenticated;

drop policy if exists "Read own drill records" on public.drill_records;
create policy "Read own drill records" on public.drill_records
  for select to authenticated using ((select auth.uid()) = user_id);

drop policy if exists "Insert own drill records" on public.drill_records;
create policy "Insert own drill records" on public.drill_records
  for insert to authenticated with check ((select auth.uid()) = user_id);
