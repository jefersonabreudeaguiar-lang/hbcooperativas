"use client";

import { normalizeUserRole, resolveAppUserRole } from "@/permissions";
import { conferenciaAfterPaint } from "@/lib/conferencia/conferenciaAfterPaint";
import { resolveMobileCooperadoId } from "@/lib/mobileExperience";
import type { AppData, AuditAction, User, Cooperado, Cooperativa, PrestacaoContas, UserRole } from "@/types";
import { emptyInitialData, DEMO_ENTITY_IDS, DEMO_EMAILS, DEMO_CNPJ } from "@/mock/data";
import { findCooperativaByCnpj, getCooperativaById, getUserCooperativaId, normalizeCnpj } from "@/utils/cooperativa";
import { migrateInlinePhotosToIdb } from "@/services/localMediaMigration";
import { compactarFotosNoArmazenamento, liberarEspacoArmazenamento, stripBinaryForPersist, buildSnapshotEmergenciaPersistencia } from "@/utils/fotoEntrega";
import { ensureMensalidadesDoMes, ensureMensalidadeCooperado, sincronizarMensalidadeCooperativa } from "@/services/mensalidadeService";
import { applyOperationalResetIfNeeded, clearOperationalData } from "@/services/operationalReset";
import {
  medirRiquezaStaffGestao,
  noteStaffGestaoLastGood,
  peekStaffGestaoLastGood,
  preservarStaffGestaoContraWipe,
  primaryStaffGestaoCnpjFromData,
  staffGestaoRiquezaTotal,
  confirmarStaffGestaoLastGoodCloud,
} from "@/lib/staff/staffGestaoSnapshotGuard";
import {
  APP_DATA_STORAGE_KEY,
  isAppDataPersistStorageKey,
  quarantineStaffGestaoPersistCorrupt,
  readAppDataPersistRaw,
  writeAppDataPersistRaw,
} from "@/lib/staff/appDataPersistIo";
import {
  shouldAdoptStaffPersistHint,
  shouldFlushAppDataMemoryOnTenantChange,
} from "@/lib/staff/staffGestaoTenantSwitch";
import {
  staffGestaoPerfilEhDesktop,
  staffGestaoPersistReloadIdleTimeoutMs,
} from "@/lib/staff/staffGestaoModoDesktop";
import { isCloudSyncInProgress } from "@/services/cloudSyncProgress";
import { normalizeCreatorEmail, normalizeAuthEmail } from "@/lib/security/appCreator";
import {
  CREATOR_ADMIN_EMAIL,
  ensureCreatorAdminAccount,
} from "@/services/creatorAdminPasswordReset";
import {
  fetchCooperativaByCnpjFromCloud,
  mergeCooperativaIntoData,
  registerCooperativaInCloud,
  syncCooperativaToCloud,
  verifyCadastroSenhaCooperado,
} from "@/services/cooperativaCloudService";
import {
  pushCooperadoToCloud,
  queueCooperadoPush,
  syncCooperadosFromCloud,
  ensureCooperativaLocalForCnpj,
  resolverCooperadoIdCanonico,
  fetchCooperadosFromCloud,
  cpfCooperadoDigits,
} from "@/services/cooperadoCloudService";
import { posProcessarFinanceiroLocal } from "@/services/operacionalLocalPostProcess";
import { ajustesFichaMesId } from "@/services/notaPedidoService";
import { forceNextFullNotasSync, clearNotasSyncMeta } from "@/services/syncMetaService";
import { requestAppSync } from "@/services/syncRequest";
import { inferAppDataDomainsTouched, touchAppDataDomains } from "@/lib/performance/appDataDomainNotify";

void requestAppSync;
import { normalizarPrestacaoContas, aplicarPrestacoesContasExcluidas } from "@/services/prestacaoContasService";
import { aplicarInstituicoesExcluidas } from "@/services/instituicaoContratoService";
import { exigeSenhaCadastroCooperado } from "@/utils/cooperativaCadastro";
import { defaultCobrancaSaas, sincronizarCicloCobrancaSaas } from "@/services/cobrancaSaasService";
import { hashPassword, hashPasswordSync, isPasswordHash, verifyPassword, verifyPasswordSync } from "@/lib/security/password";
import {
  clearAccessToken,
  clearCloudBootstrapCredentials,
  establishCloudSession,
  getLastCloudSyncError,
  loginViaCloudApi,
  logoutCloudSession,
  markCloudSessionActive,
  registerCloudUser,
  setActiveCloudProfile,
  setLastCloudSyncError,
  userToCloudProfile,
  type CloudSessionProfile,
} from "@/lib/security/clientSession";
import { generateId } from "@/utils/generateId";
import {
  applyConferenciaOperacionalPushViewIfActive,
  isConferenciaOperacionalPushScopeActive,
  preserveConferenciaInProgressOperationalTruth,
  preserveOperationalTruthDuringConferenciaPushSave,
} from "@/services/conferenciaOperacionalPushScope";
import { takeInlineParsedAppData } from "@/lib/performance/cooperadoAppDataInlineWarm";
import { cooperadoGaShouldDeferDataWarmFromGetData } from "@/lib/cooperado/cooperadoGaDataWarmDefer";
import {
  cooperadoGaMobileViewportAtivoLite,
  readCooperadoSessionLite,
} from "@/lib/cooperado/cooperadoSessionLite";

export { generateId };

const STORAGE_KEY = APP_DATA_STORAGE_KEY;
const SESSION_KEY = "coopeagriplla_session";
const DEMO_PURGED_KEY = "coopeagriplla_demo_purged";

type Listener = () => void;
const listeners = new Set<Listener>();
let memoryCache: AppData | null = null;
let storageListenerAttached = false;
let lastPersistedSerialized: string | null = null;
let notifyFlushScheduled = false;
let automaticTasksScheduled = false;
let saveBatchDepth = 0;
let saveBatchPending: AppData | null = null;
/** U2 — gravação em localStorage adiada durante conferência (evita JSON.stringify síncrono na aprovação). */
let conferenciaDeferPersistDepth = 0;
let conferenciaDeferPersistTimer: ReturnType<typeof setTimeout> | null = null;
type ConferenciaPersistResult = { ok: true } | { ok: false; error: string };
let conferenciaAfterPaintScheduled = false;
let conferenciaPersistCallbacks: Array<(result: ConferenciaPersistResult) => void> = [];
const CONFERENCIA_DEFER_PERSIST_FLUSH_MS = 360;
let dataRevision = 0;
let dataWarmScheduled = false;
let dataWarmInFlight = false;

export function getDataRevision(): number {
  return dataRevision;
}

/** true após localStorage ter sido lido (evita UI/sync com shell vazio). */
export function isAppDataWarm(): boolean {
  return memoryCache !== null;
}

/** F5 da gestão: há blob local rico — hidratar na hora, não pintar vazio. */
export function persistedAppDataBlobLooksHydrated(): boolean {
  if (typeof window === "undefined") return false;
  try {
    const raw = readAppDataPersistRaw();
    return !!raw && raw.length > 10_000;
  } catch {
    return false;
  }
}

function sessionRoleLooksStaffGestao(): boolean {
  if (typeof window === "undefined") return false;
  try {
    const raw = localStorage.getItem("coopeagriplla_session");
    if (!raw) return false;
    const parsed = JSON.parse(raw) as { role?: string };
    return parsed.role === "responsavel" || parsed.role === "tesoureiro" || parsed.role === "admin";
  } catch {
    return false;
  }
}

let staffPersistReloadScheduled = false;

/**
 * F5 do responsável: pinta o lastro no primeiro quadro, sem parsear o blob do persist.
 * O persist entra no quadro seguinte e só acrescenta — não apaga o que já estava na tela.
 */
export function hydrateStaffGestaoFirstPaintFromLastro(): boolean {
  if (typeof window === "undefined") return false;
  if (memoryCache) return true;
  if (!sessionRoleLooksStaffGestao()) return false;
  const lkg = peekStaffGestaoLastGood();
  if (!lkg || staffGestaoRiquezaTotal(medirRiquezaStaffGestao(lkg)) <= 0) return false;
  memoryCache = lkg;
  noteStaffGestaoLastGood(lkg);
  notifyImmediate();
  return true;
}

/** Depois do primeiro paint: lê o persist e une com o lastro. Não bloqueia a tela. */
export function reloadStaffGestaoPersistAfterFirstPaint(): void {
  if (typeof window === "undefined") return;
  if (!sessionRoleLooksStaffGestao()) return;
  const stored = readAppDataPersistRaw();
  if (!stored) return;
  try {
    let data = migrateData(JSON.parse(stored) as Partial<AppData> & Record<string, unknown>);
    const ensured = ensureCreatorAdminAccount(data);
    data = ensured.data;
    const reset = applyOperationalResetIfNeeded(data);
    data = reset.data;
    data = restoreStaffGestaoFromLastGoodIfNeeded(data);
    if (memoryCache) {
      data = preservarStaffGestaoContraWipe(memoryCache, data);
    }
    const prev = memoryCache;
    memoryCache = data;
    noteStaffGestaoLastGood(data);
    void import("@/services/responsavelPainelIndex").then((m) => m.resetResponsavelPainelIndexCache());
    if (
      prev &&
      staffGestaoPerfilEhDesktop() &&
      staffGestaoRiquezaTotal(medirRiquezaStaffGestao(prev)) ===
        staffGestaoRiquezaTotal(medirRiquezaStaffGestao(data))
    ) {
      return;
    }
    if (staffGestaoPerfilEhDesktop()) {
      notify();
    } else {
      notifyImmediate();
    }
  } catch {
    /* persist ilegível — lastro já está na tela */
  }
}

/** Teto do idle após o paint — parse do persist não briga com a 1ª pintura nem com o pull da fila. */
export const STAFF_GESTAO_PERSIST_RELOAD_IDLE_TIMEOUT_MS = 180;
export const STAFF_GESTAO_PERSIST_RELOAD_IDLE_TIMEOUT_DESKTOP_MS = 4_500;

export function scheduleStaffGestaoPersistReloadAfterPaint(): void {
  if (typeof window === "undefined" || staffPersistReloadScheduled) return;
  if (!sessionRoleLooksStaffGestao()) return;
  staffPersistReloadScheduled = true;
  const run = () => {
    try {
      reloadStaffGestaoPersistAfterFirstPaint();
    } finally {
      staffPersistReloadScheduled = false;
    }
  };
  const idleTimeout =
    typeof window !== "undefined"
      ? staffGestaoPersistReloadIdleTimeoutMs()
      : STAFF_GESTAO_PERSIST_RELOAD_IDLE_TIMEOUT_MS;
  const armIdle = () => {
    if (typeof requestIdleCallback === "function") {
      requestIdleCallback(run, { timeout: idleTimeout });
      return;
    }
    window.setTimeout(run, idleTimeout);
  };
  if (typeof requestAnimationFrame === "function") {
    requestAnimationFrame(() => {
      requestAnimationFrame(armIdle);
    });
    return;
  }
  queueMicrotask(armIdle);
}

