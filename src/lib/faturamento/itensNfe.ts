import type { montarPreviaIbsCbs } from "./previaIbsCbs";

export function montarItensNfe(
  previa: ReturnType<typeof montarPreviaIbsCbs>,
  operacao: "entrada" | "saida",
  localDestino: 1 | 2,
  totalCentavos: number,
) {
  if (!previa.totais || !previa.itens || previa.itens.length > 990 ||
      previa.itens.reduce((total, item) => total + item.centavos, 0) !== totalCentavos) {
    throw Error("Confira os itens, o total e os cálculos fiscais da seleção.");
  }
  const prefixoCfop = operacao === "entrada" ? localDestino : localDestino + 4;
  return previa.itens.map((item, indice) => {
    const { perfil } = item;
    if (!perfil.cfop.startsWith(String(prefixoCfop)) || perfil.icms !== "40" ||
        !["07", "08"].includes(perfil.pis) || !["07", "08"].includes(perfil.cofins) ||
        !item.produtoId || item.produtoId.length > 60 || item.produto.length > 120 ||
        item.unidade.length > 6) {
      throw Error("Revise o enquadramento fiscal ou os dados de " + item.produto + ".");
    }
    return {
      numero_item: indice + 1,
      codigo_produto: item.produtoId,
      descricao: item.produto,
      codigo_ncm: perfil.ncm,
      cfop: perfil.cfop,
      unidade_comercial: item.unidade,
      quantidade_comercial: item.quantidade,
      valor_unitario_comercial: item.precoUnitario,
      valor_bruto: item.centavos / 100,
      unidade_tributavel: item.unidade,
      quantidade_tributavel: item.quantidade,
      valor_unitario_tributavel: item.precoUnitario,
      inclui_no_total: 1,
      icms_origem: perfil.origem,
      icms_situacao_tributaria: perfil.icms,
      pis_situacao_tributaria: perfil.pis,
      cofins_situacao_tributaria: perfil.cofins,
      ibs_cbs_situacao_tributaria: perfil.cstIbsCbs,
      ibs_cbs_classificacao_tributaria: perfil.classeIbsCbs,
      ...item.tributos,
    };
  });
}
