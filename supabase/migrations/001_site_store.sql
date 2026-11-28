begin;
create schema if not exists sitesathi_private;
revoke all on schema sitesathi_private from public, anon, authenticated;
create table if not exists sitesathi_private.site_ledgers (
  site_key text primary key check (site_key ~ '^[0-9a-f]{64}$'),
  revision bigint not null check (revision > 0),
  ledger jsonb not null check (jsonb_typeof(ledger) = 'object')
);
alter table sitesathi_private.site_ledgers enable row level security;
revoke all on sitesathi_private.site_ledgers from public, anon, authenticated;
create or replace function public.sitesathi_read(p_site text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('revision', revision, 'ledger', ledger)
  from sitesathi_private.site_ledgers where site_key = p_site;
$$;
create or replace function public.sitesathi_save(p_site text, p_revision bigint, p_ledger jsonb)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if p_revision = 0 then
    insert into sitesathi_private.site_ledgers values (p_site, 1, p_ledger)
    on conflict (site_key) do nothing;
  else
    update sitesathi_private.site_ledgers set ledger = p_ledger, revision = revision + 1
    where site_key = p_site and revision = p_revision;
  end if;
  return found;
end;
$$;
revoke all on function public.sitesathi_read(text) from public, anon, authenticated;
revoke all on function public.sitesathi_save(text, bigint, jsonb) from public, anon, authenticated;
grant execute on function public.sitesathi_read(text) to service_role;
grant execute on function public.sitesathi_save(text, bigint, jsonb) to service_role;
commit;
