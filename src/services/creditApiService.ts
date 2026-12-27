import { secureApiFetch, mensagemErroAuthApi } from "@/lib/security/clientSession";
import type {
  ContaCoopCompraEstornavel,
  ContaCoopDashboard,
  ContaCoopIntent,
  ContaCoopLedgerEntry,
  ContaCoopLimiteCooperado,
  ContaCoopLiquidacaoPreview,
  ContaCoopParceiro,
  ContaCoopRecebiveisResumo,
  ContaCoopPixChangeRequest,
  ContaCoopPinResetRequest,
  ContaCoopCooperadoPinResetRequest,
  ContaCoopSettlement,
  ContaCoopSolicitacaoEstorno,
} from "@/modules/hb-credit/types";
import {
  aplicarDebitoHbCompraLocal,
  refreshContaCoopValorReceberAfterHbTransaction,
} from "@/lib/hb-credit/syncContaCoopFichaDescontos";
import type { AuthoritativeCreditBaseErrorPayload } from "@/modules/hb-credit/engine/creditBaseAuthoritative";
import type { HbAuthorizeProjecaoAReceberResult } from "@/lib/hb-credit/repairOperacionalContaCoopDescontos";
import { notifyHbCreditLimiteSynced } from "@/lib/hb-credit/hbCreditLimiteSyncEvents";
import { formatHbCreditUsoMotivo, nomeDestinoHbUso } from "@/lib/hb-credit/hbCreditUsoDescricao";
import { bicCentralMesPrincipalQuantoVouReceber } from "@/services/bicLeituraCentralCooperado";
import { getData } from "@/services/dataStore";
import { resolverCooperadoIdCanonico } from "@/services/cooperadoCloudService";
import { isCooperadoTransferIntentId } from "@/config/cooperadoTransferenciaCredito";
import type { HbCreditFichaPlano } from "@/lib/hb-credit/hbCreditFichaPlano";
import type { HbCreditCooperadoInicioV2Totais } from "@/lib/hb-credit/hbCreditCooperadoInicioV2";

function mensagemCorpoNaoJson(res: Response, raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.startsWith("<") || /<!doctype/i.test(trimmed)) {
    return "O servidor demorou para responder. Aguarde alguns segundos e tente confirmar de novo.";
  }
  if (
    res.status === 502 ||
    res.status === 503 ||
    res.status === 504 ||
    res.status === 524 ||
    /FUNCTION_INVOCATION_TIMEOUT|gateway timeout|timed out|bad gateway|service unavailable/i.test(
      trimmed
    )
  ) {
    return mensagemErroAuthApi(res.status >= 400 ? res.status : 504);
  }
  if (res.status >= 500) {
    return mensagemErroAuthApi(res.status);
  }
  return "Resposta inválida do servidor. Tente de novo; se persistir, use «Atualizar limites».";
}

function authorizeResponseRetryable(res: Response, raw?: string): boolean {
  if (res.status === 0 || res.status === 408 || res.status === 429 || res.status >= 500) return true;
  const body = raw?.trim() ?? "";
  if (!body) return res.status >= 500;
  if (body.startsWith("<") || /<!doctype/i.test(body)) return true;
  if (/FUNCTION_INVOCATION_TIMEOUT|gateway timeout|timed out/i.test(body)) return true;
  try {
    JSON.parse(body);
    return false;
  } catch {
    return true;
  }
}

async function parseJson<T>(res: Response): Promise<T & { error?: string }> {
  const raw = await res.text();
  if (!raw.trim()) {
    if (!res.ok) {
      throw new Error(mensagemErroAuthApi(res.status, undefined));
    }
    throw new Error(
      "Resposta vazia do servidor. A operação pode ter demorado demais — tente de novo ou use «Atualizar limites»."
    );
  }
  let data: T & { error?: string };
  try {
    data = JSON.parse(raw) as T & { error?: string };
  } catch {
    throw new Error(mensagemCorpoNaoJson(res, raw));
  }
  if (!res.ok) {
    const extra = data as { error?: string; message?: string };
    const serverMsg = extra.error ?? extra.message;
    throw new Error(mensagemErroAuthApi(res.status, serverMsg));
  }
  return data;
}

export async function fetchCreditDashboard(
  cnpj: string,
  creditosBaseCents: Record<string, number> = {}
): Promise<ContaCoopDashboard | null> {
  const res = await secureApiFetch("/api/credit/dashboard", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ cnpj, creditosBaseCents }),
  });
  const data = await parseJson<{ ok?: boolean; dashboard?: ContaCoopDashboard }>(res);
  if (!res.ok || !data.ok) throw new Error(data.error ?? "Erro ao carregar painel.");
  return data.dashboard ?? null;
}

export function buildCreditLimitesRequestQuery(
  cnpj: string,
  opts?: {
    resyncInflated?: boolean;
    fast?: boolean;
    persistFichaSync?: boolean;
    cooperadoIds?: string[];
  }
): string {
  const params = new URLSearchParams({ cnpj });
  if (opts?.resyncInflated) params.set("resync", "1");
  if (opts?.fast) params.set("fast", "1");
  if (opts?.persistFichaSync) params.set("persist", "1");
  if (opts?.cooperadoIds?.length) params.set("cooperadoIds", opts.cooperadoIds.join(","));
  return params.toString();
}

export async function fetchCreditLimites(
  cnpj: string,
  opts?: {
    resyncInflated?: boolean;
    fast?: boolean;
    persistFichaSync?: boolean;
    cooperadoIds?: string[];
  }
): Promise<{
  limites: ContaCoopLimiteCooperado[];
  creditosBaseAuthoritativeCents?: Record<string, number>;
  authoritativeError?: AuthoritativeCreditBaseErrorPayload;
  fichaPlanoBrutoCentsByCooperadoId?: Record<string, number>;
}> {
  const res = await secureApiFetch(`/api/credit/limites?${buildCreditLimitesRequestQuery(cnpj, opts)}`);
  const data = await parseJson<{
    ok?: boolean;
    error?: string;
    limites?: ContaCoopLimiteCooperado[];
    creditosBaseAuthoritativeCents?: Record<string, number>;
    authoritativeError?: AuthoritativeCreditBaseErrorPayload;
    fichaPlanoBrutoCentsByCooperadoId?: Record<string, number>;
  }>(res);
  if (!res.ok || (data.ok === false && !Array.isArray(data.limites))) {
    throw new Error(data.error ?? "Erro ao carregar limites.");
  }
  return {
    limites: data.limites ?? [],
    creditosBaseAuthoritativeCents: data.creditosBaseAuthoritativeCents,
    authoritativeError: data.authoritativeError,
    fichaPlanoBrutoCentsByCooperadoId: data.fichaPlanoBrutoCentsByCooperadoId,
  };
}

