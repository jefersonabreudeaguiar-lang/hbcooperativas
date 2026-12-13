import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { primeiroEnvioNfeHomologacao } from "./focusHomologacao";

type IdentidadeEnvio = {
  cnpj: string;
  operacao: "entrada" | "saida";
  cooperadoId?: string;
  entregaIds: readonly string[];
  nomeContraparte?: string;
};

export function referenciaEnvioHomologacao({ cnpj, operacao, cooperadoId, entregaIds }: IdentidadeEnvio) {
  if (!/^\d{14}$/.test(cnpj) || !entregaIds.length ||
      entregaIds.some(id => !id.trim()) || (operacao === "entrada" && !cooperadoId?.trim())) {
    throw new Error("Identifique o emitente, as entregas e o cooperado da entrada.");
  }
  const chaves = [...new Set(entregaIds)].sort();
  const resumo = createHash("sha256").update(JSON.stringify([
    cnpj, operacao, operacao === "entrada" ? cooperadoId : null, chaves,
  ])).digest("hex");
  return "hb-hom-" + resumo;
}

export function caminhoEnvioHomologacao(cnpj: string, referencia: string) {
  return `${cnpj}/faturamento-homologacao/envios/${referencia}.json`;
}

export function documentoDestinatarioNfe(dados: Record<string, unknown>) {
  const cpf = typeof dados.cpf_destinatario === "string" ? dados.cpf_destinatario.replace(/\D/g, "") : "";
  const cnpj = typeof dados.cnpj_destinatario === "string" ? dados.cnpj_destinatario.replace(/\D/g, "") : "";
  if (cpf && cnpj) return null;
  if (/^\d{11}$/.test(cpf)) return cpf;
  return /^\d{14}$/.test(cnpj) ? cnpj : null;
}

export async function recuperarDestinatarioEnvioHomologacao(supabase: SupabaseClient, cnpj: string, referencia: string) {
  const { data, error } = await supabase.storage.from("hb-cooperativa-sync").download(caminhoEnvioHomologacao(cnpj, referencia));
  if (error || !data) return null;
  const registro = JSON.parse(await data.text());
  const documento = registro?.documentoDestinatario;
  return registro?.referencia === referencia && typeof documento === "string" && /^(\d{11}|\d{14})$/.test(documento)
    ? documento : null;
}

export async function reservarEntregasHomologacao(
  supabase: SupabaseClient, identidade: IdentidadeEnvio, referencia: string,
) {
  const reserva = await supabase.rpc("hb_fiscal_reservar_entregas", {
    p_cnpj: identidade.cnpj,
    p_operacao: identidade.operacao,
    p_cooperado_id: identidade.cooperadoId ?? "",
    p_entrega_ids: [...new Set(identidade.entregaIds)],
    p_referencia: referencia,
  });
  if (reserva.error || typeof reserva.data !== "boolean") {
    throw new Error("A reserva das entregas não foi confirmada.");
  }
  return reserva.data;
}

/** O chamador somente usa este fluxo depois de validar entregas, permissões e perfil fiscal. */
export async function registrarEEnviarNfeHomologacao(
  supabase: SupabaseClient,
  identidade: IdentidadeEnvio,
  dadosFiscais: Record<string, unknown>,
  tokenEmitente: string,
) {
  const referencia = referenciaEnvioHomologacao(identidade);
  const { cnpj, operacao } = identidade;
  if (dadosFiscais.cnpj_emitente !== cnpj || dadosFiscais.cpf_emitente ||
      dadosFiscais.tipo_documento !== (operacao === "entrada" ? 0 : 1) || !tokenEmitente.trim()) {
    throw new Error("Os dados fiscais não correspondem à referência ou ao emitente.");
  }
  if (!await reservarEntregasHomologacao(supabase, identidade, referencia)) {
    return { referencia, estado: "entrega_em_outro_lote" as const, resposta: null };
  }
  const caminho = caminhoEnvioHomologacao(cnpj, referencia);
  const bucket = supabase.storage.from("hb-cooperativa-sync");
  const { error } = await bucket.upload(caminho,
    JSON.stringify({ referencia, operacao, reservadoEm: new Date().toISOString(),
      nomeContraparte: identidade.nomeContraparte?.trim().slice(0, 160) || undefined,
      documentoDestinatario: documentoDestinatarioNfe(dadosFiscais) ?? undefined,
      valorTotal: typeof dadosFiscais.valor_total === "number" ? dadosFiscais.valor_total : undefined }),
    { contentType: "application/json", upsert: false },
  );
  const conflito = String(error?.statusCode) === "409";
  const jaReservada = String(error?.statusCode) === "400" &&
    Boolean((await bucket.download(caminho, { cacheNonce: crypto.randomUUID() })).data);
  if (conflito || jaReservada) {
    return { referencia, estado: "consultar_referencia" as const, resposta: null };
  }
  if (error) throw new Error("Não foi possível reservar a referência de homologação.");
  const resultado = await primeiroEnvioNfeHomologacao(cnpj, operacao, referencia, dadosFiscais, tokenEmitente);
  return { referencia, ...resultado };
}
