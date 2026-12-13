import { NextResponse } from "next/server";
import { requireApiAuth } from "@/lib/security/apiGuard";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { fetchCooperadoFromStorage } from "@/lib/supabase/cooperadosStorage";
import { fetchContratosSync } from "@/lib/supabase/cooperativaSyncStorage";
import { validarPerfilContraParte } from "@/lib/faturamento/perfilContraParte";
import { caminhoPerfilFiscal } from "@/lib/faturamento/perfisFiscaisStorage";
import { emissaoOficialHabilitada } from "@/lib/faturamento/emissaoProducao";

export const runtime = "nodejs";

function responder(status: number, dados: object) {
  return NextResponse.json(dados, { status, headers: { "Cache-Control": "private, no-store" } });
}

async function perfil(request: Request, salvar: boolean) {
  const producao = process.env.VERCEL_ENV === "production";
  if (producao ? !emissaoOficialHabilitada() : process.env.HB_FISCAL_HOMOLOGACAO !== "1") {
    return responder(404, { mensagem: "Cadastro fiscal de homologação indisponível." });
  }
  const url = new URL(request.url);
  if (salvar && request.headers.get("origin") !== url.origin) {
    return responder(403, { mensagem: "Abra o cadastro pelo HB Cooperativas." });
  }
  const auth = await requireApiAuth(request);
  if (!auth.ok) return auth.response;
  const session = auth.session;
  const cnpj = session?.cooperativaCnpj?.replace(/\D/g, "") ?? "";
  if (producao && cnpj !== process.env.HB_FISCAL_PRIMEIRA_NFE_CNPJ) return responder(403, { mensagem: "Cadastro fiscal fora da liberação." });
  if (!session?.cooperativaId || cnpj.length !== 14 || session.role !== "responsavel" ||
      (salvar && session.responsavelPrincipal !== true)) {
    return responder(403, { mensagem: "Somente a gestão da cooperativa pode consultar este cadastro. A edição exige o responsável principal." });
  }
  const tipo = url.searchParams.get("tipo");
  const id = url.searchParams.get("id") ?? "";
  if ((tipo !== "cooperado" && tipo !== "instituicao") || !/^[a-zA-Z0-9_-]{1,120}$/.test(id)) {
    return responder(400, { mensagem: "Selecione um cooperado ou uma instituição." });
  }
  const supabase = getSupabaseAdmin();
  if (!supabase) return responder(503, { mensagem: "Base de homologação indisponível." });
  try {
    const cooperado = tipo === "cooperado" ? await fetchCooperadoFromStorage(supabase, cnpj, id) : null;
    const instituicao = tipo === "instituicao"
      ? (await fetchContratosSync(supabase, cnpj))?.instituicoes.find(item => item.id === id) : null;
    const pessoa = cooperado ?? instituicao;
    if (pessoa?.id !== id || pessoa.cooperativaId !== session.cooperativaId) {
      return responder(404, { mensagem: "Pessoa ou instituição ainda não disponível no cadastro da cooperativa." });
    }
    const documento = (cooperado?.cpfCnpj ?? instituicao?.cnpj ?? "").replace(/\D/g, "");
    if (!/^\d{14}$/.test(documento) && !(cooperado && /^\d{11}$/.test(documento))) {
      return responder(409, { mensagem: "Complete o CPF ou CNPJ no cadastro antes de preencher os dados fiscais." });
    }
    const caminho = caminhoPerfilFiscal(cnpj, "contraparte", [tipo, id, documento], producao ? "producao" : "homologacao");
    const bucket = supabase.storage.from("hb-cooperativa-sync");
    if (salvar) {
      const dados = validarPerfilContraParte(await request.json().catch(() => null));
      if (!dados) return responder(400, { mensagem: "Confira o endereço, o CEP e a situação da inscrição estadual." });
      const { error } = await bucket.upload(caminho, JSON.stringify(dados),
        { contentType: "application/json", cacheControl: "0", upsert: true });
      return error ? responder(503, { mensagem: "Não foi possível salvar os dados fiscais." })
        : responder(200, { perfil: dados });
    }
    const { data, error } = await bucket.download(caminho, { cacheNonce: crypto.randomUUID() });
    if (String(error?.statusCode) === "404") return responder(200, { perfil: null });
    if (error || !data) return responder(503, { mensagem: "Não foi possível carregar os dados fiscais." });
    const dados = validarPerfilContraParte(JSON.parse(await data.text()));
    return dados ? responder(200, { perfil: dados })
      : responder(409, { mensagem: "Os dados fiscais salvos precisam de revisão." });
  } catch {
    return responder(503, { mensagem: "A base de homologação não respondeu ao cadastro fiscal." });
  }
}

export const GET = (request: Request) => perfil(request, false);
export const POST = (request: Request) => perfil(request, true);
