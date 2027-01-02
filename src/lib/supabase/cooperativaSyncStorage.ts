import { prepararLivroCaixaSync } from "@/services/livroCaixaSyncPayload";
import { preservarCotasIngresso } from "@/services/cotaIngressoMerge";
import { preservarExclusoesDeNotas } from "@/services/prestacaoContasService";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { PagamentoDowngradeBloqueado } from "@/services/pagamentoRegistroMerge";
import { aplicarPreservacaoPagamentosConfirmadosNoOperacionalComAudit } from "@/services/pagamentoIntegridadeService";
import {
  aplicarPreservacaoFichasReferenciadasPorPagamentosNoOperacional,
  idsDuplicadosInconsistentesFichaCorrida,
} from "@/services/fichaCorridaPagamentoGuard";
import { aplicarPreservacaoLivroCaixaPagamentosConfirmadosNoOperacional, preservarLancamentosManuaisLivroCaixa, resolverSequenciasManuaisConcorrentes } from "@/services/livroCaixaPagamentoGuard";
import type {
  Instituicao,
  ProdutoInstituicao,
  ArquivoMensalCooperado,
  AjustesFichaMesCooperativa,
  PagamentoCooperadoRegistro,
  Comunicado,
  ComunicadoExcluidoRef,
  Mensalidade,
  Desconto,
  ValorAvulsoReceber,
  LivroCaixaLancamento,
  LivroCaixaControleAnual,
  LivroCaixaExcluidoRef,
  LivroCaixaOrigemCadastro,
  PrestacaoContas,
  PrestacaoContasExcluida,
  NotaPedidoExcluida,
  InstituicaoExcluida,
  CronogramaContratoMensal,
  FichaCorrida,
  VotacaoPauta,
  VotacaoVoto,
  ParecerContabilMensal,
  FechamentoSnapshot,
} from "@/types";

const BUCKET = "hb-cooperativa-sync";

export class CooperativaSyncStorageUnavailable extends Error {}

export interface ContratosSyncPayload {
  updatedAt: string;
  instituicoes: Instituicao[];
  produtosInstituicao: ProdutoInstituicao[];
  instituicoesExcluidas?: InstituicaoExcluida[];
  cronogramasContrato?: CronogramaContratoMensal[];
}

export interface OperacionalSyncPayload {
  updatedAt: string;
  /** Versão global de reset — dados anteriores são ignorados ao sincronizar. */
  operationalResetVersion?: number;
  /** Sinaliza limpeza de lançamentos operacionais (não apaga entregas/fotos). */
  fullReset?: boolean;
  cashbackProjetadoApos?: string;
  /** Só true no reset admin manual — apaga entregas na nuvem. */
  wipeNotas?: boolean;
  arquivosMensais: ArquivoMensalCooperado[];
  ajustesFichaMes?: AjustesFichaMesCooperativa[];
  pagamentosCooperado: PagamentoCooperadoRegistro[];
  comunicados: Comunicado[];
  comunicadosExcluidos?: ComunicadoExcluidoRef[];
  mensalidades: Mensalidade[];
  descontos: Desconto[];
  valoresAvulsosReceber?: ValorAvulsoReceber[];
  livroCaixa?: LivroCaixaLancamento[];
  livroCaixaControleAnual?: LivroCaixaControleAnual[];
  livroCaixaExcluidos?: LivroCaixaExcluidoRef[];
  livroCaixaOrigensCadastro?: LivroCaixaOrigemCadastro[];
  prestacoesContas?: PrestacaoContas[];
  prestacoesContasExcluidas?: PrestacaoContasExcluida[];
  notasPedidoExcluidas?: NotaPedidoExcluida[];
  /** Lançamentos da ficha (valor a receber) — sincroniza responsável ↔ cooperado. */
  fichaCorrida?: FichaCorrida[];
  /**
   * SYNC-001/S1 — snapshot operacional completo para replace autoritativo de coleções
   * (mensalidades, descontos, arquivos, …). Ausente/false: merge incremental mesmo com fullReset.
   */
  operacionalSnapshotComplete?: boolean;
  votacaoPautas?: VotacaoPauta[];
  votacaoVotos?: VotacaoVoto[];
  pareceresContabeis?: ParecerContabilMensal[];
  fechamentoSnapshots?: FechamentoSnapshot[];
  config: { descontoPadraoCooperativa: number };
}

