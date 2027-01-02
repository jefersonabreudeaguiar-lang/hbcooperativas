import { NextResponse } from "next/server";
import { publicacaoContratosApagariaItens } from "@/services/contratosPublicacaoGuard";
import { getSupabaseAdmin, isSupabaseConfigured } from "@/lib/supabase/admin";
import { normalizeCnpj } from "@/utils/cooperativa";
import { guardCooperativaApi } from "@/lib/security/apiGuard";
import { canSessionPerform } from "@/lib/security/serverPermissions";
import { logServerMutationAudit } from "@/lib/security/serverAudit";
import {
  fetchContratosSync,
  CooperativaSyncStorageUnavailable,
  fetchOperacionalSync,
  uploadContratosSync,
  uploadOperacionalSync,
  type ContratosSyncPayload,
  type OperacionalSyncPayload,
} from "@/lib/supabase/cooperativaSyncStorage";
import {
  deleteAllNotasForCnpj,
  fetchNotasFromStorage,
  fetchNotasFromTable,
  fetchNotasMaxUpdatedAt,
  mergeNotasSources,
} from "@/lib/supabase/notasStorage";
import { avaliarFullResetOperacionalCompletude } from "@/services/cooperativaSyncCloudService";
import {
  aplicarPreservacaoPagamentosConfirmadosNoOperacionalComAudit,
  sanitizarOperacionalSyncPayload,
} from "@/services/pagamentoIntegridadeService";
import {
  aplicarPreservacaoFinanceiraFullResetNoOperacional,
} from "@/services/pagamentoRegistroMerge";
import { reconciliarFichaFromNotasConferidas } from "@/services/notaPedidoService";
import { idsDuplicadosInconsistentesFichaCorrida } from "@/services/fichaCorridaPagamentoGuard";
import { markHbStaleBeforeOperacionalUpload } from "@/modules/hb-credit/engine/operationalAuthoritativeCreditBaseChange";
import { fetchCooperadosFromStorage } from "@/lib/supabase/cooperadosStorage";
import { atualizarNotaPrestacao, conferirNotaPrestacao, criarPrestacaoContas, excluirFotoPendentePrestacao, TIPO_REPASSE_LABELS } from "@/services/prestacaoContasService";
import type { AppData, Comunicado, PrestacaoContas } from "@/types";

export const dynamic = "force-dynamic";
export const revalidate = 0;
/** POST operacional: guard HB + upload podem levar dezenas de segundos em cooperativas grandes. */
export const maxDuration = 120;

async function readSync(request: Request) {
  if (!isSupabaseConfigured()) {
    return NextResponse.json({ configured: false, contratos: null, operacional: null });
  }

  const { searchParams } = new URL(request.url);
  const cnpj = normalizeCnpj(searchParams.get("cnpj") ?? "");
  if (cnpj.length !== 14) {
    return NextResponse.json({ error: "CNPJ inválido." }, { status: 400 });
  }

  const guard = await guardCooperativaApi(request, cnpj);
  if (!guard.ok) return guard.response;

  const supabase = getSupabaseAdmin();
  if (!supabase) {
    return NextResponse.json({ configured: false, contratos: null, operacional: null });
  }

  if (searchParams.get("section") === "livro-caixa") {
    if (!guard.session || !canSessionPerform(guard.session, "livro_caixa", "view")) {
      return NextResponse.json({ error: "Sem acesso ao Livro Caixa." }, { status: 403 });
    }
    const operacional = await fetchOperacionalSync(supabase, cnpj);
    if (!operacional) return NextResponse.json({ error: "Livro Caixa indisponível." }, { status: 404 });
    return NextResponse.json({
      livroCaixa: operacional.livroCaixa ?? [],
      livroCaixaExcluidos: operacional.livroCaixaExcluidos ?? [],
    }, { headers: { "Cache-Control": "private, no-store" } });
  }

  if (searchParams.get("section") === "contratos") {
    const contratos = await fetchContratosSync(supabase, cnpj);
    return NextResponse.json({ configured: true, contratos });
  }

  if (searchParams.get("revisionOnly") === "1") {
    const [contratos, operacionalRaw, notasUpdatedAt] = await Promise.all([
      fetchContratosSync(supabase, cnpj),
      fetchOperacionalSync(supabase, cnpj),
      fetchNotasMaxUpdatedAt(supabase, cnpj),
    ]);
    return NextResponse.json({
      configured: true,
      revisionOnly: true,
      operacionalUpdatedAt: operacionalRaw?.updatedAt ?? null,
      operationalResetVersion: operacionalRaw?.operationalResetVersion ?? 0,
      contratosUpdatedAt: contratos?.updatedAt ?? null,
      notasUpdatedAt,
    });
  }

  const [contratos, operacionalRaw] = await Promise.all([
    fetchContratosSync(supabase, cnpj),
    fetchOperacionalSync(supabase, cnpj),
  ]);

  const operacional = operacionalRaw
    ? operacionalRaw.fullReset === true
      ? operacionalRaw
      : sanitizarOperacionalSyncPayload(operacionalRaw, reconciliarFichaFromNotasConferidas)
    : null;

  return NextResponse.json({ configured: true, contratos, operacional });
}

