begin;

create schema if not exists quantdrill_private;
revoke all on schema quantdrill_private from public, anon, authenticated;

create index if not exists drill_set_deletions
  on public.drill_records (user_id, ((substring(value from 2)::jsonb) ->> 3))
  where value like 'r["","delete",%';

create or replace function quantdrill_private.apply_set_deletion()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog
as $$
declare
  payload jsonb;
  compact_set text;
  set_id text;
begin
  if auth.uid() is not null and new.user_id is distinct from auth.uid() then
    raise exception 'Cannot change another user''s history' using errcode = '42501';
  end if;
  if new.value = 's' then return new; end if;

  payload := substring(new.value from 2)::jsonb;
  if new.value like 'r["","delete",%' then
    set_id := payload ->> 4;
    compact_set := payload ->> 3;
    if set_id is null or set_id !~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
        or compact_set is distinct from '~' || rtrim(encode(decode(replace(set_id, '-', ''), 'hex'), 'base64'), '=') then
      raise exception 'Invalid set deletion' using errcode = '22023';
    end if;
  elsif left(new.value, 1) = 'a' then
    compact_set := payload ->> 6;
  elsif payload ->> 0 <> '' then
    compact_set := '~' || rtrim(encode(decode(replace(new.id, '-', ''), 'hex'), 'base64'), '=');
  end if;

  if compact_set is null then return new; end if;
  -- Serialize this owner's set edits with any delayed uploads from other devices.
  perform pg_advisory_xact_lock(hashtextextended(new.user_id::text, 0));
  if set_id is not null then
    delete from public.drill_records records
    where records.user_id = new.user_id and (
      records.id = set_id or
      case when left(records.value, 1) = 'a'
        then (substring(records.value from 2)::jsonb) ->> 6 = compact_set
        else false
      end
    );
  elsif exists (
    select 1 from public.drill_records records
    where records.user_id = new.user_id and records.value like 'r["","delete",%'
      and (substring(records.value from 2)::jsonb) ->> 3 = compact_set
  ) then
    return null;
  end if;
  return new;
end;
$$;

revoke all on function quantdrill_private.apply_set_deletion() from public, anon, authenticated;

drop trigger if exists drill_apply_set_deletion on public.drill_records;
create trigger drill_apply_set_deletion before insert on public.drill_records
for each row execute function quantdrill_private.apply_set_deletion();

create or replace function public.drill_deletion_ready()
returns boolean language sql stable set search_path = pg_catalog
as $$ select true $$;

revoke all on function public.drill_deletion_ready() from public, anon;
grant execute on function public.drill_deletion_ready() to authenticated;

-- Apply any deletions recorded by browsers before the database upgrade.
with deletions as materialized (
  select user_id, substring(value from 2)::jsonb as payload
  from public.drill_records where value like 'r["","delete",%'
)
delete from public.drill_records records using deletions
where records.user_id = deletions.user_id and (
  records.id = deletions.payload ->> 4 or
  case when left(records.value, 1) = 'a'
    then (substring(records.value from 2)::jsonb) ->> 6 = deletions.payload ->> 3
    else false
  end
);

commit;