/** Limite do operacional.json — alinhado a notas (50 MB); buckets antigos são elevados via updateBucket. */
export const COOPERATIVA_SYNC_FILE_SIZE_LIMIT = 50 * 1024 * 1024;

async function ensureBucket(supabase: SupabaseClient): Promise<void> {
  const limit = COOPERATIVA_SYNC_FILE_SIZE_LIMIT;
  const { data: buckets, error: listError } = await supabase.storage.listBuckets();
  if (listError || !buckets) throw new CooperativaSyncStorageUnavailable("Não foi possível conferir o armazenamento da nuvem. Tente novamente.");
  const existing = buckets?.find((b) => b.name === BUCKET);
  if (!existing) {
    const { error } = await supabase.storage.createBucket(BUCKET, { public: false, fileSizeLimit: limit });
    if (error) throw new CooperativaSyncStorageUnavailable("Não foi possível preparar o armazenamento da nuvem. Tente novamente.");
    return;
  }
  const currentLimit = existing.file_size_limit ?? 0;
  if (currentLimit < limit) {
    const { error } = await supabase.storage.updateBucket(BUCKET, { public: false, fileSizeLimit: limit });
    if (error) throw new CooperativaSyncStorageUnavailable("Não foi possível conferir a capacidade do armazenamento da nuvem. Tente novamente.");
  }
}

function path(cnpj: string, file: string): string {
  return `${cnpj}/${file}`;
}

async function uploadJson(
  supabase: SupabaseClient,
  cnpj: string,
  file: string,
  payload: unknown,
  upsert = true
): Promise<{ ok: true } | { ok: false; error: string }> {
  await ensureBucket(supabase);
  const body = JSON.stringify(payload);
  const bytes = Buffer.byteLength(body, "utf8");
  if (bytes > COOPERATIVA_SYNC_FILE_SIZE_LIMIT) {
    return {
      ok: false,
      error: `operacional.json excede ${Math.round(COOPERATIVA_SYNC_FILE_SIZE_LIMIT / (1024 * 1024))} MB (${(bytes / (1024 * 1024)).toFixed(1)} MB).`,
    };
  }
  const { error } = await supabase.storage.from(BUCKET).upload(path(cnpj, file), body, {
    contentType: "application/json",
    cacheControl: "0",
    upsert,
  });
  if (error) {
    console.error(`[cooperativa-sync/upload/${file}]`, error.message);
    return { ok: false, error: error.message || "Erro ao sincronizar dados na nuvem." };
  }
  return { ok: true };
}

export function fetchFechamentoMensalSync(
  supabase: SupabaseClient, cnpj: string, mes: string, kind: "revisao" | "aprovacao"
) {
  return fetchJson<import("@/types").FechamentoMensal>(supabase, cnpj, `fechamento/${mes}/${kind}.json`);
}

export function uploadFechamentoMensalSync(
  supabase: SupabaseClient, cnpj: string, fechamento: import("@/types").FechamentoMensal
) {
  const revisao = fechamento.status === "revisado";
  const kind = revisao ? "revisao" : "aprovacao";
  return uploadJson(supabase, cnpj, `fechamento/${fechamento.mesReferencia}/${kind}.json`, fechamento, revisao);
}

