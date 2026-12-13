import { NextResponse } from "next/server";
import { requireApiAuth } from "@/lib/security/apiGuard";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { fetchContratosSync } from "@/lib/supabase/cooperativaSyncStorage";
import { validarPerfilProdutoFiscal } from "@/lib/faturamento/perfilProdutoFiscal";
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
  if (salvar && request.headers.get("origin") !== url.origin) return responder(403, { mensagem: "Abra o cadastro pelo HB Cooperativas." });
  const auth = await requireApiAuth(request);
  if (!auth.ok) return auth.response;
  const session = auth.session;
  const cnpj = session?.cooperativaCnpj?.replace(/\D/g, "") ?? "";
  if (producao && cnpj !== process.env.HB_FISCAL_PRIMEIRA_NFE_CNPJ) return responder(403, { mensagem: "Cadastro fiscal fora da liberação." });
  if (session?.role !== "responsavel" || !session.cooperativaId || cnpj.length !== 14 ||
      (salvar && session.responsavelPrincipal !== true)) {
    return responder(403, { mensagem: "A edição exige o responsável principal da cooperativa." });
  }
  const operacao = url.searchParams.get("operacao");
  const id = url.searchParams.get("id") ?? "";
  if ((operacao !== "entrada" && operacao !== "saida") || !/^[a-zA-Z0-9_-]{1,120}$/.test(id)) {
    return responder(400, { mensagem: "Selecione o produto e a operação." });
  }
  const supabase = getSupabaseAdmin();
  if (!supabase) return responder(503, { mensagem: "Base de homologação indisponível." });
  try {
    const contratos = await fetchContratosSync(supabase, cnpj);
    const produto = contratos?.produtosInstituicao.find(item => item.id === id && item.cooperativaId === session.cooperativaId);
    if (!produto) return responder(404, { mensagem: "Produto ainda indisponível no catálogo sincronizado." });
    const caminho = caminhoPerfilFiscal(cnpj, "produto", [id, operacao], producao ? "producao" : "homologacao");
    const bucket = supabase.storage.from("hb-cooperativa-sync");
    if (salvar) {
      const dados = validarPerfilProdutoFiscal(await request.json().catch(() => null), operacao);
      if (!dados) return responder(400, { mensagem: "Confira os códigos fiscais e o CFOP da operação." });
      const { error } = await bucket.upload(caminho, JSON.stringify(dados),
        { contentType: "application/json", cacheControl: "0", upsert: true });
      return error ? responder(503, { mensagem: "Não foi possível salvar o perfil do produto." })
        : responder(200, { perfil: dados });
    }
    const { data, error } = await bucket.download(caminho, { cacheNonce: crypto.randomUUID() });
    if (String(error?.statusCode) === "404") return responder(200, { perfil: null });
    if (error || !data) return responder(503, { mensagem: "Não foi possível carregar o perfil do produto." });
    const dados = validarPerfilProdutoFiscal(JSON.parse(await data.text()), operacao);
    return dados ? responder(200, { perfil: dados }) : responder(409, { mensagem: "O perfil salvo precisa de revisão." });
  } catch {
    return responder(503, { mensagem: "A base de homologação não respondeu ao cadastro fiscal." });
  }
}

export const GET = (request: Request) => perfil(request, false);
export const POST = (request: Request) => perfil(request, true);
