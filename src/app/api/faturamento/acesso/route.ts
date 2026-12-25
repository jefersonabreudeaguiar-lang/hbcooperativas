import { NextResponse } from "next/server";
import { requireApiAuth } from "@/lib/security/apiGuard";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { podeEmitirNfeCoop } from "@/lib/faturamento/acessoNfeCoop";

function responder(status: number, dados: object) {
  return NextResponse.json(dados, { status, headers: { "Cache-Control": "private, no-store" } });
}

async function acessar(request: Request, gravar: boolean) {
  if (gravar && request.headers.get("origin") !== new URL(request.url).origin) {
    return responder(403, { mensagem: "Abra a autorização pelo HB Coop." });
  }
  const auth = await requireApiAuth(request);
  if (!auth.ok) return auth.response;
  const sessao = auth.session;
  const cnpj = sessao?.cooperativaCnpj?.replace(/\D/g, "") ?? "";
  if (!sessao?.cooperativaId || !/^\d{14}$/.test(cnpj) || !["responsavel", "contador"].includes(sessao.role)) {
    return responder(403, { mensagem: "Acesso restrito à equipe da cooperativa." });
  }
  const principal = sessao.role === "responsavel" && sessao.responsavelPrincipal === true;
  if (gravar && !principal) return responder(403, { mensagem: "Somente o responsável principal pode delegar a emissão." });
  const supabase = getSupabaseAdmin();
  if (!supabase) return responder(503, { mensagem: "Autorizações indisponíveis." });
  try {
    if (!principal) return responder(200, { podeEmitir: await podeEmitirNfeCoop(supabase, sessao, cnpj) });
    const equipe = supabase.from("app_users").select("id,name,email")
      .eq("cooperativa_cnpj", cnpj).eq("role", "contador").eq("active", true);
    if (!gravar) {
      const [contas, permissoes] = await Promise.all([
        equipe.order("name"), supabase.from("hb_fiscal_delegacoes_contador").select("contador_id").eq("cnpj", cnpj).eq("autorizada", true),
      ]);
      if (contas.error || permissoes.error) throw Error("Consulta indisponível.");
      const autorizadas = new Set(permissoes.data.map(item => item.contador_id));
      return responder(200, { podeEmitir: true, contadores: contas.data.map(conta => ({
        ...conta, autorizada: autorizadas.has(String(conta.id)),
      })) });
    }
    const dados = await request.json().catch(() => null);
    if (typeof dados?.contadorId !== "string" || !/^[\w-]{1,200}$/.test(dados.contadorId) ||
        typeof dados.autorizada !== "boolean") {
      return responder(400, { mensagem: "Selecione um contador ativo e a autorização desejada." });
    }
    const conta = await equipe.eq("id", dados.contadorId).maybeSingle();
    if (conta.error) throw Error("Consulta indisponível.");
    if (!conta.data) return responder(404, { mensagem: "O contador não está ativo nesta cooperativa." });
    const { error } = await supabase.from("hb_fiscal_delegacoes_contador").upsert({
      cnpj, contador_id: String(conta.data.id), autorizada: dados.autorizada,
      atualizada_por: sessao.sub, atualizada_em: new Date().toISOString(),
    }, { onConflict: "cnpj,contador_id" });
    if (error) throw Error("Gravação indisponível.");
    return responder(200, { autorizada: dados.autorizada });
  } catch {
    return responder(503, { mensagem: "Não foi possível verificar ou salvar as autorizações." });
  }
}

export function GET(request: Request) {
  return acessar(request, false);
}

export function POST(request: Request) {
  return acessar(request, true);
}
