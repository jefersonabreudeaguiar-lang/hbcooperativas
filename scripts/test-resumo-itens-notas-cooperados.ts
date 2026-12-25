import assert from "node:assert/strict";
import { resumirItensNotasFiscaisCooperado } from "../src/services/contadorRelatorioService";

const item = {
  produtoInstituicaoId: "contrato-a", produtoNome: "Cheiro-verde", unidade: "mç",
  quantidade: 0.333, precoUnitario: 10, valorBruto: 3.33,
};
const itens = Object.freeze([
  Object.freeze(item),
  Object.freeze({ ...item, quantidade: 0.333, valorBruto: 3.33 }),
  Object.freeze({ ...item, produtoInstituicaoId: "contrato-b", produtoNome: " CHEIRO-VERDE ", unidade: "MC",
    quantidade: 2, precoUnitario: 12, valorBruto: 24 }),
  Object.freeze({ ...item, unidade: "kg", quantidade: 1, valorBruto: 10 }),
  Object.freeze({ ...item, unidade: "caixa", quantidade: 1, valorBruto: 10 }),
]);
const resumidos = resumirItensNotasFiscaisCooperado(itens);
assert.equal(resumidos.length, 3, "unidades diferentes permanecem separadas");
const maco = resumidos.find(linha => linha.unidade === "mç");
assert.equal(maco?.quantidade, 2.666);
assert.equal(maco?.valorBruto, 30.66);
assert.equal(maco?.precoUnitario, 30.66 / 2.666);
assert.equal(resumirItensNotasFiscaisCooperado([]).length, 0);
assert.equal(itens[0].quantidade, 0.333);
console.log("OK — resumo por produto e unidade preserva quantidades e valores");
