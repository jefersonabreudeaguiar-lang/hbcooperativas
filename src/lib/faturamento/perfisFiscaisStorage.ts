import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { validarPerfilProdutoFiscal } from "./perfilProdutoFiscal";
import { validarPerfilContraParte } from "./perfilContraParte";
import { fetchCooperadoFromStorage } from "@/lib/supabase/cooperadosStorage";
import { fetchContratosSync } from "@/lib/supabase/cooperativaSyncStorage";
import type { montarRascunhoNfe } from "./rascunhoNfe";
import { montarPreviaIbsCbs } from "./previaIbsCbs";
import { montarItensNfe } from "./itensNfe";
import { dataIsoCooperativa } from "@/utils/format";

export function caminhoPerfilFiscal(cnpj: string, grupo: "produto" | "contraparte", identidade: string[],
  ambiente: "homologacao" | "producao" = "homologacao") {
  const chave = createHash("sha256").update(JSON.stringify(identidade)).digest("hex");
  return `${cnpj}/faturamento-${ambiente}/perfis-${grupo}/${chave}.json`;
}

export async function buscarContraparte(
  supabase: SupabaseClient, cnpj: string, cooperativaId: string, operacao: "entrada" | "saida", pessoaId: string,
) {
  if (operacao === "entrada") {
    const cooperado = await fetchCooperadoFromStorage(supabase, cnpj, pessoaId);
    return cooperado?.id === pessoaId && cooperado.cooperativaId === cooperativaId
      ? { nome: cooperado.nomeCompleto, documento: cooperado.cpfCnpj } : undefined;
  }
  const contratos = await fetchContratosSync(supabase, cnpj);
  const instituicao = contratos?.instituicoes.find(item => item.id === pessoaId && item.cooperativaId === cooperativaId);
  return instituicao && { nome: instituicao.nome, documento: instituicao.cnpj };
}

async function lerPerfil(supabase: SupabaseClient, caminho: string): Promise<unknown> {
  const { data, error } = await supabase.storage.from("hb-cooperativa-sync")
    .download(caminho, { cacheNonce: crypto.randomUUID() }, { cache: "no-store" });
  if (String(error?.statusCode) === "404") return null;
  if (error || !data) throw Error("Não foi possível consultar os perfis fiscais.");
  return JSON.parse(await data.text());
}

export async function prepararRascunhoComPerfis(
  supabase: SupabaseClient, cnpj: string, cooperativaId: string, operacao: "entrada" | "saida",
  pessoaId: string, mes: string, rascunho: ReturnType<typeof montarRascunhoNfe>,
  ambiente: "homologacao" | "producao" = "homologacao",
) {
  const entrada = operacao === "entrada";
  const [contratos, cooperado] = await Promise.all([
    fetchContratosSync(supabase, cnpj),
    entrada ? fetchCooperadoFromStorage(supabase, cnpj, pessoaId) : null,
  ]);
  const instituicao = entrada ? null : contratos?.instituicoes.find(item => item.id === pessoaId);
  const pessoa = entrada ? cooperado : instituicao;
  const documento = (cooperado?.cpfCnpj ?? instituicao?.cnpj ?? "").replace(/\D/g, "");
  const valida = pessoa?.cooperativaId === cooperativaId && pessoa.id === pessoaId &&
    (/^\d{14}$/.test(documento) || (entrada && /^\d{11}$/.test(documento)));
  const produtos = new Map(contratos?.produtosInstituicao.filter(item => item.cooperativaId === cooperativaId)
    .map(item => [item.id, item]));
  const itensPorProduto = new Map(rascunho.itens.map(item => [item.produtoId, item.produto]));
  if (itensPorProduto.size > 100) return { pendencias: ["Selecione uma nota com até 100 produtos para revisão fiscal."] };
  const pessoaPerfil = valida ? lerPerfil(supabase, caminhoPerfilFiscal(cnpj, "contraparte", [
    entrada ? "cooperado" : "instituicao", pessoaId, documento,
  ], ambiente)).then(validarPerfilContraParte) : null;
  const [perfil, regras] = await Promise.all([pessoaPerfil, Promise.all([...itensPorProduto].map(async ([id, nome]) => {
    const regra = produtos.has(id) ? validarPerfilProdutoFiscal(
      await lerPerfil(supabase, caminhoPerfilFiscal(cnpj, "produto", [id, operacao], ambiente)), operacao,
    ) : null;
    return { id, nome, regra };
  }))]);
  const pendencias = regras.filter(item => !item.regra).map(item => "Revise o perfil fiscal de " + item.nome + ".");
  if (!perfil) pendencias.unshift("Complete os dados fiscais " + (entrada ? "do cooperado." : "da instituição."));
  if (pendencias.length || !perfil) return { pendencias };
  const porId = new Map(regras.map(item => [item.id, item.regra]));
  const previa = montarPreviaIbsCbs(rascunho, porId, dataIsoCooperativa().slice(0, 4));
  const pendenciasPrevia = [...previa.pendencias];
  let itensNfe;
  if (previa.totais && previa.itens?.length) {
    // A prévia verifica a coerência entre os itens. O envio deve conferir a UF do emitente.
    const localDestino = /^[26]/.test(previa.itens[0].perfil.cfop) ? 2 : 1;
    try {
      itensNfe = montarItensNfe(previa, operacao, localDestino, rascunho.totalCentavos);
    } catch (erro) {
      pendenciasPrevia.push(erro instanceof Error ? erro.message : "Revise os itens fiscais.");
    }
  }
  return {
    pendencias,
    rascunhoFiscal: {
      ambiente, tipo: "rascunho_sem_validade_fiscal",
      cnpjEmitente: cnpj, operacao, mes,
      contraparte: { nome: cooperado?.nomeCompleto ?? instituicao?.nome, documento, ...perfil },
      entregaIds: rascunho.entregaIds, totalCentavos: rascunho.totalCentavos,
      itens: rascunho.itens.map(item => ({ ...item, perfilFiscal: porId.get(item.produtoId) })),
      previaIbsCbs: { pendencias: pendenciasPrevia, totais: previa.totais },
      itensNfe,
    },
  };
}
