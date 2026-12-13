import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";

export function lerNumeracaoNfeProducao(empresa: {
  serie_nfe_producao?: unknown;
  proximo_numero_nfe_producao?: unknown;
} | undefined) {
  const serie = String(empresa?.serie_nfe_producao ?? "");
  const numero = String(empresa?.proximo_numero_nfe_producao ?? "");
  if (!/^\d{1,3}$/.test(serie) || !/^\d{1,9}$/.test(numero) || Number(numero) === 0) return null;
  return { serie: Number(serie), numero: Number(numero) };
}

export async function reservarNumeracaoNfe(
  supabase: SupabaseClient,
  ambiente: "simulacao" | "producao",
  selecao: { cnpj: string; operacao: "entrada" | "saida"; cooperadoId?: string; entregaIds: readonly string[] },
  numeracao: { serie: number; numero: number },
  hashConteudo: string,
) {
  const entregaIds = [...selecao.entregaIds].sort();
  const cooperadoId = selecao.operacao === "entrada" ? selecao.cooperadoId ?? "" : "";
  const digest = createHash("sha256").update(JSON.stringify([
    selecao.cnpj, selecao.operacao, cooperadoId, entregaIds,
  ])).digest("hex");
  const referencia = (ambiente === "producao" ? "hb-prd-" : "hb-sim-") + digest;
  const { data, error } = await supabase.rpc("hb_fiscal_reservar_numeracao", {
    p_cnpj: selecao.cnpj, p_ambiente: ambiente, p_operacao: selecao.operacao, p_cooperado_id: cooperadoId,
    p_entrega_ids: entregaIds, p_referencia: referencia, p_serie: numeracao.serie, p_numero: numeracao.numero,
    p_hash_conteudo: hashConteudo,
  });
  if (error || !data || !["reservada", "consultar", "bloqueada", "conflito", "numeracao_divergente"].includes(data.estado)) {
    throw Error("Não foi possível confirmar a reserva de numeração da NF-e.");
  }
  return { referencia, estado: data.estado as string, numeracao: Number.isInteger(data.serie) && Number.isInteger(data.numero)
    ? { serie: Number(data.serie), numero: Number(data.numero) } : null };
}