export async function fetchCreditLimitesRevision(cnpj: string) {
  const res = await secureApiFetch(
    `/api/credit/limites?cnpj=${encodeURIComponent(cnpj)}&view=revision`
  );
  const data = await parseJson<{
    ok?: boolean;
    revision?: { revision: string; accountCount?: number };
  }>(res);
  if (!res.ok || !data.ok) return null;
  return data.revision ?? null;
}

export async function fetchCreditParceiros(cnpj: string): Promise<ContaCoopParceiro[]> {
  const res = await secureApiFetch(`/api/credit/parceiros?cnpj=${encodeURIComponent(cnpj)}`);
  const data = await parseJson<{ ok?: boolean; parceiros?: ContaCoopParceiro[] }>(res);
  if (!res.ok || !data.ok || !Array.isArray(data.parceiros) || data.parceiros.some(p => !p.recebiveisResumo || p.recebiveisResumo.partnerId !== p.id)) throw new Error(data.error ?? "Não foi possível conferir os saldos dos mercados.");
  return data.parceiros;
}

export async function postCreditLimites(body: Record<string, unknown>) {
  const res = await secureApiFetch("/api/credit/limites", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await parseJson<{
    ok?: boolean;
    error?: string;
    updated?: number;
    creditosBaseAuthoritativeCents?: Record<string, number>;
  }>(res);
  if (!res.ok || !data.ok) throw new Error(data.error ?? "Operação recusada.");
  return data;
}

export async function syncCreditLimiteFromFicha(body: {
  cnpj: string;
  cooperadoId?: string;
  cooperadoIds?: string[];
  creditosBaseCents: Record<string, number>;
}) {
  const res = await secureApiFetch("/api/credit/sync-limite", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await parseJson<{ ok?: boolean; error?: string; updated?: number }>(res);
  if (!res.ok || !data.ok) throw new Error(data.error ?? "Não foi possível sincronizar limite.");
  return data;
}

export async function postCreditParceiroStatus(
  cnpj: string,
  parceiroId: string,
  status: "ativo" | "bloqueado",
  partnerDiscountPercent?: number
) {
  const res = await secureApiFetch("/api/credit/parceiros", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ cnpj, parceiroId, status, partnerDiscountPercent }),
  });
  const data = await parseJson<{ ok?: boolean; error?: string }>(res);
  if (!res.ok || !data.ok) throw new Error(data.error ?? "Não foi possível atualizar mercado.");
  return data;
}

export async function resetMercadoFinancialPin(cnpj: string, parceiroId: string) {
  const res = await secureApiFetch("/api/credit/parceiros", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: "reset_pin", cnpj, parceiroId }),
  });
  const data = await parseJson<{ ok?: boolean; error?: string }>(res);
  if (!res.ok || !data.ok) throw new Error(data.error ?? "Não foi possível resetar o PIN do mercado.");
  return data;
}

export type HbCreditFichaPlanoLoad = {
  plano: HbCreditFichaPlano;
  brutoCents: number;
  hbCredito: { valorLiberadoCents: number; liberacaoPercent: number | null } | null;
  paridadeV2: HbCreditCooperadoInicioV2Totais | null;
  archivedCyclesCount: number;
};

export async function fetchHbCreditFichaPlano(cnpj: string, cooperadoId: string): Promise<HbCreditFichaPlanoLoad> {
  const q = new URLSearchParams({ cnpj, cooperadoId });
  const res = await secureApiFetch(`/api/credit/ficha-plano?${q}`);
  const data = await parseJson<{
    ok?: boolean;
    error?: string;
    plano?: HbCreditFichaPlano;
    brutoCents?: number;
    hbCredito?: { valorLiberadoCents: number; liberacaoPercent: number | null } | null;
    paridadeV2?: HbCreditCooperadoInicioV2Totais | null;
    archivedCyclesCount?: number;
  }>(res);
  if (!res.ok || !data.ok || !data.plano) throw new Error(data.error ?? "Não foi possível carregar a ficha.");
  return {
    plano: data.plano,
    brutoCents: Math.max(0, Math.round(data.brutoCents ?? 0)),
    hbCredito: data.hbCredito ?? null,
    paridadeV2: data.paridadeV2 ?? null,
    archivedCyclesCount: Math.max(0, Math.round(data.archivedCyclesCount ?? 0)),
  };
}

export async function archiveHbCreditFichaPlanoEntregas(cnpj: string, cooperadoId: string) {
  const res = await secureApiFetch("/api/credit/ficha-plano", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: "archive_entregas", cnpj, cooperadoId }),
  });
  const data = await parseJson<{
    ok?: boolean;
    error?: string;
    plano?: HbCreditFichaPlano;
    storageCooperadoId?: string;
    archivedCyclesCount?: number;
  }>(res);
  if (!res.ok || !data.ok || !data.plano) {
    throw new Error(data.error ?? "Não foi possível arquivar as entregas.");
  }
  return {
    plano: data.plano,
    storageCooperadoId: data.storageCooperadoId ?? cooperadoId,
    archivedCyclesCount: data.archivedCyclesCount ?? 0,
  };
}

export async function saveHbCreditFichaPlano(cnpj: string, plano: HbCreditFichaPlano) {
  const res = await secureApiFetch("/api/credit/ficha-plano", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ cnpj, cooperadoId: plano.cooperadoId, plano }),
  });
  const data = await parseJson<{
    ok?: boolean;
    error?: string;
    plano?: HbCreditFichaPlano;
    storageCooperadoId?: string;
    limiteWarning?: string | null;
  }>(res);
  if (!res.ok || !data.ok) throw new Error(data.error ?? "Não foi possível salvar a ficha.");
  return {
    plano: data.plano ?? plano,
    storageCooperadoId: data.storageCooperadoId ?? plano.cooperadoId,
    limiteWarning: data.limiteWarning ?? undefined,
  };
}

