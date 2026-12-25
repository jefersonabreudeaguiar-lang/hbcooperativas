-- Após as migrações fiscais, execute em um banco de teste. Todo dado é revertido.
begin;
set local role service_role;

do $$
declare
  cnpj_a text := '00000000000000';
  cnpj_b text := '00000000000001';
  ref_a text := 'hb-sim-' || repeat('a', 64);
  ref_b text := 'hb-sim-' || repeat('b', 64);
  ref_c text := 'hb-sim-' || repeat('c', 64);
  hash_a text := repeat('1', 64);
  hash_b text := repeat('2', 64);
  resposta jsonb;
begin
  insert into public.hb_fiscal_numeracao (cnpj, ambiente, serie, numero_inicial, liberada_em)
  values (cnpj_a, 'simulacao', 2, 120, now()), (cnpj_b, 'simulacao', 2, 120, now()),
         (cnpj_a, 'producao', 2, 120, null);

  assert public.hb_fiscal_reservar_numeracao(cnpj_a, 'producao', 'saida', '', array['a'],
    'hb-prd-' || repeat('a', 64), 2, 120, hash_a)->>'estado' = 'bloqueada';
  if (now() at time zone 'America/Fortaleza')::date < date '2027-01-01' then
    update public.hb_fiscal_numeracao set liberada_em = now() where cnpj = cnpj_a and ambiente = 'producao';
    assert public.hb_fiscal_reservar_numeracao(cnpj_a, 'producao', 'saida', '', array['a'],
      'hb-prd-' || repeat('a', 64), 2, 120, hash_a)->>'estado' = 'bloqueada';
  end if;
  assert public.hb_fiscal_reservar_numeracao(cnpj_a, 'simulacao', 'saida', '', array['a'],
    ref_a, 3, 120, hash_a)->>'estado' = 'numeracao_divergente';
  assert public.hb_fiscal_reservar_numeracao(cnpj_a, 'simulacao', 'saida', '', array['a'],
    ref_a, 2, 119, hash_a)->>'estado' = 'numeracao_divergente';
  assert public.hb_fiscal_reservar_numeracao(cnpj_a, 'simulacao', 'saida', '', array['a','b'],
    ref_a, 2, 120, hash_a)->>'estado' = 'reservada';
  resposta := public.hb_fiscal_reservar_numeracao(cnpj_a, 'simulacao', 'saida', '', array['b','a'],
    ref_a, 2, 121, hash_a);
  assert resposta = '{"estado":"consultar","serie":2,"numero":120}'::jsonb;
  assert public.hb_fiscal_reservar_numeracao(cnpj_a, 'simulacao', 'saida', '', array['a','b'],
    ref_a, 2, 120, hash_b)->>'estado' = 'conflito';
  assert public.hb_fiscal_reservar_numeracao(cnpj_a, 'simulacao', 'saida', '', array['a'],
    ref_a, 2, 120, hash_a)->>'estado' = 'conflito';
  assert public.hb_fiscal_reservar_numeracao(cnpj_a, 'simulacao', 'saida', '', array['c','b'],
    ref_b, 2, 121, hash_b)->>'estado' = 'conflito';
  assert public.hb_fiscal_reservar_numeracao(cnpj_a, 'simulacao', 'entrada', 'cooperado-a', array['a'],
    ref_b, 2, 120, hash_b)->>'estado' = 'conflito';
  assert public.hb_fiscal_reservar_numeracao(cnpj_a, 'simulacao', 'saida', '', array['c'],
    ref_b, 2, 121, hash_b)->>'estado' = 'reservada';
  assert public.hb_fiscal_reservar_numeracao(cnpj_b, 'simulacao', 'saida', '', array['a'],
    ref_c, 2, 120, hash_b)->>'estado' = 'reservada';
  assert not has_function_privilege('authenticated',
    'public.hb_fiscal_reservar_numeracao(text,text,text,text,text[],text,integer,integer,text)', 'EXECUTE');
  assert not has_table_privilege('authenticated', 'public.hb_fiscal_numeracao', 'SELECT');
end;
$$;

rollback;
