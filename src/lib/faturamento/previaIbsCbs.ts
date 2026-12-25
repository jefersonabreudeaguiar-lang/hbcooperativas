import { calcularIbsCbsIntegral, type PerfilProdutoFiscal } from "./perfilProdutoFiscal";
import { resumirItensRascunho, type montarRascunhoNfe } from "./rascunhoNfe";

export function montarPreviaIbsCbs(
  rascunho: ReturnType<typeof montarRascunhoNfe>,
  perfis: ReadonlyMap<string, PerfilProdutoFiscal | null>,
  ano: string,
) {
  const pendencias = new Set<string>();
  const itens = resumirItensRascunho(rascunho.itens).flatMap(item => {
    const perfil = perfis.get(item.produtoId);
    if (!perfil || perfil.anoAliquotas !== ano) {
      pendencias.add("Revise as alíquotas vigentes de " + item.produto + ".");
      return [];
    }
    const quantidade = Number(item.quantidade.toFixed(4));
    if (Math.abs(item.quantidade - quantidade) > 1e-8 ||
        Math.round(quantidade * item.precoUnitario * 100) !== item.centavos) {
      pendencias.add("Revise a quantidade ou o arredondamento de " + item.produto + ".");
      return [];
    }
    try {
      return [{ ...item, quantidade, perfil, tributos: calcularIbsCbsIntegral(item.centavos, perfil, ano) }];
    } catch {
      pendencias.add("O cálculo de IBS/CBS do perfil de " + item.produto + " precisa de revisão.");
      return [];
    }
  });
  if (pendencias.size || !itens.length) return { pendencias: [...pendencias], totais: null };
  const totais = itens.reduce((total, item) => ({
    ibsCentavos: total.ibsCentavos + Math.round(item.tributos.ibs_valor_total * 100),
    cbsCentavos: total.cbsCentavos + Math.round(item.tributos.cbs_valor * 100),
  }), { ibsCentavos: 0, cbsCentavos: 0 });
  return { pendencias: [], totais, itens };
}
