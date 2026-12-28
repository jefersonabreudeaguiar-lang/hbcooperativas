import type {
  AppData,
  ArquivoMensalCooperado,
  AjustesFichaMesCooperativa,
  Comunicado,
  FichaCorrida,
  LivroCaixaLancamento,
  PagamentoCooperadoRegistro,
} from "@/types";
import type { OperacionalSyncPayload } from "@/lib/supabase/cooperativaSyncStorage";
import type { SupabaseClient } from "@supabase/supabase-js";
import { fetchPagamentoConfirmacaoAuditEvidenceBatch } from "@/lib/supabase/cooperativeAuditStorage";
import {
  fichaPertenceCooperado,
  resolverCooperadoIdCanonico,
} from "@/services/cooperadoCloudService";
import {
  fichaCobertaPorPagamentoCooperativa,
  getMesesReferenciaPagamento,
  notaQuitadaPorPagamentoCooperativaRegistrado,
  reconciliarVinculosPixRestaurados,
  pagamentoEscopoIdsResolvemNoAppData,
  promoverPagamentosAguardandoConfirmadosPeloResponsavel,
} from "@/services/notaPedidoService";
import { reconciliarLivroCaixaContabilCooperativa } from "@/services/livroCaixaService";
import { staffGestaoPerfilEhDesktop } from "@/lib/staff/staffGestaoPerfilDesktop";
import {
  aplicarPreservacaoPagamentosConfirmadosNoOperacional,
  mergePagamentoRegistro,
  pagamentoIdsPotencialmenteRegressivos,
  type PagamentoDowngradeBloqueado,
} from "@/services/pagamentoRegistroMerge";
import { isOperacionalCloudAuthoritative } from "@/services/operationalReset";
import { isStaffSessionActiveInStorage } from "@/lib/staff/staffSessionRoleHint";
import { normalizeCnpj } from "@/utils/cooperativa";

function appDataTemOperacionalCloudAuthoritativo(data: AppData): boolean {
  for (const coop of data.cooperativas ?? []) {
    const digits = normalizeCnpj(coop.cnpj ?? "");
    if (digits.length === 14 && isOperacionalCloudAuthoritative(digits)) return true;
  }
  return false;
}

/** Só no aparelho do responsável — cooperado mobile mantém reparo legado. */
function staffPreservaFichaPagaOperacionalAutoritativo(data: AppData): boolean {
  if (!isStaffSessionActiveInStorage()) return false;
  return appDataTemOperacionalCloudAuthoritativo(data);
}

export {
  aplicarPreservacaoPagamentosConfirmadosNoOperacional,
  mergePagamentoRegistro,
  mergePagamentosCooperadoFromCloud,
  mergePagamentoCooperadoRecord,
  prepararOperacionalSyncPayloadPagamentosPull,
  pagamentoIdsPotencialmenteRegressivos,
  preservarPagamentosConfirmados,
  type PagamentoDowngradeBloqueado,
  type PreservarPagamentosConfirmadosOptions,
} from "@/services/pagamentoRegistroMerge";

/** H8.9.106 — preservação monotônica com evidência em cooperative_audit_log (consulta em lote). */
export async function aplicarPreservacaoPagamentosConfirmadosNoOperacionalComAudit<
  T extends { pagamentosCooperado: PagamentoCooperadoRegistro[] },
>(
  supabase: SupabaseClient,
  cooperativeCnpj: string,
  cloudOperacional: T | null | undefined,
  incomingOperacional: T
): Promise<{ payload: T; blockedDowngrades: PagamentoDowngradeBloqueado[] }> {
  const cloudPag = cloudOperacional?.pagamentosCooperado ?? [];
  const incomingPag = incomingOperacional.pagamentosCooperado ?? [];
  const candidateIds = pagamentoIdsPotencialmenteRegressivos(cloudPag, incomingPag);
  let auditConfirmacao: Map<string, { pagamentoId: string; confirmedAt: string }> | undefined;
  if (candidateIds.length > 0) {
    auditConfirmacao = await fetchPagamentoConfirmacaoAuditEvidenceBatch(
      supabase,
      cooperativeCnpj,
      candidateIds
    );
  }
  return aplicarPreservacaoPagamentosConfirmadosNoOperacional(cloudOperacional, incomingOperacional, {
    auditConfirmacao,
  });
}

