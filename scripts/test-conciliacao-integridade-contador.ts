import assert from "node:assert/strict";
import { emptyInitialData } from "../src/mock/data";
import { calcularConciliacaoMensal, getDemonstrativoPagamentosMes } from "../src/services/conciliacaoMensalService";
import { uploadOperacionalSync } from "../src/lib/supabase/cooperativaSyncStorage";
import type { AppData, FichaCorrida, NotaPedido, PagamentoCooperadoRegistro } from "../src/types";

const coop = "cooperativa-teste";
const agosto = "2026-08";
const setembro = "2026-09";

const nota = (id: string): NotaPedido => ({
  id, cooperativaId: coop, mesReferencia: agosto, status: "pago", numeroNota: id,
  valorBruto: 100, valorDesconto: 5, valorLiquido: 95,
} as NotaPedido);

const ficha = (n: NotaPedido, valorBruto: number): FichaCorrida => ({
  id: `f-${n.id}`, notaPedidoId: n.id, cooperativaId: coop, mesReferencia: agosto,
  status: "pago", descricao: `Ficha ${n.id}`, valorBruto,
} as FichaCorrida);

const pix = {
  id: "pix-teste", cooperativaId: coop, status: "confirmado", mesReferencia: agosto,
  mesesReferencia: [agosto, setembro], pagoEm: "2026-10-02T11:00:00Z",
  valorBruto: 200, valorLiquido: 190, descontoCooperativa: 10, notaPedidoIds: ["n1", "n2"],
} as PagamentoCooperadoRegistro;

const n1 = nota("n1");
const n2 = nota("n2");
const data: AppData = {
  ...emptyInitialData,
  notasPedido: [n1, n2],
  fichaCorrida: [ficha(n1, 90), ficha(n2, 110)],
  pagamentosCooperado: [pix],
};

async function main() {
  const agostoCalculado = calcularConciliacaoMensal(data, agosto, coop);
  const entregas = agostoCalculado.linhas.find((l) => l.id === "entregas_ficha");
  assert.equal(entregas?.diferenca, 0);
  assert.equal(entregas?.status, "divergencia", "dois erros de valor não se anulam");
  assert.match(entregas?.detalhe ?? "", /2 com bruto diferente/);
  assert.equal(agostoCalculado.kpis.totalPagoCooperados, 0);
  assert.equal(getDemonstrativoPagamentosMes(data, agosto, coop).length, 0);
  assert.equal(getDemonstrativoPagamentosMes(data, setembro, coop).length, 0);
  assert.equal(getDemonstrativoPagamentosMes(data, "2026-10", coop).length, 1);

  const outubro = calcularConciliacaoMensal(data, "2026-10", coop);
  const caixa = outubro.linhas.find((l) => l.id === "pagamentos_caixa");
  assert.equal(caixa?.diferenca, 200);
  assert.equal(caixa?.status, "divergencia", "lançamento ausente continua visível");
  const caixaGravado = calcularConciliacaoMensal({
    ...data,
    livroCaixa: [{
      cooperativaId: coop, data: "2026-10-02", mesReferencia: agosto,
      tipo: "debito", origem: "pagamento_cooperado", origemId: "pg_caixa_pix-teste", valor: 200,
    } as AppData["livroCaixa"][number]],
  }, "2026-10", coop).linhas.find((l) => l.id === "pagamentos_caixa");
  assert.equal(caixaGravado?.status, "ok", "compara bruto com bruto no mês do pagamento");

  const resultado = await uploadOperacionalSync({} as never, "00000000000000", {
    fichaCorrida: [ficha(n1, 40), ficha(n1, 60)],
  } as never);
  assert.equal(resultado.ok, false, "gravação conflitante é recusada antes de acessar o banco");
  console.log("OK — valores por nota, PIX por data, lançamento ausente e colisão de IDs");
}

void main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
