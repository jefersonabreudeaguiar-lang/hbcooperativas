import { NextResponse } from "next/server";
import { requireApiAuth } from "@/lib/security/apiGuard";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { obterCredencialHomologacaoFocus } from "@/lib/faturamento/cadastroFiscalFocus";
import { criarFocusHomologacao } from "@/lib/faturamento/focusHomologacao";
import { cnpjPilotoNfe, montarNotaPiloto } from "@/lib/faturamento/pilotoNfe";
import { caminhoEnvioHomologacao, referenciaEnvioHomologacao, registrarEEnviarNfeHomologacao } from "@/lib/faturamento/registroEnvioHomologacao";

export const runtime = "nodejs";

function responder(status: number, mensagem: string, referencia?: string) {
  return NextResponse.json({ mensagem, referencia }, { status, headers: { "Cache-Control": "private, no-store" } });
}

function mensagemFocus(resposta: { statusHttp: number; dados: unknown }) {
  const dados = resposta.dados as { status?: unknown; status_sefaz?: unknown; mensagem_sefaz?: unknown; mensagem?: unknown } | null;
  if (dados?.status === "autorizado") return "NF-e de teste autorizada pela SEFAZ.";
  if (dados?.status === "processando_autorizacao") return "NF-e de teste recebida. Aguardando autorização da SEFAZ.";
  const detalhe = dados?.mensagem_sefaz ?? dados?.mensagem;
  if (dados?.status === "erro_autorizacao" || [400, 422].includes(resposta.statusHttp)) {
    return typeof detalhe === "string" ? "NF-e de teste rejeitada. " + detalhe.slice(0, 500) : "NF-e de teste rejeitada.";
  }
  if (resposta.statusHttp === 202) return "NF-e de teste recebida. Consulte o resultado em instantes.";
  return "Resultado ainda indisponível. Consulte a mesma referência em instantes.";
}

async function piloto(request: Request, enviar: boolean) {
  if (process.env.VERCEL_ENV === "production" || process.env.HB_FISCAL_HOMOLOGACAO !== "1") {
    return responder(404, "Emissão de teste indisponível.");
  }
  const url = new URL(request.url);
  if (enviar && request.headers.get("origin") !== url.origin) return responder(403, "Abra o teste no HB Cooperativas.");
  const auth = await requireApiAuth(request);
  if (!auth.ok) return auth.response;
  const session = auth.session;
  const cnpj = session?.cooperativaCnpj?.replace(/\D/g, "") ?? "";
  const autorizado = session?.role === "responsavel" && session.responsavelPrincipal === true;
  if (cnpj !== cnpjPilotoNfe || (!autorizado && (enviar || session?.role !== "contador"))) {
    return responder(403, "Perfil sem acesso ao teste fiscal.");
  }
  const operacao = url.searchParams.get("operacao");
  if (operacao !== "entrada" && operacao !== "saida") return responder(400, "Escolha entrada ou saída.");
  // A primeira rodada recebeu rejeição definitiva nas duas operações.
  const identidade = { cnpj, operacao, cooperadoId: "piloto-nfe-v2", entregaIds: ["piloto-nfe-v2"] } as const;
  const referencia = referenciaEnvioHomologacao(identidade);
  const supabase = getSupabaseAdmin();
  const master = process.env.HB_FOCUS_NFE_TOKEN_MASTER?.trim();
  if (!supabase || !master) return responder(503, "Inicie a homologação com a credencial da Focus.");
  const bucket = supabase.storage.from("hb-cooperativa-sync");
  const caminho = caminhoEnvioHomologacao(cnpj, referencia);

  try {
    if (!enviar) {
      const reserva = await bucket.download(caminho, { cacheNonce: crypto.randomUUID() });
      if (String(reserva.error?.statusCode) === "404") return responder(200, "Ainda não há envio para este teste.");
      if (reserva.error) return responder(503, "Não foi possível consultar o registro do teste.");
    }
    const { credencial } = await obterCredencialHomologacaoFocus(cnpj, master);
    if (!credencial) return responder(503, "A Focus não disponibilizou a credencial de teste deste CNPJ.");
    if (enviar) {
      const envio = await registrarEEnviarNfeHomologacao(supabase, { ...identidade, nomeContraparte: "Teste de integração" },
        montarNotaPiloto(cnpj, operacao), credencial);
      if (envio.estado !== "consultar_referencia") {
        if (envio.estado === "consulta_falhou" || !envio.resposta) {
          return responder(502, "Envio sem confirmação. Consulte a referência antes de tentar novamente.", referencia);
        }
        return responder(200, mensagemFocus(envio.resposta), referencia);
      }
    }
    const resultado = await criarFocusHomologacao(credencial).consultar(referencia);
    const dados = resultado.dados as { cnpj_emitente?: unknown; ref?: unknown } | null;
    if (resultado.statusHttp === 200 && (dados?.cnpj_emitente !== cnpj || dados.ref !== referencia)) {
      return responder(502, "A Focus retornou uma referência diferente da solicitada.", referencia);
    }
    return responder(200, mensagemFocus(resultado), referencia);
  } catch {
    return responder(502, "Não foi possível confirmar o teste. Consulte a referência antes de tentar novamente.", referencia);
  }
}

export const GET = (request: Request) => piloto(request, false);
export const POST = (request: Request) => piloto(request, true);
