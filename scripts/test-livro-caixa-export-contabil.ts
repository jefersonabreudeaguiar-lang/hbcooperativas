/**
 * Regressão: pacote contábil do livro caixa (CSV/ZIP).
 * Uso: npx tsx scripts/test-livro-caixa-export-contabil.ts
 */
import assert from "node:assert/strict";
import type { AppData, FichaCorrida, LivroCaixaLancamento, NotaPedido, PagamentoCooperadoRegistro } from "../src/types/index.ts";
import {
  buildLivroCaixaPacoteContabil,
  naturezaMovimentoLivroCaixa,
  resolverLancamentosExport,
} from "../src/services/livroCaixaExportContabil.ts";
import {
  buildPlanilhaLinhas,
  saldoCorridoFinalPlanilha,
} from "../src/services/livroCaixaPlanilha.ts";
import {
  lancarPagamentoCooperadoNoCaixa,
  reconciliarLivroCaixaContabilCooperativa,
} from "../src/services/livroCaixaService.ts";

const COOP = "coop-1";
const COOPERADO = "coop-user-1";

function baseData(partial: Partial<AppData>): AppData {
  return {
    cooperativas: [{ id: COOP, nome: "Coop Teste", cnpj: "62351750000165", createdAt: "", updatedAt: "" }],
    users: [],
    cooperados: [
      {
        id: COOPERADO,
        cooperativaId: COOP,
        nomeCompleto: "Cleito Teste",
        cpfCnpj: "12345678901",
        telefone: "",
        endereco: "",
        comunidade: "",
        cafDap: "",
        chavePix: "",
        banco: "",
        agencia: "",
        conta: "",
        status: "ativo",
      },
    ],
    mensalidades: [],
    cotas: [],
    instituicoes: [],
    produtosInstituicao: [],
    notasPedido: partial.notasPedido ?? [],
    fichaCorrida: partial.fichaCorrida ?? [],
    pagamentosCooperado: partial.pagamentosCooperado ?? [],
    arquivosMensais: [],
    ajustesFichaMes: [],
    entregas: [],
    descontos: [],
    valoresAvulsosReceber: [],
    pagamentos: [],
    financeiro: [],
    comunicados: [],
    reclamacoes: [],
    votacaoPautas: [],
    votacaoVotos: [],
    propriedades: [],
    veiculos: [],
    fechamentos: [],
    livroCaixa: [],
    prestacoesContas: [],
    auditLog: [],
    config: { descontoPadraoCooperativa: 5 },
  };
}

const pagamento: PagamentoCooperadoRegistro = {
  id: "pg_test_1",
  cooperativaId: COOP,
  cooperadoId: COOPERADO,
  mesReferencia: "2026-09",
  valorBruto: 1000,
  descontoCooperativa: 50,
  descontosExtras: [
    { tipo: "mensalidade", motivo: "Mensalidade app", valor: 14.9 },
    { tipo: "conta_coop", motivo: "Compra HB Créditos — mercado", valor: 100 },
  ],
  valorLiquido: 835.1,
  fichaIds: ["f1"],
  notaPedidoIds: ["n1"],
  status: "confirmado",
  pagoPor: "Responsável",
  pagoEm: "2026-09-15T14:00:00.000Z",
  createdAt: "2026-09-15T14:00:00.000Z",
  updatedAt: "2026-09-15T14:00:00.000Z",
};

let data = baseData({
  fichaCorrida: [
    {
      id: "f1",
      cooperativaId: COOP,
      cooperadoId: COOPERADO,
      notaPedidoId: "n1",
      mesReferencia: "2026-09",
      dataLancamento: "2026-09-10",
      descricao: "Entrega teste",
      valorBruto: 1000,
      descontos: 50,
      valorLiquido: 950,
      status: "pago",
    } as FichaCorrida,
  ],
  notasPedido: [
    {
      id: "n1",
      cooperativaId: COOP,
      mesReferencia: "2026-09",
      status: "conferida",
    } as NotaPedido,
  ],
  pagamentosCooperado: [pagamento],
});

data = lancarPagamentoCooperadoNoCaixa(data, pagamento);
data = reconciliarLivroCaixaContabilCooperativa(data, COOP);

