import { after, NextResponse } from "next/server";
import { requireApiAuth } from "@/lib/security/apiGuard";
import { fetchOperacionalSync } from "@/lib/supabase/cooperativaSyncStorage";
import { fetchNotasFromStorage, fetchNotasFromTable, mergeNotasSources } from "@/lib/supabase/notasStorage";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { identificarItensRascunho, listarEntregasEntrada, listarEntregasFaturaveis, montarRascunhoNfe, resumirEntradasPorCooperado } from "@/lib/faturamento/rascunhoNfe";
import { aplicarPerfisNaNotaPiloto, cnpjPilotoNfe, exigePerfilNoPiloto, montarNotaPilotoDasEntregas, selecaoPilotoNfe } from "@/lib/faturamento/pilotoNfe";
import { obterCredencialHomologacaoFocus } from "@/lib/faturamento/cadastroFiscalFocus";
import { criarFocusHomologacao } from "@/lib/faturamento/focusHomologacao";
import { documentoDestinatarioNfe, recuperarDestinatarioEnvioHomologacao, referenciaEnvioHomologacao, registrarEEnviarNfeHomologacao, reservarEntregasHomologacao } from "@/lib/faturamento/registroEnvioHomologacao";
import { buscarContraparte, prepararRascunhoComPerfis } from "@/lib/faturamento/perfisFiscaisStorage";
import { montarDadosNfe } from "@/lib/faturamento/dadosNfe";
import { obterOuArquivarDocumento } from "@/lib/faturamento/arquivoHomologacao";
import { conferirNotaExterna, sufixoReferenciaNotaExterna } from "@/lib/faturamento/notaExterna";
import { dataIsoCooperativa } from "@/utils/format";
import { podeEmitirNfeCoop } from "@/lib/faturamento/acessoNfeCoop";
import { assinarPreviaNfe, emissaoOficialHabilitada, emitirNfeProducao, identificarPrimeiraEmissao, inicioProducaoFiscal, previaNfeConfirmada } from "@/lib/faturamento/emissaoProducao";

export const runtime = "nodejs";

function responder(status: number, dados: object) {
  return NextResponse.json(dados, { status, headers: { "Cache-Control": "private, no-store" } });
}

