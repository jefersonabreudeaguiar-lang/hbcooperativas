import type { User } from "@/types";
import { secureApiFetch } from "@/lib/security/clientSession";
import { aplicarEntradaContadorEmMemoria, getData, saveStaffEntradaCloud, staffEntradaEscritaOcupada } from "@/services/dataStore";
import { iniciarStaffEntrada, aguardarEscritasStaff } from '@/lib/staff/staffEntradaCoordination';
import { conferirEntradaStaffExistente, registrarEntradaStaffConferida } from '@/lib/staff/staffEntradaVerifiedCache';
import { fetchCooperativaCloudRevision } from '@/services/cooperativaSyncRevisionService';
import { APP_BUILD_VERSION } from '@/lib/appBuildVersion';
import { reconciliarEntradaStaffCloud } from '@/lib/staff/staffEntradaCloudReconcile';
import { guardarCopiasEntradaStaff } from '@/lib/staff/staffEntradaRecovery';
import { listPendingEntregaPublish } from '@/services/pendingEntregaPublishService';
import { listPendingDeliveryNoteIds } from '@/services/offlineImageQueueService';
import { ensureCooperativaLocalForCnpj, fetchCooperadosFromCloud, mergeCloudCooperadosIntoData } from "@/services/cooperadoCloudService";
import { fetchNotasPedidoFromCloud, mergeCloudNotasIntoData, resolveCooperativaCnpj } from "@/services/notaPedidoCloudService";
import { mergeContratosIntoData, mergeOperacionalIntoData } from "@/services/cooperativaSyncCloudService";
import { registrarCatalogoCloudLeitura } from "@/lib/staff/staffCatalogoCloudLeitura";
import { resetResponsavelPainelIndexCache } from "@/services/responsavelPainelIndex";
import { findCooperativaByCnpj, resolveGestaoCooperativaId } from "@/utils/cooperativa";
import { fetchCooperativaByCnpjFromCloud, mergeCooperativaIntoData } from "@/services/cooperativaCloudService";
import type { ContratosSyncPayload, OperacionalSyncPayload } from "@/lib/supabase/cooperativaSyncStorage";
import { aplicarSnapshotContadorCloud } from '@/lib/staff/contadorDadosCooperativa';
import type { CooperativaCloudRevision } from '@/lib/performance/cooperadoEventDrivenSync';

export async function lerEntradaStaffComRetry<T>(nome: string, ler: () => Promise<T>, validar: (valor: T) => boolean, ativa: () => boolean): Promise<T> {
  for (let tentativa = 0; tentativa < 2; tentativa++) {
    if (!ativa()) throw new Error("Entrada cancelada.");
    try {
      const valor = await ler();
      if (validar(valor)) return valor;
    } catch { /* Repete apenas a consulta que falhou. */ }
  }
  throw new Error("Não foi possível consultar " + nome + ". Toque em tentar novamente.");
}

export async function atualizarEntradaStaff(user: Omit<User, "password">, ativa: () => boolean): Promise<CooperativaCloudRevision> {
  // A auditoria lê e aplica a base em memória, sem disputar a fila de escrita da gestão.
  if (user.role === "contador") return atualizarEntradaStaffLivre(user, ativa);
  const release = iniciarStaffEntrada();
  try {
    await aguardarEscritasStaff(staffEntradaEscritaOcupada, ativa);
    const owner = user.cooperativaCnpj ? `${user.id}:${user.role}:${user.cooperativaCnpj}:${APP_BUILD_VERSION}` : '';
    let store: Storage | null = null;
    let cadastrosConsulta: ReturnType<typeof fetchCooperadosFromCloud> | undefined;
    try { if (typeof window !== 'undefined') store = window.localStorage; } catch { /* optional accelerator */ }
    const existing = await conferirEntradaStaffExistente(owner, getData, async () => {
      const [revision, cadastros] = await Promise.allSettled([
        fetchCooperativaCloudRevision(user.cooperativaCnpj!),
        lerEntradaStaffComRetry("os cooperados", () => fetchCooperadosFromCloud(user.cooperativaCnpj!, { confirmarCompleta: true }), (r) => r.ok, ativa),
      ]);
      if (cadastros.status !== "fulfilled" || !cadastros.value.ok) return null;
      cadastrosConsulta = Promise.resolve(cadastros.value);
      if (revision.status !== "fulfilled" || !revision.value) return null;
      const current = getData(), coopId = resolveGestaoCooperativaId(user, current);
      if (!coopId) return null;
      const merged = mergeCloudCooperadosIntoData(current, cadastros.value.cooperados, user.cooperativaCnpj!, coopId);
      return JSON.stringify(merged.cooperados) === JSON.stringify(current.cooperados) ? revision.value : null;
    }, store);
    if (!ativa()) throw Error('Entrada cancelada.');
    if (existing) return existing;
    const revision = await atualizarEntradaStaffLivre(user, ativa, cadastrosConsulta);
    await registrarEntradaStaffConferida(owner, getData(), revision, store);
    return revision;
  } finally { release(); }
}