async function writeSync(request: Request) {
  if (!isSupabaseConfigured()) {
    return NextResponse.json({ error: "Nuvem não configurada.", configured: false }, { status: 503 });
  }

  const body = await request.json().catch(() => null);
  if (!body?.section || !body?.payload) {
    return NextResponse.json({ error: "Corpo inválido." }, { status: 400 });
  }

  const cnpj = normalizeCnpj(String(body.cnpj ?? ""));
  if (cnpj.length !== 14) {
    return NextResponse.json({ error: "CNPJ inválido." }, { status: 400 });
  }

  const guard = await guardCooperativaApi(request, cnpj, {
    requireManagement: true,
    write: true,
    checkSaas: true,
  });
  if (!guard.ok) return guard.response;

  const supabase = getSupabaseAdmin();
  if (!supabase) {
    return NextResponse.json({ error: "Cliente Supabase indisponível." }, { status: 503 });
  }

  const section = String(body.section);
  if (section === "publicar-comunicados") {
    const session = guard.session;
    if (!session || !canSessionPerform(session, "comunicados", "create")) {
      return NextResponse.json({ error: "Sem permissão para publicar avisos." }, { status: 403 });
    }
    const avisos = body.payload.comunicados as Comunicado[] | undefined;
    if (!Array.isArray(avisos) || !avisos.length || avisos.length > 100 || avisos.some((aviso) =>
      !aviso || typeof aviso.id !== "string" || !/^cm_[\w-]+$/.test(aviso.id) ||
      typeof aviso.titulo !== "string" || !aviso.titulo.trim() || typeof aviso.descricao !== "string" ||
      Boolean(aviso.audioDataUrl) ||
      (aviso.audioStoragePath && aviso.audioStoragePath !== `${cnpj}/comunicados/${aviso.id}.webm`))) {
      return NextResponse.json({ error: "Confira os avisos e os anexos antes de publicar." }, { status: 400 });
    }
    const [op, cooperativa] = await Promise.all([
      fetchOperacionalSync(supabase, cnpj),
      supabase.from("cooperativas").select("id").eq("cnpj", cnpj).maybeSingle(),
    ]);
    if (!op || op.fullReset || !cooperativa.data?.id) {
      return NextResponse.json({ error: "Dados da cooperativa indisponíveis no momento." }, { status: 409 });
    }
    const excluidos = new Set((op.comunicadosExcluidos ?? []).map((aviso) => aviso.id));
    if (avisos.some((aviso) => excluidos.has(aviso.id))) {
      return NextResponse.json({ error: "Um dos avisos foi excluído. Atualize a tela antes de publicar." }, { status: 409 });
    }
    const agora = new Date().toISOString();
    const cooperativaId = String(cooperativa.data.id);
    const publicados = avisos.map((aviso) => ({
      ...aviso,
      cooperativaId,
      updatedAt: agora,
      muralPublicadoEm: aviso.recorrente ? undefined : agora,
    }));
    const porId = new Map((op.comunicados ?? []).map((aviso) => [aviso.id, aviso]));
    for (const aviso of publicados) porId.set(aviso.id, aviso);
    const gravado = await uploadOperacionalSync(supabase, cnpj, {
      ...op, comunicados: [...porId.values()], updatedAt: agora,
    }, { existingOperacional: op });
    if (!gravado.ok) return NextResponse.json({ error: "Não foi possível gravar os avisos." }, { status: 503 });
    return NextResponse.json({ comunicados: publicados });
  }
  if (section === "excluir-foto-prestacao") {
    const session = guard.session;
    if (!session || !canSessionPerform(session, "prestacao_contas", "delete")) {
      return NextResponse.json({ error: "Sem permissão para excluir esta foto." }, { status: 403 });
    }
    const { prestacaoId, notaId } = body.payload;
    if (typeof prestacaoId !== "string" || typeof notaId !== "string") {
      return NextResponse.json({ error: "Informe a prestação e a foto." }, { status: 400 });
    }
    const op = await fetchOperacionalSync(supabase, cnpj);
    if (!op || op.fullReset) return NextResponse.json({ error: "Prestação indisponível no momento." }, { status: 409 });
    const prestacao = op.prestacoesContas?.find((item) => item.id === prestacaoId);
    if (!prestacao || op.prestacoesContasExcluidas?.some((item) => item.id === prestacaoId)) {
      return NextResponse.json({ error: "Prestação não encontrada." }, { status: 404 });
    }
    const nota = prestacao.notas?.find((item) => item.id === notaId);
    if (nota?.conferido) return NextResponse.json({ error: "Esta foto já foi conferida." }, { status: 409 });
    if (prestacao.notasExcluidasIds?.includes(notaId)) return NextResponse.json({ success: true, prestacao });
    if (!nota) return NextResponse.json({ error: "Foto não encontrada." }, { status: 404 });

    const atualizada = excluirFotoPendentePrestacao(prestacao, notaId);
    const saved = await uploadOperacionalSync(supabase, cnpj, {
      ...op,
      prestacoesContas: op.prestacoesContas?.map((item) => item.id === prestacaoId ? atualizada : item),
      updatedAt: atualizada.updatedAt,
    }, { existingOperacional: op });
    if (!saved.ok) return NextResponse.json({ error: "Não foi possível excluir a foto." }, { status: 503 });
    await logServerMutationAudit(supabase, session, cnpj, {
      action: "excluir", entityType: "prestacao_contas", entityId: prestacaoId,
      summary: `Foto pendente excluída: ${notaId}.`,
    });
    return NextResponse.json({ success: true, prestacao: atualizada });
  }
  if (section === "conferir-prestacao") {
    const { prestacaoId, notaId, valorNota, dataNota, localDespesa } = body.payload;
    if (typeof prestacaoId !== "string" || typeof notaId !== "string" ||
        typeof valorNota !== "number" || valorNota < 0.01 || !Number.isSafeInteger(Math.round(valorNota * 100))) {
      return NextResponse.json({ error: "Informe um valor válido para a nota." }, { status: 400 });
    }
    const op = await fetchOperacionalSync(supabase, cnpj);
    if (!op || op.fullReset) return NextResponse.json({ error: "Dados indisponíveis para conferência." }, { status: 409 });
    const prestacao = op.prestacoesContas?.find((p) => p.id === prestacaoId);
    const nota = prestacao?.notas.find((n) => n.id === notaId);
    if (!nota || op.prestacoesContasExcluidas?.some((p) => p.id === prestacaoId)) {
      return NextResponse.json({ error: "Nota não encontrada." }, { status: 404 });
    }
    if (nota.conferido) return NextResponse.json({ success: true, prestacao });
    const data = { prestacoesContas: op.prestacoesContas } as AppData;
    const editado = atualizarNotaPrestacao(data, prestacaoId, notaId, {
      valorNota: Math.round(valorNota * 100) / 100,
      ...(typeof dataNota === "string" && /^\d{4}-\d{2}-\d{2}$/.test(dataNota) ? { dataNota } : {}),
      ...(typeof localDespesa === "string" ? { localDespesa: localDespesa.trim().slice(0, 240) } : {}),
    });
    const next = conferirNotaPrestacao(editado, prestacaoId, notaId);
    const saved = await uploadOperacionalSync(supabase, cnpj, {
      ...op, prestacoesContas: next.prestacoesContas, updatedAt: new Date().toISOString(),
    }, { existingOperacional: op });
    if (!saved.ok) return NextResponse.json({ error: "Não foi possível lançar a conferência." }, { status: 503 });
    if (guard.session) {
      await logServerMutationAudit(supabase, guard.session, cnpj, {
        action: "editar", entityType: "prestacao_contas", entityId: prestacaoId,
        summary: "Nota da prestação conferida e lançada.",
      });
    }
    return NextResponse.json({ success: true, prestacao: next.prestacoesContas.find((p) => p.id === prestacaoId) });
  }
  if (section === "prestacao") {
    const p = body.payload as Partial<PrestacaoContas>;
    if (typeof p.id !== "string" || !/^pc_[\w-]{1,90}$/.test(p.id) ||
        typeof p.cooperadoId !== "string" || typeof p.historico !== "string" ||
        !p.historico.trim() || p.historico.length > 2000 ||
        !p.tipoRepasse || !Object.hasOwn(TIPO_REPASSE_LABELS, p.tipoRepasse) ||
        typeof p.valorRepasse !== "number" || !Number.isFinite(p.valorRepasse) || p.valorRepasse <= 0) {
      return NextResponse.json({ error: "Prestação inválida." }, { status: 400 });
    }
    const [existing, cooperados, { data: cooperativa }] = await Promise.all([
      fetchOperacionalSync(supabase, cnpj),
      fetchCooperadosFromStorage(supabase, cnpj, { complete: true }),
      supabase.from("cooperativas").select("id").eq("cnpj", cnpj).maybeSingle(),
    ]);
    const cooperado = cooperados.find((c) => c.id === p.cooperadoId);
    if (!existing || !cooperativa?.id) {
      return NextResponse.json({ error: "Dados da cooperativa indisponíveis." }, { status: 503 });
    }
    if (existing.prestacoesContas?.some((item) => item.id === p.id)) {
      return NextResponse.json({ success: true, section });
    }
    if (existing.fullReset || existing.prestacoesContasExcluidas?.some((item) => item.id === p.id)) {
      return NextResponse.json({ error: "A prestação foi excluída ou a base está em restauração." }, { status: 409 });
    }
    if (!cooperado) return NextResponse.json({ error: "Cooperado não encontrado." }, { status: 404 });
    const atualizadas = criarPrestacaoContas({ prestacoesContas: existing.prestacoesContas ?? [] } as AppData, {
      id: p.id, cooperativaId: String(cooperativa.id), cooperadoId: cooperado.id,
      cooperadoNome: cooperado.nomeCompleto, historico: p.historico, tipoRepasse: p.tipoRepasse,
      valorRepasse: p.valorRepasse, responsavelId: guard.session?.sub ?? "",
      responsavelNome: guard.session?.name ?? "",
      createdAt: typeof p.createdAt === "string" && Number.isFinite(Date.parse(p.createdAt))
        ? new Date(p.createdAt).toISOString() : undefined,
    }).prestacoesContas;
    const uploaded = await uploadOperacionalSync(supabase, cnpj, {
      ...existing, prestacoesContas: atualizadas, updatedAt: new Date().toISOString(),
    }, { existingOperacional: existing });
    if (!uploaded.ok) return NextResponse.json({ error: uploaded.error }, { status: 500 });
    return NextResponse.json({ success: true, section }, { status: 201 });
  }
  if (section === "contratos") {
    const existing = await fetchContratosSync(supabase, cnpj);
    if (publicacaoContratosApagariaItens(existing, body.payload)) {
      return NextResponse.json({ error: "O catálogo recebido está vazio. Atualize os contratos da nuvem antes de publicar." }, { status: 409 });
    }
    const uploaded = await uploadContratosSync(supabase, cnpj, body.payload as ContratosSyncPayload);
    if (!uploaded.ok) return NextResponse.json({ error: uploaded.error }, { status: 500 });
    if (guard.session) {
      await logServerMutationAudit(supabase, guard.session, cnpj, {
        action: "editar",
        entityType: "sync_contratos",
        entityId: cnpj,
        summary: "Sync contratos publicado na nuvem (API).",
      });
    }
    return NextResponse.json({ success: true, section }, { status: 201 });
  }

  if (section === "livro-caixa") {
    const session = guard.session;
    if (!session || !["create", "edit", "delete"].every((acao) =>
      canSessionPerform(session, "livro_caixa", acao as "create" | "edit" | "delete"))) {
      return NextResponse.json({ error: "Sem permissão para sincronizar o Livro Caixa." }, { status: 403 });
    }
    const cooperativa = await supabase.from("cooperativas").select("id").eq("cnpj", cnpj).single();
    if (cooperativa.error || !cooperativa.data?.id || !Array.isArray(body.payload.livroCaixa)) {
      return NextResponse.json({ error: "Dados do Livro Caixa inválidos." }, { status: 400 });
    }
    const salvo = await uploadOperacionalSync(supabase, cnpj, body.payload as OperacionalSyncPayload, {
      somenteLivroCaixaCoopId: cooperativa.data.id,
    });
    if (!salvo.ok) return NextResponse.json({ error: salvo.error }, { status: 409 });
    await logServerMutationAudit(supabase, session, cnpj, {
      action: "editar", entityType: "livro_caixa", entityId: cnpj,
      summary: "Livro Caixa publicado na nuvem.",
    });
    return NextResponse.json({ success: true, section }, { status: 201 });
  }

  if (section === "operacional") {
    const raw = body.payload as OperacionalSyncPayload;
    if (Array.isArray(raw.fichaCorrida) && idsDuplicadosInconsistentesFichaCorrida(raw.fichaCorrida).length) {
      return NextResponse.json(
        {
          error: "Sincronização interrompida porque o mesmo ID identifica lançamentos diferentes.",
          code: "OPERACIONAL_FICHA_ID_DUPLICADO",
        },
        { status: 409 }
      );
    }
    const existing = await fetchOperacionalSync(supabase, cnpj);
    if (existing?.fullReset === true) {
      const prevVer = existing.operationalResetVersion ?? 0;
      const nextVer = raw.operationalResetVersion ?? 0;
      const restoreScriptPublish = raw.fullReset === true && nextVer > prevVer;
      if (!restoreScriptPublish) {
        return NextResponse.json(
          {
            error:
              "A nuvem está com backup restaurado (somente leitura). No app, use Início → Restaurar da nuvem.",
            code: "OPERACIONAL_RESTORE_LOCK",
          },
          { status: 423 }
        );
      }
    }

    if (raw.fullReset === true) {
      const [{ notas: tableNotas }, storageNotas] = await Promise.all([
        fetchNotasFromTable(supabase, cnpj),
        fetchNotasFromStorage(supabase, cnpj),
      ]);
      const conferidasContext = mergeNotasSources(tableNotas, storageNotas);
      const completude = avaliarFullResetOperacionalCompletude({
        fullReset: true,
        payload: raw,
        conferidasNotas: conferidasContext,
      });
      if (completude.verdict === "block") {
        return NextResponse.json(
          {
            error:
              "Publicação operacional com fullReset não persistida: snapshot incompleto em relação às notas conferidas conhecidas (identidade nota↔ficha).",
            code: "OPERACIONAL_FULLRESET_INCOMPLETO",
          },
          { status: 409 }
        );
      }
    }

    let payload = sanitizarOperacionalSyncPayload(raw, reconciliarFichaFromNotasConferidas);
    const preservacao = await aplicarPreservacaoPagamentosConfirmadosNoOperacionalComAudit(
      supabase,
      cnpj,
      existing,
      payload
    );
    payload = preservacao.payload;
    if (raw.fullReset === true) {
      payload = aplicarPreservacaoFinanceiraFullResetNoOperacional(existing, payload);
      const completude = avaliarFullResetOperacionalCompletude({
        fullReset: true,
        payload,
        conferidasNotas: mergeNotasSources(
          (await fetchNotasFromTable(supabase, cnpj)).notas,
          await fetchNotasFromStorage(supabase, cnpj)
        ),
      });
      if (
        completude.verdict === "allow" &&
        (completude.motivo.includes("alinhado") ||
          completude.motivo.includes("reset legítimo") ||
          completude.motivo.includes("payload operacional vazio"))
      ) {
        payload = { ...payload, operacionalSnapshotComplete: true };
      }
    }
    if (guard.session) {
      for (const blocked of preservacao.blockedDowngrades) {
        await logServerMutationAudit(supabase, guard.session, cnpj, {
          action: "bloquear",
          entityType: "pagamento",
          entityId: blocked.pagamentoId,
          summary: `Sync operacional: downgrade protegido (${blocked.incomingStatus} → mantido ${blocked.cloudStatus}). Motivo: ${blocked.motivo}.`,
        });
      }
    }
    if (payload.wipeNotas === true) {
      await deleteAllNotasForCnpj(supabase, cnpj);
    }

    const staleGuard = await markHbStaleBeforeOperacionalUpload(supabase, {
      cnpj,
      nextOperacionalSanitized: payload,
      actorUserId: guard.session?.sub ?? "operacional_sync",
      staleReason: "pix_operacional_sync_upload",
      auditSession: guard.session,
      existingOperacional: existing,
    });
    if (!staleGuard.ok) {
      return NextResponse.json(
        { error: staleGuard.error, code: staleGuard.code ?? "HB_STALE_GUARD_FAILED" },
        { status: 503 }
      );
    }

    const uploaded = await uploadOperacionalSync(supabase, cnpj, payload, {
      existingOperacional: existing,
      skipPagamentoConfirmadoProtection: true,
    });
    if (!uploaded.ok) {
      return NextResponse.json(
        { error: uploaded.error, code: "OPERACIONAL_UPLOAD_FAILED" },
        { status: 500 }
      );
    }
    if (guard.session) {
      await logServerMutationAudit(supabase, guard.session, cnpj, {
        action: "editar",
        entityType: "sync_operacional",
        entityId: cnpj,
        summary: "Sync operacional publicado na nuvem (API).",
      });
    }
    return NextResponse.json({ success: true, section }, { status: 201 });
  }

  return NextResponse.json({ error: "Seção desconhecida." }, { status: 400 });
}

async function withStorageErrorResponse(run: () => Promise<Response>): Promise<Response> {
  try {
    return await run();
  } catch (error) {
    if (!(error instanceof CooperativaSyncStorageUnavailable)) throw error;
    return NextResponse.json(
      { error: error.message, code: "SYNC_STORAGE_UNAVAILABLE" },
      { status: 503 }
    );
  }
}

export function GET(request: Request) {
  return withStorageErrorResponse(() => readSync(request));
}

export function POST(request: Request) {
  return withStorageErrorResponse(() => writeSync(request));
}