export async function POST(request: Request) {
  const producao = process.env.VERCEL_ENV === "production";
  if (producao ? !emissaoOficialHabilitada() : process.env.HB_FISCAL_HOMOLOGACAO !== "1") {
    return responder(404, { mensagem: "Conferência de homologação indisponível." });
  }
  if (request.headers.get("origin") !== new URL(request.url).origin) {
    return responder(403, { mensagem: "Abra o faturamento pelo HB Cooperativas." });
  }
  const auth = await requireApiAuth(request);
  if (!auth.ok) return auth.response;
  const session = auth.session;
  const id = session?.cooperativaId;
  const cnpj = session?.cooperativaCnpj?.replace(/\D/g, "") ?? "";
  if (!session || !["responsavel", "contador"].includes(session.role) || !id || cnpj.length !== 14) {
    return responder(403, { mensagem: "Acesso restrito à gestão da cooperativa." });
  }
  const body = await request.json().catch(() => null);
  const { operacao, mes, pessoaId, entregaIds, totalCentavos } = body ?? {};
  const contratoId = body?.contratoId;
  if (contratoId !== undefined && (typeof contratoId !== "string" || !/^[\w-]{1,120}$/.test(contratoId))) {
    return responder(400, { mensagem: "Selecione um contrato válido." });
  }
  const transmitir = body?.transmitir === true;
  const consultar = body?.consultar === true;
  const prepararEnvioHomologacao = !producao && body?.prepararEnvioHomologacao === true && !transmitir && !consultar;
  const envioFiscal = transmitir || consultar || prepararEnvioHomologacao;
  const vincularExterna = body?.notaExterna !== undefined;
  if (producao && (vincularExterna || consultar || body?.lote === true)) {
    return responder(400, { mensagem: "Use a conferência individual para a primeira emissão oficial." });
  }
  if (vincularExterna && (envioFiscal || body?.lote === true || session.role !== "responsavel" || session.responsavelPrincipal !== true)) {
    return responder(403, { mensagem: "O vínculo de uma NF-e externa exige o responsável principal." });
  }
  const lote = body?.lote === true && operacao === "entrada" && !envioFiscal;
  const mesValido = typeof mes === "string" && /^20\d{2}-(0[1-9]|1[0-2])$/.test(mes);
  if (!mesValido || (!lote && ((operacao !== "entrada" && operacao !== "saida") ||
      typeof pessoaId !== "string" || !pessoaId.trim() || pessoaId.length > 120 ||
      !Array.isArray(entregaIds) || !entregaIds.length || entregaIds.length > 1000 ||
      entregaIds.some(item => typeof item !== "string" || !item.trim() || item.length > 120) ||
      new Set(entregaIds).size !== entregaIds.length || !Number.isSafeInteger(totalCentavos) || totalCentavos <= 0))) {
    return responder(400, { mensagem: "Revise a competência, a pessoa e as entregas selecionadas." });
  }
  if (!producao && envioFiscal && (cnpj !== cnpjPilotoNfe ||
      !selecaoPilotoNfe(operacao, mes, pessoaId, entregaIds))) {
    return responder(403, { mensagem: "O envio está disponível apenas para a seleção completa do piloto." });
  }
  if (producao && transmitir && (body?.confirmarProducao !== true || body?.itensConferidos === undefined)) {
    return responder(400, { mensagem: "Confira os itens e confirme a transmissão oficial." });
  }
  const supabase = getSupabaseAdmin();
  if (!supabase) return responder(503, { mensagem: "Base de homologação indisponível." });
  try {
    if (envioFiscal && !await podeEmitirNfeCoop(supabase, session, cnpj)) {
      return responder(403, { mensagem: "Sua conta possui somente acesso de conferência à NF-e." });
    }
    const [operacional, tabela, arquivos] = await Promise.all([
      fetchOperacionalSync(supabase, cnpj),
      fetchNotasFromTable(supabase, cnpj, undefined, true),
      fetchNotasFromStorage(supabase, cnpj, true),
    ]);
    if (!operacional) return responder(409, { mensagem: "A base operacional ainda não está disponível na nuvem." });
    const excluidas = new Set((operacional.notasPedidoExcluidas ?? []).map(nota => nota.id));
    const ativas = mergeNotasSources(tabela.notas, arquivos).filter(nota => !excluidas.has(nota.id));
    if (lote) return responder(200, {
      cooperados: resumirEntradasPorCooperado(ativas, operacional.fichaCorrida ?? [], id, mes, contratoId),
    });
    const ids = new Set<string>(entregaIds);
    const notas = ativas.filter(nota => ids.has(nota.id) && (!contratoId || nota.instituicaoId === contratoId));
    const elegiveis = operacao === "entrada"
      ? listarEntregasEntrada(notas, operacional.fichaCorrida ?? [], id, pessoaId, mes)
      : listarEntregasFaturaveis(notas, id, pessoaId, mes);
    if (elegiveis.length !== ids.size) {
      return responder(409, { mensagem: "Uma ou mais entregas ainda não constam na nuvem para esta seleção. Atualize os dados e confira novamente." });
    }
    if ((envioFiscal || vincularExterna || body?.prepararFiscal === true) && new Set(elegiveis.map(nota => nota.instituicaoId)).size !== 1) {
      return responder(409, { mensagem: "Selecione entregas de um único contrato para preparar a NF-e." });
    }
    let rascunho;
    try {
      rascunho = montarRascunhoNfe(elegiveis);
    } catch (erro) {
      return responder(409, { mensagem: erro instanceof Error ? erro.message : "Revise os valores das entregas na nuvem." });
    }
    if (rascunho.totalCentavos !== totalCentavos) {
      return responder(409, { mensagem: "O total da nuvem difere da seleção na tela. Atualize os dados antes de continuar.", totalNuvemCentavos: rascunho.totalCentavos });
    }
    if (body?.itensConferidos !== undefined &&
        JSON.stringify(body.itensConferidos) !== JSON.stringify(identificarItensRascunho(rascunho))) {
      return responder(409, { mensagem: "Os itens mudaram desde a conferência. Confira novamente antes de transmitir." });
    }
    const identidade = {
      cnpj, operacao, cooperadoId: operacao === "entrada" ? pessoaId : undefined, entregaIds: rascunho.entregaIds,
    } as const;
    if (vincularExterna) {
      const pessoa = await buscarContraparte(supabase, cnpj, id, operacao, pessoaId);
      const chave = conferirNotaExterna(body.notaExterna, cnpj, operacao, pessoa?.documento?.replace(/\D/g, "") ?? "",
        rascunho.itens, rascunho.totalCentavos);
      if (!chave) return responder(409, { mensagem: "A NF-e externa deve coincidir com a operação, a contraparte e todos os itens da seleção." });
      const referencia = "hb-hom-" + chave + sufixoReferenciaNotaExterna;
      const reservada = await reservarEntregasHomologacao(supabase, identidade, referencia);
      return responder(reservada ? 200 : 409, { mensagem: reservada
        ? "Entregas vinculadas à NF-e externa e protegidas contra novo envio em homologação."
        : "Há entregas reservadas em outra nota fiscal." });
    }
    if (!envioFiscal || producao) {
      if (body?.prepararFiscal !== true && !transmitir) return responder(200, { mensagem: "Entregas e total bruto conferidos na nuvem." });
      for (let inicio = 0; inicio < rascunho.entregaIds.length; inicio += 50) {
        const { data, error } = await supabase.from("hb_fiscal_entregas_reservadas").select("entrega_id")
          .eq("cnpj", cnpj).eq("ambiente", producao ? "producao" : "homologacao").eq("operacao", operacao)
          .eq("cooperado_id", identidade.cooperadoId ?? "").like("referencia", "%" + sufixoReferenciaNotaExterna)
          .in("entrega_id", rascunho.entregaIds.slice(inicio, inicio + 50)).limit(1);
        if (error) throw Error("Não foi possível conferir os vínculos de notas externas.");
        if (data?.length) return responder(409, { mensagem: "A seleção contém entregas vinculadas a uma NF-e externa." });
      }
      const resultado = await prepararRascunhoComPerfis(supabase, cnpj, id, operacao, pessoaId, mes, rascunho,
        producao ? "producao" : "homologacao");
      const fiscal = resultado.rascunhoFiscal;
      if (fiscal && body?.modeloCabecalho) {
        const modelo = body.modeloCabecalho;
        if (modelo.ambiente !== "1" || modelo.operacao !== operacao || modelo.documentoDestino !== fiscal.contraparte.documento) {
          return responder(409, { mensagem: "Use um XML de referência da mesma operação e contraparte." });
        }
        try {
          const master = process.env.HB_FOCUS_NFE_TOKEN_MASTER?.trim();
          const cadastro = master ? await obterCredencialHomologacaoFocus(cnpj, master) : null;
          if (!cadastro?.perfilEmitente) throw Error("Confira a UF e o regime no cadastro do emitente na Focus.");
          const perfis = new Map(fiscal.itens.map(item => [item.produtoId, item.perfilFiscal ?? null]));
          const dadosNfe = montarDadosNfe(cnpj, operacao, cadastro.perfilEmitente, fiscal.contraparte,
            modelo, rascunho, perfis, dataIsoCooperativa().slice(0, 4), body.condicoes);
          if (producao) {
            if (!master) return responder(503, { mensagem: "A integração fiscal ainda não foi configurada." });
            const { data: configuracao, error: erroConfiguracao } = await supabase.from("hb_fiscal_numeracao")
              .select("liberada_em").eq("cnpj", cnpj).eq("ambiente", "producao").maybeSingle();
            if (erroConfiguracao) return responder(503, { mensagem: "Não foi possível consultar a liberação fiscal." });
            const liberacaoCnpj = Boolean(configuracao?.liberada_em && Date.parse(configuracao.liberada_em) <= Date.now());
            let exigePrimeira = cnpj === process.env.HB_FISCAL_PRIMEIRA_NFE_CNPJ;
            if (exigePrimeira) {
              const arquivo = await supabase.storage.from("hb-cooperativa-sync")
                .list(`${cnpj}/faturamento-producao/autorizadas`, { limit: 1 });
              if (arquivo.error) return responder(503, { mensagem: "Não foi possível conferir a primeira emissão." });
              exigePrimeira = !arquivo.data?.some(item => /^hb-prd-[a-f0-9]{64}\.json$/.test(item.name));
            }
            const dataEmissao = transmitir ? body?.dataConferida : exigePrimeira
              ? process.env.HB_FISCAL_PRIMEIRA_NFE_DATA : new Date().toISOString();
            if (!dataEmissao || !Number.isFinite(Date.parse(dataEmissao)) ||
                !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?(?:Z|[+-]\d\d:\d\d)$/.test(dataEmissao) ||
                Date.parse(dataEmissao) < Date.parse(inicioProducaoFiscal)) {
              return responder(409, { mensagem: "Prepare novamente a prévia com uma data fiscal válida." });
            }
            const oficial = { ...dadosNfe, data_emissao: new Date(dataEmissao).toISOString() };
            const codigo = identificarPrimeiraEmissao(identidade, oficial);
            const liberada = liberacaoCnpj && (!exigePrimeira || codigo === process.env.HB_FISCAL_PRIMEIRA_NFE_HASH);
            if (!transmitir) return responder(200, { ...resultado, codigo, liberada,
              assinaturaPrevia: liberada ? assinarPreviaNfe(codigo, session.sub, master) : undefined,
              rascunhoFiscal: { ...fiscal, ambiente: "producao", dadosNfe: oficial },
              mensagem: liberada ? "Prévia pronta para aprovação e transmissão." : "Rascunho oficial preparado para liberação." });
            if (!liberada || !previaNfeConfirmada(body?.assinaturaPrevia, codigo, session.sub, master)) {
              return responder(409, { mensagem: "A prévia mudou ou não está liberada. Prepare e confira novamente antes de transmitir." });
            }
            if (Date.parse(dataEmissao) > Date.now()) return responder(409, { mensagem: "A data fiscal da emissão ainda não chegou." });
            const envio = await emitirNfeProducao(supabase, session, identidade, oficial, body?.assinaturaPrevia);
            if (["conflito", "bloqueada", "numeracao_divergente"].includes(envio.estado)) {
              return responder(409, { mensagem: "Reserva fiscal recusada. Confira a liberação, a numeração e as entregas." });
            }
            const status = (envio.resposta?.dados as { status?: string } | null)?.status;
            if (status === "autorizado") return responder(200, { situacao: "autorizada", mensagem: envio.documentosArquivados
              ? "NF-e oficial autorizada. XML e DANFE arquivados."
              : "NF-e oficial autorizada. Consulte novamente para completar o arquivo dos documentos." });
            if (status === "erro_autorizacao" || [400, 422].includes(envio.resposta?.statusHttp ?? 0)) {
              return responder(422, { mensagem: "A NF-e oficial foi rejeitada. Consulte a referência antes de corrigir." });
            }
            return responder(202, { mensagem: "Resultado pendente. Consulte a mesma seleção pela referência reservada." });
          }
          return responder(200, { ...resultado, rascunhoFiscal: { ...fiscal, dadosNfe },
            mensagem: "Cabeçalho e itens preparados para conferência." });
        } catch (erro) {
          return responder(409, { mensagem: erro instanceof Error ? erro.message : "Revise o cabeçalho fiscal." });
        }
      }
      return responder(resultado.rascunhoFiscal ? 200 : 409, {
        ...resultado,
        mensagem: resultado.rascunhoFiscal ? "Itens preparados. Importe o XML de referência para conferir o cabeçalho."
          : "Há dados fiscais pendentes na seleção.",
      });
    }

    const master = process.env.HB_FOCUS_NFE_TOKEN_MASTER?.trim();
    if (!master) return responder(503, { mensagem: "Inicie a homologação com a credencial da Focus." });
    const { credencial } = await obterCredencialHomologacaoFocus(cnpj, master);
    if (!credencial) return responder(503, { mensagem: "Credencial de homologação indisponível." });
    const referencia = referenciaEnvioHomologacao(identidade);
    let nomeContraparte: string | undefined;
    let payload: Record<string, unknown> | undefined;
    if (!consultar) {
      nomeContraparte = (await buscarContraparte(supabase, cnpj, id, operacao, pessoaId))?.nome;
      if (!nomeContraparte?.trim()) return responder(409, { mensagem: "Confira o nome no cadastro da cooperativa antes de transmitir." });
      const nota = montarNotaPilotoDasEntregas(cnpj, operacao, rascunho);
      payload = nota;
      if (body?.usarPerfis === true || exigePerfilNoPiloto(rascunho.entregaIds)) {
        const preparado = await prepararRascunhoComPerfis(supabase, cnpj, id, operacao, pessoaId, mes, rascunho);
        const fiscal = preparado.rascunhoFiscal;
        const produto = fiscal?.itens[0]?.perfilFiscal;
        if (!fiscal || !produto) return responder(409, { mensagem: "Complete os perfis fiscais antes de transmitir com os cadastros." });
        try {
          payload = aplicarPerfisNaNotaPiloto(nota, fiscal.contraparte, produto);
        } catch (erro) {
          return responder(409, { mensagem: erro instanceof Error ? erro.message : "Revise os perfis fiscais." });
        }
      }
      const data = prepararEnvioHomologacao ? payload.data_emissao : body?.dataConferida;
      if (typeof data !== "string" || !Number.isFinite(Date.parse(data))) {
        return responder(409, { mensagem: "Prepare a prévia de homologação antes de transmitir." });
      }
      payload = { ...payload, data_emissao: data };
      const documentoDestinatario = documentoDestinatarioNfe(payload);
      if (!documentoDestinatario) return responder(409, { mensagem: "Confira o destinatário da prévia antes de transmitir." });
      const codigo = "homologacao:" + identificarPrimeiraEmissao(identidade, { ...payload, nomeContraparte });
      if (prepararEnvioHomologacao) {
        return responder(200, { dataConferida: data, assinaturaPrevia: assinarPreviaNfe(codigo, session.sub, master), documentoDestinatario,
          mensagem: "Prévia de homologação pronta. Confira os dados antes de autorizar o envio de teste." });
      }
      if (!previaNfeConfirmada(body?.assinaturaPrevia, codigo, session.sub, master)) {
        return responder(409, { mensagem: "A prévia de homologação mudou. Prepare e confira novamente." });
      }
    }
    const envio = !payload ? null : await registrarEEnviarNfeHomologacao(
      supabase, { ...identidade, nomeContraparte }, payload, credencial,
    );
    if (envio?.estado === "entrega_em_outro_lote") {
      return responder(409, { mensagem: "Uma ou mais entregas já estão reservadas em outra NF-e. Confira a seleção original." });
    }
    const resposta = !envio || envio.estado === "consultar_referencia"
      ? await criarFocusHomologacao(credencial).consultar(referencia) : envio.resposta;
    const dados = resposta?.dados as { ref?: unknown; cnpj_emitente?: unknown; status?: unknown; mensagem_sefaz?: unknown;
      mensagem?: unknown; caminho_xml_nota_fiscal?: unknown; caminho_danfe?: unknown } | null;
    if (resposta?.statusHttp === 200 && (dados?.ref !== referencia || dados.cnpj_emitente !== cnpj)) {
      return responder(502, { mensagem: "A Focus não confirmou a referência da seleção." });
    }
    const detalhe = dados?.mensagem_sefaz ?? dados?.mensagem;
    if (dados?.status === "autorizado") {
      const focus = criarFocusHomologacao(credencial);
      const caminhoXml = dados.caminho_xml_nota_fiscal;
      const caminhoDanfe = dados.caminho_danfe;
      if (dados.ref === referencia && dados.cnpj_emitente === cnpj && !body?.obterXml) {
        after(async () => {
          await Promise.allSettled([
            typeof caminhoXml === "string" && obterOuArquivarDocumento(supabase, cnpj, referencia, "xml",
              () => focus.obterXmlOriginal(caminhoXml)),
            typeof caminhoDanfe === "string" && obterOuArquivarDocumento(supabase, cnpj, referencia, "pdf",
              () => focus.obterDanfe(caminhoDanfe)),
          ]);
        });
      }
      if (consultar && body?.obterXml === true) {
        if (resposta?.statusHttp !== 200 || typeof caminhoXml !== "string") {
          return responder(409, { mensagem: "XML autorizado ainda indisponível na Focus." });
        }
        try {
          const arquivo = await obterOuArquivarDocumento(supabase, cnpj, referencia, "xml",
            () => focus.obterXmlOriginal(caminhoXml));
          if (!arquivo) return responder(409, { mensagem: "XML autorizado ainda indisponível." });
          const documentoDestinatario = await recuperarDestinatarioEnvioHomologacao(supabase, cnpj, referencia);
          return responder(200, { xml: await arquivo.text(), documentoDestinatario });
        } catch {
          return responder(502, { mensagem: "Não foi possível recuperar o XML autorizado da Focus." });
        }
      }
      return responder(200, { situacao: "autorizada", mensagem: "NF-e das entregas autorizada em homologação." });
    }
    if (dados?.status === "processando_autorizacao" || resposta?.statusHttp === 202) {
      return responder(202, { mensagem: "NF-e das entregas recebida. Consulte o resultado em instantes." });
    }
    if (dados?.status === "erro_autorizacao" || resposta?.statusHttp === 400 || resposta?.statusHttp === 422) {
      return responder(422, { mensagem: "NF-e das entregas rejeitada. " + (typeof detalhe === "string" ? detalhe.slice(0, 500) : "") });
    }
    return responder(502, { mensagem: "Resultado pendente. Consulte novamente a mesma seleção." });
  } catch {
    return responder(503, { mensagem: envioFiscal
      ? "A transmissão não foi confirmada. Consulte novamente a mesma seleção."
      : "A nuvem não respondeu à conferência. Tente novamente." });
  }
}