assert.equal(naturezaMovimentoLivroCaixa("taxa_cooperativa"), "retencao_ficha");
assert.equal(naturezaMovimentoLivroCaixa("pagamento_cooperado"), "movimento_caixa");

const pacote = buildLivroCaixaPacoteContabil(data, COOP, "Coop Teste", "62351750000165", {
  modo: "mes",
  mesReferencia: "2026-09",
});

assert.equal(pacote.files.length, 7);
const livro = pacote.files.find((f) => f.name === "02_LIVRO_CAIXA.csv")!.content;
assert.ok(livro.includes("Retenção ficha"), "deve marcar natureza retenção");
assert.ok(livro.includes("Cleito Teste"), "deve incluir cooperado");
assert.ok(livro.includes("12345678901"), "deve incluir CPF");

const eventos = pacote.files.find((f) => f.name === "03_EVENTOS_PAGAMENTO.csv")!.content;
assert.ok(eventos.includes("OK"), "check bruto = líquido + retenções");
assert.ok(eventos.includes("100.00"), "HB na aba eventos");

const baixa = data.livroCaixa!.find(l => l.origem === "pagamento_cooperado")!;
const retencaoLegada: LivroCaixaLancamento = {
  ...baixa, id: "retencao-legada", origemId: "pg_desc_pg_test_1_7_manual",
  origem: "desconto_ficha", tipo: "credito", valor: 20, historico: "Retenção histórica",
};
const ajuste: LivroCaixaLancamento = {
  ...retencaoLegada, id: "ajuste-retencao", origemId: "pg_desc_pg_test_1_0_conciliacao",
  tipo: "debito", historico: "Ajuste de retenção após conciliação",
};
const corrigido = buildLivroCaixaPacoteContabil(
  { ...data, livroCaixa: [...data.livroCaixa!, retencaoLegada, ajuste] },
  COOP, "Coop Teste", "62351750000165", { modo: "mes", mesReferencia: "2026-09" },
);
const capaCorrigida = corrigido.files.find(f => f.name === "01_CAPA.csv")!.content;
assert.match(capaCorrigida, /Saldo final corrido \(R\$\).*?-835\.10/);
assert.match(capaCorrigida, /Saldo caixa efetivo referência \(R\$\).*?-835\.10/);
assert.match(corrigido.files.find(f => f.name === "02_LIVRO_CAIXA.csv")!.content, /Ajuste de retenção/);
assert.match(corrigido.files.find(f => f.name === "03_EVENTOS_PAGAMENTO.csv")!.content, /OK.*164\.90/);
assert.match(corrigido.files.find(f => f.name === "04_RETENCOES_E_HB.csv")!.content, /Ajustes de retenção.*-20\.00/);

const pagamentoDeOutraCompetencia = {
  ...pagamento,
  id: "pg_test_2",
  mesReferencia: "2026-08",
  descontosExtras: [],
  valorLiquido: 950,
  fichaIds: [],
  notaPedidoIds: [],
  pagoEm: "2026-10-02T14:00:00.000Z",
};
data = lancarPagamentoCooperadoNoCaixa(data, pagamentoDeOutraCompetencia);
const agosto = resolverLancamentosExport(data, COOP, { modo: "mes", mesReferencia: "2026-08" });
const outubro = resolverLancamentosExport(data, COOP, { modo: "mes", mesReferencia: "2026-10" });
assert.equal(agosto.lancamentos.length, 0);
assert.ok(outubro.lancamentos.length > 0);
assert.ok(outubro.lancamentos.every(l => l.data === "2026-10-02" && l.mesReferencia === "2026-08"));
const linhasOutubro = buildPlanilhaLinhas(outubro.lancamentos, outubro.saldoInicial);
assert.equal(saldoCorridoFinalPlanilha(linhasOutubro, outubro.saldoInicial), -1785.1);
assert.equal(resolverLancamentosExport(data, "outra-cooperativa", { modo: "mes", mesReferencia: "2026-10" }).lancamentos.length, 0);

console.log("test-livro-caixa-export-contabil: OK");
