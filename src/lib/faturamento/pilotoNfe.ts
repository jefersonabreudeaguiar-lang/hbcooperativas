import { resumirItensRascunho, type montarRascunhoNfe } from "./rascunhoNfe";
import type { PerfilContraParte } from "./perfilContraParte";
import { calcularIbsCbsIntegral, type PerfilProdutoFiscal } from "./perfilProdutoFiscal";

export const cnpjPilotoNfe = "62351750000165";
export type OperacaoPiloto = "entrada" | "saida";
const prefixoPiloto = "80f5917a-1f53-478d-ad20-d0bd0025c";
const entregaSegundoCooperado = prefixoPiloto + "012";
const entregaComPerfil = prefixoPiloto + "013";
const duasEntregas = [prefixoPiloto + "010", prefixoPiloto + "011"];
const selecoesPiloto = [
  { operacao: "entrada", pessoaId: prefixoPiloto + "001", entregaIds: duasEntregas },
  { operacao: "saida", pessoaId: prefixoPiloto + "002", entregaIds: duasEntregas },
  { operacao: "saida", pessoaId: prefixoPiloto + "002", entregaIds: [prefixoPiloto + "014"] },
  { operacao: "entrada", pessoaId: prefixoPiloto + "004", entregaIds: [entregaSegundoCooperado] },
  { operacao: "entrada", pessoaId: prefixoPiloto + "005", entregaIds: [entregaComPerfil] },
] as const;

export function listarSelecoesPilotoNfe(cnpj: string) {
  return cnpj === cnpjPilotoNfe ? selecoesPiloto : [];
}

export function exigePerfilNoPiloto(entregaIds: readonly string[]) {
  return entregaIds.includes(entregaComPerfil);
}

export function selecaoPilotoNfe(operacao: OperacaoPiloto, mes: string, pessoaId: string, ids: readonly string[]) {
  return mes === "2026-12" && selecoesPiloto.some(selecao =>
    selecao.operacao === operacao && selecao.pessoaId === pessoaId &&
    selecao.entregaIds.length === ids.length && selecao.entregaIds.every(id => ids.includes(id)));
}

export function montarNotaPilotoDasEntregas(cnpj: string, operacao: OperacaoPiloto, rascunho: ReturnType<typeof montarRascunhoNfe>) {
  const nota = montarNotaPiloto(cnpj, operacao);
  const linhas = resumirItensRascunho(rascunho.itens);
  if (linhas.length !== 1 || rascunho.itens.some(item => item.produtoId !== prefixoPiloto + "003" || item.unidade !== "KG")) {
    throw new Error("Produtos fora do perfil fiscal do piloto.");
  }
  const [linha] = linhas;
  if (Math.round(linha.quantidade * linha.precoUnitario * 100) !== linha.centavos ||
      linha.centavos !== rascunho.totalCentavos) throw new Error("Revise o arredondamento dos produtos do piloto.");
  const valor = linha.centavos / 100;
  const ibs = Math.round(linha.centavos / 1000) / 100;
  const cbs = Math.round(linha.centavos * 9 / 1000) / 100;
  return {
    ...nota,
    cpf_destinatario: operacao === "entrada" && rascunho.entregaIds.includes(entregaSegundoCooperado)
      ? "11144477735" : nota.cpf_destinatario,
    valor_total: valor,
    valor_produtos: valor,
    items: [{
      ...nota.items[0],
      descricao: linha.produto,
      quantidade_comercial: linha.quantidade,
      quantidade_tributavel: linha.quantidade,
      valor_unitario_comercial: linha.precoUnitario,
      valor_unitario_tributavel: linha.precoUnitario,
      valor_bruto: valor,
      ibs_cbs_base_calculo: valor,
      ibs_uf_valor: ibs,
      ibs_valor_total: ibs,
      cbs_valor: cbs,
    }],
  };
}