function restoreStaffGestaoFromLastGoodIfNeeded(data: AppData): AppData {
  if (!sessionRoleLooksStaffGestao()) return data;
  const hint =
    normalizeCnpj(getSession()?.cooperativaCnpj ?? "") || primaryStaffGestaoCnpjFromData(data);
  return preservarStaffGestaoContraWipe(peekStaffGestaoLastGood(hint || undefined), data);
}

function bumpRevision(): void {
  dataRevision++;
}

function invalidateCache(): void {
  memoryCache = null;
  lastPersistedSerialized = null;
  dataWarmScheduled = false;
}

function notify(): void {
  if (notifyFlushScheduled) return;
  notifyFlushScheduled = true;
  const flush = () => {
    notifyFlushScheduled = false;
    bumpRevision();
    listeners.forEach((l) => l());
  };
  if (typeof requestAnimationFrame === "function") {
    requestAnimationFrame(flush);
  } else {
    queueMicrotask(flush);
  }
}

/** Atualização instantânea da UI — sem esperar microtask nem disco. */
function notifyImmediate(): void {
  bumpRevision();
  notifyFlushScheduled = false;
  listeners.forEach((l) => l());
}

function attachStorageListener(): void {
  if (typeof window === "undefined" || storageListenerAttached) return;
  storageListenerAttached = true;
  window.addEventListener("storage", (event) => {
    if (isAppDataPersistStorageKey(event.key) || event.key === DEMO_PURGED_KEY) {
      invalidateCache();
      notify();
    }
  });
}

