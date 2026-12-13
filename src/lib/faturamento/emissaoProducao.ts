import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { obterCredencialFocus } from "./cadastroFiscalFocus";
import { registrarEEnviarNfeNumerada } from "./envioNfeNumerada";
import { criarFocusNfe } from "./focusHomologacao";
import { obterOuArquivarDocumento } from "./arquivoHomologacao";
import { podeEmitirNfeCoop } from "./acessoNfeCoop";

export const inicioProducaoFiscal = "2027-01-01T00:00:00-03:00";

export function producaoFiscalLiberavel(agora: Date, liberacao: string | undefined) {
  return liberacao === "1" && agora.getTime() >= Date.parse(inicioProducaoFiscal);
}

export function emissaoOficialHabilitada() {
  return process.env.VERCEL_ENV === "production" && producaoFiscalLiberavel(new Date(), process.env.HB_FISCAL_PRODUCAO);
}

export function identificarPrimeiraEmissao(
  selecao: Parameters<typeof registrarEEnviarNfeNumerada>[1], dadosFiscais: Record<string, unknown>,
) {
  return createHash("sha256").update(JSON.stringify([
    selecao.cnpj, selecao.operacao, selecao.cooperadoId ?? "", [...selecao.entregaIds].sort(), dadosFiscais,
  ])).digest("hex");
}

export function assinarPreviaNfe(codigo: string, operador: string, segredo: string) {
  return createHmac("sha256", segredo).update(JSON.stringify(["previa-nfe-producao", codigo, operador])).digest("hex");
}

export function previaNfeConfirmada(assinatura: unknown, codigo: string, operador: string, segredo: string) {
  return typeof assinatura === "string" && /^[a-f0-9]{64}$/.test(assinatura) && timingSafeEqual(
    Buffer.from(assinatura, "hex"), Buffer.from(assinarPreviaNfe(codigo, operador, segredo), "hex"),
  );
}

/** Entrada de servidor para uso futuro após a seleção operacional e os perfis fiscais serem validados. */
export async function emitirNfeProducao(
  supabase: SupabaseClient,
  sessao: Parameters<typeof podeEmitirNfeCoop>[1],
  selecao: Parameters<typeof registrarEEnviarNfeNumerada>[1],
  dadosFiscais: Record<string, unknown>,
  assinaturaPrevia?: unknown,
) {
  if (!emissaoOficialHabilitada()) {
    throw Error("A emissão oficial está bloqueada.");
  }
  if (!await podeEmitirNfeCoop(supabase, sessao, selecao.cnpj)) {
    throw Error("Sua conta não tem autorização de emissão para este CNPJ.");
  }
  const master = process.env.HB_FOCUS_NFE_TOKEN_MASTER?.trim();
  if (!master) throw Error("A credencial de emissão oficial ainda não está configurada.");
  if (!sessao.sub || !previaNfeConfirmada(assinaturaPrevia, identificarPrimeiraEmissao(selecao, dadosFiscais), sessao.sub, master)) {
    throw Error("Prepare e aprove a mesma prévia antes de transmitir.");
  }

  const cadastro = await obterCredencialFocus(selecao.cnpj, master, "producao");
  if (!cadastro.credencial || !cadastro.numeracaoProducao) {
    throw Error("A Focus ainda não confirmou a credencial, a série e a numeração do CNPJ.");
  }
  const focus = criarFocusNfe("producao", cadastro.credencial);
  const envio = await registrarEEnviarNfeNumerada(supabase, selecao, cadastro.numeracaoProducao, dadosFiscais, focus, "producao");
  const resposta = envio.resposta?.dados as { status?: string; caminho_xml_nota_fiscal?: string; caminho_danfe?: string } | null;
  let documentosArquivados = false;
  if (resposta?.status === "autorizado") {
    const xml = resposta.caminho_xml_nota_fiscal;
    const pdf = resposta.caminho_danfe;
    const documentos = await Promise.allSettled([
      obterOuArquivarDocumento(supabase, selecao.cnpj, envio.referencia, "xml",
        typeof xml === "string" ? () => focus.obterXmlOriginal(xml) : undefined, "producao"),
      obterOuArquivarDocumento(supabase, selecao.cnpj, envio.referencia, "pdf",
        typeof pdf === "string" ? () => focus.obterDanfe(pdf) : undefined, "producao"),
    ]);
    documentosArquivados = documentos.every(documento => documento.status === "fulfilled" && documento.value !== null);
    if (documentosArquivados) {
      const bucket = supabase.storage.from("hb-cooperativa-sync");
      const caminho = `${selecao.cnpj}/faturamento-producao/autorizadas/${envio.referencia}.json`;
      const registro = await bucket.upload(caminho, JSON.stringify({
        referencia: envio.referencia, operacao: selecao.operacao,
        numero: String(envio.numeracao?.numero ?? ""), emitidaEm: dadosFiscais.data_emissao,
        valorTotal: dadosFiscais.valor_total, nomeContraparte: dadosFiscais.nome_destinatario,
        situacao: "autorizado", temXml: true, temPdf: true,
      }), { contentType: "application/json", upsert: false }).catch(() => null);
      documentosArquivados = Boolean(registro && !registro.error) ||
        Boolean((await bucket.download(caminho).catch(() => null))?.data);
    }
  }
  return { ...envio, documentosArquivados };
}
