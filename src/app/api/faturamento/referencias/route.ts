import { NextResponse } from "next/server";
import { requireApiAuth } from "@/lib/security/apiGuard";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { validarReferenciasFaturamento } from "@/lib/faturamento/referenciasFaturamento";
import { fetchContratosSync } from "@/lib/supabase/cooperativaSyncStorage";
import { createHash } from "node:crypto";

export const runtime = "nodejs";

function responder(status: number, dados: object) {
  return NextResponse.json(dados, { status, headers: { "Cache-Control": "private, no-store" } });
}

async function referencias(request: Request, salvar: boolean) {
  if (process.env.VERCEL_ENV === "production" || process.env.HB_FISCAL_HOMOLOGACAO !== "1") {
    return responder(404, { mensagem: "Faturamento de teste indisponível." });
  }
  const url = new URL(request.url);
  if (salvar && request.headers.get("origin") !== url.origin) {
    return responder(403, { mensagem: "Abra o formulário pelo HB Cooperativas." });
  }
  const auth = await requireApiAuth(request);
  if (!auth.ok) return auth.response;
  const session = auth.session;
  if (!session || (session.role !== "responsavel" && (salvar || session.role !== "contador"))) {
    return responder(403, { mensagem: "Perfil sem acesso a estas referências." });
  }
  const cnpj = session.cooperativaCnpj?.replace(/\D/g, "") ?? "";
  const destinatario = url.searchParams.get("destinatario") ?? "";
  const contratoId = url.searchParams.get("contratoId") ?? "";
  if (!/^\d{14}$/.test(cnpj) || !/^\d{14}$/.test(destinatario) || !/^[\w-]{1,120}$/.test(contratoId)) {
    return responder(400, { mensagem: "Identifique o contrato e o destinatário." });
  }
  const supabase = getSupabaseAdmin();
  if (!supabase) return responder(503, { mensagem: "Base de homologação indisponível." });
  const contratos = await fetchContratosSync(supabase, cnpj).catch(() => undefined);
  if (contratos === undefined) return responder(503, { mensagem: "Não foi possível consultar os contratos." });
  const doDestinatario = (contratos?.instituicoes ?? []).filter(item => item.cooperativaId === session.cooperativaId &&
    item.cnpj.replace(/\D/g, "") === destinatario);
  if (!doDestinatario.some(item => item.id === contratoId)) return responder(404, { mensagem: "Contrato indisponível para este destinatário." });
  const bucket = supabase.storage.from("hb-cooperativa-sync");
  const chave = createHash("sha256").update(JSON.stringify([contratoId, destinatario])).digest("hex");
  const caminho = `${cnpj}/faturamento-homologacao/referencias-contrato-${chave}.json`;

  if (salvar) {
    const dados = validarReferenciasFaturamento(await request.json().catch(() => null));
    if (!dados) return responder(400, { mensagem: "Confira os campos de contrato e empenho." });
    const { error } = await bucket.upload(caminho, JSON.stringify(dados), { contentType: "application/json", upsert: true });
    return error
      ? responder(503, { mensagem: "Não foi possível salvar as referências." })
      : responder(200, { referencias: dados });
  }

  const ler = (arquivo: string) => bucket.download(arquivo, { cacheNonce: crypto.randomUUID() });
  let { data, error } = await ler(caminho);
  if (String(error?.statusCode) === "404" && doDestinatario.length === 1) {
    ({ data, error } = await ler(`${cnpj}/faturamento-homologacao/referencias-${destinatario}.json`));
  }
  if (String(error?.statusCode) === "404") return responder(200, { referencias: null });
  if (error || !data) return responder(503, { mensagem: "Não foi possível consultar as referências." });
  try {
    const referencias = validarReferenciasFaturamento(JSON.parse(await data.text()));
    return referencias ? responder(200, { referencias })
      : responder(503, { mensagem: "As referências salvas precisam de revisão." });
  } catch {
    return responder(503, { mensagem: "As referências salvas precisam de revisão." });
  }
}

export const GET = (request: Request) => referencias(request, false);
export const POST = (request: Request) => referencias(request, true);
