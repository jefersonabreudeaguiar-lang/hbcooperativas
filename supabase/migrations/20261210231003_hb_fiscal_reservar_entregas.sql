create table public.hb_fiscal_entregas_reservadas (
  cnpj text not null,
  ambiente text not null check (ambiente = 'homologacao'),
  operacao text not null check (operacao in ('entrada', 'saida')),
  cooperado_id text not null,
  entrega_id text not null,
  referencia text not null,
  primary key (cnpj, ambiente, operacao, cooperado_id, entrega_id)
);

alter table public.hb_fiscal_entregas_reservadas enable row level security;
revoke all on public.hb_fiscal_entregas_reservadas from public, anon, authenticated, service_role;
grant select, insert on public.hb_fiscal_entregas_reservadas to service_role;

create function public.hb_fiscal_reservar_entregas(
  p_cnpj text, p_operacao text, p_cooperado_id text, p_entrega_ids text[], p_referencia text
) returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if p_cnpj is null or p_cnpj !~ '^[0-9]{14}$'
    or p_operacao is null or p_operacao not in ('entrada', 'saida')
    or p_cooperado_id is null or length(p_cooperado_id) > 120
    or (p_operacao = 'entrada' and btrim(p_cooperado_id) = '')
    or (p_operacao = 'saida' and p_cooperado_id <> '')
    or p_referencia is null or p_referencia !~ '^hb-hom-[0-9a-f]{64}$'
    or coalesce(cardinality(p_entrega_ids), 0) not between 1 and 1000
    or cardinality(p_entrega_ids) <> (select count(distinct id) from unnest(p_entrega_ids) as ids(id))
    or exists (select 1 from unnest(p_entrega_ids) as ids(id) where btrim(id) = '' or length(id) > 120)
  then
    raise exception 'Reserva fiscal inválida' using errcode = '22023';
  end if;

  begin
    insert into public.hb_fiscal_entregas_reservadas
      (cnpj, ambiente, operacao, cooperado_id, entrega_id, referencia)
    select p_cnpj, 'homologacao', p_operacao, p_cooperado_id, id, p_referencia
    from unnest(p_entrega_ids) as ids(id)
    order by id;
  exception when unique_violation then
    -- O subbloco desfaz todas as inserções do lote em caso de colisão.
    return cardinality(p_entrega_ids) = (
      select count(*) from public.hb_fiscal_entregas_reservadas
      where cnpj = p_cnpj and ambiente = 'homologacao' and operacao = p_operacao
        and cooperado_id = p_cooperado_id and referencia = p_referencia
        and entrega_id = any(p_entrega_ids)
    );
  end;
  return true;
end;
$$;

revoke all on function public.hb_fiscal_reservar_entregas(text, text, text, text[], text)
  from public, anon, authenticated;
grant execute on function public.hb_fiscal_reservar_entregas(text, text, text, text[], text)
  to service_role;