export async function postManualValorBrutoCooperado(
  cnpj: string,
  cooperadoId: string,
  manualValorBrutoCents: number | null
) {
  const res = await secureApiFetch("/api/credit/limites", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      action: "set_manual_valor_bruto",
      cnpj,
      cooperadoId,
      manualValorBrutoCents,
    }),
  });
  const data = await parseJson<{ ok?: boolean; error?: string; limite?: ContaCoopLimiteCooperado }>(res);
  if (!res.ok || !data.ok) throw new Error(data.error ?? "Não foi possível salvar o valor bruto.");
  return data;
}

export async function resetCooperadoFinancialPin(cnpj: string, cooperadoId: string) {
  const res = await secureApiFetch("/api/credit/limites", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: "reset_cooperado_pin", cnpj, cooperadoId }),
  });
  const data = await parseJson<{ ok?: boolean; error?: string }>(res);
  if (!res.ok || !data.ok) {
    throw new Error(data.error ?? "Não foi possível resetar o PIN de pagamento do cooperado.");
  }
  return data;
}

export async function fetchCreditAccount(cnpj: string, cooperadoId: string) {
  const res = await secureApiFetch(
    `/api/credit/account?cnpj=${encodeURIComponent(cnpj)}&cooperadoId=${encodeURIComponent(cooperadoId)}`
  );
  const data = await parseJson<{
    ok?: boolean;
    account?: ContaCoopLimiteCooperado;
    updatedAt?: string | null;
    hasPin?: boolean;
    pinResetPending?: boolean;
    /** V2: bruto entregas 1–5 − desconto (alinhado à ficha na nuvem). */
    fichaPlanoBrutoCents?: number | null;
    hbV2ValorLiberadoCents?: number | null;
    hbV2LiberacaoPercent?: number | null;
  }>(res);
  if (!res.ok || !data.ok) throw new Error(data.error ?? "Erro ao carregar conta.");
  return data;
}

export async function fetchCreditAccountRevision(cnpj: string, cooperadoId: string) {
  const res = await secureApiFetch(
    `/api/credit/account?cnpj=${encodeURIComponent(cnpj)}&cooperadoId=${encodeURIComponent(cooperadoId)}&view=revision`
  );
  const data = await parseJson<{
    ok?: boolean;
    error?: string;
    revision?: {
      updatedAt: string | null;
      limitReleasedCents: number;
      amountUsedCents: number;
      revision: string;
    } | null;
  }>(res);
  if (!res.ok || !data.ok) throw new Error(data.error ?? "Erro ao verificar limite.");
  return data.revision ?? null;
}

export async function requestCooperadoPinReset(cnpj: string, cooperadoId: string) {
  const res = await secureApiFetch("/api/credit/account", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: "request_pin_reset", cnpj, cooperadoId }),
  });
  const data = await parseJson<{ ok?: boolean; error?: string; message?: string; pinResetPending?: boolean }>(res);
  if (!res.ok || !data.ok) {
    throw new Error(data.error ?? "Não foi possível solicitar reset do PIN.");
  }
  return data;
}

export async function fetchCreditLedger(cnpj: string, cooperadoId: string): Promise<ContaCoopLedgerEntry[]> {
  const res = await secureApiFetch(
    `/api/credit/account?cnpj=${encodeURIComponent(cnpj)}&cooperadoId=${encodeURIComponent(cooperadoId)}&view=ledger`
  );
  const data = await parseJson<{ ok?: boolean; ledger?: ContaCoopLedgerEntry[] }>(res);
  if (!res.ok || !data.ok) throw new Error(data.error ?? "Erro ao carregar extrato.");
  return data.ledger ?? [];
}

export async function setCreditFinancialPin(cnpj: string, cooperadoId: string, pin: string) {
  const res = await secureApiFetch("/api/credit/account", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: "set_pin", cnpj, cooperadoId, pin }),
  });
  const data = await parseJson<{ ok?: boolean; error?: string }>(res);
  if (!res.ok || !data.ok) throw new Error(data.error ?? "Não foi possível salvar PIN.");
  return data;
}

export async function convertCreditCashbackToReceivable(params: {
  cnpj: string;
  cooperadoId: string;
  mesReferencia: string;
  valorAvulsoId: string;
}) {
  const res = await secureApiFetch("/api/credit/account", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      action: "cashback_to_receivable",
      cnpj: params.cnpj,
      cooperadoId: params.cooperadoId,
      mesReferencia: params.mesReferencia,
      valorAvulsoId: params.valorAvulsoId,
    }),
  });
  const data = await parseJson<{
    ok?: boolean;
    error?: string;
    amountCents?: number;
    idempotent?: boolean;
  }>(res);
  if (!res.ok || !data.ok) {
    throw new Error(data.error ?? "Não foi possível somar cashback ao valor a receber.");
  }
  return data;
}

export async function validateCreditQr(
  cnpj: string,
  cooperadoId: string,
  qrPayload: string,
  opts?: { fast?: boolean }
) {
  const tryOnce = async (fast: boolean) => {
    const res = await secureApiFetch("/api/credit/payment-intents", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "validate", cnpj, cooperadoId, qrPayload, fast }),
    });
    const data = await parseJson<{
      ok?: boolean;
      error?: string;
      code?: string;
      intent?: ContaCoopIntent;
      parceiroNome?: string;
      limite?: ContaCoopLimiteCooperado;
    }>(res);
    if (!res.ok || !data.ok) {
      const err = new Error(data.error ?? "Cobrança inválida.") as Error & { code?: string };
      err.code = data.code;
      throw err;
    }
    return data;
  };

  const wantFast = opts?.fast !== false;
  try {
    return await tryOnce(wantFast);
  } catch (e) {
    const code = (e as { code?: string }).code;
    if (wantFast && code === "HB_CREDIT_INSUFFICIENT") {
      return await tryOnce(false);
    }
    throw e;
  }
}

export type AuthorizeCreditPaymentResult = {
  ok?: boolean;
  error?: string;
  receiptCode?: string;
  transacaoId?: string;
  paidAt?: string;
  cashbackAppliedCents?: number;
  disponivelAposCents?: number;
  financeiroConfirmado?: boolean;
  projecaoPendente?: boolean;
  projecaoAReceber?: HbAuthorizeProjecaoAReceberResult;
  cooperadoTransfer?: boolean;
  receiverNome?: string;
  parceiroNome?: string;
  /** Propagação AppData pós-compra HB — não altera validade da autorização. */
  syncContaCoop?: "ok" | "pending";
  syncContaCoopError?: string;
};