function pagamentoCobreMes(p: PagamentoCooperadoRegistro, mesReferencia: string): boolean {
  if (p.mesesReferencia?.length) return p.mesesReferencia.includes(mesReferencia);
  return p.mesReferencia === mesReferencia;
}

function fichaPertenceCooperadoSafe(
  data: AppData,
  f: FichaCorrida,
  cooperadoId: string,
  cooperativaId?: string
): boolean {
  if (!data.cooperados?.length) {
    const coopId = cooperativaId ?? f.cooperativaId;
    return (
      f.cooperadoId === cooperadoId && (!coopId || !f.cooperativaId || f.cooperativaId === coopId)
    );
  }
  return fichaPertenceCooperado(data, f, cooperadoId, cooperativaId);
}

function pagamentoPertenceCooperado(
  data: AppData,
  p: PagamentoCooperadoRegistro,
  cooperadoId: string,
  coopId?: string
): boolean {
  if (!data.cooperados?.length) {
    return p.cooperadoId === cooperadoId;
  }
  const canonico = resolverCooperadoIdCanonico(data, cooperadoId, coopId ?? p.cooperativaId);
  const pCanon = resolverCooperadoIdCanonico(data, p.cooperadoId, coopId ?? p.cooperativaId);
  return p.cooperadoId === cooperadoId || p.cooperadoId === canonico || pCanon === canonico;
}

/** Mês com pagamento na lista (merge/sync sem cadastro cooperados). */
export function cooperadoMesTemPagamentoNaLista(
  pagamentos: PagamentoCooperadoRegistro[],
  cooperadoId: string,
  mesReferencia: string
): boolean {
  return pagamentos.some(
    (p) =>
      p.cooperadoId === cooperadoId &&
      (p.status === "aguardando_confirmacao" || p.status === "confirmado") &&
      pagamentoCobreMes(p, mesReferencia)
  );
}

/** Sanitiza operacional antes de gravar na nuvem (anti ficha paga fantasma). */
export function sanitizarOperacionalSyncPayload(
  payload: OperacionalSyncPayload,
  reconciliar: (data: AppData) => AppData
): OperacionalSyncPayload {
  const stub = {
    cooperativas: [],
    cooperados: [],
    notasPedido: [],
    fichaCorrida: payload.fichaCorrida ?? [],
    pagamentosCooperado: payload.pagamentosCooperado ?? [],
  } as unknown as AppData;
  let next = posProcessarIntegridadePagamentosCooperativa(stub);
  const notasPedido = (payload as { notasPedido?: AppData["notasPedido"] }).notasPedido;
  if (notasPedido?.length) {
    next = posProcessarIntegridadePagamentosCooperativa(
      reconciliar({ ...stub, notasPedido })
    );
  }
  return {
    ...payload,
    fichaCorrida: next.fichaCorrida ?? payload.fichaCorrida,
  };
}

/** Mês com pagamento registrado pela cooperativa (aguardando ou confirmado). */
export function cooperadoMesTemPagamentoRegistrado(
  data: AppData,
  cooperadoId: string,
  mesReferencia: string,
  cooperativaId?: string
): boolean {
  const coopId =
    cooperativaId ?? data.cooperados?.find((c) => c.id === cooperadoId)?.cooperativaId;
  const ids = new Set<string>([cooperadoId]);
  if (data.cooperados?.length && coopId) {
    ids.add(resolverCooperadoIdCanonico(data, cooperadoId, coopId));
  }
  return (data.pagamentosCooperado ?? []).some(
    (p) =>
      [...ids].some((id) => pagamentoPertenceCooperado(data, p, id, coopId)) &&
      (p.status === "aguardando_confirmacao" || p.status === "confirmado") &&
      pagamentoCobreMes(p, mesReferencia)
  );
}

/** Ficha marcada paga sem PIX/registro — cooperado some da fila Pagar até reparar. */
export function cooperadoMesComFichaPagaSemPagamentoCooperativa(
  data: AppData,
  cooperadoId: string,
  mesReferencia: string,
  cooperativaId?: string
): boolean {
  const coopId = cooperativaId ?? data.cooperados?.find((c) => c.id === cooperadoId)?.cooperativaId;
  const canonico = data.cooperados?.length
    ? resolverCooperadoIdCanonico(data, cooperadoId, coopId)
    : cooperadoId;
  return (data.fichaCorrida ?? []).some(
    (f) =>
      fichaPertenceCooperadoSafe(data, f, canonico, coopId) &&
      f.mesReferencia === mesReferencia &&
      f.status === "pago" &&
      !cooperadoMesTemPagamentoRegistrado(data, cooperadoId, mesReferencia)
  );
}

