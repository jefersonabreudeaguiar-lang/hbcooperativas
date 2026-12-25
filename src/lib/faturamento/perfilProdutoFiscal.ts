export const camposPerfilProduto = [
  ["ncm", "NCM", 8], ["cfop", "CFOP", 4], ["origem", "Origem da mercadoria", 1],
  ["icms", "CST ou CSOSN do ICMS", 3], ["pis", "CST do PIS", 2], ["cofins", "CST da COFINS", 2],
  ["cstIbsCbs", "CST de IBS/CBS", 3], ["classeIbsCbs", "Classificação tributária de IBS/CBS", 6],
] as const;

export const camposAliquotas = [
  ["anoAliquotas", "Ano de vigência das alíquotas", 4],
  ["aliquotaIbsUf", "IBS estadual (%)", 8],
  ["aliquotaIbsMunicipal", "IBS municipal (%)", 8],
  ["aliquotaCbs", "CBS (%)", 8],
] as const;

type CampoAliquota = typeof camposAliquotas[number][0];
export type PerfilProdutoFiscal = Record<typeof camposPerfilProduto[number][0], string> &
  Partial<Record<CampoAliquota, string>>;

export function validarPerfilProdutoFiscal(entrada: unknown, operacao: "entrada" | "saida"): PerfilProdutoFiscal | null {
  if (!entrada || typeof entrada !== "object" || Array.isArray(entrada)) return null;
  const dados = entrada as Partial<Record<keyof PerfilProdutoFiscal, unknown>>;
  const campos = camposPerfilProduto.map(([campo]) => {
    const valor = dados[campo];
    return [campo, typeof valor === "string" ? valor.trim() : ""] as const;
  });
  const perfil = Object.fromEntries(campos) as PerfilProdutoFiscal;
  const cfop = operacao === "entrada" ? /^[123]\d{3}$/ : /^[567]\d{3}$/;
  if (!/^\d{8}$/.test(perfil.ncm) || !cfop.test(perfil.cfop) || !/^[0-8]$/.test(perfil.origem) ||
      !/^\d{2,3}$/.test(perfil.icms) || !/^\d{2}$/.test(perfil.pis) || !/^\d{2}$/.test(perfil.cofins) ||
      !/^\d{3}$/.test(perfil.cstIbsCbs) || !/^\d{6}$/.test(perfil.classeIbsCbs) ||
      !perfil.classeIbsCbs.startsWith(perfil.cstIbsCbs)) return null;
  const aliquotas = camposAliquotas.map(([campo]) => {
    const valor = dados[campo];
    return typeof valor === "string" ? valor.trim().replace(",", ".") : valor === undefined ? "" : null;
  });
  if (aliquotas.every(valor => valor === "")) return perfil;
  const [ano, ...percentuais] = aliquotas;
  if (!ano || !/^20\d{2}$/.test(ano) || percentuais.some(valor => valor === null ||
      !/^\d{1,3}(?:\.\d{1,4})?$/.test(valor) || Number(valor) > 100)) return null;
  for (const [indice, [campo]] of camposAliquotas.entries()) {
    const valor = aliquotas[indice];
    if (valor !== null) perfil[campo] = valor;
  }
  return perfil;
}

export function calcularIbsCbsIntegral(baseCentavos: number, perfil: PerfilProdutoFiscal, anoEmissao: string) {
  if (!Number.isSafeInteger(baseCentavos) || baseCentavos <= 0 || perfil.anoAliquotas !== anoEmissao ||
      perfil.cstIbsCbs !== "000" || perfil.classeIbsCbs !== "000001") {
    throw Error("O perfil precisa de alíquotas vigentes e de uma regra de cálculo compatível.");
  }
  function imposto(percentual: string | undefined) {
    if (percentual === undefined || !/^\d{1,3}(?:\.\d{1,4})?$/.test(percentual) || Number(percentual) > 100) {
      throw Error("Cadastre as três alíquotas de IBS/CBS no perfil fiscal do produto.");
    }
    const [inteira, decimal = ""] = percentual.split(".");
    const partesPorMilhao = BigInt(inteira + decimal.padEnd(4, "0"));
    const centavos = (BigInt(baseCentavos) * partesPorMilhao + BigInt(500_000)) / BigInt(1_000_000);
    return { aliquota: Number(percentual), centavos };
  }
  const uf = imposto(perfil.aliquotaIbsUf);
  const municipal = imposto(perfil.aliquotaIbsMunicipal);
  const cbs = imposto(perfil.aliquotaCbs);
  return {
    ibs_cbs_base_calculo: baseCentavos / 100,
    ibs_uf_aliquota: uf.aliquota, ibs_uf_valor: Number(uf.centavos) / 100,
    ibs_mun_aliquota: municipal.aliquota, ibs_mun_valor: Number(municipal.centavos) / 100,
    ibs_valor_total: Number(uf.centavos + municipal.centavos) / 100,
    cbs_aliquota: cbs.aliquota, cbs_valor: Number(cbs.centavos) / 100,
  };
}
