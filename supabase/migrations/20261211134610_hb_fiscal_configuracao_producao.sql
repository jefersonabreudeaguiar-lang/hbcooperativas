alter table public.hb_fiscal_entregas_reservadas
  drop constraint hb_fiscal_entregas_reservadas_ambiente_check,
  add constraint hb_fiscal_entregas_reservadas_ambiente_check
    check (ambiente in ('homologacao', 'simulacao', 'producao'));

create table public.hb_fiscal_numeracao (
  cnpj text not null check (cnpj ~ '^[0-9]{14}$'),
  ambiente text not null check (ambiente in ('simulacao', 'producao')),
  serie integer not null check (serie between 0 and 999),
  numero_inicial integer not null check (numero_inicial between 1 and 999999999),
  liberada_em timestamptz,
  primary key (cnpj, ambiente)
);

create table public.hb_fiscal_lotes_nfe (
  cnpj text not null,
  ambiente text not null,
  referencia text not null,
  serie integer not null check (serie between 0 and 999),
  numero integer not null check (numero between 1 and 999999999),
  hash_conteudo text not null check (hash_conteudo ~ '^[a-f0-9]{64}$'),
  reservado_em timestamptz not null default now(),
  primary key (cnpj, ambiente, referencia),
  unique (cnpj, ambiente, serie, numero),
  foreign key (cnpj, ambiente) references public.hb_fiscal_numeracao (cnpj, ambiente)
);

alter table public.hb_fiscal_numeracao enable row level security;
alter table public.hb_fiscal_lotes_nfe enable row level security;
revoke all on public.hb_fiscal_numeracao, public.hb_fiscal_lotes_nfe from public, anon, authenticated, service_role;
grant select, insert, update on public.hb_fiscal_numeracao to service_role;
grant select, insert on public.hb_fiscal_lotes_nfe to service_role;

create function public.hb_fiscal_reservar_numeracao(
  p_cnpj text, p_ambiente text, p_operacao text, p_cooperado_id text, p_entrega_ids text[],
  p_referencia text, p_serie integer, p_numero integer, p_hash_conteudo text
) returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  configuracao public.hb_fiscal_numeracao%rowtype;
  lote public.hb_fiscal_lotes_nfe%rowtype;
begin
  if p_cnpj is null or p_cnpj !~ '^[0-9]{14}$'
    or p_ambiente is null or p_ambiente not in ('simulacao', 'producao')
    or p_operacao is null or p_operacao not in ('entrada', 'saida')
    or p_cooperado_id is null or length(p_cooperado_id) > 120
    or (p_operacao = 'entrada' and btrim(p_cooperado_id) = '')
    or (p_operacao = 'saida' and p_cooperado_id <> '')
    or p_referencia is null
    or p_referencia !~ (case when p_ambiente = 'producao' then '^hb-prd-[a-f0-9]{64}$' else '^hb-sim-[a-f0-9]{64}$' end)
    or p_hash_conteudo is null or p_hash_conteudo !~ '^[a-f0-9]{64}$'
    or p_serie is null or p_serie not between 0 and 999
    or p_numero is null or p_numero not between 1 and 999999999
    or coalesce(cardinality(p_entrega_ids), 0) not between 1 and 1000
    or cardinality(p_entrega_ids) <> (select count(distinct id) from unnest(p_entrega_ids) as ids(id))
    or exists (select 1 from unnest(p_entrega_ids) as ids(id) where btrim(id) = '' or length(id) > 120)
  then
    raise exception 'Reserva fiscal inválida' using errcode = '22023';
  end if;

  if p_ambiente = 'producao'
    and (now() at time zone 'America/Fortaleza')::date < date '2027-03-01' then
    return jsonb_build_object('estado', 'bloqueada');
  end if;

  select * into configuracao from public.hb_fiscal_numeracao
    where cnpj = p_cnpj and ambiente = p_ambiente for update;
  if not found or configuracao.liberada_em is null or configuracao.liberada_em > now() then
    return jsonb_build_object('estado', 'bloqueada');
  end if;

  select * into lote from public.hb_fiscal_lotes_nfe
    where cnpj = p_cnpj and ambiente = p_ambiente and referencia = p_referencia;
  if found then
    if lote.hash_conteudo <> p_hash_conteudo or cardinality(p_entrega_ids) <> (
      select count(*) from public.hb_fiscal_entregas_reservadas
      where cnpj = p_cnpj and ambiente = p_ambiente and operacao = p_operacao
        and cooperado_id = p_cooperado_id and referencia = p_referencia
        and entrega_id = any(p_entrega_ids)
    ) or cardinality(p_entrega_ids) <> (
      select count(*) from public.hb_fiscal_entregas_reservadas
      where cnpj = p_cnpj and ambiente = p_ambiente and referencia = p_referencia
    ) then
      return jsonb_build_object('estado', 'conflito');
    end if;
    return jsonb_build_object('estado', 'consultar', 'serie', lote.serie, 'numero', lote.numero);
  end if;

  if p_serie <> configuracao.serie or p_numero < configuracao.numero_inicial then
    return jsonb_build_object('estado', 'numeracao_divergente');
  end if;
  if exists (select 1 from public.hb_fiscal_lotes_nfe where cnpj = p_cnpj
    and ambiente = p_ambiente and serie = p_serie and numero > p_numero) then
    return jsonb_build_object('estado', 'numeracao_divergente');
  end if;

  begin
    insert into public.hb_fiscal_lotes_nfe (cnpj, ambiente, referencia, serie, numero, hash_conteudo)
      values (p_cnpj, p_ambiente, p_referencia, p_serie, p_numero, p_hash_conteudo);
    insert into public.hb_fiscal_entregas_reservadas
      (cnpj, ambiente, operacao, cooperado_id, entrega_id, referencia)
    select p_cnpj, p_ambiente, p_operacao, p_cooperado_id, id, p_referencia
    from unnest(p_entrega_ids) as ids(id) order by id;
  exception when unique_violation then
    return jsonb_build_object('estado', 'conflito');
  end;
  return jsonb_build_object('estado', 'reservada', 'serie', p_serie, 'numero', p_numero);
end;
$$;

revoke all on function public.hb_fiscal_reservar_numeracao(text, text, text, text, text[], text, integer, integer, text)
  from public, anon, authenticated;
grant execute on function public.hb_fiscal_reservar_numeracao(text, text, text, text, text[], text, integer, integer, text)
  to service_role;

create index hb_fiscal_entregas_referencia_idx
  on public.hb_fiscal_entregas_reservadas (cnpj, ambiente, referencia);
