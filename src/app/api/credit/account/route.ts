import { NextResponse } from "next/server";
import {
  getLimiteCooperadoExibicaoParidadeLimites,
  getHbCreditAccountRevision,
  hasFinancialPin,
  hasPendingCooperadoPinResetRequest,
  listLedgerCooperado,
  requestCooperadoFinancialPinReset,
  setFinancialPin,
  convertCashbackToReceivable,
} from "@/lib/supabase/contaCoopStorage";
import {
  requireCreditApi,
  requireCreditCooperadoAccess,
  requireCreditCnpj,
} from "@/lib/security/creditGuard";
import { normalizeCnpj } from "@/utils/cooperativa";
import { FINANCIAL_PIN_MIN_LENGTH } from "@/modules/hb-credit/config";
import { resolveCreditAccountCooperadoIdForRequest } from "@/lib/hb-credit/resolveHbCreditApiCooperadoId";
import { reconcileHbBrutoFromFichaPlano } from "@/lib/supabase/hbCreditFichaPlanoStorage";
import { isV2HbOnlyServer } from "@/lib/hb-credit/hbCreditV2LimiteBase";
import { resolveHbV2FichaLimiteExibicao } from "@/lib/hb-credit/hbCreditV2CooperadoLimiteExibicao";
import type { ContaCoopLimiteCooperado } from "@/modules/hb-credit/types";

export async function GET(request: Request) {
  const gate = await requireCreditApi(request);
  if (!gate.ok) return gate.response;

  const { searchParams } = new URL(request.url);
  const cnpj = normalizeCnpj(searchParams.get("cnpj") ?? gate.ctx.session?.cooperativaCnpj ?? "");
  const cooperadoId = resolveCreditAccountCooperadoIdForRequest(
    gate.ctx,
    String(searchParams.get("cooperadoId") ?? gate.ctx.session?.cooperadoId ?? "")
  );
  const view = searchParams.get("view");

  if (cnpj.length !== 14 || !cooperadoId) {
    return NextResponse.json({ error: "Parâmetros inválidos." }, { status: 400 });
  }

  const denyCoop = requireCreditCnpj(gate.ctx, cnpj);
  if (denyCoop) return denyCoop;
  const denySelf = await requireCreditCooperadoAccess(gate.ctx, cooperadoId, cnpj);
  if (denySelf) return denySelf;

  if (view === "ledger") {
    const ledger = await listLedgerCooperado(gate.ctx.supabase, cnpj, cooperadoId);
    return NextResponse.json({ ok: true, ledger });
  }

  if (view === "revision") {
    const revision = await getHbCreditAccountRevision(gate.ctx.supabase, cnpj, cooperadoId);
    return NextResponse.json({ ok: true, revision });
  }

  try {
    let fichaPlanoBrutoCents: number | null = null;
    if (isV2HbOnlyServer()) {
      const reconciled = await reconcileHbBrutoFromFichaPlano(
        gate.ctx.supabase,
        cnpj,
        cooperadoId,
        gate.ctx.session?.sub ?? "account_get"
      );
      fichaPlanoBrutoCents = reconciled.brutoFichaPlanoCents;
    }
    /** Paridade com aba Limites (lista rápida): saldo/limit_released da conta na nuvem. */
    const limite = await getLimiteCooperadoExibicaoParidadeLimites(
      gate.ctx.supabase,
      cnpj,
      cooperadoId
    );
    const pinResetPending = await hasPendingCooperadoPinResetRequest(
      gate.ctx.supabase,
      cnpj,
      cooperadoId
    );

    const hasPin = await hasFinancialPin(gate.ctx.supabase, cnpj, cooperadoId);

    let accountOut: ContaCoopLimiteCooperado =
      limite ?? {
        id: "",
        cooperativaCnpj: cnpj,
        cooperadoId,
        limiteLiberadoCents: 0,
        valorUsadoCents: 0,
        valorDisponivelCents: 0,
        bloqueado: false,
        updatedAt: new Date().toISOString(),
      };

    let hbV2ValorLiberadoCents: number | null = null;
    let hbV2LiberacaoPercent: number | null = null;

    if (isV2HbOnlyServer()) {
      const brutoBase = Math.max(
        0,
        Math.round(
          fichaPlanoBrutoCents ??
            accountOut.manualValorBrutoCents ??
            0
        )
      );
      if (fichaPlanoBrutoCents == null && brutoBase > 0) {
        fichaPlanoBrutoCents = brutoBase;
      }
      const capped = await resolveHbV2FichaLimiteExibicao(
        gate.ctx.supabase,
        cnpj,
        cooperadoId,
        accountOut,
        brutoBase
      );
      accountOut = capped.limite;
      hbV2ValorLiberadoCents = capped.exibicao.valorLiberadoCents;
      hbV2LiberacaoPercent = capped.exibicao.liberacaoPercent;
    }

    return NextResponse.json({
      ok: true,
      account: accountOut,
      updatedAt: accountOut.updatedAt ?? limite?.updatedAt ?? null,
      hasPin,
      pinResetPending,
      fichaPlanoBrutoCents,
      hbV2ValorLiberadoCents,
      hbV2LiberacaoPercent,
    });
  } catch (e) {
    console.error("[GET /api/credit/account]", e);
    const message = e instanceof Error ? e.message : "Erro ao carregar conta HB.";
    return NextResponse.json({ ok: false, error: message }, { status: 503 });
  }
}

