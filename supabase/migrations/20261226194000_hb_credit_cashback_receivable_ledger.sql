-- Conversão de cashback é um movimento do extrato sem venda HB associada.
alter table public.hb_credit_ledger_entries alter column transaction_id drop not null;
alter table public.hb_credit_ledger_entries
  add constraint hb_credit_ledger_transaction_required
  check (
    transaction_id is not null or
    (entry_type = 'CASHBACK_TO_RECEIVABLE' and coalesce(metadata->>'projetar_na_ficha', '') = 'true')
  );

create index if not exists hb_credit_ledger_cashback_receivable_idx
  on public.hb_credit_ledger_entries (cooperative_cnpj, created_at, id)
  where entry_type = 'CASHBACK_TO_RECEIVABLE';

create or replace function public.hb_credit_cashback_to_receivable_v2(
  p_cooperative_cnpj text,
  p_cooperado_id text,
  p_mes_referencia text,
  p_actor_user_id text,
  p_valor_avulso_id text
)
returns jsonb
language plpgsql
as $$
declare
  v_account_id uuid;
  v_available bigint;
  v_disponivel bigint;
  v_ledger_id uuid;
  v_existing bigint;
begin
  if coalesce(p_valor_avulso_id, '') !~ '^var_cb_[a-zA-Z0-9_-]{1,80}$' then
    return jsonb_build_object('ok', false, 'error', 'valor_avulso_id_obrigatorio');
  end if;

  select b.available_cents, a.id, a.limit_released_cents - a.amount_used_cents
  into v_available, v_account_id, v_disponivel
  from public.hb_credit_cashback_balances b
  join public.hb_credit_accounts a
    on a.cooperative_cnpj = b.cooperative_cnpj and a.cooperado_id = b.cooperado_id
  where b.cooperative_cnpj = p_cooperative_cnpj
    and b.cooperado_id = p_cooperado_id
  for update of b;

  if v_account_id is null then
    return jsonb_build_object('ok', false, 'error', 'conta_nao_encontrada');
  end if;

  select (metadata->>'amount_cents')::bigint
  into v_existing
  from public.hb_credit_ledger_entries
  where cooperative_cnpj = p_cooperative_cnpj
    and account_id = v_account_id
    and entry_type = 'CASHBACK_TO_RECEIVABLE'
    and metadata->>'valor_avulso_id' = p_valor_avulso_id
  limit 1;

  if v_existing is not null then
    return jsonb_build_object(
      'ok', true,
      'amount_cents', v_existing,
      'idempotent', true
    );
  end if;

  if coalesce(v_available, 0) <= 0 then
    return jsonb_build_object('ok', false, 'error', 'sem_cashback');
  end if;

  update public.hb_credit_cashback_balances
  set available_cents = 0,
      updated_at = now()
  where cooperative_cnpj = p_cooperative_cnpj
    and cooperado_id = p_cooperado_id;

  v_ledger_id := gen_random_uuid();
  insert into public.hb_credit_ledger_entries (
    id, cooperative_cnpj, account_id, entry_type, amount_cents,
    direction, balance_reference_cents, metadata
  ) values (
    v_ledger_id,
    p_cooperative_cnpj,
    v_account_id,
    'CASHBACK_TO_RECEIVABLE',
    v_available,
    'debit',
    v_disponivel,
    jsonb_build_object(
      'memo', 'Cashback HB Crédito — valor a receber',
      'mes_referencia', p_mes_referencia,
      'valor_avulso_id', p_valor_avulso_id,
      'amount_cents', v_available,
      'projetar_na_ficha', true
    )
  );

  insert into public.hb_credit_audit_log (
    cooperative_cnpj, actor, action, resource_type, resource_id, metadata
  ) values (
    p_cooperative_cnpj,
    p_actor_user_id,
    'CASHBACK_TO_RECEIVABLE',
    'cooperado',
    p_cooperado_id,
    jsonb_build_object(
      'mes_referencia', p_mes_referencia,
      'amount_cents', v_available,
      'valor_avulso_id', p_valor_avulso_id
    )
  );

  return jsonb_build_object('ok', true, 'amount_cents', v_available);
end;
$$;

revoke execute on function public.hb_credit_cashback_to_receivable_v2(text, text, text, text, text)
  from public, anon, authenticated;
grant execute on function public.hb_credit_cashback_to_receivable_v2(text, text, text, text, text)
  to service_role;