const HB_REFRESH_RETRY_MS = 350;

async function sleepMs(ms: number): Promise<void> {
  await new Promise((r) => setTimeout(r, ms));
}

const AUTHORIZE_RETRY_CODES = new Set([
  "HB_CREDIT_STATE_STALE",
  "HB_CREDIT_LIMIT_DIVERGENT",
  "HB_LIMIT_PREPARE_FAILED",
  "HB_CREDIT_LIMIT_SNAPSHOT_MISSING",
]);

export async function authorizeCreditPayment(input: {
  cnpj: string;
  cooperadoId: string;
  cooperadoNome?: string;
  cooperativaId?: string;
  mesReferencia?: string;
  /** Valor debitado do crédito (reais) — grava na ficha na hora. */
  amountReais?: number;
  /** Nome do mercado ou do cooperado que recebeu o crédito. */
  parceiroNome?: string;
  intentId: string;
  nonce: string;
  pin: string;
  idempotencyKey: string;
  useCashback?: boolean;
}): Promise<AuthorizeCreditPaymentResult> {
  const body = JSON.stringify(input);
  const postAuthorize = () =>
    secureApiFetch("/api/credit/authorize", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body,
      cache: "no-store",
    });

  let res: Response | null = null;
  let data: AuthorizeCreditPaymentResult & {
    ok?: boolean;
    error?: string;
    code?: string;
    message?: string;
  } = {};

  const maxAuthorizeAttempts = 3;
  for (let attempt = 0; attempt < maxAuthorizeAttempts; attempt++) {
    try {
      res = await postAuthorize();
    } catch {
      if (attempt < maxAuthorizeAttempts - 1) {
        await sleepMs(400 + attempt * 200);
        continue;
      }
      throw new Error("Sem conexão para confirmar o pagamento.");
    }

    const rawBody = await res.text();
    if (!rawBody.trim()) {
      if (attempt < maxAuthorizeAttempts - 1 && authorizeResponseRetryable(res, rawBody)) {
        await sleepMs(450 + attempt * 250);
        continue;
      }
      throw new Error(
        res.ok
          ? "Resposta vazia do servidor. A operação pode ter demorado demais — tente de novo ou use «Atualizar limites»."
          : mensagemErroAuthApi(res.status, undefined)
      );
    }

    try {
      data = JSON.parse(rawBody) as AuthorizeCreditPaymentResult & {
        ok?: boolean;
        error?: string;
        code?: string;
        message?: string;
      };
    } catch {
      if (attempt < maxAuthorizeAttempts - 1 && authorizeResponseRetryable(res, rawBody)) {
        await sleepMs(450 + attempt * 250);
        continue;
      }
      throw new Error(mensagemCorpoNaoJson(res, rawBody));
    }

    if (!res.ok) {
      const serverMsg = data.error ?? data.message;
      const retryable =
        attempt < maxAuthorizeAttempts - 1 &&
        (res.status === 503 || (data.code && AUTHORIZE_RETRY_CODES.has(data.code)));
      if (!retryable) {
        throw new Error(mensagemErroAuthApi(res.status, serverMsg));
      }
      await sleepMs(400 + attempt * 200);
      continue;
    }

    if (data.ok) break;

    const retryableOkBody =
      attempt < maxAuthorizeAttempts - 1 &&
      data.code &&
      AUTHORIZE_RETRY_CODES.has(data.code);
    if (!retryableOkBody) break;
    await sleepMs(400 + attempt * 200);
  }

  if (!res || !res.ok || !data.ok) throw new Error(data.error ?? "Pagamento recusado.");

  let syncContaCoop: AuthorizeCreditPaymentResult["syncContaCoop"] = "pending";
  let syncContaCoopError: string | undefined;
  // A autorização já foi confirmada: falhas locais não recusam a compra.
  const projectConfirmedPayment = async () => {
  try {
  notifyHbCreditLimiteSynced({ immediate: true });

  const isCooperadoTransfer =
    Boolean(data.cooperadoTransfer) || isCooperadoTransferIntentId(input.intentId);

  const local = getData();
  const coopId =
    input.cooperativaId ??
    local.cooperados.find((c) => c.id === input.cooperadoId)?.cooperativaId;

  if (coopId && input.cnpj) {
    syncContaCoop = "pending";
    const canonico = resolverCooperadoIdCanonico(
      local,
      input.cooperadoId,
      coopId,
      input.cooperadoNome
    );
    const mes =
      input.mesReferencia ?? bicCentralMesPrincipalQuantoVouReceber(local, canonico, coopId);

    const refreshOpts = {
      cnpj: input.cnpj,
      cooperadoId: canonico,
      mesReferencia: mes,
      cooperativaId: coopId,
      cooperadoNome: input.cooperadoNome,
    };

    const valorDebito =
      typeof input.amountReais === "number" && Number.isFinite(input.amountReais)
        ? Math.round(input.amountReais * 100) / 100
        : 0;
    if (valorDebito > 0.005) {
      const destino = nomeDestinoHbUso(input.parceiroNome || data.receiverNome || data.parceiroNome);
      aplicarDebitoHbCompraLocal({
        cooperadoId: canonico,
        cooperativaId: coopId,
        cooperadoNome: input.cooperadoNome,
        mesReferencia: mes,
        valorReais: valorDebito,
        hbTransactionId: data.transacaoId ?? input.intentId,
        motivo: formatHbCreditUsoMotivo({
          kind: isCooperadoTransfer ? "transferencia" : "mercado",
          nome: destino,
          receiptCode: data.receiptCode,
        }),
      });
    }

    const maxAttempts = data.projecaoPendente ? 3 : 2;
    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      if (attempt > 0) {
        await sleepMs(HB_REFRESH_RETRY_MS);
      }
      try {
        await refreshContaCoopValorReceberAfterHbTransaction(refreshOpts);
        notifyHbCreditLimiteSynced({ immediate: true });
        syncContaCoop = "ok";
        break;
      } catch {
        /* ficha local já tem o débito — pagamento HB confirmado na nuvem */
      }
    }
  } else {
    syncContaCoop = "pending";
    syncContaCoopError = "refresh_not_executed_missing_cooperativa_or_cnpj";
  }

  } catch {
    syncContaCoop = "pending";
    syncContaCoopError = "post_authorization_local_sync_failed";
  }
  };
  // A confirmação não espera uma rede lenta para atualizar a ficha.
  await Promise.race([projectConfirmedPayment(), sleepMs(1200)]);

  return {
    ...data,
    syncContaCoop,
    ...(syncContaCoopError ? { syncContaCoopError } : {}),
  };
}