export async function POST(request: Request) {
  const gate = await requireCreditApi(request);
  if (!gate.ok) return gate.response;

  const body = await request.json().catch(() => null);
  const action = String(body?.action ?? "");
  const cnpj = normalizeCnpj(String(body?.cnpj ?? gate.ctx.session?.cooperativaCnpj ?? ""));
  const cooperadoId = resolveCreditAccountCooperadoIdForRequest(
    gate.ctx,
    String(body?.cooperadoId ?? gate.ctx.session?.cooperadoId ?? "")
  );

  if (cnpj.length !== 14 || !cooperadoId) {
    return NextResponse.json({ error: "Parâmetros inválidos." }, { status: 400 });
  }

  const denyCoop = requireCreditCnpj(gate.ctx, cnpj);
  if (denyCoop) return denyCoop;
  const denySelf = await requireCreditCooperadoAccess(gate.ctx, cooperadoId, cnpj);
  if (denySelf) return denySelf;

  if (action === "set_pin" || action === "change_pin") {
    const pin = String(body?.pin ?? "");
    if (pin.length < FINANCIAL_PIN_MIN_LENGTH || !/^\d+$/.test(pin)) {
      return NextResponse.json({ error: `PIN numérico com mínimo ${FINANCIAL_PIN_MIN_LENGTH} dígitos.` }, { status: 400 });
    }
    const result = await setFinancialPin(gate.ctx.supabase, cnpj, cooperadoId, pin);
    if (!result.ok) return NextResponse.json({ error: result.error }, { status: 400 });
    return NextResponse.json({ ok: true });
  }

  if (action === "request_pin_reset") {
    const result = await requestCooperadoFinancialPinReset(
      gate.ctx.supabase,
      cnpj,
      cooperadoId,
      gate.ctx.session?.sub ?? cooperadoId
    );
    if (!result.ok) return NextResponse.json({ error: result.error }, { status: 400 });
    return NextResponse.json({
      ok: true,
      message:
        "Solicitação enviada. O responsável da cooperativa resetará o PIN em Conta Coop → Limites.",
      pinResetPending: true,
    });
  }

  if (action === "cashback_to_receivable") {
    const mesReferencia = String(body?.mesReferencia ?? "").trim();
    const valorAvulsoId = String(body?.valorAvulsoId ?? "").trim();
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(mesReferencia)) {
      return NextResponse.json({ error: "Mês de referência inválido." }, { status: 400 });
    }
    if (!/^var_cb_[\w-]{1,80}$/.test(valorAvulsoId)) {
      return NextResponse.json({ error: "Identificador do lançamento inválido." }, { status: 400 });
    }
    const result = await convertCashbackToReceivable(
      gate.ctx.supabase,
      cnpj,
      cooperadoId,
      mesReferencia,
      gate.ctx.session?.sub ?? cooperadoId,
      valorAvulsoId
    );
    if (!result.ok) return NextResponse.json({ error: result.error }, { status: 400 });
    return NextResponse.json({
      ok: true,
      amountCents: result.amountCents ?? 0,
      idempotent: result.idempotent ?? false,
    });
  }

  return NextResponse.json({ error: "Ação inválida." }, { status: 400 });
}
