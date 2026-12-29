import type { SupabaseClient } from "@supabase/supabase-js";

export const BUCKET_FECHAMENTO_ANUAL = "hb-cooperativa-sync";
export const pastaFechamentos = (cnpj: string) => `${cnpj}/fechamentos-anuais`;

export async function listarAnosFechados(supabase: SupabaseClient, cnpj: string): Promise<number[]> {
  const { data, error } = await supabase.storage.from(BUCKET_FECHAMENTO_ANUAL)
    .list(pastaFechamentos(cnpj), { limit: 100, sortBy: { column: "name", order: "desc" } });
  if (error) throw error;
  return data.filter((item) => item.id && /^20\d{2}\.json$/.test(item.name))
    .map((item) => Number(item.name.slice(0, 4)));
}