export async function createCreditIntent(
  amountReais: number,
  descricao?: string,
  idempotencyKey?: string
) {
  const res = await secureApiFetch("/api/credit/payment-intents", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      action: "create",
      amountReais,
      descricao,
      idempotencyKey: idempotencyKey?.trim() || undefined,
    }),
  });
  const data = await parseJson<{ ok?: boolean; error?: string; intent?: ContaCoopIntent; qrPayload?: string }>(res);
  if (!res.ok || !data.ok) throw new Error(data.error ?? "Erro ao criar cobrança.");
  return data;
}

export async function cancelCreditIntent(intentId: string) {
  const res = await secureApiFetch("/api/credit/payment-intents", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: "cancel", intentId }),
  });
  const data = await parseJson<{ ok?: boolean; error?: string }>(res);
  if (!res.ok || !data.ok) throw new Error(data.error ?? "Erro ao cancelar.");
  return data;
}

export type CooperadoReceberIntent = {
  id: string;
  amountCents: number;
  descricao?: string;
  status: string;
  expiresAt: string;
  createdAt: string;
};

export async function createCooperadoReceberIntent(
  amountReais: number,
  descricao?: string,
  opts?: { idempotencyKey?: string; receiverNome?: string; cnpj?: string; cooperadoId?: string }
) {
  const res = await secureApiFetch("/api/credit/cooperado-receber", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      action: "create",
      amountReais,
      descricao,
      idempotencyKey: opts?.idempotencyKey?.trim() || undefined,
      receiverNome: opts?.receiverNome,
      cnpj: opts?.cnpj,
      cooperadoId: opts?.cooperadoId,
    }),
  });
  const data = await parseJson<{
    ok?: boolean;
    error?: string;
    intent?: CooperadoReceberIntent;
    qrPayload?: string;
  }>(res);
  if (!res.ok || !data.ok) throw new Error(data.error ?? "Erro ao criar cobrança.");
  return data;
}

export async function cancelCooperadoReceberIntent(intentId: string) {
  const res = await secureApiFetch("/api/credit/cooperado-receber", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: "cancel", intentId }),
  });
  const data = await parseJson<{ ok?: boolean; error?: string }>(res);
  if (!res.ok || !data.ok) throw new Error(data.error ?? "Erro ao cancelar.");
  return data;
}

export async function pollCooperadoReceberPayment(
  intentId: string,
  opts?: { lite?: boolean; full?: boolean }
): Promise<CreditIntentPaymentPoll> {
  const params = new URLSearchParams({ intentId });
  if (opts?.full) {
    params.delete("lite");
  } else {
    params.set("lite", "1");
  }
  const res = await secureApiFetch(`/api/credit/cooperado-receber?${params.toString()}`);
  const data = await parseJson<CreditIntentPaymentPoll & { ok?: boolean; error?: string }>(res);
  if (!res.ok || !data.ok) throw new Error(data.error ?? "Erro ao consultar cobrança.");
  return data;
}

export type CreditIntentPaymentPoll = {
  status: ContaCoopIntent["status"];
  intentId: string;
  amountCents: number;
  descricao?: string;
  expiresAt: string;
  payment?: {
    transacaoId: string;
    receiptCode: string | null;
    paidAt: string;
    cooperadoId: string;
    cooperadoNome: string;
    cooperadoCpf: string;
  };
};

export async function pollCreditIntentPayment(
  intentId: string,
  opts?: { lite?: boolean; full?: boolean }
): Promise<CreditIntentPaymentPoll> {
  const params = new URLSearchParams({ intentId });
  if (opts?.full) {
    params.delete("lite");
  } else {
    params.set("lite", "1");
  }
  const res = await secureApiFetch(`/api/credit/payment-intents?${params.toString()}`, {
    cache: "no-store",
  });
  const data = await parseJson<CreditIntentPaymentPoll & { ok?: boolean; error?: string }>(res);
  if (!res.ok || !data.ok) throw new Error(data.error ?? "Erro ao consultar cobrança.");
  return data;
}

export async function fetchMercadoParceiroData() {
  const res = await secureApiFetch("/api/credit/mercado");
  const data = await parseJson<{
    ok?: boolean;
    error?: string;
    parceiro?: ContaCoopParceiro;
    intents?: ContaCoopIntent[];
    recebiveis?: { id: string; amountCents: number; status: string; createdAt: string }[];
    resumoRecebiveis?: ContaCoopRecebiveisResumo;
    settlements?: ContaCoopSettlement[];
    hasPin?: boolean;
    pinLocked?: boolean;
    pinResetPending?: boolean;
    fiscalPendentes?: number;
    cooperativaNome?: string;
    needsTermsAcceptance?: boolean;
    pixChange?: {
      pending: boolean;
      unlocked: boolean;
      pendingRequest?: ContaCoopPixChangeRequest | null;
      approvedRequest?: ContaCoopPixChangeRequest | null;
    };
  }>(res);
  if (!res.ok || !data.ok || !data.resumoRecebiveis || data.resumoRecebiveis.partnerId !== data.parceiro?.id) throw new Error(data.error ?? "Não foi possível conferir os recebíveis do mercado. Atualize novamente.");
  return data;
}

export async function acceptMercadoContaCoopTermos() {
  const res = await secureApiFetch("/api/credit/mercado", {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: "accept_terms" }),
  });
  const data = await parseJson<{ ok?: boolean; error?: string; parceiro?: ContaCoopParceiro; needsTermsAcceptance?: boolean }>(
    res
  );
  if (!res.ok || !data.ok) throw new Error(data.error ?? "Não foi possível registrar o aceite.");
  return data;
}

export async function saveMercadoPix(pixKey: string, pixHolderName: string) {
  const res = await secureApiFetch("/api/credit/mercado", {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ pixKey, pixHolderName }),
  });
  const data = await parseJson<{ ok?: boolean; error?: string; parceiro?: ContaCoopParceiro }>(res);
  if (!res.ok || !data.ok) throw new Error(data.error ?? "Erro ao salvar PIX.");
  return data.parceiro;
}