/**
 * Ficha/nota marcada como paga sem registro em pagamentosCooperado (ex.: sync incompleto) volta a pendente/conferida.
 * `forcar`: leitura (Em aberto) ignora a preservação do operacional — não persiste.
 */
export function repararIntegridadePagamentosCooperativa(
  data: AppData,
  opts?: { forcar?: boolean }
): AppData {
  if (!opts?.forcar && staffPreservaFichaPagaOperacionalAutoritativo(data)) return data;

  const now = new Date().toISOString();
  let changed = false;

  const fichaCorrida = (data.fichaCorrida ?? []).map((f) => {
    if (f.status !== "pago") return f;
    if (
      cooperadoMesTemPagamentoRegistrado(data, f.cooperadoId, f.mesReferencia, f.cooperativaId)
    ) {
      return f;
    }
    const coberto = (data.pagamentosCooperado ?? []).some(
      (p) =>
        (p.status === "confirmado" || p.status === "aguardando_confirmacao") &&
        fichaCobertaPorPagamentoCooperativa(data, f, p)
    );
    if (coberto) return f;
    changed = true;
    return { ...f, status: "pendente" as const, updatedAt: now };
  });

  const notasPedido = (data.notasPedido ?? []).map((n) => {
    if (n.status !== "pago") return n;
    const fichasNota = fichaCorrida.filter((f) => f.notaPedidoId === n.id);
    if (fichasNota.some((f) => f.status === "pago")) return n;
    if (notaQuitadaPorPagamentoCooperativaRegistrado(data, n, n.cooperadoId)) return n;
    if (
      cooperadoMesTemPagamentoRegistrado(data, n.cooperadoId, n.mesReferencia, n.cooperativaId)
    ) {
      return n;
    }
    changed = true;
    return { ...n, status: "conferida" as const, updatedAt: now };
  });

  if (!changed) return data;
  return { ...data, fichaCorrida, notasPedido };
}

/** Com pagamento registrado, ficha do mês fica paga e pendente duplicada da mesma nota some. */
export function alinharFichaComPagamentosCooperativa(data: AppData): AppData {
  data = reconciliarVinculosPixRestaurados(data);
  const now = new Date().toISOString();
  let fichaCorrida = [...(data.fichaCorrida ?? [])];
  let changed = false;

  for (const p of data.pagamentosCooperado ?? []) {
    if (p.status !== "aguardando_confirmacao" && p.status !== "confirmado") continue;
    const meses = getMesesReferenciaPagamento(p);
    const coopId = p.cooperativaId;
    const canonico = data.cooperados?.length
      ? resolverCooperadoIdCanonico(data, p.cooperadoId, coopId)
      : p.cooperadoId;

    const fichaIdsPagamento = new Set(p.fichaIds ?? []);
    const notaIdsPagamento = new Set(p.notaPedidoIds ?? []);
    const escopoResolvido = pagamentoEscopoIdsResolvemNoAppData(
      { ...data, fichaCorrida },
      p
    );

    const dataAtual = { ...data, fichaCorrida };
    fichaCorrida = fichaCorrida.map((f) => {
      if (f.status === "pago") return f;
      if (!fichaPertenceCooperadoSafe(data, f, canonico, coopId)) return f;
      if (fichaCobertaPorPagamentoCooperativa(dataAtual, f, p)) {
        changed = true;
        return { ...f, status: "pago" as const, updatedAt: now };
      }
      return f;
    });

    const notaIdsComPago = new Set<string>();
    for (const f of fichaCorrida) {
      if (f.status !== "pago" || !fichaPertenceCooperadoSafe(data, f, canonico, coopId)) continue;
      if (escopoResolvido) {
        if (fichaIdsPagamento.has(f.id) || notaIdsPagamento.has(f.notaPedidoId)) {
          notaIdsComPago.add(f.notaPedidoId);
        }
      } else if (meses.includes(f.mesReferencia)) {
        notaIdsComPago.add(f.notaPedidoId);
      }
    }

    if (notaIdsComPago.size) {
      const filtered = fichaCorrida.filter((f) => {
        if (f.status !== "pendente") return true;
        if (!fichaPertenceCooperadoSafe(data, f, canonico, coopId)) return true;
        if (!notaIdsComPago.has(f.notaPedidoId)) return true;
        changed = true;
        return false;
      });
      fichaCorrida = filtered;
    }
  }

  const notasPedido = (data.notasPedido ?? []).map((n) => {
    if (n.status === "pago" || n.status !== "conferida") return n;
    const leitura = { ...data, fichaCorrida };
    if (notaQuitadaPorPagamentoCooperativaRegistrado(leitura, n, n.cooperadoId)) {
      changed = true;
      return { ...n, status: "pago" as const, updatedAt: now };
    }
    const fichasNota = fichaCorrida.filter((f) => f.notaPedidoId === n.id);
    if (fichasNota.length > 0 && fichasNota.every((f) => f.status === "pago")) {
      changed = true;
      return { ...n, status: "pago" as const, updatedAt: now };
    }
    return n;
  });

  if (!changed) return data;
  return { ...data, fichaCorrida, notasPedido };
}