export function subscribe(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Re-renderiza telas que leem HB Créditos em cache de sessão (fora do AppData). */
export function notifyAppDataSubscribers(): void {
  notifyImmediate();
}

/** Agrupa várias gravações do sync em uma só (evita travar o celular). */
let batchPersistGate: (() => boolean) | null = null;

export function beginSaveBatch(opts?: { shouldPersist?: () => boolean }): void {
  saveBatchDepth++;
  if (saveBatchDepth === 1 && opts?.shouldPersist) {
    batchPersistGate = opts.shouldPersist;
  }
}

function isConferenciaDeferLocalPersistActive(): boolean {
  return conferenciaDeferPersistDepth > 0;
}

/** Base para mutações: verdade operacional durante conferência ou push scoped (não a view filtrada de getData). */
function mutationDataBaseline(): AppData {
  if (typeof window === "undefined") {
    return memoryCache ?? emptyInitialData;
  }
  attachStorageListener();
  if (
    isConferenciaDeferLocalPersistActive() ||
    isConferenciaOperacionalPushScopeActive() ||
    saveBatchDepth > 0
  ) {
    return getDataOperationalTruth();
  }
  return loadData();
}

function flushConferenciaDeferredLocalPersist(): void {
  if (!memoryCache || typeof window === "undefined") return;
  const saved = persistDataToStorage(memoryCache, { skipNotify: true });
  if (saved.ok) notify();
}

function scheduleConferenciaDeferredLocalPersist(
  delayMs = CONFERENCIA_DEFER_PERSIST_FLUSH_MS
): void {
  if (!isConferenciaDeferLocalPersistActive()) return;
  if (conferenciaDeferPersistTimer) clearTimeout(conferenciaDeferPersistTimer);
  conferenciaDeferPersistTimer = setTimeout(() => {
    conferenciaDeferPersistTimer = null;
    flushConferenciaDeferredLocalPersist();
  }, delayMs);
}

/** Modal / fila de conferência aberta — memória + UI imediata; disco em debounce. */
export function beginConferenciaDeferLocalPersist(): void {
  conferenciaDeferPersistDepth += 1;
}

function flushConferenciaDeferredLocalPersistAfterUi(): void {
  if (typeof window === "undefined") {
    flushConferenciaDeferredLocalPersist();
    return;
  }
  const run = () => flushConferenciaDeferredLocalPersist();
  if (typeof requestIdleCallback !== "undefined") {
    requestIdleCallback(run, { timeout: 400 });
  } else {
    setTimeout(run, 0);
  }
}

export function endConferenciaDeferLocalPersist(): void {
  conferenciaDeferPersistDepth = Math.max(0, conferenciaDeferPersistDepth - 1);
  if (conferenciaDeferPersistDepth > 0) return;
  if (conferenciaDeferPersistTimer) {
    clearTimeout(conferenciaDeferPersistTimer);
    conferenciaDeferPersistTimer = null;
  }
  flushConferenciaDeferredLocalPersistAfterUi();
}

/** Somente testes. */
export function resetConferenciaDeferLocalPersistForTests(): void {
  conferenciaDeferPersistDepth = 0;
  if (conferenciaDeferPersistTimer) {
    clearTimeout(conferenciaDeferPersistTimer);
    conferenciaDeferPersistTimer = null;
  }
}

export function endSaveBatch(): void {
  if (saveBatchDepth <= 0) return;
  saveBatchDepth--;
  if (saveBatchDepth === 0) {
    if (saveBatchPending) {
      const shouldPersist = batchPersistGate ? batchPersistGate() : true;
      if (shouldPersist) {
        const pending = saveBatchPending;
        saveBatchPending = null;
        const saved = persistDataToStorage(pending, { skipNotify: true });
        if (saved.ok) notify();
      } else {
        saveBatchPending = null;
      }
    }
    batchPersistGate = null;
  }
}

/** Uma notificação + disco deferido após mutação pesada no modal Conferir (sem JSON síncrono no clique). */
export function beginConferenciaModalSaveBatch(): void {
  beginSaveBatch({ shouldPersist: () => false });
}

export function flushConferenciaDeferredLocalPersistSync(): { ok: true } | { ok: false; error: string } {
  if (!memoryCache || typeof window === "undefined") return { ok: true };
  if (conferenciaDeferPersistTimer) {
    clearTimeout(conferenciaDeferPersistTimer);
    conferenciaDeferPersistTimer = null;
  }
  const saved = persistDataToStorage(memoryCache, { skipNotify: true });
  return saved.ok ? { ok: true } : { ok: false, error: saved.error };
}

function persistConferenciaModalSnapshotWithFallback(
  snapshot: AppData
): { ok: true } | { ok: false; error: string } {
  let saved = persistDataToStorage(snapshot, { skipNotify: true });
  if (saved.ok) return saved;
  const role = persistRoleFromSession();
  memoryCache = buildSnapshotEmergenciaPersistencia(snapshot, role);
  saved = persistDataToStorage(memoryCache, { skipNotify: true });
  if (saved.ok) return saved;
  const compact = compactarFotosNoArmazenamento(liberarEspacoArmazenamento(snapshot, 2));
  saved = persistDataToStorage(compact, { skipNotify: true });
  if (saved.ok) return saved;
  memoryCache = buildSnapshotEmergenciaPersistencia(compact, role);
  saved = persistDataToStorage(memoryCache, { skipNotify: true });
  return saved.ok ? { ok: true } : { ok: false, error: saved.error };
}

export function endConferenciaModalSaveBatch(opts?: {
  afterPaint?: boolean;
  onPersist?: (result: { ok: true } | { ok: false; error: string }) => void;
}): { ok: true } | { ok: false; error: string } {
  endSaveBatch();
  if (opts?.afterPaint && memoryCache) {
    // The caller already saved a small recovery checkpoint before mutating.
    // This success acknowledges scheduling, not durable/cloud confirmation.
    if (opts.onPersist) conferenciaPersistCallbacks.push(opts.onPersist);
    if (!conferenciaAfterPaintScheduled) {
      conferenciaAfterPaintScheduled = true;
      conferenciaAfterPaint(() => {
        conferenciaAfterPaintScheduled = false;
        const callbacks = conferenciaPersistCallbacks;
        conferenciaPersistCallbacks = [];
        const snapshot = memoryCache;
        const result: ConferenciaPersistResult = snapshot
          ? persistConferenciaModalSnapshotWithFallback(snapshot)
          : { ok: false, error: "Os dados ainda não estão disponíveis para gravar." };
        notify();
        for (const callback of callbacks) {
          try { callback(result); } catch (error) { console.warn("[conferencia-persist]", error); }
        }
      });
    }
    return { ok: true };
  }
  if (isConferenciaDeferLocalPersistActive()) {
    notifyImmediate();
    const flushed = flushConferenciaDeferredLocalPersistSync();
    if (!flushed.ok) scheduleConferenciaDeferredLocalPersist();
    return flushed;
  }
  const snapshot = memoryCache;
  if (!snapshot) {
    notify();
    return { ok: true };
  }
  notifyImmediate();
  const saved = persistConferenciaModalSnapshotWithFallback(snapshot);
  if (!saved.ok) notifyImmediate();
  return saved;
}

/** Lançamento foto a foto — mesmo escopo de defer que aprovação (shouldPersist false no batch). */
export function beginConferenciaModalFotoSaveBatch(): void {
  beginConferenciaModalSaveBatch();
}

/** Lançamento foto a foto — uma notificação coalescida (menos re-render que aprovação final). */
export function endConferenciaModalFotoSaveBatch(): void {
  endSaveBatch();
  if (isConferenciaDeferLocalPersistActive()) {
    notify();
    scheduleConferenciaDeferredLocalPersist();
    return;
  }
  const snapshot = memoryCache;
  if (!snapshot) {
    notify();
    return;
  }
  notify();
  const saved = persistDataToStorage(snapshot, { skipNotify: true });
  if (!saved.ok) {
    notifyImmediate();
  }
}

export async function runWithBatchedSaveAsync(
  fn: () => Promise<void>,
  opts?: { shouldPersistBatch?: () => boolean }
): Promise<void> {
  beginSaveBatch({ shouldPersist: opts?.shouldPersistBatch });
  try {
    await fn();
  } finally {
    endSaveBatch();
  }
}

const STORAGE_FULL_MESSAGE =
  "Armazenamento do navegador cheio. Com internet, tente lançar de novo — o app remove fotos antigas já salvas na nuvem para liberar espaço.";

function persistRoleFromSession(): string | undefined {
  try {
    return getSession()?.role;
  } catch {
    return undefined;
  }
}

/** Uma falha de quota nunca apaga a base anterior nem filas pendentes. */
function writeStoragePayload(serialized: string): boolean {
  return writeAppDataPersistRaw(serialized);
}

function* buildPersistCandidates(data: AppData): Generator<AppData> {
  const role = persistRoleFromSession();
  const stripped = stripBinaryForPersist(data, { role });
  yield stripped;
  const nivel1 = liberarEspacoArmazenamento(stripped, 1);
  yield nivel1;
  const nivel2 = liberarEspacoArmazenamento(stripped, 2);
  yield nivel2;
  yield { ...nivel2, auditLog: nivel2.auditLog.slice(0, 15) };
  yield buildSnapshotEmergenciaPersistencia(data, role);
}

function persistDataToStorage(
  data: AppData,
  options?: { skipNotify?: boolean }
): { ok: true } | { ok: false; error: string } {
  if (typeof window === "undefined") return { ok: true };

  const previousCache = memoryCache;
  let previousAttempt: string | undefined;
  for (const candidate of buildPersistCandidates(data)) {
    try {
      const serialized = JSON.stringify(candidate);
      if (serialized === previousAttempt) continue;
      previousAttempt = serialized;
      if (serialized === lastPersistedSerialized) {
        memoryCache = candidate;
        return { ok: true };
      }
      if (!writeStoragePayload(serialized)) {
        continue;
      }
      lastPersistedSerialized = serialized;
      memoryCache = candidate;
      if (!options?.skipNotify) notify();
      return { ok: true };
    } catch (e) {
      if (!isStorageQuotaError(e)) {
        memoryCache = previousCache ?? memoryCache;
        return { ok: false, error: "Não foi possível salvar os dados. Tente novamente." };
      }
    }
  }

  memoryCache = previousCache ?? memoryCache;
  return {
    ok: false,
    error: STORAGE_FULL_MESSAGE,
  };
}

function stripDemoData(data: AppData): AppData {
  const cooperativas = data.cooperativas.filter(
    (c) => !DEMO_ENTITY_IDS.has(c.id) && normalizeCnpj(c.cnpj) !== DEMO_CNPJ
  );
  const coopIds = new Set(cooperativas.map((c) => c.id));
  const cooperados = data.cooperados.filter(
    (c) => !DEMO_ENTITY_IDS.has(c.id) && (!c.cooperativaId || coopIds.has(c.cooperativaId))
  );
  const cooperadoIds = new Set(cooperados.map((c) => c.id));
  for (const n of data.notasPedido ?? []) {
    if (n.cooperadoId) cooperadoIds.add(n.cooperadoId);
  }
  for (const f of data.fichaCorrida ?? []) {
    if (f.cooperadoId) cooperadoIds.add(f.cooperadoId);
  }
  for (const a of data.arquivosMensais ?? []) {
    if (a.cooperadoId) cooperadoIds.add(a.cooperadoId);
  }
  for (const p of data.pagamentosCooperado ?? []) {
    if (p.cooperadoId) cooperadoIds.add(p.cooperadoId);
  }
  for (const m of data.mensalidades ?? []) {
    if (m.cooperadoId) cooperadoIds.add(m.cooperadoId);
  }
  const users = data.users.filter(
    (u) => !DEMO_ENTITY_IDS.has(u.id) && !DEMO_EMAILS.has(u.email.toLowerCase())
  );

  const filterByCoop = <T extends { id: string; cooperativaId?: string }>(items: T[]) =>
    items.filter((i) => !DEMO_ENTITY_IDS.has(i.id) && (!i.cooperativaId || coopIds.has(i.cooperativaId)));

  const filterByCooperado = <T extends { id: string; cooperadoId?: string }>(items: T[]) =>
    items.filter((i) => !DEMO_ENTITY_IDS.has(i.id) && (!i.cooperadoId || cooperadoIds.has(i.cooperadoId)));

  return {
    ...data,
    cooperativas,
    users,
    cooperados,
    instituicoes: filterByCoop(data.instituicoes ?? []),
    produtosInstituicao: filterByCoop(data.produtosInstituicao ?? []),
    cronogramasContrato: filterByCoop(data.cronogramasContrato ?? []),
    notasPedido: filterByCooperado(data.notasPedido ?? []),
    fichaCorrida: filterByCooperado(data.fichaCorrida ?? []),
    mensalidades: filterByCooperado(data.mensalidades ?? []),
    cotas: filterByCooperado(data.cotas ?? []),
    entregas: (data.entregas ?? []).filter(
      (e) => !DEMO_ENTITY_IDS.has(e.id) && cooperadoIds.has(e.cooperadoId)
    ),
    descontos: filterByCooperado(data.descontos ?? []),
    valoresAvulsosReceber: filterByCooperado(data.valoresAvulsosReceber ?? []).filter(
      (v) => !v.cooperativaId || coopIds.has(v.cooperativaId)
    ),
    pagamentos: filterByCooperado(data.pagamentos ?? []),
    financeiro: (data.financeiro ?? []).filter((f) => !DEMO_ENTITY_IDS.has(f.id)),
    comunicados: (data.comunicados ?? []).filter((c) => !DEMO_ENTITY_IDS.has(c.id)),
    propriedades: filterByCooperado(data.propriedades ?? []),
    veiculos: filterByCooperado(data.veiculos ?? []),
    fechamentos: (data.fechamentos ?? []).filter((f) => !DEMO_ENTITY_IDS.has(f.id)),
    livroCaixa: filterByCoop(data.livroCaixa ?? []),
    livroCaixaOrigensCadastro: filterByCoop(data.livroCaixaOrigensCadastro ?? []),
    prestacoesContas: filterByCoop(data.prestacoesContas ?? []),
    prestacoesContasExcluidas: filterByCoop(data.prestacoesContasExcluidas ?? []),
    notasPedidoExcluidas: filterByCoop(data.notasPedidoExcluidas ?? []),
    instituicoesExcluidas: filterByCoop(data.instituicoesExcluidas ?? []),
    auditLog: (data.auditLog ?? []).filter((a) => !DEMO_ENTITY_IDS.has(a.id)),
    ajustesFichaMes: (data.ajustesFichaMes ?? []).filter(
      (a) => !DEMO_ENTITY_IDS.has(a.id) && coopIds.has(a.cooperativaId)
    ),
  };
}

function migrateAjustesFichaMes(data: AppData): AppData {
  const existing = data.ajustesFichaMes ?? [];
  if (existing.length > 0) return { ...data, ajustesFichaMes: existing };

  const byKey = new Map<string, (typeof existing)[number]>();
  for (const a of data.arquivosMensais ?? []) {
    if (!a.cooperativaId) continue;
    if (a.mensalidadeFixa == null && a.descontoAvulso == null && !a.descontoAvulsoMotivo?.trim()) continue;
    const id = ajustesFichaMesId(a.cooperativaId, a.mesReferencia);
    const prev = byKey.get(id);
    if (!prev || new Date(a.updatedAt).getTime() > new Date(prev.updatedAt).getTime()) {
      byKey.set(id, {
        id,
        cooperativaId: a.cooperativaId,
        mesReferencia: a.mesReferencia,
        mensalidadeFixa: a.mensalidadeFixa ?? 0,
        descontoAvulso: a.descontoAvulso ?? 0,
        descontoAvulsoMotivo: a.descontoAvulsoMotivo,
        updatedAt: a.updatedAt,
      });
    }
  }

  return { ...data, ajustesFichaMes: [...existing, ...byKey.values()] };
}

function migrateData(raw: Partial<AppData> & Record<string, unknown>): AppData {
  const base = { ...emptyInitialData, ...raw } as AppData;
  const cooperativas = (base.cooperativas ?? []).map((c) => ({
    ...c,
    cnpj: normalizeCnpj(c.cnpj),
    status: c.status ?? "ativa",
  }));
  const cooperados = (base.cooperados ?? []).map((c) => ({
    ...c,
    cooperativaId: c.cooperativaId ?? cooperativas[0]?.id ?? "",
    pixValido: c.chavePix?.trim() ? (c.pixValido ?? true) : false,
  }));

  const merged: AppData = {
    ...emptyInitialData,
    ...base,
    config: { ...emptyInitialData.config, ...(base.config ?? {}) },
    cooperativas,
    cooperados,
    users: (base.users ?? []).map((u) => ({
      ...u,
      role: normalizeUserRole(String(u.role)),
      cooperativaId: u.cooperativaId ?? (u.cooperadoId
        ? cooperados.find((c) => c.id === u.cooperadoId)?.cooperativaId
        : cooperativas[0]?.id),
      cooperativaCnpj:
        u.cooperativaCnpj ??
        (() => {
          const cid =
            u.cooperativaId ??
            (u.cooperadoId
              ? cooperados.find((c) => c.id === u.cooperadoId)?.cooperativaId
              : cooperativas[0]?.id);
          const coop = cooperativas.find((c) => c.id === cid);
          const digits = normalizeCnpj(coop?.cnpj ?? "");
          return digits.length === 14 ? digits : undefined;
        })(),
      modoAcesso: u.modoAcesso ?? "total",
      funcao: u.funcao,
      responsavelPrincipal: u.responsavelPrincipal,
      permissoesExtras: u.permissoesExtras,
      permissoesNegadas: u.permissoesNegadas,
    })),
    instituicoes: (base.instituicoes ?? []).map((i) => ({
      ...i,
      cooperativaId: i.cooperativaId ?? cooperativas[0]?.id ?? "",
    })),
    produtosInstituicao: base.produtosInstituicao ?? [],
    cronogramasContrato: base.cronogramasContrato ?? [],
    notasPedido: base.notasPedido ?? [],
    fichaCorrida: base.fichaCorrida ?? [],
    pagamentosCooperado: base.pagamentosCooperado ?? [],
    arquivosMensais: base.arquivosMensais ?? [],
    ajustesFichaMes: base.ajustesFichaMes ?? [],
    mensalidades: base.mensalidades ?? [],
    cotas: base.cotas ?? [],
    entregas: base.entregas ?? [],
    descontos: base.descontos ?? [],
    valoresAvulsosReceber: base.valoresAvulsosReceber ?? [],
    pagamentos: base.pagamentos ?? [],
    financeiro: base.financeiro ?? [],
    comunicados: (base.comunicados ?? []).map((c) => ({
      ...c,
      ativo: c.ativo ?? true,
    })),
    reclamacoes: base.reclamacoes ?? [],
    votacaoPautas: base.votacaoPautas ?? [],
    votacaoVotos: base.votacaoVotos ?? [],
    propriedades: base.propriedades ?? [],
    veiculos: base.veiculos ?? [],
    fechamentos: base.fechamentos ?? [],
    livroCaixa: base.livroCaixa ?? [],
    livroCaixaControleAnual: base.livroCaixaControleAnual ?? [],
    livroCaixaExcluidos: base.livroCaixaExcluidos ?? [],
    livroCaixaOrigensCadastro: base.livroCaixaOrigensCadastro ?? [],
    prestacoesContas: (base.prestacoesContas ?? [])
      .filter((p): p is PrestacaoContas => Boolean(p && typeof p === "object"))
      .map(normalizarPrestacaoContas),
    prestacoesContasExcluidas: base.prestacoesContasExcluidas ?? [],
    notasPedidoExcluidas: base.notasPedidoExcluidas ?? [],
    instituicoesExcluidas: base.instituicoesExcluidas ?? [],
    auditLog: base.auditLog ?? [],
    pareceresContabeis: base.pareceresContabeis ?? [],
    fechamentoSnapshots: base.fechamentoSnapshots ?? [],
  };

  return stripDemoData(
    migrateAjustesFichaMes(
      migrateResponsavelPrincipal(aplicarInstituicoesExcluidas(aplicarPrestacoesContasExcluidas(merged)))
    )
  );
}

function migrateResponsavelPrincipal(data: AppData): AppData {
  const principalPorCoop = new Map<string, string>();
  for (const u of data.users) {
    if (u.role !== "responsavel" || !u.cooperativaId) continue;
    if (u.responsavelPrincipal) {
      principalPorCoop.set(u.cooperativaId, u.id);
    }
  }

  const users = data.users.map((u) => {
    if (u.role !== "responsavel" || !u.cooperativaId) return u;
    let responsavelPrincipal = u.responsavelPrincipal;
    if (responsavelPrincipal === undefined) {
      const existing = principalPorCoop.get(u.cooperativaId);
      if (!existing) {
        responsavelPrincipal = true;
        principalPorCoop.set(u.cooperativaId, u.id);
      } else {
        responsavelPrincipal = u.id === existing;
      }
    }
    const funcao =
      u.funcao ??
      (responsavelPrincipal ? "Responsável principal" : "Responsável");
    return { ...u, responsavelPrincipal, funcao, modoAcesso: u.modoAcesso ?? "total" };
  });

  return { ...data, users };
}

function runAutomaticTasks(data: AppData): AppData {
  if (isCloudSyncInProgress()) return data;
  let current = compactarFotosNoArmazenamento(data);
  const session = getSession();
  if (session?.role !== "cooperado") {
    const coopCnpj = data.cooperativas
      .map((c) => normalizeCnpj(c.cnpj ?? ""))
      .find((d) => d.length === 14);
    current = posProcessarFinanceiroLocal(current, coopCnpj);
  }
  current = sincronizarMensalidadeCooperativa(current);
  const stripped = stripBinaryForPersist(current);
  return stripped;
}

/** Tarefas pesadas após primeira pintura — evita travar o celular na abertura. */
function scheduleAutomaticTasksIfNeeded(data: AppData): AppData {
  if (automaticTasksScheduled || typeof window === "undefined") return data;
  automaticTasksScheduled = true;

  const run = () => {
    void (async () => {
      try {
        if (isCloudSyncInProgress()) {
          setTimeout(run, 1500);
          return;
        }
        // Usar dados atuais (pós-sync) — baseline da abertura podia apagar ficha recém-puxada da nuvem.
        let working = runAutomaticTasks(getData());
        working = await migrateInlinePhotosToIdb(working);
        working = stripBinaryForPersist(working);
        const serialized = JSON.stringify(working);
        if (serialized !== lastPersistedSerialized) saveDataSafe(working);
      } catch {
        /* não bloqueia o app */
      }
    })();
  };

  if (typeof requestIdleCallback !== "undefined") {
    // Após o 1º sync (~800 ms) — evita purgar ficha antes das notas chegarem da nuvem.
    requestIdleCallback(run, { timeout: 3500 });
  } else {
    setTimeout(run, 2500);
  }

  return data;
}

/** Inicia leitura do localStorage — `eager` sincroniza no primeiro frame (HX 9.0 cooperado). */
function cooperadoMobileDeferPreloadParse(opts?: {
  userInitiated?: boolean;
}): boolean {
  if (!opts?.userInitiated) return readCooperadoSessionLite()?.role === "cooperado";
  const session = readCooperadoSessionLite();
  return Boolean(session?.role === "cooperado" && cooperadoGaMobileViewportAtivoLite());
}

export function preloadAppData(opts?: {
  eager?: boolean;
  force?: boolean;
  userInitiated?: boolean;
}): void {
  if (typeof window === "undefined" || memoryCache) return;
  if (!opts?.force && cooperadoGaShouldDeferDataWarmFromGetData()) return;
  if (dataWarmInFlight && !opts?.eager) return;

  const run = () => {
    dataWarmInFlight = true;
    try {
      loadData();
      reconcileSessionAfterDataLoad();
      notifyImmediate();
    } finally {
      dataWarmInFlight = false;
    }
  };

  if (opts?.eager && !cooperadoMobileDeferPreloadParse(opts)) {
    run();
    return;
  }

  if (cooperadoMobileDeferPreloadParse(opts)) {
    const scheduleIdle = () => {
      if (typeof requestIdleCallback !== "undefined") {
        requestIdleCallback(run, { timeout: 1_500 });
      } else {
        window.setTimeout(run, 400);
      }
    };
    window.requestAnimationFrame(() => window.requestAnimationFrame(scheduleIdle));
    return;
  }

  queueMicrotask(run);
}

/** Aguarda localStorage carregar antes de sync destrutivo (timeout evita travar offline). */
export function waitForAppDataWarm(timeoutMs = 5000): Promise<boolean> {
  if (typeof window === "undefined") return Promise.resolve(false);
  if (isAppDataWarm()) return Promise.resolve(true);
  preloadAppData();
  return new Promise((resolve) => {
    if (isAppDataWarm()) {
      resolve(true);
      return;
    }
    const timeout = setTimeout(() => {
      unsub();
      resolve(isAppDataWarm());
    }, timeoutMs);
    const unsub = subscribe(() => {
      if (isAppDataWarm()) {
        clearTimeout(timeout);
        unsub();
        resolve(true);
      }
    });
  });
}

function scheduleDataWarmIfNeeded(): void {
  if (memoryCache || typeof window === "undefined") return;
  if (cooperadoGaShouldDeferDataWarmFromGetData()) return;
  if (dataWarmScheduled) return;
  dataWarmScheduled = true;
  preloadAppData();
}

function loadData(forceReload = false): AppData {
  if (typeof window === "undefined") return emptyInitialData;
  attachStorageListener();

  if (memoryCache && !forceReload) {
    const ensured = ensureCreatorAdminAccount(memoryCache);
    if (ensured.changed) {
      saveDataSafe(ensured.data);
      memoryCache = ensured.data;
    }
    return memoryCache;
  }

  const inlineRaw =
    !forceReload && !cooperadoGaShouldDeferDataWarmFromGetData()
      ? takeInlineParsedAppData()
      : null;
  const stored = inlineRaw == null ? readAppDataPersistRaw() : null;
  if (!stored && inlineRaw == null) {
    const lkg = sessionRoleLooksStaffGestao() ? peekStaffGestaoLastGood() : null;
    if (lkg && staffGestaoRiquezaTotal(medirRiquezaStaffGestao(lkg)) > 0) {
      memoryCache = lkg;
      noteStaffGestaoLastGood(lkg);
      return memoryCache;
    }
    let data = emptyInitialData;
    const ensured = ensureCreatorAdminAccount(data);
    data = ensured.data;
    memoryCache = data;
    const serialized = JSON.stringify(data);
    writeAppDataPersistRaw(serialized);
    lastPersistedSerialized = serialized;
    return memoryCache;
  }

  try {
    let data = migrateData(
      inlineRaw != null ? (inlineRaw as AppData) : JSON.parse(stored as string)
    );
    const ensured = ensureCreatorAdminAccount(data);
    data = ensured.data;
    const reset = applyOperationalResetIfNeeded(data);
    data = reset.data;
    data = restoreStaffGestaoFromLastGoodIfNeeded(data);

    if (ensured.changed) {
      const saved = saveDataSafe(data);
      memoryCache = saved.ok ? data : data;
      return memoryCache;
    }

    // Persiste limpeza de dados demo uma única vez
    if (!localStorage.getItem(DEMO_PURGED_KEY)) {
      const saved = saveDataSafe(data);
      memoryCache = saved.ok ? data : data;
      localStorage.setItem(DEMO_PURGED_KEY, "1");
      return memoryCache;
    }

    if (reset.changed) {
      const saved = saveDataSafe(data);
      memoryCache = saved.ok ? data : data;
      return memoryCache;
    }

    const persistedBlobSize =
      stored != null ? stored.length : JSON.stringify(inlineRaw ?? data).length;
    if (persistedBlobSize >= 2_000_000) {
      const slim = stripBinaryForPersist(data, { role: persistRoleFromSession() });
      const saved = saveDataSafe(slim);
      if (saved.ok) {
        data = memoryCache ?? slim;
      }
    }

    memoryCache = data;
    noteStaffGestaoLastGood(data);
    scheduleAutomaticTasksIfNeeded(data);
    return data;
  } catch {
    if (memoryCache) return memoryCache;
    try {
      const fallback = migrateData(JSON.parse(stored!));
      memoryCache = restoreStaffGestaoFromLastGoodIfNeeded(fallback);
      return memoryCache;
    } catch {
      if (sessionRoleLooksStaffGestao()) {
        quarantineStaffGestaoPersistCorrupt();
      }
      const lkg = sessionRoleLooksStaffGestao() ? peekStaffGestaoLastGood() : null;
      if (lkg && staffGestaoRiquezaTotal(medirRiquezaStaffGestao(lkg)) > 0) {
        memoryCache = lkg;
        noteStaffGestaoLastGood(lkg);
        return memoryCache;
      }
      memoryCache = emptyInitialData;
      return memoryCache;
    }
  }
}

function saveData(data: AppData): void {
  const result = saveDataSafe(data);
  if (!result.ok) throw new Error(result.error);
}

function isStorageQuotaError(e: unknown): boolean {
  return (
    e instanceof DOMException &&
    (e.name === "QuotaExceededError" || e.code === 22 || e.code === 1014)
  );
}

function shouldPreserveConferenciaInProgressTruth(): boolean {
  return isConferenciaDeferLocalPersistActive() || saveBatchDepth > 0;
}

/** Entry waits for existing writes; it must not reset an active batch or discard its data. */
export function staffEntradaEscritaOcupada(): boolean {
  return shouldPreserveConferenciaInProgressTruth();
}

function applyConferenciaInProgressTruthIfNeeded(data: AppData): AppData {
  if (!memoryCache || !shouldPreserveConferenciaInProgressTruth()) return data;
  return preserveConferenciaInProgressOperationalTruth(data, memoryCache);
}

function applyStaffGestaoWipeGuard(data: AppData): AppData {
  const kept = preservarStaffGestaoContraWipe(memoryCache, data);
  noteStaffGestaoLastGood(kept);
  return kept;
}

export function saveDataSafe(data: AppData): { ok: true } | { ok: false; error: string } {
  if (typeof window === "undefined") return { ok: true };

  if (isConferenciaOperacionalPushScopeActive() && memoryCache) {
    data = preserveOperationalTruthDuringConferenciaPushSave(data, memoryCache);
  }
  data = applyConferenciaInProgressTruthIfNeeded(data);
  data = applyStaffGestaoWipeGuard(data);

  if (saveBatchDepth > 0) {
    memoryCache = data;
    saveBatchPending = data;
    return { ok: true };
  }

  if (isConferenciaDeferLocalPersistActive()) {
    memoryCache = data;
    scheduleConferenciaDeferredLocalPersist();
    return { ok: true };
  }

  return persistDataToStorage(data);
}

/** Only the full staff entry read may replace an obsolete count-based fallback. No cloud write. */
export function saveStaffEntradaCloud(data: AppData, cnpj: string): { ok: true } | { ok: false; error: string } {
  if (isConferenciaDeferLocalPersistActive()) return { ok: false, error: 'Aguarde a conclusão da conferência e tente novamente.' };
  if (saveBatchDepth > 0) return { ok: false, error: 'Uma atualização anterior ainda está terminando neste navegador. Aguarde alguns segundos e tente novamente.' };
  const saved = persistDataToStorage(data, { skipNotify: true });
  if (saved.ok) {
    if (getSession()?.role !== 'contador') confirmarStaffGestaoLastGoodCloud(getData(), cnpj);
    notify();
  }
  return saved;
}

/** A consulta contábil aplica apenas à conta ainda ativa e não depende da cota do navegador. */
export function aplicarEntradaContadorEmMemoria(
  data: AppData, cnpj: string, userId: string,
): boolean {
  let session: Omit<User, "password"> | null;
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    session = raw ? JSON.parse(raw) : null;
  } catch {
    return false;
  }
  if (session?.role !== "contador" || session.active === false || session.id !== userId ||
      normalizeCnpj(session.cooperativaCnpj ?? "") !== cnpj) return false;
  const previous = memoryCache ?? emptyInitialData;
  memoryCache = data;
  touchAppDataDomains(inferAppDataDomainsTouched(previous, data), { persist: false });
  notify();
  return true;
}