export async function solicitarMudancaPixMercado(motivo?: string) {
  const res = await secureApiFetch("/api/credit/partner-pix-change", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: "request", motivo }),
  });
  const data = await parseJson<{ ok?: boolean; error?: string; solicitacao?: ContaCoopPixChangeRequest }>(res);
  if (!res.ok || !data.ok) throw new Error(data.error ?? "Não foi possível solicitar mudança.");
  return data.solicitacao;
}

export async function fetchPartnerPixChangeRequests(cnpj: string, status?: "pendente") {
  const params = new URLSearchParams({ cnpj });
  if (status) params.set("status", status);
  const res = await secureApiFetch(`/api/credit/partner-pix-change?${params.toString()}`);
  const data = await parseJson<{ ok?: boolean; error?: string; solicitacoes?: ContaCoopPixChangeRequest[] }>(res);
  if (!res.ok || !data.ok) throw new Error(data.error ?? "Erro ao carregar solicitações de PIX.");
  return data.solicitacoes ?? [];
}

export async function fetchPartnerPinResetRequests(cnpj: string): Promise<ContaCoopPinResetRequest[]> {
  const res = await secureApiFetch(`/api/credit/partner-pin-reset?cnpj=${encodeURIComponent(cnpj)}`);
  const data = await parseJson<{ ok?: boolean; error?: string; solicitacoes?: ContaCoopPinResetRequest[] }>(res);
  if (!res.ok || !data.ok) throw new Error(data.error ?? "Erro ao carregar solicitações de reset de PIN.");
  return data.solicitacoes ?? [];
}

export async function fetchCooperadoPinResetRequests(
  cnpj: string
): Promise<ContaCoopCooperadoPinResetRequest[]> {
  const res = await secureApiFetch(`/api/credit/cooperado-pin-reset?cnpj=${encodeURIComponent(cnpj)}`);
  const data = await parseJson<{
    ok?: boolean;
    error?: string;
    solicitacoes?: ContaCoopCooperadoPinResetRequest[];
  }>(res);
  if (!res.ok || !data.ok) {
    throw new Error(data.error ?? "Erro ao carregar solicitações de reset de PIN do cooperado.");
  }
  return data.solicitacoes ?? [];
}

export async function postPartnerPixChangeAction(input: {
  cnpj: string;
  requestId: string;
  action: "approve" | "deny";
  reviewNote?: string;
}) {
  const res = await secureApiFetch("/api/credit/partner-pix-change", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
  const data = await parseJson<{ ok?: boolean; error?: string; solicitacao?: ContaCoopPixChangeRequest }>(res);
  if (!res.ok || !data.ok) throw new Error(data.error ?? "Ação não concluída.");
  return data.solicitacao;
}

export async function setMercadoFinancialPin(pin: string) {
  const res = await secureApiFetch("/api/credit/mercado", {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: "set_pin", pin }),
  });
  const data = await parseJson<{ ok?: boolean; error?: string; hasPin?: boolean }>(res);
  if (!res.ok || !data.ok) throw new Error(data.error ?? "Não foi possível salvar PIN.");
  return data;
}

export async function requestMercadoPinReset() {
  const res = await secureApiFetch("/api/credit/mercado", {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: "request_pin_reset" }),
  });
  const data = await parseJson<{ ok?: boolean; error?: string; message?: string; pinResetPending?: boolean }>(res);
  if (!res.ok || !data.ok) {
    throw new Error(data.error ?? "Não foi possível solicitar reset do PIN.");
  }
  return data;
}

export async function fetchLiquidacaoPreview(cnpj: string, partnerId: string, mesReferencia: string) {
  const res = await secureApiFetch(
    `/api/credit/settlements?cnpj=${encodeURIComponent(cnpj)}&partnerId=${encodeURIComponent(partnerId)}&mesReferencia=${encodeURIComponent(mesReferencia)}`
  );
  const data = await parseJson<{ ok?: boolean; error?: string; preview?: ContaCoopLiquidacaoPreview }>(res);
  if (!res.ok || !data.ok) throw new Error(data.error ?? "Erro ao carregar prévia.");
  return data.preview ?? null;
}

export async function registrarPagamentoMercado(input: {
  cnpj: string;
  partnerId: string;
  mesReferencia: string;
  cooperativaNome: string;
  comprovanteMemo?: string;
  comprovanteDataUrl: string;
}) {
  const res = await secureApiFetch("/api/credit/settlements", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: "register_payment", ...input }),
  });
  const data = await parseJson<{ ok?: boolean; error?: string; settlement?: ContaCoopSettlement }>(res);
  if (!res.ok || !data.ok) throw new Error(data.error ?? "Pagamento não registrado.");
  return data.settlement;
}

export async function fetchSettlementComprovanteUrl(settlementId: string) {
  const res = await secureApiFetch(
    `/api/credit/settlements?settlementId=${encodeURIComponent(settlementId)}&view=comprovante`
  );
  const data = await parseJson<{ ok?: boolean; error?: string; comprovanteUrl?: string | null }>(res);
  if (!res.ok || !data.ok) throw new Error(data.error ?? "Erro ao carregar comprovante.");
  return data.comprovanteUrl ?? null;
}

export async function confirmarLiquidacaoMercado(settlementId: string) {
  const res = await secureApiFetch("/api/credit/settlements", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: "confirm_partner", settlementId }),
  });
  const data = await parseJson<{ ok?: boolean; error?: string; settlement?: ContaCoopSettlement }>(res);
  if (!res.ok || !data.ok) throw new Error(data.error ?? "Confirmação recusada.");
  return data.settlement;
}

export async function fetchCreditRefundablePayments(
  cnpj: string,
  filters?: { cooperadoId?: string; partnerId?: string; limit?: number }
): Promise<ContaCoopCompraEstornavel[]> {
  const params = new URLSearchParams({ cnpj });
  if (filters?.cooperadoId) params.set("cooperadoId", filters.cooperadoId);
  if (filters?.partnerId) params.set("partnerId", filters.partnerId);
  if (filters?.limit) params.set("limit", String(filters.limit));

  const res = await secureApiFetch(`/api/credit/refund?${params.toString()}`);
  const data = await parseJson<{ ok?: boolean; compras?: ContaCoopCompraEstornavel[] }>(res);
  if (!res.ok || !data.ok) throw new Error(data.error ?? "Erro ao carregar compras para estorno.");
  return data.compras ?? [];
}