async function fetchJson<T>(supabase: SupabaseClient, cnpj: string, file: string): Promise<T | null> {
  await ensureBucket(supabase);
  const { data: blob, error } = await supabase.storage.from(BUCKET).download(
    path(cnpj, file),
    { cacheNonce: crypto.randomUUID() },
    { cache: "no-store" }
  );
  // Ausência é diferente de indisponibilidade: nunca iniciar um snapshot vazio
  // quando a leitura falhou por rede, permissão ou resposta inválida.
  if (error) {
    if (String(error.statusCode) === "404") return null;
    throw new CooperativaSyncStorageUnavailable("Não foi possível ler os dados da nuvem. Tente novamente.");
  }
  if (!blob) throw new CooperativaSyncStorageUnavailable("A nuvem retornou uma leitura incompleta. Tente novamente.");
  try {
    const parsed: unknown = JSON.parse(await blob.text());
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("Invalid snapshot");
    return parsed as T;
  } catch {
    throw new CooperativaSyncStorageUnavailable("Não foi possível validar os dados salvos na nuvem. Tente novamente.");
  }
}

export async function uploadContratosSync(
  supabase: SupabaseClient,
  cnpj: string,
  payload: ContratosSyncPayload
): Promise<{ ok: true } | { ok: false; error: string }> {
  return uploadJson(supabase, cnpj, "contratos.json", payload);
}

export async function fetchContratosSync(
  supabase: SupabaseClient,
  cnpj: string
): Promise<ContratosSyncPayload | null> {
  return fetchJson<ContratosSyncPayload>(supabase, cnpj, "contratos.json");
}

export type UploadOperacionalSyncOptions = {
  /** Snapshot consultado pelo chamador antes da publicação. A gravação relê a nuvem sob bloqueio. */
  existingOperacional?: OperacionalSyncPayload | null;
  /** Uso interno / break-glass futuro — não usar no fluxo normal. */
  skipPagamentoConfirmadoProtection?: boolean;
  /** Somente reset administrativo explícito da cota. */
  skipCotaProtection?: boolean;
  somenteLivroCaixaCoopId?: string;
};

export type UploadOperacionalSyncResult =
  | { ok: true; blockedDowngrades: PagamentoDowngradeBloqueado[] }
  | { ok: false; error: string };

export async function uploadOperacionalSync(
  supabase: SupabaseClient,
  cnpj: string,
  payload: OperacionalSyncPayload,
  options?: UploadOperacionalSyncOptions
): Promise<UploadOperacionalSyncResult> {
  if (!options?.somenteLivroCaixaCoopId && idsDuplicadosInconsistentesFichaCorrida(payload.fichaCorrida).length) {
    return { ok: false, error: "Sincronização interrompida porque o mesmo ID identifica lançamentos diferentes." };
  }
  const holder = crypto.randomUUID();
  const lockArgs = { p_cnpj: cnpj, p_holder: holder };
  const esperarAte = Date.now() + 15_000;
  while (true) {
    const { data: bloqueado, error } = await supabase.rpc("try_cooperativa_operacional_write_lock", lockArgs);
    if (error) return { ok: false, error: "Não foi possível reservar a gravação na nuvem." };
    if (bloqueado === true) break;
    if (Date.now() >= esperarAte) {
      return { ok: false, error: "Outra gravação está em andamento. Tente sincronizar novamente." };
    }
    await new Promise<void>((resolve) => setTimeout(resolve, 250 + Math.random() * 150));
  }

  try {
    return await gravarOperacionalSync(supabase, cnpj, payload, options);
  } finally {
    try {
      const { error } = await supabase.rpc("release_cooperativa_operacional_write_lock", lockArgs);
      if (error) console.error("[cooperativa-sync/lock-release]", error.message);
    } catch {
      console.error("[cooperativa-sync/lock-release] Sem confirmação da liberação.");
    }
  }
}

