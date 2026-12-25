import { NextResponse } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { requireApiAuth } from "@/lib/security/apiGuard";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { caminhoEnvioHomologacao, referenciaEnvioHomologacao } from "@/lib/faturamento/registroEnvioHomologacao";
import { obterCredencialHomologacaoFocus } from "@/lib/faturamento/cadastroFiscalFocus";
import { criarFocusHomologacao } from "@/lib/faturamento/focusHomologacao";
import { cnpjPilotoNfe, listarSelecoesPilotoNfe } from "@/lib/faturamento/pilotoNfe";
import { buscarContraparte } from "@/lib/faturamento/perfisFiscaisStorage";
import { obterOuArquivarDocumento } from "@/lib/faturamento/arquivoHomologacao";

export const runtime = "nodejs";
const bucketNome = "hb-cooperativa-sync";
const formatoReferencia = /^hb-hom-[a-f0-9]{64}$/;
const formatoReferenciaOficial = /^hb-prd-[a-f0-9]{64}$/;
const formatoMes = /^20\d{2}-(0[1-9]|1[0-2])$/;
const privado = { "Cache-Control": "private, no-store" };

function erro(status: number, mensagem: string) {
  return NextResponse.json({ mensagem }, { status, headers: privado });
}

type Registro = { operacao: "entrada" | "saida"; reservadoEm: string; valorTotal?: number; nomeContraparte?: string };
type NotaFocus = { cnpj_emitente?: string; ref?: string; chave_nfe?: string; numero?: number | string;
  status?: string; caminho_xml_nota_fiscal?: string; caminho_danfe?: string };

async function lerRegistro(supabase: SupabaseClient, cnpj: string, referencia: string): Promise<Registro | null> {
  const { data, error } = await supabase.storage.from(bucketNome).download(caminhoEnvioHomologacao(cnpj, referencia),
    { cacheNonce: crypto.randomUUID() }, { cache: "no-store" });
  if (String(error?.statusCode) === "404") return null;
  if (error || !data) throw Error("Registro indisponível.");
  const registro = JSON.parse(await data.text());
  if (registro?.referencia !== referencia || !["entrada", "saida"].includes(registro.operacao) ||
      typeof registro.reservadoEm !== "string" || !Number.isFinite(Date.parse(registro.reservadoEm))) {
    throw Error("Registro inválido.");
  }
  return registro;
}

const mesDaEmissao = (iso: string) => new Intl.DateTimeFormat("sv-SE", {
  timeZone: "America/Fortaleza", year: "numeric", month: "2-digit",
}).format(new Date(iso));