/** Reparo + alinhamento — evita voltar para pendente após PIX/assinatura. */
export function posProcessarIntegridadePagamentosCooperativa(
  data: AppData,
  opts?: { reconciliarLivroCaixa?: boolean }
): AppData {
  let next = promoverPagamentosAguardandoConfirmadosPeloResponsavel(data);
  next = alinharFichaComPagamentosCooperativa(repararIntegridadePagamentosCooperativa(next));
  const reconcileLivro =
    opts?.reconciliarLivroCaixa ?? !staffGestaoPerfilEhDesktop();
  if (!reconcileLivro) return next;
  const coopIds = [...new Set(next.cooperativas.map((c) => c.id))];
  for (const coopId of coopIds) {
    next = reconciliarLivroCaixaContabilCooperativa(next, coopId);
  }
  return next;
}

function marcarFichasOperacionalPagamento(
  fichaCorrida: FichaCorrida[],
  pagamento: PagamentoCooperadoRegistro
): FichaCorrida[] {
  const now = new Date().toISOString();
  const meses = getMesesReferenciaPagamento(pagamento);
  const coopId = pagamento.cooperativaId;
  const canonico = pagamento.cooperadoId;
  const fichaIdsPagamento = new Set(pagamento.fichaIds ?? []);
  const notaIdsPagamento = new Set(pagamento.notaPedidoIds ?? []);
  const escopoExplicito = fichaIdsPagamento.size > 0 || notaIdsPagamento.size > 0;

  const pertenceCooperado = (f: FichaCorrida): boolean =>
    f.cooperativaId === coopId && f.cooperadoId === canonico;

  let next = fichaCorrida.map((f) => {
    if (f.status === "pago") return f;

    if (escopoExplicito) {
      const porFichaId = fichaIdsPagamento.has(f.id) && pertenceCooperado(f);
      const porNotaId =
        notaIdsPagamento.has(f.notaPedidoId) &&
        pertenceCooperado(f) &&
        meses.includes(f.mesReferencia);
      if (!porFichaId && !porNotaId) return f;
      return { ...f, status: "pago" as const, updatedAt: now };
    }

    const mesOk = meses.includes(f.mesReferencia);
    if (!mesOk || !pertenceCooperado(f)) return f;
    return { ...f, status: "pago" as const, updatedAt: now };
  });

  const notaIdsComPago = new Set<string>();
  for (const f of next) {
    if (f.status !== "pago" || !pertenceCooperado(f)) continue;
    if (escopoExplicito) {
      if (fichaIdsPagamento.has(f.id) || notaIdsPagamento.has(f.notaPedidoId)) {
        notaIdsComPago.add(f.notaPedidoId);
      }
    } else if (meses.includes(f.mesReferencia)) {
      notaIdsComPago.add(f.notaPedidoId);
    }
  }

  if (!notaIdsComPago.size) return next;

  return next.filter((f) => {
    if (f.status !== "pendente") return true;
    if (!pertenceCooperado(f)) return true;
    if (!meses.includes(f.mesReferencia)) return true;
    return !notaIdsComPago.has(f.notaPedidoId);
  });
}