export async function postCreditRefund(cnpj: string, transacaoId: string) {
  const res = await secureApiFetch("/api/credit/refund", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ cnpj, transacaoId }),
  });
  const data = await parseJson<{ ok?: boolean; error?: string; disponivelAposCents?: number }>(res);
  if (!res.ok || !data.ok) throw new Error(data.error ?? "Estorno recusado.");
  return data;
}

export async function fetchRefundRequests(
  cnpj: string,
  status?: "pendente"
): Promise<ContaCoopSolicitacaoEstorno[]> {
  const params = new URLSearchParams({ cnpj });
  if (status) params.set("status", status);
  const res = await secureApiFetch(`/api/credit/refund-requests?${params.toString()}`);
  const data = await parseJson<{ ok?: boolean; solicitacoes?: ContaCoopSolicitacaoEstorno[] }>(res);
  if (!res.ok || !data.ok) throw new Error(data.error ?? "Erro ao carregar solicitações.");
  return data.solicitacoes ?? [];
}

export async function fetchPartnerRefundData(): Promise<{
  compras: ContaCoopCompraEstornavel[];
  solicitacoes: ContaCoopSolicitacaoEstorno[];
}> {
  const res = await secureApiFetch("/api/credit/refund-requests");
  const data = await parseJson<{
    ok?: boolean;
    compras?: ContaCoopCompraEstornavel[];
    solicitacoes?: ContaCoopSolicitacaoEstorno[];
  }>(res);
  if (!res.ok || !data.ok) throw new Error(data.error ?? "Erro ao carregar dados de estorno.");
  return { compras: data.compras ?? [], solicitacoes: data.solicitacoes ?? [] };
}