/** Dados em memória sem view de push pós-conferência (fila/UI não reexibe nota já conferida). */
export function getDataOperationalTruth(): AppData {
  if (typeof window === "undefined") return emptyInitialData;
  attachStorageListener();
  if (memoryCache) return memoryCache;
  scheduleDataWarmIfNeeded();
  return emptyInitialData;
}

export function getData(): AppData {
  if (typeof window === "undefined") return emptyInitialData;
  attachStorageListener();
  if (memoryCache) return applyConferenciaOperacionalPushViewIfActive(memoryCache);
  scheduleDataWarmIfNeeded();
  return emptyInitialData;
}

export function resetData(): void {
  if (typeof window === "undefined") return;
  memoryCache = emptyInitialData;
  writeAppDataPersistRaw(JSON.stringify(emptyInitialData));
  notify();
}

/** Zera entregas, fichas e pagamentos mantendo cadastros, contratos e mensalidades. */
export function resetOperationalData(): void {
  if (typeof window === "undefined") return;
  const current = loadData();
  const cleared = clearOperationalData(current);
  memoryCache = cleared;
  writeAppDataPersistRaw(JSON.stringify(cleared));
  notify();
}

/** Força releitura do localStorage (útil após cadastro em outra aba). */
export function refreshData(): AppData {
  return loadData(true);
}

