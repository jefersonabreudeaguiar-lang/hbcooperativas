import type { PerfilContraParte } from "./perfilContraParte";

export function montarCabecalhoNfe(
  cnpj: string,
  operacao: "entrada" | "saida",
  emitente: { uf: string; crt: string },
  contraparte: PerfilContraParte & { documento: string; nome?: string },
  modelo: unknown,
) {
  const dados = modelo as Record<string, unknown> | null;
  const natureza = typeof dados?.natureza === "string" ? dados.natureza.trim() : "";
  if (emitente.crt !== "3" || dados?.crt !== emitente.crt) {
    throw Error("O regime do emitente na Focus precisa coincidir com o modelo fiscal compatível.");
  }
  if (natureza.length < 2 || natureza.length > 60 || /[\x00-\x1f\x7f]/.test(natureza) ||
      dados.finalidade !== "1" || !["0", "1"].includes(String(dados.consumidorFinal)) ||
      !["0", "1", "2", "3", "4", "5", "9"].includes(String(dados.presenca))) {
    throw Error("Confira natureza da operação, finalidade, consumidor final e presença no modelo fiscal.");
  }
  const nome = contraparte.nome?.trim();
  if (!nome || nome.length > 60) throw Error("Confira o nome fiscal da contraparte.");
  const localDestino = emitente.uf === contraparte.uf ? 1 : 2;
  if (String(localDestino) !== dados.localDestino) {
    throw Error("A operação interna ou interestadual diverge das UFs cadastradas.");
  }
  return {
    cnpj_emitente: cnpj,
    tipo_documento: operacao === "entrada" ? 0 : 1,
    natureza_operacao: natureza,
    local_destino: localDestino as 1 | 2,
    finalidade_emissao: 1,
    consumidor_final: Number(dados.consumidorFinal),
    presenca_comprador: Number(dados.presenca),
    nome_destinatario: nome,
    ...(contraparte.documento.length === 11 ? { cpf_destinatario: contraparte.documento }
      : { cnpj_destinatario: contraparte.documento }),
    indicador_inscricao_estadual_destinatario: Number(contraparte.indicadorIe),
    inscricao_estadual_destinatario: contraparte.inscricaoEstadual || undefined,
    logradouro_destinatario: contraparte.logradouro,
    numero_destinatario: contraparte.numero,
    bairro_destinatario: contraparte.bairro,
    municipio_destinatario: contraparte.municipio,
    uf_destinatario: contraparte.uf,
    cep_destinatario: contraparte.cep,
  };
}