async function gravarOperacionalSync(
  supabase: SupabaseClient,
  cnpj: string,
  payload: OperacionalSyncPayload,
  options?: UploadOperacionalSyncOptions
): Promise<UploadOperacionalSyncResult> {
  const existing = await fetchOperacionalSync(supabase, cnpj);
  if (options?.somenteLivroCaixaCoopId) {
    if (!existing || existing.fullReset) {
      return { ok: false, error: "O Livro Caixa está indisponível para gravação neste momento." };
    }
    const caixa = prepararLivroCaixaSync(existing, payload, options.somenteLivroCaixaCoopId);
    const final = resolverSequenciasManuaisConcorrentes(existing, { ...caixa, wipeNotas: existing.wipeNotas });
    const gravado = await uploadJson(supabase, cnpj, "operacional.json", final);
    return gravado.ok ? { ok: true, blockedDowngrades: [] } : gravado;
  }
  let toUpload = payload;
  let blockedDowngrades: PagamentoDowngradeBloqueado[] = [];
  if ((existing?.operationalResetVersion ?? 0) > (payload.operationalResetVersion ?? 0) ||
      (existing?.fullReset && !payload.fullReset)) {
    return { ok: false, error: "A base foi restaurada durante a gravação. Atualize antes de tentar novamente." };
  }

  if (!options?.skipPagamentoConfirmadoProtection) {
    const preserved = await aplicarPreservacaoPagamentosConfirmadosNoOperacionalComAudit(
      supabase,
      cnpj,
      existing,
      payload
    );
    toUpload = preserved.payload;
    blockedDowngrades = preserved.blockedDowngrades;
  }

  if (existing) {
    const fichaPreserved = aplicarPreservacaoFichasReferenciadasPorPagamentosNoOperacional(
      existing,
      toUpload
    );
    toUpload = fichaPreserved.payload;
    toUpload = aplicarPreservacaoLivroCaixaPagamentosConfirmadosNoOperacional(
      existing,
      toUpload
    ).payload;
  }

  if (existing && !options?.skipCotaProtection) {
    toUpload = { ...toUpload, arquivosMensais: preservarCotasIngresso(existing.arquivosMensais ?? [], toUpload.arquivosMensais ?? []) };
  }
  if (toUpload.fullReset) {
    toUpload = { ...toUpload, cashbackProjetadoApos: toUpload.updatedAt };
  } else if (existing) {
    const comunicadosExcluidos = new Map(
      [...(existing.comunicadosExcluidos ?? []), ...(toUpload.comunicadosExcluidos ?? [])]
        .map((aviso) => [aviso.id, aviso]),
    );
    const comunicados = new Map((toUpload.comunicados ?? []).map((aviso) => [aviso.id, aviso]));
    for (const aviso of existing.comunicados ?? []) {
      if (!aviso.id.startsWith("cm_") || !aviso.updatedAt) continue;
      const recebido = comunicados.get(aviso.id);
      if (!recebido || (recebido.updatedAt ?? "") < aviso.updatedAt) comunicados.set(aviso.id, aviso);
    }
    const prestacoesAnteriores = new Map((existing.prestacoesContas ?? []).map((prestacao) => [prestacao.id, prestacao]));
    const avulsos = new Map((toUpload.valoresAvulsosReceber ?? []).map((valor) => [valor.id, valor]));
    for (const anterior of existing.valoresAvulsosReceber ?? []) {
      if (!anterior.id.startsWith("var_cb_")) continue;
      const atual = avulsos.get(anterior.id);
      if (!atual || anterior.status === "pago") avulsos.set(anterior.id, anterior);
    }
    toUpload = {
      ...toUpload,
      comunicados: [...comunicados.values()].filter((aviso) => !comunicadosExcluidos.has(aviso.id)),
      comunicadosExcluidos: [...comunicadosExcluidos.values()],
      prestacoesContas: toUpload.prestacoesContas?.map((prestacao) =>
        preservarExclusoesDeNotas(prestacao, prestacoesAnteriores.get(prestacao.id))),
      cashbackProjetadoApos: existing.cashbackProjetadoApos,
      valoresAvulsosReceber: [...avulsos.values()],
    };
  }
  if (existing && !toUpload.fullReset) {
    toUpload = preservarLancamentosManuaisLivroCaixa(existing, toUpload);
    toUpload = aplicarPreservacaoLivroCaixaPagamentosConfirmadosNoOperacional(existing, toUpload).payload;
    toUpload = resolverSequenciasManuaisConcorrentes(existing, toUpload);
  }
  const uploaded = await uploadJson(supabase, cnpj, "operacional.json", toUpload);
  if (!uploaded.ok) return uploaded;
  return { ok: true, blockedDowngrades };
}

