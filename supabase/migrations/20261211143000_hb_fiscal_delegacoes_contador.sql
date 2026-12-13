create table public.hb_fiscal_delegacoes_contador (
  cnpj text not null check (cnpj ~ '^[0-9]{14}$'),
  contador_id text not null check (length(contador_id) between 1 and 200),
  autorizada boolean not null default false,
  atualizada_por text not null check (length(atualizada_por) between 1 and 200),
  atualizada_em timestamptz not null default now(),
  primary key (cnpj, contador_id)
);

alter table public.hb_fiscal_delegacoes_contador enable row level security;
revoke all on public.hb_fiscal_delegacoes_contador from public, anon, authenticated, service_role;
grant select, insert, update on public.hb_fiscal_delegacoes_contador to service_role;