export async function GET(request: Request) {
  const producao = process.env.VERCEL_ENV === "production";
  if (producao ? process.env.HB_FISCAL_ARQUIVO_OFICIAL !== "1" : process.env.HB_FISCAL_HOMOLOGACAO !== "1") {
    return erro(404, "Histórico fiscal de homologação indisponível.");
  }
  const auth = await requireApiAuth(request);
  if (!auth.ok) return auth.response;
  const session = auth.session;
  const cnpj = session?.cooperativaCnpj?.replace(/\D/g, "") ?? "";
  if (!session?.cooperativaId || !["responsavel", "contador"].includes(session.role) || !/^\d{14}$/.test(cnpj)) {
    return erro(403, "O histórico é reservado à gestão e ao contador da cooperativa.");
  }
  const { searchParams } = new URL(request.url);
  const referencia = searchParams.get("referencia");
  const formato = searchParams.get("formato");
  const mes = searchParams.get("mes") ?? "";
  if (referencia ? !(producao ? formatoReferenciaOficial : formatoReferencia).test(referencia) ||
      (formato !== "pdf" && formato !== "xml") : !formatoMes.test(mes)) {
    return erro(400, "Informe o mês ou selecione um documento do histórico.");
  }
  const supabase = getSupabaseAdmin();
  if (!supabase) return erro(503, "Arquivo fiscal de homologação indisponível.");
  try {
    const tipoArquivo = formato === "pdf" ? "application/pdf" : "application/xml";
    const documento = (bytes: ArrayBuffer | Blob) => new Response(bytes, { headers: { ...privado,
      "X-Content-Type-Options": "nosniff", "Content-Type": tipoArquivo,
      "Content-Disposition": `attachment; filename="nfe-${referencia}.${formato}"`,
    } });
    if (producao) {
      if (referencia && (formato === "xml" || formato === "pdf")) {
        const arquivo = await obterOuArquivarDocumento(supabase, cnpj, referencia, formato, undefined, "producao");
        return arquivo ? documento(arquivo) : erro(404, "Documento ainda indisponível nesta cooperativa.");
      }
      const bucket = supabase.storage.from(bucketNome);
      const pasta = `${cnpj}/faturamento-producao/autorizadas`;
      const notas = [];
      for (let offset = 0; ; offset += 50) {
        const objetos = await bucket.list(pasta, { limit: 50, offset, sortBy: { column: "name", order: "asc" } });
        if (objetos.error) throw Error("Histórico oficial indisponível.");
        for (const objeto of objetos.data) {
          if (!objeto.name.endsWith(".json") || !formatoReferenciaOficial.test(objeto.name.slice(0, -5))) continue;
          const arquivo = await bucket.download(pasta + "/" + objeto.name);
          if (arquivo.error) throw Error("Registro oficial indisponível.");
          const nota = JSON.parse(await arquivo.data.text());
          if (nota.referencia + ".json" === objeto.name && Number.isFinite(Date.parse(nota.emitidaEm)) &&
              mesDaEmissao(nota.emitidaEm) === mes) notas.push(nota);
        }
        if (objetos.data.length < 50) break;
      }
      notas.sort((a, b) => b.emitidaEm.localeCompare(a.emitidaEm));
      return NextResponse.json({ notas }, { headers: privado });
    }
    if (referencia && (formato === "pdf" || formato === "xml")) {
      if (!(await lerRegistro(supabase, cnpj, referencia))) return erro(404, "Nota não encontrada nesta cooperativa.");
      const salvo = await obterOuArquivarDocumento(supabase, cnpj, referencia, formato);
      if (salvo) return documento(salvo);
    }
    const master = process.env.HB_FOCUS_NFE_TOKEN_MASTER?.trim();
    if (!master) return erro(503, "Integração de homologação indisponível.");
    const { credencial } = await obterCredencialHomologacaoFocus(cnpj, master);
    if (!credencial) return erro(503, "A Focus não disponibilizou a credencial da cooperativa.");
    const focus = criarFocusHomologacao(credencial);
    async function consultarNota(ref: string) {
      const resposta = await focus.consultar(ref);
      if (resposta.statusHttp === 404) return null;
      const nota = resposta.dados as NotaFocus | null;
      if (resposta.statusHttp !== 200 || nota?.cnpj_emitente !== cnpj || nota.ref !== ref) throw Error("Consulta indisponível.");
      return nota.status === "autorizado" || nota.status === "cancelado" ? nota : null;
    }
    if (referencia && (formato === "pdf" || formato === "xml")) {
      const nota = await consultarNota(referencia);
      const caminho = formato === "pdf" ? nota?.caminho_danfe : nota?.caminho_xml_nota_fiscal;
      if (typeof caminho !== "string") return erro(404, "Documento ainda indisponível.");
      const arquivo = await obterOuArquivarDocumento(supabase, cnpj, referencia, formato,
        () => formato === "pdf" ? focus.obterDanfe(caminho) : focus.obterXmlOriginal(caminho));
      return arquivo ? documento(arquivo) : erro(503, "Não foi possível guardar a cópia do documento. Tente novamente.");
    }

    const notas = [];
    const selecoes = new Map(listarSelecoesPilotoNfe(cnpj).map(selecao => [
      referenciaEnvioHomologacao({ cnpj, operacao: selecao.operacao, cooperadoId: selecao.pessoaId, entregaIds: selecao.entregaIds }), selecao,
    ]));
    const testesDeIntegracao = new Set(cnpj === cnpjPilotoNfe ? (["entrada", "saida"] as const).map(operacao =>
      referenciaEnvioHomologacao({ cnpj, operacao, cooperadoId: "piloto-nfe-v2", entregaIds: ["piloto-nfe-v2"] })) : []);
    const cooperativaId = session.cooperativaId;
    const pasta = `${cnpj}/faturamento-homologacao/envios`;
    for (let offset = 0; ; offset += 100) {
      const { data, error } = await supabase.storage.from(bucketNome).list(pasta, {
        limit: 100, offset, sortBy: { column: "name", order: "asc" },
      });
      if (error || !data) throw Error("Histórico indisponível.");
      for (let inicio = 0; inicio < data.length; inicio += 8) {
        const grupo = await Promise.all(data.slice(inicio, inicio + 8).map(async objeto => {
          const ref = objeto.name.replace(/\.json$/, "");
          if (!objeto.name.endsWith(".json") || !formatoReferencia.test(ref)) return null;
          const registro = await lerRegistro(supabase, cnpj, ref);
          if (!registro || mesDaEmissao(registro.reservadoEm) !== mes) return null;
          const nota = await consultarNota(ref);
          if (!nota) return null;
          const anterior = selecoes.get(ref);
          const nomeContraparte = registro.nomeContraparte ?? (anterior
            ? await buscarContraparte(supabase, cnpj, cooperativaId, anterior.operacao, anterior.pessoaId)
              .then(pessoa => pessoa?.nome).catch(() => undefined)
            : testesDeIntegracao.has(ref) ? "Teste de integração" : undefined);
          return { referencia: ref, numero: String(nota.numero ?? ""), situacao: nota.status, operacao: registro.operacao,
            emitidaEm: registro.reservadoEm, valorTotal: registro.valorTotal ?? null, nomeContraparte: nomeContraparte ?? null,
            temPdf: Boolean(nota.caminho_danfe), temXml: Boolean(nota.caminho_xml_nota_fiscal) };
        }));
        for (const item of grupo) if (item) notas.push(item);
      }
      if (data.length < 100) break;
    }
    notas.sort((a, b) => b.emitidaEm.localeCompare(a.emitidaEm));
    return NextResponse.json({ notas }, { headers: privado });
  } catch {
    return erro(502, "Não foi possível consultar o histórico fiscal completo. Tente novamente.");
  }
}