export function updateData(updater: (data: AppData) => AppData): AppData {
  const result = updateDataSafe(updater);
  if (!result.ok) throw new Error(result.error);
  return result.data;
}

export function updateDataSafe(
  updater: (data: AppData) => AppData
): { ok: true; data: AppData } | { ok: false; error: string } {
  const current = mutationDataBaseline();
  const updated = applyStaffGestaoWipeGuard(updater(current));
  if (updated === current) {
    return { ok: true, data: current };
  }
  memoryCache = updated;

  if (saveBatchDepth > 0) {
    saveBatchPending = updated;
    memoryCache = updated;
    touchAppDataDomains(inferAppDataDomainsTouched(current, updated));
    return { ok: true, data: updated };
  }

  touchAppDataDomains(inferAppDataDomainsTouched(current, updated));
  if (isConferenciaDeferLocalPersistActive()) {
    notify();
    scheduleConferenciaDeferredLocalPersist();
    return { ok: true, data: updated };
  }
  notifyImmediate();
  let saved = persistDataToStorage(updated, { skipNotify: true });
  if (!saved.ok) {
    const role = persistRoleFromSession();
    memoryCache = buildSnapshotEmergenciaPersistencia(updated, role);
    saved = persistDataToStorage(memoryCache, { skipNotify: true });
  }
  if (!saved.ok) {
    memoryCache = current;
    notifyImmediate();
    return { ok: false, error: saved.error };
  }
  return { ok: true, data: memoryCache ?? updated };
}

export function addAuditEntry(
  data: AppData,
  entry: {
    entityType: string;
    entityId: string;
    action: AuditAction;
    userId: string;
    userName: string;
    justification?: string;
    changes?: string;
  }
): AppData {
  const auditEntry = {
    id: generateId("audit"),
    timestamp: new Date().toISOString(),
    ...entry,
  };
  if (typeof window !== "undefined") {
    const pushCloud = () => {
      try {
        const { queueAuditEntryForCloud } = require("@/services/cooperativeAuditCloudService") as typeof import("@/services/cooperativeAuditCloudService");
        const actor = data.users.find((u) => u.id === entry.userId);
        queueAuditEntryForCloud(data, auditEntry, actor);
      } catch {
        /* cloud audit opcional */
      }
    };
    if (isConferenciaDeferLocalPersistActive()) {
      if (typeof requestIdleCallback !== "undefined") {
        requestIdleCallback(pushCloud, { timeout: 4000 });
      } else {
        setTimeout(pushCloud, 0);
      }
    } else {
      pushCloud();
    }
  }
  return {
    ...data,
    auditLog: [auditEntry, ...data.auditLog],
  };
}

function sessionTenantCnpj(): string {
  return normalizeCnpj(readStoredSessionRaw()?.cooperativaCnpj ?? "");
}

function adoptIncomingTenantForLocalLoad(next: Omit<User, "password">): void {
  if (typeof window === "undefined") return;
  const nextCnpj = normalizeCnpj(next.cooperativaCnpj ?? "");
  const prevCnpj = sessionTenantCnpj() || primaryStaffGestaoCnpjFromData(memoryCache);
  if (shouldFlushAppDataMemoryOnTenantChange(prevCnpj, nextCnpj)) {
    invalidateCache();
    saveBatchPending = null;
  }
  if (shouldAdoptStaffPersistHint(next.role, nextCnpj) && sessionTenantCnpj() !== nextCnpj) {
    localStorage.setItem(
      SESSION_KEY,
      JSON.stringify({
        ...next,
        cooperativaCnpj: nextCnpj,
        role: normalizeUserRole(next.role),
      })
    );
    sessionStorage.removeItem(SESSION_KEY);
  }
}

function persistSession(user: Omit<User, "password">): void {
  if (typeof window === "undefined") return;
  adoptIncomingTenantForLocalLoad(user);
  const mobileCooperadoId = resolveMobileCooperadoId(user) ?? user.mobileCooperadoId;
  const safeUser = {
    ...user,
    mobileCooperadoId,
    role: resolveAppUserRole(user, memoryCache ?? emptyInitialData),
  };
  localStorage.setItem(SESSION_KEY, JSON.stringify(safeUser));
  // Migra sessão antiga (sessionStorage) se existir
  sessionStorage.removeItem(SESSION_KEY);
  notify();
}

function findUserByEmail(data: AppData, email: string): User | undefined {
  const normalized = normalizeCreatorEmail(email);
  return data.users.find(
    (u) => u.active && normalizeCreatorEmail(u.email) === normalized
  );
}

function resolveSessionUser(
  data: AppData,
  parsed: Omit<User, "password">
): User | undefined {
  const byId = data.users.find((u) => u.id === parsed.id && u.active);
  if (byId) return byId;
  return findUserByEmail(data, parsed.email);
}

function inferCooperadoFieldsFromLocalData(
  data: AppData,
  parsed: Omit<User, "password">
): Pick<User, "cooperadoId" | "cooperativaId" | "role"> | null {
  const email = normalizeCreatorEmail(parsed.email);
  const candidates = data.users.filter(
    (u) =>
      u.active &&
      u.cooperadoId?.trim() &&
      (u.id === parsed.id || normalizeCreatorEmail(u.email) === email)
  );
  const match = candidates[0];
  if (!match?.cooperadoId) return null;
  return {
    cooperadoId: match.cooperadoId,
    cooperativaId: match.cooperativaId ?? parsed.cooperativaId,
    role: normalizeUserRole(match.role),
  };
}

/** Mescla sessão persistida (nuvem/login) com users[] local — evita role stale de responsável no celular. */
function mergeStoredSessionWithLocalUser(
  parsed: Omit<User, "password">,
  local: User,
  data?: AppData
): Omit<User, "password"> {
  const { password: _, ...localSafe } = local;
  const inferred = data ? inferCooperadoFieldsFromLocalData(data, parsed) : null;
  const merged: Omit<User, "password"> = {
    ...localSafe,
    id: parsed.id || localSafe.id,
    email: parsed.email?.trim() ? parsed.email : localSafe.email,
    name: parsed.name?.trim() ? parsed.name : localSafe.name,
    cooperadoId: parsed.cooperadoId ?? inferred?.cooperadoId ?? localSafe.cooperadoId,
    cooperativaId: parsed.cooperativaId ?? inferred?.cooperativaId ?? localSafe.cooperativaId,
    cooperativaCnpj: parsed.cooperativaCnpj ?? localSafe.cooperativaCnpj,
    role: parsed.role ? normalizeUserRole(parsed.role) : inferred?.role ?? localSafe.role,
    responsavelPrincipal: parsed.responsavelPrincipal ?? localSafe.responsavelPrincipal,
    funcao: parsed.responsavelPrincipal !== undefined ? parsed.funcao : parsed.funcao ?? localSafe.funcao,
  };
  return {
    ...merged,
    role: resolveAppUserRole(merged, data ?? getData()),
  };
}

function normalizeStoredSession(parsed: Omit<User, "password">): Omit<User, "password"> {
  let next = {
    ...parsed,
    mobileCooperadoId: resolveMobileCooperadoId(parsed) ?? parsed.mobileCooperadoId,
  };
  if (memoryCache) {
    const inferred = inferCooperadoFieldsFromLocalData(memoryCache, next);
    if (inferred) {
      next = { ...next, ...inferred };
    }
  }
  return {
    ...next,
    role: resolveAppUserRole(
      { ...next, role: normalizeUserRole(next.role) },
      memoryCache ?? getData()
    ),
  };
}