/** Responsável já confirmou na nuvem — cooperado só envia assinatura/recibo assinado. */
export function mesclarAssinaturaReciboPagamentoConfirmado(
  existente: PagamentoCooperadoRegistro,
  incoming: PagamentoCooperadoRegistro
): PagamentoCooperadoRegistro | null {
  if (existente.id !== incoming.id || existente.status !== "confirmado" || incoming.status !== "confirmado") {
    return null;
  }
  if (existente.assinaturaCooperado?.trim()) return null;
  if (!incoming.assinaturaCooperado?.trim()) return null;
  const now = new Date().toISOString();
  return {
    ...existente,
    assinaturaCooperado: incoming.assinaturaCooperado,
    assinadoEm: incoming.assinadoEm?.trim() ? incoming.assinadoEm : now,
    reciboHtml: incoming.reciboHtml?.trim() ? incoming.reciboHtml : existente.reciboHtml,
    updatedAt: incoming.updatedAt?.trim() ? incoming.updatedAt : now,
  };
}

/** Publica confirmação do cooperado no operacional.json (servidor). */
export function aplicarPagamentoConfirmadoNoOperacional(
  operacional: OperacionalSyncPayload,
  pagamentoConfirmado: PagamentoCooperadoRegistro
): OperacionalSyncPayload {
  if (pagamentoConfirmado.status !== "confirmado") return operacional;
  const map = new Map<string, PagamentoCooperadoRegistro>();
  for (const p of operacional.pagamentosCooperado ?? []) map.set(p.id, p);
  const prev = map.get(pagamentoConfirmado.id);
  if (prev?.status === "confirmado" && prev.reciboHtml && !pagamentoConfirmado.reciboHtml) {
    return operacional;
  }
  map.set(pagamentoConfirmado.id, pagamentoConfirmado);
  const fichaCorrida = marcarFichasOperacionalPagamento(
    operacional.fichaCorrida ?? [],
    pagamentoConfirmado
  );
  return {
    ...operacional,
    pagamentosCooperado: [...map.values()],
    fichaCorrida,
    updatedAt: new Date().toISOString(),
  };
}

export type RegistroPagamentoResponsavelPatch = {
  pagamento: PagamentoCooperadoRegistro;
  comunicado?: Comunicado;
  arquivosMensais?: ArquivoMensalCooperado[];
  ajustesFichaMes?: AjustesFichaMesCooperativa[];
  livroCaixa?: LivroCaixaLancamento[];
};

function mergeById<T extends { id: string }>(base: T[], incoming: T[] | undefined): T[] {
  if (!incoming?.length) return base;
  const map = new Map(base.map((x) => [x.id, x]));
  for (const item of incoming) map.set(item.id, item);
  return [...map.values()];
}

/** Responsável registra pagamento — mescla no operacional.json sem substituir o backup inteiro. */
export function aplicarRegistroPagamentoResponsavelNoOperacional(
  operacional: OperacionalSyncPayload,
  patch: RegistroPagamentoResponsavelPatch
): OperacionalSyncPayload {
  const pagamento = patch.pagamento;
  if (pagamento.status !== "aguardando_confirmacao" && pagamento.status !== "confirmado") {
    return operacional;
  }

  const pagMap = new Map<string, PagamentoCooperadoRegistro>();
  for (const p of operacional.pagamentosCooperado ?? []) pagMap.set(p.id, p);
  pagMap.set(pagamento.id, mergePagamentoRegistro(pagMap.get(pagamento.id), pagamento));

  let fichaCorrida = marcarFichasOperacionalPagamento(operacional.fichaCorrida ?? [], pagamento);
  const stub = {
    cooperativas: [],
    cooperados: [],
    notasPedido: [],
    fichaCorrida,
    pagamentosCooperado: [...pagMap.values()],
  } as unknown as AppData;
  fichaCorrida = posProcessarIntegridadePagamentosCooperativa(stub).fichaCorrida ?? fichaCorrida;

  let comunicados = operacional.comunicados ?? [];
  if (patch.comunicado) {
    comunicados = mergeById(comunicados, [patch.comunicado]);
  }

  return {
    ...operacional,
    pagamentosCooperado: [...pagMap.values()],
    fichaCorrida,
    comunicados,
    arquivosMensais: mergeById(operacional.arquivosMensais ?? [], patch.arquivosMensais),
    ajustesFichaMes: mergeById(operacional.ajustesFichaMes ?? [], patch.ajustesFichaMes),
    livroCaixa: mergeById(operacional.livroCaixa ?? [], patch.livroCaixa),
    updatedAt: new Date().toISOString(),
  };
}