async function atualizarEntradaStaffLivre(user: Omit<User, "password">, ativa: () => boolean, cadastrosConsulta?: ReturnType<typeof fetchCooperadosFromCloud>): Promise<CooperativaCloudRevision> {
  const startedAt = Date.now();
  const current = getData();
  const cnpj = await resolveCooperativaCnpj(current, resolveGestaoCooperativaId(user, current), user);
  if (!cnpj || !ativa()) throw new Error("Não foi possível confirmar a cooperativa.");
  const contador = user.role === "contador";
  const cooperativaContador = contador
    ? findCooperativaByCnpj(current, cnpj) ?? await fetchCooperativaByCnpjFromCloud(cnpj)
    : null;
  const coopId = contador ? cooperativaContador?.id : await ensureCooperativaLocalForCnpj(cnpj);
  if (!coopId || !ativa()) throw new Error("Não foi possível confirmar a cooperativa.");
  const [cadastros, entregas, response] = await Promise.all([
    cadastrosConsulta ?? lerEntradaStaffComRetry("os cooperados", () => fetchCooperadosFromCloud(cnpj, { confirmarCompleta: true }), (r) => r.ok, ativa),
    lerEntradaStaffComRetry("as entregas", () => fetchNotasPedidoFromCloud(cnpj, { forceFull: true, repairFila: false, confirmarCompleta: true }), (r) => r.ok && !r.delta, ativa),
    lerEntradaStaffComRetry("o financeiro e os contratos", async () => {
      const res = await secureApiFetch(`/api/cooperativa-sync?cnpj=${cnpj}`, { cache: "no-store", signal: AbortSignal.timeout(30_000) });
      if (!res.ok) throw new Error("Consulta indisponível");
      return await res.json() as { configured?: boolean; contratos?: ContratosSyncPayload | null; operacional?: OperacionalSyncPayload | null };
    }, (r) => Boolean(r.configured && r.operacional &&
      Array.isArray(r.operacional.fichaCorrida) && Array.isArray(r.operacional.pagamentosCooperado)), ativa),
  ]);
  if (!ativa()) throw new Error("Entrada cancelada.");
  const bundle = response;
  if (!bundle.configured || !bundle.operacional || !ativa()) throw new Error("A base financeira atual ainda não está disponível.");
  const contratos: ContratosSyncPayload = bundle.contratos ?? { updatedAt: bundle.operacional.updatedAt, instituicoes: [], produtosInstituicao: [] };
  // Só aplica a base após todas as leituras terem sido confirmadas. Nenhum push na entrada.
  const local = getData();
  const revision = { operacionalUpdatedAt: bundle.operacional.updatedAt ?? null,
    operationalResetVersion: bundle.operacional.operationalResetVersion ?? 0,
    contratosUpdatedAt: bundle.contratos?.updatedAt ?? null, notasUpdatedAt: entregas.serverWatermark ?? null };
  if (cooperativaContador) {
    let next = mergeCloudCooperadosIntoData({
      ...local,
      cooperativas: mergeCooperativaIntoData(local.cooperativas, cooperativaContador),
    }, cadastros.cooperados, cnpj, coopId);
    next = mergeContratosIntoData(next, contratos, coopId);
    next = aplicarSnapshotContadorCloud({
      ...next,
      notasPedido: entregas.notas.map(n => ({ ...n, cooperativaId: coopId })),
    }, bundle.operacional, coopId);
    if (!ativa() || !aplicarEntradaContadorEmMemoria(next, cnpj, user.id)) {
      throw new Error("Sessão de auditoria alterada. Entre novamente.");
    }
    resetResponsavelPainelIndexCache();
    return revision;
  }
  let next = mergeCloudCooperadosIntoData(local, cadastros.cooperados, cnpj, coopId);
  next = mergeOperacionalIntoData(next, bundle.operacional, coopId, cadastros.cooperados, undefined, { forAuthoritativeCreditBase: true });
  next = mergeCloudNotasIntoData(next, entregas.notas, cnpj, { pruneStaleConferidas: true });
  next = mergeContratosIntoData(next, contratos, coopId);
  if (!ativa()) throw new Error("Entrada cancelada.");
  // IndexedDB failure must not silently discard a queued delivery.
  const pendingImageNoteIds = await listPendingDeliveryNoteIds();
  const pendingIds = new Set([
    ...pendingImageNoteIds,
    ...listPendingEntregaPublish({ cnpj }).map(r => r.nota.id),
  ]);
  if (!ativa()) throw new Error("Entrada cancelada.");
  await aguardarEscritasStaff(staffEntradaEscritaOcupada, ativa, 10_000);
  const reconciled = reconciliarEntradaStaffCloud(getData(), next, bundle.operacional, entregas.notas, coopId, startedAt, pendingIds);
  // Keep retired device-only copies recoverable; never upload them automatically.
  await guardarCopiasEntradaStaff(cnpj, reconciled.retired);
  if (!ativa()) throw new Error("Entrada cancelada.");
  resetResponsavelPainelIndexCache();
  const saved = saveStaffEntradaCloud(reconciled.data, cnpj);
  if (!saved.ok) throw new Error(saved.error);
  registrarCatalogoCloudLeitura(coopId, contratos);
  resetResponsavelPainelIndexCache();
  return revision;
}
