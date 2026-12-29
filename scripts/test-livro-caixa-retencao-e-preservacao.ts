import assert from "node:assert/strict";
import { emptyInitialData } from "../src/mock/data";
import { preservarLancamentosManuaisLivroCaixa } from "../src/services/livroCaixaPagamentoGuard";
import { criarLancamentoManual, lancarPagamentoCooperadoNoCaixa } from "../src/services/livroCaixaService";
import type { PagamentoCooperadoRegistro } from "../src/types";

const coop = "qa";
const local = criarLancamentoManual(emptyInitialData, coop, "credito", 35, "Crédito fictício", { id: "qa-manual" });
const antigo = { livroCaixa: [] };
const salvo = preservarLancamentosManuaisLivroCaixa(local, antigo);
assert.equal(salvo.livroCaixa?.[0]?.valor, 35);
const removido = preservarLancamentosManuaisLivroCaixa(
  { ...salvo, livroCaixaExcluidos: [{ id: "qa-manual", excluidoEm: "2026-12-01T12:00:00Z" }] },
  local
);
assert.equal(removido.livroCaixa?.length, 0);
assert.equal(removido.livroCaixaExcluidos?.length, 1);

const pagamento: PagamentoCooperadoRegistro = {
  id: "qa-pg", cooperativaId: coop, cooperadoId: "qa-membro", mesReferencia: "2026-10",
  valorBruto: 100, valorLiquido: 85, descontoCooperativa: 0,
  descontosExtras: [{ tipo: "manual", motivo: "Avulso QA", valor: 15 }],
  fichaIds: [], notaPedidoIds: [], status: "confirmado", pagoPor: "QA",
  pagoEm: "2026-10-31T12:00:00Z", createdAt: "2026-10-31T12:00:00Z",
};
const registrado = lancarPagamentoCooperadoNoCaixa(emptyInitialData, pagamento);
const reprocessado = lancarPagamentoCooperadoNoCaixa(registrado, pagamento);
const creditos = reprocessado.livroCaixa?.filter((linha) => linha.origem === "desconto_ficha");
assert.equal(creditos?.length, 1);
assert.equal(creditos[0].tipo, "credito");
assert.equal(creditos[0].valor, 15);
assert.equal(reprocessado.livroCaixa?.reduce((total, linha) =>
  total + (linha.tipo === "credito" ? linha.valor : -linha.valor), 0), -85);
console.log("PASS: snapshot antigo não apaga nem ressuscita lançamento e desconto avulso gera uma retenção.");

async function verificarPersistenciaHomologacao() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
  assert.equal(new URL(url).hostname, "ocyfzramxvxqbtkorubn.supabase.co");
  const { createClient } = await import("@supabase/supabase-js");
  const { randomInt } = await import("node:crypto");
  const { fetchOperacionalSync, uploadOperacionalSync } = await import("../src/lib/supabase/cooperativaSyncStorage");
  const sb = createClient(url, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
    auth: { persistSession: false },
    realtime: { transport: require("ws") },
  });
  const cnpj = "00000" + String(randomInt(100000000, 999999999));
  const bucket = sb.storage.from("hb-cooperativa-sync");
  assert.equal(await fetchOperacionalSync(sb, cnpj), null);

  const base = {
    updatedAt: new Date().toISOString(), arquivosMensais: [], pagamentosCooperado: [], fichaCorrida: [],
    mensalidades: [], descontos: [], comunicados: [], config: emptyInitialData.config,
  };
  try {
    assert.equal((await uploadOperacionalSync(sb, cnpj, { ...base, livroCaixa: local.livroCaixa })).ok, true);
    assert.equal((await uploadOperacionalSync(sb, cnpj, { ...base, livroCaixa: [] }, { existingOperacional: base })).ok, true);
    assert.equal((await fetchOperacionalSync(sb, cnpj))?.livroCaixa?.[0]?.valor, 35);
    assert.equal((await uploadOperacionalSync(sb, cnpj, {
      ...base, livroCaixaExcluidos: [{ id: "qa-manual", excluidoEm: new Date().toISOString() }],
    })).ok, true);
    assert.equal((await uploadOperacionalSync(sb, cnpj, { ...base, livroCaixa: local.livroCaixa })).ok, true);
    const reaberto = await fetchOperacionalSync(sb, cnpj);
    assert.equal(reaberto?.livroCaixa?.length, 0);
    assert.equal(reaberto?.livroCaixaExcluidos?.length, 1);
    console.log("PASS: Supabase de homologação preservou a gravação e a exclusão após reenvio antigo.");
  } finally {
    assert.ifError((await bucket.remove([cnpj + "/operacional.json"])).error);
  }
}

if (process.argv.includes("--homologacao")) {
  void verificarPersistenciaHomologacao().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}

