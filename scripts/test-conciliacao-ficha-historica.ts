import assert from "node:assert/strict";
import type { AppData, NotaPedido } from "../src/types";
import { emptyInitialData } from "../src/mock/data";
import { idEstavelFichaCorrida, rebuildFichasNota } from "../src/services/notaPedidoService";
import { calcularConciliacaoMensal } from "../src/services/conciliacaoMensalService";

const mes = "2026-08";
const nota = {
  id: "nota-historica", numeroNota: "2026-0001", cooperativaId: "coop", cooperadoId: "socio",
  instituicaoId: "escola", mesReferencia: mes, status: "pago", fotosEnviadasCount: 2,
  valorBruto: 100, valorLiquido: 95, valorDesconto: 5, percentualDescontoCooperativa: 5,
  itens: [{ produtoInstituicaoId: "p", produtoNome: "Melancia", unidade: "un", quantidade: 10, precoUnitario: 10, valorBruto: 100 }],
} as NotaPedido;
const data = { ...emptyInitialData, notasPedido: [nota] };
const ultima = rebuildFichasNota(data, nota).fichaCorrida[1];
assert.ok(ultima);
const sobrevivente = {
  ...ultima,
  id: idEstavelFichaCorrida(nota.id, nota.cooperadoId, { fotoIndex: 0 }),
};
const historico = {
  ...data,
  fichaCorrida: [sobrevivente],
  pagamentosCooperado: [{
    id: "pix", cooperadoId: nota.cooperadoId, cooperativaId: nota.cooperativaId,
    status: "confirmado", notaPedidoIds: [nota.id], fichaIds: [sobrevivente.id],
    pagoEm: "2026-09-10T12:00:00Z",
  }],
} as AppData;

const original = JSON.stringify(historico);
const entrega = (entrada: AppData) =>
  calcularConciliacaoMensal(entrada, mes, nota.cooperativaId).linhas.find(l => l.id === "entregas_ficha");
assert.equal(entrega(historico)?.valorB, 100);
assert.equal(entrega(historico)?.status, "ok");
assert.match(entrega(historico)?.detalhe ?? "", /recomposição histórica de R\$\s50,00/);
assert.equal(entrega({ ...historico, pagamentosCooperado: [] })?.status, "divergencia");
assert.equal(entrega({
  ...historico, fichaCorrida: [{ ...sobrevivente, itens: [{ ...sobrevivente.itens![0], quantidade: 3 }] }],
})?.status, "divergencia");
assert.equal(JSON.stringify(historico), original, "fichas e pagamentos permanecem intactos");
console.log("OK — recomposição respaldada, divergências sem prova e histórico intacto");
