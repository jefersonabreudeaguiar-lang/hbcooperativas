import type { SupabaseClient } from "@supabase/supabase-js";

type SessaoFiscal = { sub?: string; role?: string; responsavelPrincipal?: boolean; cooperativaCnpj?: string };

export async function podeEmitirNfeCoop(supabase: SupabaseClient, sessao: SessaoFiscal, cnpj: string) {
  if (!/^\d{14}$/.test(cnpj) || sessao.cooperativaCnpj?.replace(/\D/g, "") !== cnpj) return false;
  if (sessao.role === "responsavel") return sessao.responsavelPrincipal === true;
  if (sessao.role !== "contador" || !sessao.sub) return false;
  const { data, error } = await supabase.from("hb_fiscal_delegacoes_contador")
    .select("autorizada").eq("cnpj", cnpj).eq("contador_id", sessao.sub).maybeSingle();
  if (error) throw Error("Não foi possível verificar a autorização de emissão.");
  return data?.autorizada === true;
}