export async function fetchOperacionalSync(
  supabase: SupabaseClient,
  cnpj: string
): Promise<OperacionalSyncPayload | null> {
  const payload = await fetchJson<OperacionalSyncPayload>(supabase, cnpj, "operacional.json");
  if (!payload) return null;

  // O lançamento nasce no mesmo débito de cashback. A ficha guarda a quitação
  // com o mesmo ID, que prevalece sobre a projeção pendente do extrato.
  const valores = new Map((payload.valoresAvulsosReceber ?? []).map((valor) => [valor.id, valor]));
  let cooperativaId: string | undefined;
  let updatedAt = payload.updatedAt;
  const cutoff = payload.cashbackProjetadoApos ?? (payload.fullReset ? payload.updatedAt : "");
  const pageSize = 500;
  for (let from = 0; ; from += pageSize) {
    const { data: entries, error } = await supabase.from("hb_credit_ledger_entries")
      .select("id,amount_cents,created_at,metadata,hb_credit_accounts!inner(cooperado_id)")
      .eq("cooperative_cnpj", cnpj)
      .eq("entry_type", "CASHBACK_TO_RECEIVABLE")
      .contains("metadata", { projetar_na_ficha: true })
      .order("created_at").order("id")
      .range(from, from + pageSize - 1);
    if (error || !entries?.length) break;
    if (!cooperativaId) {
      const { data: cooperativa } = await supabase.from("cooperativas").select("id").eq("cnpj", cnpj).maybeSingle();
      if (!cooperativa?.id) break;
      cooperativaId = String(cooperativa.id);
    }
    for (const entry of entries) {
      const id = entry.metadata?.valor_avulso_id;
      const mes = entry.metadata?.mes_referencia;
      const conta = Array.isArray(entry.hb_credit_accounts) ? entry.hb_credit_accounts[0] : entry.hb_credit_accounts;
      const valor = Number(entry.amount_cents) / 100;
      if (typeof id !== "string" || valores.has(id) || typeof mes !== "string" ||
          !/^\d{4}-(0[1-9]|1[0-2])$/.test(mes) || !conta?.cooperado_id || !Number.isFinite(valor) || valor <= 0) continue;
      const timestamp = String(entry.created_at);
      if (cutoff && Date.parse(timestamp) <= Date.parse(cutoff)) continue;
      if (Date.parse(timestamp) > Date.parse(updatedAt)) updatedAt = timestamp;
      valores.set(id, {
        id, cooperativaId, cooperadoId: String(conta.cooperado_id), mesReferencia: mes,
        motivo: "Cashback HB Crédito", valor, natureza: "credito", status: "pendente",
        responsavel: "HB Créditos", dataLancamento: timestamp.slice(0, 10),
        createdAt: timestamp, updatedAt: timestamp,
      });
    }
    if (entries.length < pageSize) break;
  }
  return valores.size > (payload.valoresAvulsosReceber?.length ?? 0)
    ? { ...payload, updatedAt, valoresAvulsosReceber: [...valores.values()] }
    : payload;
}