/** Alinha sessão local com perfil autoritativo da nuvem (JWT / app_users). */
export function applyCloudProfileToLocalSession(profile: CloudSessionProfile): Omit<User, "password"> | null {
  if (typeof window === "undefined") return null;

  const parsed = readStoredSessionRaw();
  if (
    parsed &&
    parsed.id !== profile.id &&
    normalizeCreatorEmail(parsed.email) !== normalizeCreatorEmail(profile.email)
  ) {
    return null;
  }

  let base: Omit<User, "password"> = normalizeStoredSession({
    ...(parsed ?? {
      id: profile.id,
      email: profile.email,
      name: profile.name,
      active: true,
    }),
    id: profile.id,
    email: profile.email,
    name: profile.name,
    role: normalizeUserRole(profile.role),
    cooperadoId: profile.cooperadoId,
    cooperativaId: profile.cooperativaId,
    cooperativaCnpj: profile.cooperativaCnpj,
    mobileCooperadoId: resolveMobileCooperadoId({
      email: profile.email,
      mobileCooperadoId: undefined,
    }),
    funcao: profile.funcao,
    responsavelPrincipal: profile.responsavelPrincipal,
    modoAcesso: profile.modoAcesso,
    permissoesExtras: profile.permissoesExtras as User["permissoesExtras"],
    permissoesNegadas: profile.permissoesNegadas as User["permissoesNegadas"],
    active: true,
  });

  if (memoryCache) {
    const local = resolveSessionUser(memoryCache, base);
    if (local) {
      base = mergeStoredSessionWithLocalUser(base, local, memoryCache);
    }
  }

  base = normalizeStoredSession({
    ...base,
    mobileCooperadoId: resolveMobileCooperadoId(base) ?? base.mobileCooperadoId,
  });
  persistSession(base);

  if (base.role === "cooperado" && memoryCache) {
    updateData((d) => ({
      ...d,
      users: d.users.map((u) =>
        u.id === base.id || normalizeCreatorEmail(u.email) === normalizeCreatorEmail(base.email)
          ? { ...u, role: "cooperado", cooperadoId: base.cooperadoId ?? u.cooperadoId }
          : u
      ),
    }));
  }

  return base;
}

async function finishLoginSession(user: User, data: AppData, plainPassword: string): Promise<User> {
  const { password: _, ...safeUser } = user;
  persistSession(safeUser);

  let cooperativaCnpj = safeUser.cooperativaCnpj
    ? normalizeCnpj(safeUser.cooperativaCnpj)
    : undefined;
  if (!cooperativaCnpj) {
    const coopId = getUserCooperativaId(safeUser, data);
    const coop = coopId ? getCooperativaById(data, coopId) : undefined;
    if (coop?.cnpj) cooperativaCnpj = normalizeCnpj(coop.cnpj);
  }
  if (cooperativaCnpj && cooperativaCnpj !== safeUser.cooperativaCnpj) {
    safeUser.cooperativaCnpj = cooperativaCnpj;
    updateData((d) => ({
      ...d,
      users: d.users.map((u) =>
        u.id === user.id ? { ...u, cooperativaCnpj } : u
      ),
    }));
    persistSession(safeUser);
  }
  const cloudProfile = userToCloudProfile(safeUser);
  setActiveCloudProfile(cloudProfile);
  clearCloudBootstrapCredentials();

  if (user.role === "parceiro") {
    markCloudSessionActive();
  } else if (user.role === "cooperado") {
    void establishCloudSession(user.email, plainPassword, cloudProfile);
  } else {
    const cloudHit = await loginViaCloudApi(user.email, plainPassword);
    if (cloudHit) {
      setActiveCloudProfile(cloudHit.user);
    }
    await establishCloudSession(user.email, plainPassword, cloudProfile);
  }

  if (user.role === "cooperado" && cooperativaCnpj?.length === 14) {
    clearNotasSyncMeta(cooperativaCnpj);
    forceNextFullNotasSync(cooperativaCnpj);
  }

  return user;
}

/** Atualiza a sessão local após mudança de dados do usuário (ex.: nova senha). */
export function refreshSessionForUser(userId: string): void {
  const data = loadData();
  const user = data.users.find((u) => u.id === userId && u.active);
  if (!user || typeof window === "undefined") return;
  const { password: _, ...safeUser } = user;
  persistSession(safeUser);
}

function prepareDataForLogin(): AppData {
  let data = loadData(true);
  const ensured = ensureCreatorAdminAccount(data);
  if (ensured.changed) {
    saveDataSafe(ensured.data);
    invalidateCache();
    data = ensured.data;
    memoryCache = data;
  }
  return data;
}

/** Portal administrativo usa a mesma autenticação validada pelo servidor. */
export async function loginCreatorAdminPortal(email: string, password: string): Promise<User | null> {
  if (normalizeCreatorEmail(email) !== normalizeCreatorEmail(CREATOR_ADMIN_EMAIL)) return null;
  return login(email, password);
}

const CLOUD_BOOTSTRAP_ROLES: UserRole[] = ["cooperado", "responsavel", "tesoureiro", "admin", "contador", "parceiro"];

async function materializeParceiroFromCloud(
  profile: CloudSessionProfile,
  plainPassword: string
): Promise<User> {
  const email = normalizeCreatorEmail(profile.email);
  const passwordHash = hashPasswordSync(plainPassword);
  const user: User = {
    id: profile.id,
    email,
    password: passwordHash,
    name: profile.name.trim(),
    role: "parceiro",
    cooperadoId: undefined,
    cooperativaId: profile.cooperativaId,
    cooperativaCnpj: profile.cooperativaCnpj ? normalizeCnpj(profile.cooperativaCnpj) : undefined,
    active: true,
  };

  updateData((d) => ({
    ...d,
    users: [
      ...d.users.filter(
        (u) => u.id !== user.id && normalizeCreatorEmail(u.email) !== email
      ),
      user,
    ],
  }));

  return user;
}

async function loginParceiroViaNuvem(profile: CloudSessionProfile, plainPassword: string): Promise<User | null> {
  try {
    const user = await materializeParceiroFromCloud(profile, plainPassword);
    const { password: _, ...safeUser } = user;
    persistSession(safeUser);
    setActiveCloudProfile(userToCloudProfile(user));
    markCloudSessionActive();
    clearCloudBootstrapCredentials();
    notify();
    return user;
  } catch {
    setLastCloudSyncError("Erro ao iniciar sessão do mercado. Limpe o cache do navegador e tente de novo.");
    return null;
  }
}

/**
 * Após login validado na nuvem, materializa users[] local + cooperativa/cooperado
 * para aparelhos novos (ex.: PWA instalado) sem duplicar cadastro.
 */
async function bootstrapLocalUserFromCloudLogin(
  profile: CloudSessionProfile,
  plainPassword: string
): Promise<User | null> {
  const role = normalizeUserRole(profile.role);
  if (!CLOUD_BOOTSTRAP_ROLES.includes(role)) return null;
  if (role === "parceiro") {
    return materializeParceiroFromCloud(profile, plainPassword);
  }

  const email = normalizeCreatorEmail(profile.email);
  const cnpj = profile.cooperativaCnpj ? normalizeCnpj(profile.cooperativaCnpj) : "";
  adoptIncomingTenantForLocalLoad({
    id: profile.id,
    email,
    name: profile.name,
    role: role,
    cooperativaId: profile.cooperativaId,
    cooperativaCnpj: cnpj.length === 14 ? cnpj : profile.cooperativaCnpj,
    cooperadoId: profile.cooperadoId,
    active: true,
  });

  try {
    if (cnpj.length === 14) {
      const warm = isAppDataWarm() ? getData() : null;
      const jaTemCooperativa = Boolean(warm && findCooperativaByCnpj(warm, cnpj));
      if (jaTemCooperativa) {
        void syncCooperadosFromCloud(cnpj, profile.cooperativaId ?? undefined);
      } else {
        await ensureCooperativaLocalForCnpj(cnpj);
        void syncCooperadosFromCloud(cnpj, profile.cooperativaId ?? undefined);
      }
    }
  } catch {
    /* login não deve falhar por sync operacional incompleto */
  }

  let data = loadData(true);
  let cooperativaId = profile.cooperativaId ?? undefined;
  if (!cooperativaId && cnpj.length === 14) {
    cooperativaId = findCooperativaByCnpj(data, cnpj)?.id;
  }

  let cooperadoId = profile.cooperadoId ?? undefined;
  if (cooperadoId && cooperativaId) {
    cooperadoId = resolverCooperadoIdCanonico(data, cooperadoId, cooperativaId) ?? cooperadoId;
  }

  const passwordHash = await hashPassword(plainPassword);
  const bootstrapped: User = {
    id: profile.id,
    email,
    password: passwordHash,
    name: profile.name,
    role: normalizeUserRole(profile.role),
    funcao: profile.funcao,
    responsavelPrincipal: profile.responsavelPrincipal,
    cooperadoId,
    cooperativaId,
    cooperativaCnpj: cnpj.length === 14 ? cnpj : profile.cooperativaCnpj,
    active: true,
  };

  updateData((d) => {
    const users = d.users.filter(
      (u) =>
        u.id !== bootstrapped.id &&
        normalizeCreatorEmail(u.email) !== email
    );
    return { ...d, users: [...users, bootstrapped] };
  });

  data = loadData(true);
  return data.users.find((u) => u.id === bootstrapped.id && u.active) ?? bootstrapped;
}

// Auth
export async function login(email: string, password: string): Promise<User | null> {
  if (typeof window === "undefined") return null;

  const cloud = await loginViaCloudApi(email, password);
  if (cloud) {
    // O cookie já foi validado pelo servidor. A entrada do cooperado não depende
    // de reler/migrar/persistir o operacional inteiro (inclusive fotos) no login.
    if (normalizeUserRole(cloud.user.role) === "cooperado") {
      const user: User = {
        ...cloud.user,
        email: normalizeCreatorEmail(cloud.user.email),
        role: "cooperado",
        password: "",
        active: true,
      };
      const { password: _, ...session } = user;
      persistSession(session);
      setActiveCloudProfile(userToCloudProfile(session));
      clearCloudBootstrapCredentials();
      return user;
    }
    if (normalizeUserRole(cloud.user.role) === "parceiro") {
      return loginParceiroViaNuvem(cloud.user, password);
    }

    const bootstrapped = await bootstrapLocalUserFromCloudLogin(cloud.user, password);
    if (!bootstrapped) {
      setLastCloudSyncError("Perfil reconhecido na nuvem, mas não foi possível iniciar a sessão local.");
      return null;
    }
    return await finishLoginSession(bootstrapped, getData(), password);
  }

  if (process.env.NODE_ENV === "production" && normalizeCreatorEmail(email) === normalizeCreatorEmail(CREATOR_ADMIN_EMAIL)) return null;
  const cloudErr = getLastCloudSyncError();
  if (cloudErr && !/indispon|503|configurad/i.test(cloudErr)) {
    return null;
  }

  const data = prepareDataForLogin();
  const localUser = findUserByEmail(data, email);

  if (localUser) {
    const valid = await verifyPassword(password, localUser.password);
    if (valid) {
      if (!isPasswordHash(localUser.password)) {
        const hash = await hashPassword(password);
        updateData((d) => ({
          ...d,
          users: d.users.map((u) => (u.id === localUser.id ? { ...u, password: hash } : u)),
        }));
        localUser.password = hash;
      }
      return await finishLoginSession(localUser, data, password);
    }
  }

  return null;
}