export function aplicarPerfisNaNotaPiloto(
  nota: ReturnType<typeof montarNotaPilotoDasEntregas>,
  contraparte: PerfilContraParte & { documento: string },
  produto: PerfilProdutoFiscal,
) {
  // Esta combinação corresponde ao cálculo já autorizado no cenário sintético de 2026.
  if (contraparte.uf !== "PA" || contraparte.indicadorIe !== "9" ||
      !/^(1|5)\d{3}$/.test(produto.cfop) || produto.ncm !== "07099300" || produto.origem !== "0" ||
      produto.icms !== "40" || produto.pis !== "07" || produto.cofins !== "07" ||
      produto.cstIbsCbs !== "000" || produto.classeIbsCbs !== "000001") {
    throw Error("O perfil precisa de regras de cálculo ainda não configuradas para o piloto.");
  }
  return {
    ...nota,
    cpf_destinatario: contraparte.documento.length === 11 ? contraparte.documento : undefined,
    cnpj_destinatario: contraparte.documento.length === 14 ? contraparte.documento : undefined,
    logradouro_destinatario: contraparte.logradouro,
    numero_destinatario: contraparte.numero,
    bairro_destinatario: contraparte.bairro,
    municipio_destinatario: contraparte.municipio,
    codigo_municipio_destinatario: undefined,
    uf_destinatario: contraparte.uf,
    cep_destinatario: contraparte.cep,
    inscricao_estadual_destinatario: contraparte.inscricaoEstadual || undefined,
    items: nota.items.map(item => ({ ...item,
      ...calcularIbsCbsIntegral(Math.round(item.valor_bruto * 100), produto, nota.data_emissao.slice(0, 4)),
      codigo_ncm: produto.ncm, cfop: produto.cfop,
      icms_origem: produto.origem, icms_situacao_tributaria: produto.icms,
      pis_situacao_tributaria: produto.pis, cofins_situacao_tributaria: produto.cofins,
      ibs_cbs_situacao_tributaria: produto.cstIbsCbs, ibs_cbs_classificacao_tributaria: produto.classeIbsCbs })),
  };
}

export function montarNotaPiloto(cnpj: string, operacao: OperacaoPiloto, agora = new Date()) {
  if (cnpj !== cnpjPilotoNfe) throw new Error("Emitente fora do piloto.");
  const entrada = operacao === "entrada";
  return {
    cnpj_emitente: cnpj,
    tipo_documento: entrada ? 0 : 1,
    natureza_operacao: entrada ? "Entrada de teste" : "Saída de teste",
    data_emissao: agora.toISOString(),
    local_destino: 1,
    finalidade_emissao: 1,
    consumidor_final: entrada ? 0 : 1,
    presenca_comprador: 1,
    nome_destinatario: "NF-E EMITIDA EM AMBIENTE DE HOMOLOGACAO - SEM VALOR FISCAL",
    cpf_destinatario: "12345678909",
    indicador_inscricao_estadual_destinatario: 9,
    logradouro_destinatario: "Avenida de Teste",
    numero_destinatario: "1",
    bairro_destinatario: "Centro",
    codigo_municipio_destinatario: "1501402",
    municipio_destinatario: "Belém",
    uf_destinatario: "PA",
    modalidade_frete: 9,
    valor_produtos: 100,
    valor_total: 100,
    formas_pagamento: [{ forma_pagamento: "90", valor_pagamento: 0 }],
    items: [{
      numero_item: 1,
      codigo_produto: "HB-TESTE",
      descricao: "Abóbora de teste",
      codigo_ncm: "07099300",
      cfop: entrada ? "1102" : "5102",
      unidade_comercial: "KG",
      quantidade_comercial: 10,
      valor_unitario_comercial: 10,
      valor_bruto: 100,
      unidade_tributavel: "KG",
      quantidade_tributavel: 10,
      valor_unitario_tributavel: 10,
      inclui_no_total: 1,
      icms_origem: "0",
      icms_situacao_tributaria: "40",
      pis_situacao_tributaria: "07",
      cofins_situacao_tributaria: "07",
      // Cenário fixo de homologação de 2026, baseado nos XMLs de referência.
      ibs_cbs_situacao_tributaria: "000",
      ibs_cbs_classificacao_tributaria: "000001",
      ibs_cbs_base_calculo: 100,
      ibs_uf_aliquota: 0.1,
      ibs_uf_valor: 0.1,
      ibs_mun_aliquota: 0,
      ibs_mun_valor: 0,
      ibs_valor_total: 0.1,
      cbs_aliquota: 0.9,
      cbs_valor: 0.9,
    }],
  };
}