/** Tombstone + ficha na nuvem quando a entrega foi apagada via API (não depende só do push do staff). */
export async function applyNotaPedidoDeletedOnOperacionalSync(
  supabase: SupabaseClient,
  cnpj: string,
  notaId: string,
  cooperativaId: string
): Promise<{ ok: true } | { ok: false; error: string }> {
  const existing = await fetchOperacionalSync(supabase, cnpj);
  if (!existing) return { ok: true };

  const now = new Date().toISOString();
  const prev = existing.notasPedidoExcluidas ?? [];
  const entry: NotaPedidoExcluida = { id: notaId, cooperativaId, deletedAt: now };
  const has = prev.some((e) => e.id === notaId && e.cooperativaId === cooperativaId);
  const notasPedidoExcluidas = has
    ? prev.map((e) => (e.id === notaId && e.cooperativaId === cooperativaId ? entry : e))
    : [...prev, entry];

  const fichaCorrida = (existing.fichaCorrida ?? []).filter((f) => f.notaPedidoId !== notaId);
  const arquivosMensais = (existing.arquivosMensais ?? []).map((a) => {
    const notaPedidoIds = a.notaPedidoIds.filter((id) => id !== notaId);
    if (notaPedidoIds.length === a.notaPedidoIds.length) return a;
    return { ...a, notaPedidoIds, updatedAt: now };
  });

  const payload: OperacionalSyncPayload = {
    ...existing,
    updatedAt: now,
    notasPedidoExcluidas,
    fichaCorrida,
    arquivosMensais,
  };

  const uploaded = await uploadOperacionalSync(supabase, cnpj, payload, { existingOperacional: existing });
  if (!uploaded.ok) return uploaded;
  return { ok: true };
}

const LANCAMENTO_HINTS_FILE = "lancamento-hints.json";
const LANCAMENTO_HINT_MAX_ENTRIES = 200;
const LANCAMENTO_HINT_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export type CooperadoLancamentoHintEntry = {
  at: string;
  notaId: string;
};

export type CooperadoLancamentoHintsPayload = {
  updatedAt: string;
  byCooperado: Record<string, CooperadoLancamentoHintEntry>;
};

function pruneLancamentoHints(
  payload: CooperadoLancamentoHintsPayload,
  nowMs: number
): CooperadoLancamentoHintsPayload {
  const entries = Object.entries(payload.byCooperado ?? {}).filter(([id, entry]) => {
    if (!id || !entry?.at || !entry?.notaId) return false;
    const at = Date.parse(entry.at);
    if (!Number.isFinite(at)) return false;
    return nowMs - at <= LANCAMENTO_HINT_TTL_MS;
  });
  entries.sort((a, b) => Date.parse(b[1].at) - Date.parse(a[1].at));
  const trimmed = entries.slice(0, LANCAMENTO_HINT_MAX_ENTRIES);
  return {
    updatedAt: payload.updatedAt,
    byCooperado: Object.fromEntries(trimmed),
  };
}

export async function fetchLancamentoHintsSync(
  supabase: SupabaseClient,
  cnpj: string
): Promise<CooperadoLancamentoHintsPayload | null> {
  return fetchJson<CooperadoLancamentoHintsPayload>(supabase, cnpj, LANCAMENTO_HINTS_FILE);
}

export async function mergeLancamentoHintsSync(
  supabase: SupabaseClient,
  cnpj: string,
  hints: { cooperadoId: string; notaId: string }[]
): Promise<{ ok: true } | { ok: false; error: string }> {
  const now = new Date().toISOString();
  const nowMs = Date.parse(now);
  const existing = (await fetchLancamentoHintsSync(supabase, cnpj)) ?? {
    updatedAt: now,
    byCooperado: {},
  };
  const next: CooperadoLancamentoHintsPayload = {
    updatedAt: now,
    byCooperado: { ...existing.byCooperado },
  };
  for (const hint of hints) {
    const id = hint.cooperadoId.trim();
    const notaId = hint.notaId.trim();
    if (!id || !notaId) continue;
    next.byCooperado[id] = { at: now, notaId };
  }
  return uploadJson(supabase, cnpj, LANCAMENTO_HINTS_FILE, pruneLancamentoHints(next, nowMs));
}