export async function postRefundRequestAction(body: Record<string, unknown>) {
  const res = await secureApiFetch("/api/credit/refund-requests", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await parseJson<{ ok?: boolean; error?: string; disponivelAposCents?: number; solicitacao?: ContaCoopSolicitacaoEstorno }>(
    res
  );
  if (!res.ok || !data.ok) throw new Error(data.error ?? "Operação recusada.");
  return data;
}

export async function fetchFichaDescontosContaCoop(
  cnpj: string,
  cooperadoId: string | string[],
  mesReferencia: string
) {
  const ids = [...new Set((Array.isArray(cooperadoId) ? cooperadoId : [cooperadoId]).filter(Boolean))];
  const primary = ids[0] ?? "";
  const extra = ids.slice(1);
  const params = new URLSearchParams({
    cnpj,
    cooperadoId: primary,
    mesReferencia,
  });
  if (extra.length) params.set("cooperadoIds", extra.join(","));
  const res = await secureApiFetch(`/api/credit/ficha-descontos?${params.toString()}`);
  const data = await parseJson<{
    ok?: boolean;
    error?: string;
    descontos?: Array<{
      motivo: string;
      valorReais: number;
      tipo: "conta_coop";
      createdAt: string;
      hbTransactionId?: string;
    }>;
  }>(res);
  if (!res.ok || !data.ok) throw new Error(data.error ?? "Erro ao carregar descontos HB Créditos.");
  return data.descontos ?? [];
}

export async function fetchHbUtilizacaoResumoCooperado(
  cnpj: string,
  cooperadoId: string | string[],
  mesReferencia: string,
  saldoBaseAReceber?: number,
  options?: { somentePendentes?: boolean }
) {
  const ids = [...new Set((Array.isArray(cooperadoId) ? cooperadoId : [cooperadoId]).filter(Boolean))];
  const primary = ids[0] ?? "";
  const extra = ids.slice(1);
  const params = new URLSearchParams({
    cnpj,
    cooperadoId: primary,
    mesReferencia,
  });
  if (extra.length) params.set("cooperadoIds", extra.join(","));
  if (options?.somentePendentes) params.set("somentePendentes", "true");
  if (saldoBaseAReceber != null && Number.isFinite(saldoBaseAReceber)) {
    params.set("saldoBaseAReceber", saldoBaseAReceber.toFixed(2));
  }
  const res = await secureApiFetch(`/api/credit/utilizacao-resumo?${params.toString()}`);
  const data = await parseJson<{
    ok?: boolean;
    error?: string;
    lancamentos?: import("@/lib/hb-credit/utilizacaoResumo").HbUtilizacaoResumoLancamento[];
  }>(res);
  if (!res.ok || !data.ok) throw new Error(data.error ?? "Erro ao carregar histórico HB Créditos.");
  return data.lancamentos ?? [];
}

export async function fetchMercadoFiscalVendas(mesReferencia: string) {
  const res = await secureApiFetch(
    `/api/credit/fiscal-notes?mesReferencia=${encodeURIComponent(mesReferencia)}`
  );
  const data = await parseJson<{ ok?: boolean; error?: string; vendas?: import("@/modules/hb-credit/types").ContaCoopFiscalNote[] }>(
    res
  );
  if (!res.ok || !data.ok) throw new Error(data.error ?? "Erro ao carregar vendas.");
  return data.vendas ?? [];
}

export async function uploadMercadoFiscalNotePhoto(transactionId: string, file: File) {
  const form = new FormData();
  form.append("foto", file);
  form.append("mimeType", file.type || "application/pdf");
  const res = await secureApiFetch(`/api/credit/fiscal-notes/${encodeURIComponent(transactionId)}/foto`, {
    method: "POST",
    body: form,
  });
  const data = await parseJson<{ ok?: boolean; error?: string; nota?: import("@/modules/hb-credit/types").ContaCoopFiscalNote }>(
    res
  );
  if (!res.ok || !data.ok) throw new Error(data.error ?? "Erro ao enviar NF.");
  return data.nota!;
}

export type MercadoCooperadoDocFiscal = {
  nomeCompleto: string;
  cpf: string;
  celular: string;
  endereco: string;
  rg: string;
};

export async function fetchMercadoCooperadoDocFiscal(transactionId: string) {
  const res = await secureApiFetch(
    `/api/credit/fiscal-notes/${encodeURIComponent(transactionId)}/cooperado-doc`
  );
  const data = await parseJson<{
    ok?: boolean;
    error?: string;
    doc?: MercadoCooperadoDocFiscal;
    aviso?: string;
  }>(res);
  if (!res.ok || !data.ok) throw new Error(data.error ?? "Erro ao carregar dados do cooperado.");
  return { doc: data.doc!, aviso: data.aviso };
}

export async function fetchStaffFiscalNotes(input: {
  cnpj: string;
  mesReferencia: string;
  partnerId?: string;
  status?: import("@/modules/hb-credit/types").FiscalNoteStatus;
}) {
  const params = new URLSearchParams({
    cnpj: input.cnpj,
    mesReferencia: input.mesReferencia,
  });
  if (input.partnerId) params.set("partnerId", input.partnerId);
  if (input.status) params.set("status", input.status);
  const res = await secureApiFetch(`/api/credit/fiscal-notes?${params.toString()}`);
  const data = await parseJson<{
    ok?: boolean;
    error?: string;
    notas?: import("@/modules/hb-credit/types").ContaCoopFiscalNote[];
    resumo?: import("@/modules/hb-credit/types").ContaCoopFiscalNotesResumo;
  }>(res);
  if (!res.ok || !data.ok) throw new Error(data.error ?? "Erro ao carregar NFs.");
  return { notas: data.notas ?? [], resumo: data.resumo ?? null };
}

export async function fetchFiscalNotePhotoUrl(cnpj: string, transactionId: string) {
  const res = await secureApiFetch(
    `/api/credit/fiscal-notes?cnpj=${encodeURIComponent(cnpj)}&transactionId=${encodeURIComponent(transactionId)}&view=photo`
  );
  const data = await parseJson<{
    ok?: boolean;
    error?: string;
    nota?: import("@/modules/hb-credit/types").ContaCoopFiscalNote;
    photoUrl?: string | null;
  }>(res);
  if (!res.ok || !data.ok) throw new Error(data.error ?? "Erro ao carregar foto.");
  return data;
}

export async function conferirFiscalNote(input: {
  cnpj: string;
  transactionId: string;
  action: "approve" | "reject";
  nfNumber?: string;
  nfIssuedToName?: string;
  nfDate?: string;
  nfAmountReais?: number;
  reason?: string;
  responsavelNome?: string;
}) {
  const res = await secureApiFetch("/api/credit/fiscal-notes", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
  const data = await parseJson<{ ok?: boolean; error?: string; nota?: import("@/modules/hb-credit/types").ContaCoopFiscalNote }>(
    res
  );
  if (!res.ok || !data.ok) throw new Error(data.error ?? "Operação recusada.");
  return data.nota!;
}

export async function fetchCooperativeFiscalPending(cnpj: string, mesReferencia: string) {
  const res = await secureApiFetch(
    `/api/credit/fiscal-notes?cnpj=${encodeURIComponent(cnpj)}&mesReferencia=${encodeURIComponent(mesReferencia)}&view=pending_summary`
  );
  const data = await parseJson<{ ok?: boolean; error?: string; conferir?: number; mercadoPendente?: number }>(res);
  if (!res.ok || !data.ok) throw new Error(data.error ?? "Erro ao carregar pendências fiscais.");
  return { conferir: data.conferir ?? 0, mercadoPendente: data.mercadoPendente ?? 0 };
}

export async function fetchDiscountPool(cnpj: string, mesReferencia?: string) {
  const qs = new URLSearchParams({ cnpj });
  if (mesReferencia) qs.set("mes", mesReferencia);
  const res = await secureApiFetch(`/api/credit/discount-pool?${qs.toString()}`);
  const data = await parseJson<{
    ok?: boolean;
    error?: string;
    resumo?: import("@/modules/hb-credit/types").ContaCoopDiscountPoolResumo;
    allocations?: import("@/modules/hb-credit/types").ContaCoopDiscountAllocation[];
    mesReferencia?: string;
  }>(res);
  if (!res.ok || !data.ok) throw new Error(data.error ?? "Erro ao carregar pool de descontos.");
  return data;
}

export async function postUpdatePartnerDiscount(cnpj: string, parceiroId: string, partnerDiscountPercent: number) {
  const res = await secureApiFetch("/api/credit/discount-pool", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: "update_partner_discount", cnpj, parceiroId, partnerDiscountPercent }),
  });
  const data = await parseJson<{ ok?: boolean; error?: string }>(res);
  if (!res.ok || !data.ok) throw new Error(data.error ?? "Não foi possível salvar desconto.");
  return data;
}

export async function postSweepCashback(cnpj: string, mesReferencia: string) {
  const res = await secureApiFetch("/api/credit/discount-pool", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: "sweep_cashback", cnpj, mesReferencia }),
  });
  const data = await parseJson<{ ok?: boolean; error?: string; totalCents?: number; cooperados?: number }>(res);
  if (!res.ok || !data.ok) throw new Error(data.error ?? "Falha ao converter cashback.");
  return data;
}

export async function fetchAppRepassePreview(cnpj: string, mesReferencia?: string) {
  const qs = new URLSearchParams({ cnpj });
  if (mesReferencia) qs.set("mes", mesReferencia);
  const res = await secureApiFetch(`/api/credit/app-repasse?${qs.toString()}`);
  const data = await parseJson<{
    ok?: boolean;
    error?: string;
    preview?: import("@/modules/hb-credit/types").ContaCoopAppRepassePreview;
  }>(res);
  if (!res.ok || !data.ok) throw new Error(data.error ?? "Erro ao carregar repasse HB.");
  return data.preview!;
}

export async function postConfirmAppRepasse(
  cnpj: string,
  mesReferencia: string,
  opts?: { comprovanteMemo?: string; responsavelNome?: string }
) {
  const res = await secureApiFetch("/api/credit/app-repasse", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      cnpj,
      mesReferencia,
      comprovanteMemo: opts?.comprovanteMemo,
      responsavelNome: opts?.responsavelNome,
    }),
  });
  const data = await parseJson<{
    ok?: boolean;
    error?: string;
    repasse?: import("@/modules/hb-credit/types").ContaCoopAppRepasse;
    livroCaixaOrigemId?: string;
  }>(res);
  if (!res.ok || !data.ok) throw new Error(data.error ?? "Não foi possível confirmar repasse.");
  return data;
}
