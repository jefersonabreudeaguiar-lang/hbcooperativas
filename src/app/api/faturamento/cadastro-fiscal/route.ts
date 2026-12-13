import { NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import { requireApiAuth } from "@/lib/security/apiGuard";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { atualizarNumeracaoFiscalFocus, consultarEmitenteFiscalFocus, criarEmitenteFiscalFocus, montarCadastroFiscalFocus, obterCredencialFocus, obterCredencialHomologacaoFocus, simularCadastroFiscalFocus } from "@/lib/faturamento/cadastroFiscalFocus";
import { consultarCredencialNfeHomologacao } from "@/lib/faturamento/focusHomologacao";

export const runtime = "nodejs";

function responder(status: number, mensagem: string) {
  return NextResponse.json({ mensagem }, { status, headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: Request) {
  const acao = new URL(request.url).searchParams.get("acao");
  const producao = process.env.VERCEL_ENV === "production";
  const consultaNumeracao = acao === "consultar-numeracao-producao";
  const configurarNumeracao = acao === "configurar-numeracao-producao";
  if (producao ? !consultaNumeracao && !configurarNumeracao : configurarNumeracao || process.env.HB_FISCAL_HOMOLOGACAO !== "1") {
    return responder(404, "Cadastro fiscal de teste indisponível.");
  }
  if (request.headers.get("origin") !== new URL(request.url).origin) {
    return responder(403, "Abra o formulário no HB Cooperativas.");
  }
  const auth = await requireApiAuth(request);
  if (!auth.ok) return auth.response;
  const session = auth.session;
  if (!session || session.role !== "responsavel" || session.responsavelPrincipal !== true) {
    return responder(403, "Somente o responsável principal pode validar o certificado.");
  }
  const cnpj = session.cooperativaCnpj?.replace(/\D/g, "") ?? "";
  if (cnpj.length !== 14) return responder(403, "A sessão não possui um CNPJ vinculado.");
  const token = process.env.HB_FOCUS_NFE_TOKEN_MASTER?.trim();
  if (!token) return responder(503, "A integração fiscal da plataforma ainda não foi configurada.");
  if (configurarNumeracao) return gravarNumeracao(request, cnpj, token);
  if (consultaNumeracao) {
    try {
      const { status, cadastrado, numeracaoProducao } = await obterCredencialFocus(cnpj, token, "producao");
      if (status !== 200) return responder(502, "A Focus não confirmou a consulta da numeração.");
      if (!cadastrado || !numeracaoProducao) return responder(409, "A Focus ainda não informou uma série e um próximo número para este CNPJ.");
      if (producao) {
        const supabase = getSupabaseAdmin();
        if (!supabase) return responder(503, "Configuração fiscal do HB indisponível.");
        const { data, error } = await supabase.from("hb_fiscal_numeracao")
          .select("serie,numero_inicial,liberada_em").eq("cnpj", cnpj).eq("ambiente", "producao").maybeSingle();
        if (error) return responder(503, "Não foi possível consultar a numeração do HB.");
        const provedor = `Focus: série ${numeracaoProducao.serie}, próximo número ${numeracaoProducao.numero}.`;
        if (!data) return responder(200, `${provedor} Falta registrar a numeração inicial no HB.`);
        const numeroValido = data.liberada_em
          ? numeracaoProducao.numero >= data.numero_inicial
          : numeracaoProducao.numero === data.numero_inicial;
        const coincide = data.serie === numeracaoProducao.serie && numeroValido;
        return responder(200, `${provedor} HB: série ${data.serie}, número inicial ${data.numero_inicial}. ${coincide
          ? "Numeração compatível." : "Numeração divergente. Confira antes da emissão."}`);
      }
      return responder(200, `Série ${numeracaoProducao.serie} · Próximo número ${numeracaoProducao.numero}. Consulta sem emissão.`);
    } catch {
      return responder(502, "A Focus não respondeu à consulta da numeração. Tente novamente.");
    }
  }
  if (acao === "verificar-conexao") {
    try {
      const { status, cadastrado, credencial } = await obterCredencialHomologacaoFocus(cnpj, token);
      if (status === 200 && !cadastrado) return responder(200, "Conexão com a Focus confirmada. O CNPJ ainda não está cadastrado nesta conta Focus.");
      if (status === 200 && credencial) {
        const aceita = await consultarCredencialNfeHomologacao(credencial, "hb-teste-" + randomUUID());
        return responder(aceita ? 200 : 502, aceita
          ? "Credencial de NF-e da cooperativa confirmada em homologação. Nenhuma nota foi emitida."
          : "CNPJ cadastrado, mas a consulta de NF-e em homologação não confirmou a credencial.");
      }
      if (status === 200) return responder(502, "O CNPJ está cadastrado, mas a Focus não disponibilizou a credencial de homologação.");
      if (status === 401 || status === 403) return responder(502, "A Focus recusou a credencial. Confira se foi usado o Token Master.");
      return responder(502, "A Focus não confirmou a conexão. Tente novamente.");
    } catch {
      return responder(502, "A Focus não respondeu à consulta. Tente novamente.");
    }
  }
  const supabase = getSupabaseAdmin();
  if (!supabase) return responder(503, "Cadastro da cooperativa indisponível.");
  const { data, error } = await supabase.from("cooperativas").select("nome").eq("cnpj", cnpj).maybeSingle();
  if (error || !data?.nome) return responder(503, "Não foi possível confirmar a cooperativa da sessão.");
  const tamanho = Number(request.headers.get("content-length") ?? 0);
  if (tamanho > 1_200_000) return responder(413, "Selecione um certificado A1 de até 1 MB.");
  const form = await request.formData().catch(() => null);
  const cadastro = form && montarCadastroFiscalFocus(form, cnpj, data.nome);
  if (!cadastro) return responder(400, "Revise o endereço, a inscrição estadual, o regime fiscal e o certificado A1.");
  if (acao === "cadastrar-emitente") {
    if (form?.get("autorizar_focus") !== "on") return responder(400, "Autorize o cadastro do certificado na Focus.");
    try {
      const atual = await consultarEmitenteFiscalFocus(cnpj, token);
      if (atual.status !== 200) return responder(502, "Não foi possível consultar o cadastro antes de prosseguir.");
      if (atual.cadastrado) return responder(200, "Este CNPJ já está cadastrado na Focus. O certificado existente foi preservado.");
      const resultado = await criarEmitenteFiscalFocus(cadastro, token);
      if (resultado >= 200 && resultado < 300) {
        const confirmado = await consultarEmitenteFiscalFocus(cnpj, token);
        if (confirmado.cadastrado) return responder(200, "Emitente cadastrado e confirmado na Focus. Nenhuma nota foi emitida.");
      }
      if ([400, 422].includes(resultado)) {
        return responder(422, "A Focus recusou o cadastro. Revise os dados fiscais e o certificado A1.");
      }
      return responder(502, "Cadastro ainda não confirmado. Consulte o CNPJ na Focus antes de repetir.");
    } catch {
      return responder(502, "O resultado do cadastro é incerto. Consulte o CNPJ na Focus antes de repetir.");
    }
  }
  try {
    const status = await simularCadastroFiscalFocus(cadastro, token);
    if (status >= 200 && status < 300) return responder(200, "A Focus aceitou a simulação. Nenhum cadastro foi salvo.");
    if ([400, 409, 422].includes(status)) return responder(422, "A Focus recusou a simulação. Confira se o CNPJ já está cadastrado e revise o A1 e os dados fiscais.");
    return responder(502, "A Focus não confirmou a validação. Verifique a integração de teste.");
  } catch {
    return responder(502, "A Focus não respondeu à validação. Tente novamente.");
  }
}

async function gravarNumeracao(request: Request, cnpj: string, token: string) {
  const dados = await request.json().catch(() => null);
  const { serie, numero, confirmar } = dados ?? {};
  if (!Number.isInteger(serie) || serie < 0 || serie > 999 || !Number.isInteger(numero) ||
      numero < 1 || numero > 999999999 || confirmar !== true) {
    return responder(400, "Informe a série e o número inicial após conferir o histórico do emissor anterior.");
  }
  const supabase = getSupabaseAdmin();
  if (!supabase) return responder(503, "Configuração fiscal do HB indisponível.");

  try {
    const foco = await obterCredencialFocus(cnpj, token, "producao");
    if (!foco.empresaId || !foco.numeracaoProducao || foco.numeracaoProducao.serie !== serie || foco.numeracaoProducao.numero > numero) {
      return responder(409, "A série diverge da Focus ou o número informado é anterior ao atual do provedor.");
    }
    const { error: erroReserva } = await supabase.from("hb_fiscal_numeracao").upsert({
      cnpj, ambiente: "producao", serie, numero_inicial: numero, liberada_em: null,
    }, { onConflict: "cnpj,ambiente", ignoreDuplicates: true });
    if (erroReserva) return responder(503, "Não foi possível registrar a numeração inicial no HB.");
    const { data, error } = await supabase.from("hb_fiscal_numeracao").select("serie,numero_inicial,liberada_em")
      .eq("cnpj", cnpj).eq("ambiente", "producao").maybeSingle();
    if (error || !data) return responder(503, "Não foi possível conferir o registro no HB.");
    if (data.liberada_em || data.serie !== serie || data.numero_inicial !== numero) {
      return responder(409, "Já existe uma configuração fiscal diferente ou liberada para este CNPJ.");
    }
    const estado = await atualizarNumeracaoFiscalFocus(cnpj, token, serie, numero);
    if (estado === "confirmada") {
      return responder(200, `Série ${serie}, número inicial ${numero}, confirmados no HB e na Focus. Emissão ainda bloqueada.`);
    }
    return responder(409, "A numeração ficou registrada no HB e ainda não foi confirmada na Focus. Confira o retorno antes da liberação.");
  } catch {
    return responder(502, "A configuração não pôde ser confirmada. Consulte a série e o próximo número antes de tentar novamente.");
  }
}
