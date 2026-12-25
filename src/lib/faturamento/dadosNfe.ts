import { montarCabecalhoNfe } from "./cabecalhoNfe";
import { montarItensNfe } from "./itensNfe";
import type { PerfilProdutoFiscal } from "./perfilProdutoFiscal";
import { montarPreviaIbsCbs } from "./previaIbsCbs";
import type { montarRascunhoNfe } from "./rascunhoNfe";

export function montarDadosNfe(
  cnpj: string,
  operacao: "entrada" | "saida",
  emitente: Parameters<typeof montarCabecalhoNfe>[2],
  contraparte: Parameters<typeof montarCabecalhoNfe>[3],
  modelo: unknown,
  rascunho: ReturnType<typeof montarRascunhoNfe>,
  perfis: ReadonlyMap<string, PerfilProdutoFiscal | null>,
  ano: string,
  condicoes: unknown,
) {
  const dados = condicoes as Record<string, unknown> | null;
  if (dados?.frete !== "9" || (dados.pagamento !== "18" && dados.pagamento !== "90")) {
    throw Error("Confirme a modalidade sem frete e selecione a forma de pagamento da operação.");
  }
  const cabecalho = montarCabecalhoNfe(cnpj, operacao, emitente, contraparte, modelo);
  const previa = montarPreviaIbsCbs(rascunho, perfis, ano);
  const items = montarItensNfe(previa, operacao, cabecalho.local_destino, rascunho.totalCentavos);
  const total = rascunho.totalCentavos / 100;
  return {
    ...cabecalho, items, valor_produtos: total, valor_total: total, modalidade_frete: 9,
    formas_pagamento: [{ forma_pagamento: dados.pagamento, valor_pagamento: dados.pagamento === "90" ? 0 : total }],
  };
}