/** Limpa cookie httpOnly e depois sessão local — evita 401 no dashboard após sair/entrar. */
export async function logoutAndClearSession(): Promise<void> {
  if (typeof window === "undefined") return;
  const session = readStoredSessionRaw();
  if (session?.role === "cooperado") {
    const cnpj = session.cooperativaCnpj ? normalizeCnpj(session.cooperativaCnpj) : "";
    if (cnpj.length === 14) {
      clearNotasSyncMeta(cnpj);
      forceNextFullNotasSync(cnpj);
    }
  }
  await logoutCloudSession();
  localStorage.removeItem(SESSION_KEY);
  sessionStorage.removeItem(SESSION_KEY);
  clearCloudBootstrapCredentials();
  invalidateCache();
  saveBatchPending = null;
  notify();
}

export function logout(): void {
  void logoutAndClearSession();
}

function readStoredSessionRaw(): Omit<User, "password"> | null {
  if (typeof window === "undefined") return null;

  const legacy = sessionStorage.getItem(SESSION_KEY);
  if (legacy) {
    localStorage.setItem(SESSION_KEY, legacy);
    sessionStorage.removeItem(SESSION_KEY);
  }

  const stored = localStorage.getItem(SESSION_KEY);
  if (!stored) return null;

  try {
    return JSON.parse(stored) as Omit<User, "password">;
  } catch {
    localStorage.removeItem(SESSION_KEY);
    sessionStorage.removeItem(SESSION_KEY);
    return null;
  }
}

function reconcileSessionAfterDataLoad(): void {
  const parsed = readStoredSessionRaw();
  if (!parsed || !memoryCache) return;

  const current = resolveSessionUser(memoryCache, parsed);
  if (!current) {
    // Mantém sessão após update/sync — users[] local pode estar temporariamente desalinhado.
    return;
  }

  const safeUser = mergeStoredSessionWithLocalUser(parsed, current, memoryCache);
  const serialized = JSON.stringify(safeUser);
  const stored = localStorage.getItem(SESSION_KEY);
  if (stored && serialized !== stored) {
    localStorage.setItem(SESSION_KEY, serialized);
    notify();
  }

  if (safeUser.role === "cooperado" && current.role !== "cooperado") {
    updateData((d) => ({
      ...d,
      users: d.users.map((u) =>
        u.id === current.id ? { ...u, role: "cooperado", cooperadoId: safeUser.cooperadoId ?? u.cooperadoId } : u
      ),
    }));
  }
}

export function refreshStoredSession(): void {
  reconcileSessionAfterDataLoad();
}

export function getSession(): Omit<User, "password"> | null {
  const parsed = readStoredSessionRaw();
  if (!parsed) return null;

  const normalizedParsed = normalizeStoredSession(parsed);

  if (memoryCache) {
    const current = resolveSessionUser(memoryCache, normalizedParsed);
    if (current) {
      const safeUser = mergeStoredSessionWithLocalUser(normalizedParsed, current, memoryCache);
      const serialized = JSON.stringify(safeUser);
      const stored = localStorage.getItem(SESSION_KEY);
      if (stored && serialized !== stored) {
        localStorage.setItem(SESSION_KEY, serialized);
      }
      return safeUser;
    }
    // Sessão válida no dispositivo — não deslogar se users[] local ainda não sincronizou.
    return normalizedParsed;
  }

  if (!cooperadoGaShouldDeferDataWarmFromGetData()) {
    scheduleDataWarmIfNeeded();
  }
  return normalizedParsed;
}

export interface RegisterCooperadoInput {
  nomeCompleto: string;
  email: string;
  password: string;
  cooperativaCnpj: string;
  cpfCnpj?: string;
  telefone?: string;
  comunidade?: string;
  /** Senha definida pela cooperativa para liberar o auto-cadastro. */
  senhaCadastroCooperado?: string;
}

export type RegisterResult =
  | { success: true; user: Omit<User, "password"> }
  | { success: false; error: string };

/** Consulta cooperativa cadastrada pelo CNPJ (local). */
export function lookupCooperativaByCnpj(cnpj: string): Pick<Cooperativa, "id" | "nome" | "cnpj"> | null {
  const data = loadData(true);
  const digits = normalizeCnpj(cnpj);
  const coop = findCooperativaByCnpj(data, digits);
  if (!coop) return null;
  return { id: coop.id, nome: coop.nome, cnpj: coop.cnpj };
}

/** Consulta local + nuvem; sincroniza cooperativa encontrada na nuvem para este dispositivo. */
export async function lookupCooperativaByCnpjAsync(
  cnpj: string
): Promise<(Pick<Cooperativa, "id" | "nome" | "cnpj"> & { exigeSenhaCadastro?: boolean }) | null> {
  const digits = normalizeCnpj(cnpj);
  const local = lookupCooperativaByCnpj(digits);
  if (local) {
    const data = loadData(true);
    const coop = findCooperativaByCnpj(data, digits);
    return {
      ...local,
      exigeSenhaCadastro: exigeSenhaCadastroCooperado(coop ?? undefined),
    };
  }

  try {
    const res = await fetch(`/api/cooperativas/lookup?cnpj=${digits}`, { cache: "no-store" });
    if (res.status === 404) return null;
    if (!res.ok) return null;
    const json = await res.json();
    if (!json.found || !json.cooperativa) return null;

    const cloud = await fetchCooperativaByCnpjFromCloud(digits);
    if (cloud) {
      updateData((d) => ({
        ...d,
        cooperativas: mergeCooperativaIntoData(d.cooperativas, cloud, true),
      }));
    }

    const row = json.cooperativa as Record<string, unknown>;
    return {
      id: String(row.id),
      nome: String(row.nome),
      cnpj: normalizeCnpj(String(row.cnpj)),
      exigeSenhaCadastro: Boolean(json.exigeSenhaCadastro),
    };
  } catch {
    return null;
  }
}

function remapCooperativaId(data: AppData, oldId: string, newId: string): AppData {
  if (oldId === newId) return data;
  const mapId = (id?: string) => (id === oldId ? newId : id);
  return {
    ...data,
    cooperativas: data.cooperativas.map((c) => (c.id === oldId ? { ...c, id: newId } : c)),
    users: data.users.map((u) => ({ ...u, cooperativaId: mapId(u.cooperativaId) })),
    cooperados: data.cooperados.map((c) => (c.cooperativaId === oldId ? { ...c, cooperativaId: newId } : c)),
    instituicoes: data.instituicoes.map((i) => (i.cooperativaId === oldId ? { ...i, cooperativaId: newId } : i)),
    produtosInstituicao: data.produtosInstituicao.map((p) =>
      p.cooperativaId === oldId ? { ...p, cooperativaId: newId } : p
    ),
    notasPedido: data.notasPedido.map((n) => (n.cooperativaId === oldId ? { ...n, cooperativaId: newId } : n)),
    fichaCorrida: data.fichaCorrida.map((f) => (f.cooperativaId === oldId ? { ...f, cooperativaId: newId } : f)),
    comunicados: data.comunicados.map((c) => (c.cooperativaId === oldId ? { ...c, cooperativaId: newId } : c)),
  };
}

/** Publica cooperativa local na nuvem e alinha IDs locais com o registro na nuvem. */
export async function syncCooperativaWithCloud(
  cooperativa: Cooperativa
): Promise<{ success: true } | { success: false; error: string }> {
  const result = await syncCooperativaToCloud(cooperativa);
  if (!result.success) return result;

  const oldId = cooperativa.id;
  const cloudCoop = result.cooperativa;

  updateData((d) => {
    let next = {
      ...d,
      cooperativas: mergeCooperativaIntoData(d.cooperativas, cloudCoop),
    };
    next = remapCooperativaId(next, oldId, cloudCoop.id);
    return next;
  });

  return { success: true };
}

/** Garante que a cooperativa da diretoria exista na nuvem (ex.: cadastro antigo só local). */
export async function ensureCooperativaInCloudForUser(user: Omit<User, "password">): Promise<void> {
  const isDiretoria =
    user.role === "responsavel" || user.role === "admin" || user.role === "tesoureiro";
  if (!isDiretoria) return;

  const data = loadData();
  const coopId = getUserCooperativaId(user, data);
  const coop = coopId ? getCooperativaById(data, coopId) : undefined;
  if (!coop?.cnpj) return;

  const inCloud = await fetchCooperativaByCnpjFromCloud(coop.cnpj);
  if (inCloud) {
    updateData((d) => remapCooperativaId(
      { ...d, cooperativas: mergeCooperativaIntoData(d.cooperativas, inCloud) },
      coop.id,
      inCloud.id
    ));
    return;
  }

  await syncCooperativaWithCloud(coop);
}

