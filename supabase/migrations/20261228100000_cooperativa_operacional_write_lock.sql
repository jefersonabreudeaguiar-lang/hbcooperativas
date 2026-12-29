create table if not exists public.cooperativa_operacional_write_lock (
  cnpj text primary key check (cnpj ~ '^[0-9]{14}$'),
  holder uuid not null,
  expires_at timestamptz not null
);

alter table public.cooperativa_operacional_write_lock enable row level security;
revoke all on public.cooperativa_operacional_write_lock from public, anon, authenticated;
grant select, insert, update, delete on public.cooperativa_operacional_write_lock to service_role;

create or replace function public.try_cooperativa_operacional_write_lock(p_cnpj text, p_holder uuid)
returns boolean
language sql
set search_path = ''
as $$
  with acquired as (
    insert into public.cooperativa_operacional_write_lock as current_lock (cnpj, holder, expires_at)
    values (p_cnpj, p_holder, pg_catalog.clock_timestamp() + interval '5 minutes')
    on conflict (cnpj) do update
      set holder = excluded.holder, expires_at = excluded.expires_at
      where current_lock.expires_at <= pg_catalog.clock_timestamp()
    returning 1
  )
  select exists (select 1 from acquired);
$$;

create or replace function public.release_cooperativa_operacional_write_lock(p_cnpj text, p_holder uuid)
returns void
language sql
set search_path = ''
as $$
  delete from public.cooperativa_operacional_write_lock where cnpj = p_cnpj and holder = p_holder;
$$;

revoke all on function public.try_cooperativa_operacional_write_lock(text, uuid) from public, anon, authenticated;
revoke all on function public.release_cooperativa_operacional_write_lock(text, uuid) from public, anon, authenticated;
grant execute on function public.try_cooperativa_operacional_write_lock(text, uuid) to service_role;
grant execute on function public.release_cooperativa_operacional_write_lock(text, uuid) to service_role;
