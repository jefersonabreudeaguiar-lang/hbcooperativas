import type { SupabaseClient } from "@supabase/supabase-js";

export async function obterOuArquivarDocumento(
  supabase: SupabaseClient, cnpj: string, referencia: string, formato: "xml" | "pdf",
  baixarOrigem?: () => Promise<ArrayBuffer>,
  ambiente: "homologacao" | "producao" = "homologacao",
) {
  const prefixo = ambiente === "producao" ? "hb-prd-" : "hb-hom-";
  if (!/^\d{14}$/.test(cnpj) || !referencia.startsWith(prefixo) || !/^[a-f0-9]{64}$/.test(referencia.slice(prefixo.length))) {
    throw Error("Referência fiscal inválida.");
  }
  const bucket = supabase.storage.from("hb-cooperativa-sync");
  const caminho = `${cnpj}/faturamento-${ambiente}/arquivo/${referencia}.${formato}`;
  const baixar = () => bucket.download(caminho, { cacheNonce: crypto.randomUUID() }, { cache: "no-store" });
  const existente = await baixar();
  if (existente.data) return existente.data;
  if (String(existente.error?.statusCode) !== "404") throw Error("Arquivo fiscal indisponível.");
  if (!baixarOrigem) return null;

  const arquivo = await baixarOrigem();
  const contentType = formato === "pdf" ? "application/pdf" : "application/xml";
  const { error } = await bucket.upload(caminho, arquivo, { contentType, upsert: false });
  if (!error) return new Blob([arquivo], { type: contentType });
  const concorrente = await baixar();
  if (concorrente.data) return concorrente.data;
  throw Error("A cópia fiscal ainda não foi arquivada.");
}