export async function registerCooperado(input: RegisterCooperadoInput): Promise<RegisterResult> {
  const nome = input.nomeCompleto.trim();
  const email = normalizeAuthEmail(input.email);
  const cnpjCoop = normalizeCnpj(input.cooperativaCnpj);

  if (!nome) return { success: false, error: "Informe o nome completo." };
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return { success: false, error: "Informe um e-mail válido." };
  }
  if (!input.password || input.password.length < 6) {
    return { success: false, error: "A senha deve ter no mínimo 6 caracteres." };
  }
  if (cnpjCoop.length !== 14) {
    return { success: false, error: "Informe o CNPJ da cooperativa com 14 dígitos." };
  }

  const data = loadData();
  let cooperativa = findCooperativaByCnpj(data, cnpjCoop);

  if (!cooperativa) {
    const cloud = await fetchCooperativaByCnpjFromCloud(cnpjCoop);
    if (cloud) {
      updateData((d) => ({
        ...d,
        cooperativas: mergeCooperativaIntoData(d.cooperativas, cloud, true),
      }));
      cooperativa = cloud;
    }
  }

  if (!cooperativa) {
    return {
      success: false,
      error: "CNPJ não cadastrado no sistema. Solicite à diretoria da cooperativa o cadastro antes de se registrar.",
    };
  }

  const senhaGate = await validarSenhaCadastroCooperado(
    cnpjCoop,
    cooperativa,
    input.senhaCadastroCooperado
  );
  if (!senhaGate.ok) {
    return { success: false, error: senhaGate.error };
  }

  if (data.users.some((u) => u.email.toLowerCase() === email)) {
    return { success: false, error: "Este e-mail já está cadastrado." };
  }

  const cpfDigits = (input.cpfCnpj ?? "").replace(/\D/g, "");
  let cooperadoExistente: Cooperado | undefined;
  if (cpfDigits) {
    cooperadoExistente = data.cooperados.find(
      (c) => c.cooperativaId === cooperativa.id && cpfCooperadoDigits(c.cpfCnpj) === cpfDigits
    );
    if (!cooperadoExistente) {
      const cloudCoops = await fetchCooperadosFromCloud(cnpjCoop);
      if (cloudCoops.ok) {
        cooperadoExistente = cloudCoops.cooperados.find(
          (c) => cpfCooperadoDigits(c.cpfCnpj) === cpfDigits
        );
      }
    }
  }

  if (cooperadoExistente) {
    const contaDoCooperado = data.users.find((u) => u.cooperadoId === cooperadoExistente!.id);
    if (contaDoCooperado) {
      return {
        success: false,
        error:
          contaDoCooperado.email.toLowerCase() === email
            ? "Este e-mail já está cadastrado. Use «Esqueci minha senha» ou faça login."
            : "Este CPF já possui conta de acesso. Use o e-mail cadastrado ou «Esqueci minha senha».",
      };
    }
  }

  const now = new Date().toISOString();
  const cooperadoId = cooperadoExistente?.id ?? generateId("c");
  const userId = generateId("u");
  const nomeCooperado = cooperadoExistente?.nomeCompleto?.trim() || nome;

  const cooperado: Cooperado = cooperadoExistente ?? {
    id: cooperadoId,
    cooperativaId: cooperativa.id,
    nomeCompleto: nomeCooperado,
    cpfCnpj: cpfDigits || "",
    telefone: input.telefone?.trim() ?? "",
    endereco: "",
    comunidade: input.comunidade?.trim() ?? "",
    cafDap: "",
    chavePix: "",
    pixValido: false,
    banco: "",
    agencia: "",
    conta: "",
    status: "ativo",
    produtos: [],
    observacoes: "Cadastro realizado pelo portal do cooperado.",
    createdAt: now,
    updatedAt: now,
  };

  const newUser: User = {
    id: userId,
    email,
    password: await hashPassword(input.password),
    name: nomeCooperado,
    role: "cooperado",
    cooperadoId,
    cooperativaId: cooperativa.id,
    cooperativaCnpj: cnpjCoop,
    active: true,
  };

  const { password: _, ...safeUser } = newUser;
  const vinculouExistente = Boolean(cooperadoExistente);

  updateData((d) => {
    const jaTemCooperado = d.cooperados.some((c) => c.id === cooperadoId);
    let updated = {
      ...d,
      cooperados: jaTemCooperado ? d.cooperados : [...d.cooperados, cooperado],
      users: [...d.users, newUser],
    };
    updated = addAuditEntry(updated, {
      entityType: "cooperado",
      entityId: cooperadoId,
      action: vinculouExistente ? "editar" : "criar",
      userId,
      userName: nomeCooperado,
      changes: vinculouExistente
        ? "Conta de acesso vinculada ao cooperado já cadastrado"
        : "Auto-cadastro pelo portal",
    });
    updated = sincronizarCicloCobrancaSaas(updated, cooperativa.id);
    const withMens = ensureMensalidadeCooperado(updated, cooperadoId);
    return withMens ?? updated;
  });

  persistSession(safeUser);

  const cloudProfile = {
    id: userId,
    email,
    name: nomeCooperado,
    role: "cooperado" as const,
    cooperativaId: cooperativa.id,
    cooperadoId,
    cooperativaCnpj: cnpjCoop,
  };

  const cloudUserOk = await registerCloudUser({
    ...cloudProfile,
    password: input.password,
  });

  if (!cloudUserOk) {
    await establishCloudSession(email, input.password, cloudProfile);
  }

  let pushResult = await pushCooperadoToCloud(cnpjCoop, cooperado, email);
  if (!pushResult.ok) {
    queueCooperadoPush(cnpjCoop, cooperado, email);
    await establishCloudSession(email, input.password, cloudProfile);
    pushResult = await pushCooperadoToCloud(cnpjCoop, cooperado, email);
  }
  if (!pushResult.ok) {
    queueCooperadoPush(cnpjCoop, cooperado, email);
  }

  return { success: true, user: safeUser };
}

export interface RegisterCooperativaInput {
  nome: string;
  cnpj: string;
  responsavel: string;
  email: string;
  password: string;
  telefone?: string;
  endereco?: string;
  senhaCadastroCooperado?: string;
  /** Obrigatório no 1º cadastro do responsável — aceitou regras de cobrança HB. */
  aceitouTermosCobranca?: boolean;
}

async function validarSenhaCadastroCooperado(
  cnpj: string,
  cooperativa: Cooperativa,
  senhaInformada?: string
): Promise<{ ok: true } | { ok: false; error: string }> {
  const senha = senhaInformada?.trim() ?? "";
  const check = await verifyCadastroSenhaCooperado(cnpj, senha);

  /** Nuvem é a fonte da verdade quando disponível (evita hash local desatualizado). */
  if (check.configured) {
    if (!check.required) return { ok: true };
    if (!senha) {
      return {
        ok: false,
        error: "Esta cooperativa exige a senha de acesso ao cadastro. Solicite à diretoria.",
      };
    }
    if (!check.valid) {
      return { ok: false, error: "Senha de acesso ao cadastro incorreta." };
    }
    return { ok: true };
  }

  const localExige = exigeSenhaCadastroCooperado(cooperativa);
  if (!localExige) return { ok: true };

  if (!senha) {
    return {
      ok: false,
      error: "Esta cooperativa exige a senha de acesso ao cadastro. Solicite à diretoria.",
    };
  }

  const stored =
    cooperativa.senhaCadastroCooperadoHash?.trim() ||
    cooperativa.senhaCadastroCooperado?.trim() ||
    "";
  if (!stored || !verifyPasswordSync(senha, stored)) {
    return { ok: false, error: "Senha de acesso ao cadastro incorreta." };
  }
  return { ok: true };
}

/** Cadastro público da cooperativa pelo responsável (diretoria). */
export async function registerCooperativa(input: RegisterCooperativaInput): Promise<RegisterResult> {
  const nome = input.nome.trim();
  const responsavel = input.responsavel.trim();
  const email = input.email.trim().toLowerCase();
  const cnpj = normalizeCnpj(input.cnpj);

  if (!nome) return { success: false, error: "Informe o nome da cooperativa." };
  if (cnpj.length !== 14) return { success: false, error: "Informe um CNPJ válido com 14 dígitos." };
  if (!responsavel) return { success: false, error: "Informe o nome do responsável." };
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return { success: false, error: "Informe um e-mail válido." };
  }
  if (!input.password || input.password.length < 6) {
    return { success: false, error: "A senha deve ter no mínimo 6 caracteres." };
  }
  if (!input.aceitouTermosCobranca) {
    return {
      success: false,
      error: "Para cadastrar, é necessário aceitar as regras de cobrança da plataforma HB Cooperativas.",
    };
  }

  const data = loadData();
  if (data.users.some((u) => u.email.toLowerCase() === email)) {
    const existing = data.users.find((u) => u.email.toLowerCase() === email);
    if (existing?.role === "responsavel" || existing?.role === "admin" || existing?.role === "tesoureiro") {
      return {
        success: false,
        error:
          "Este e-mail já tem conta de responsável. Faça login — ao entrar, o CNPJ será publicado na nuvem automaticamente.",
      };
    }
    return { success: false, error: "Este e-mail já está em uso." };
  }

  const existingCloud = await fetchCooperativaByCnpjFromCloud(cnpj);
  const sameEmailAsCloud =
    existingCloud &&
    normalizeAuthEmail(existingCloud.email ?? "") === email;

  let cooperativaBase = existingCloud;
  if (existingCloud && !sameEmailAsCloud) {
    return {
      success: false,
      error:
        "Este CNPJ já possui cooperativa cadastrada. Faça login com sua conta ou peça ao responsável principal para incluí-lo na equipe.",
    };
  }

  if (!cooperativaBase) {
    const cloudResult = await registerCooperativaInCloud({
      nome,
      cnpj,
      responsavel,
      email,
      telefone: input.telefone,
      endereco: input.endereco,
      senhaCadastroCooperado: input.senhaCadastroCooperado?.trim() || undefined,
    });

    if (!cloudResult.success) {
      return {
        success: false,
        error: cloudResult.error || "Nuvem indisponível. Verifique o Supabase e tente novamente.",
      };
    }
    cooperativaBase = cloudResult.cooperativa;
  }

  const now = new Date().toISOString();
  const senhaCadastroPlain = input.senhaCadastroCooperado?.trim();
  const cooperativa = {
    ...cooperativaBase,
    senhaCadastroCooperado: senhaCadastroPlain || undefined,
    senhaCadastroCooperadoHash: senhaCadastroPlain
      ? hashPasswordSync(senhaCadastroPlain)
      : cooperativaBase.senhaCadastroCooperadoHash,
    cobrancaSaas: cooperativaBase.cobrancaSaas ?? defaultCobrancaSaas({
      termosAceitosEm: now,
      statusMes: "aguardando_primeiro_cooperado",
    }),
  };
  const cooperativaId = cooperativa.id;

  if (data.cooperativas.some((c) => normalizeCnpj(c.cnpj) === cnpj && c.id !== cooperativaId)) {
    return { success: false, error: "Este CNPJ já está cadastrado no sistema." };
  }

  const userId = generateId("u");

  const newUser: User = {
    id: userId,
    email,
    password: await hashPassword(input.password),
    name: responsavel,
    role: "responsavel",
    cooperativaId,
    cooperativaCnpj: cnpj,
    active: true,
    funcao: "Responsável principal",
    responsavelPrincipal: true,
    modoAcesso: "total",
  };

  const { password: __, ...safeUser } = newUser;

  const cloudUserOk = await registerCloudUser({
    id: userId,
    email,
    password: input.password,
    name: responsavel,
    role: "responsavel",
    cooperativaId,
    cooperativaCnpj: cnpj,
  });
  if (!cloudUserOk) {
    const detalhe = getLastCloudSyncError();
    return {
      success: false,
      error:
        detalhe ||
        "A cooperativa foi gravada, mas o login na nuvem não nasceu. Tente cadastrar de novo com o mesmo e-mail e senha, ou entre em Login.",
    };
  }

  persistSession(safeUser);

  updateData((d) => {
    let updated = {
      ...d,
      cooperativas: mergeCooperativaIntoData(d.cooperativas, cooperativa),
      users: [...d.users, newUser],
    };
    updated = addAuditEntry(updated, {
      entityType: "cooperativa",
      entityId: cooperativaId,
      action: "criar",
      userId,
      userName: responsavel,
      changes: `Cooperativa ${nome} cadastrada pelo responsável`,
    });
    return updated;
  });

  return { success: true, user: safeUser };
}

export function isMesBloqueado(mesReferencia: string): boolean {
  const data = loadData();
  const fechamento = data.fechamentos.find((f) => f.mesReferencia === mesReferencia);
  return fechamento?.bloqueado ?? false;
}
