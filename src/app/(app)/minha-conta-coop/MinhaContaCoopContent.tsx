"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { CreditFeatureGate } from "@/components/hb-credit/CreditFeatureGate";
import { CloudSessionGate } from "@/components/hb-credit/CloudSessionGate";
import { ContaCoopSegmentTabs } from "@/components/hb-credit/ContaCoopSegmentTabs";
import { prepareAndOpenHbCreditPaymentFromQrScan } from "@/lib/hb-credit/openHbCreditPaymentFromQr";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Input, Label } from "@/components/ui/Form";
import { AlertBanner } from "@/components/ui/AlertBanner";
import { usePermissions } from "@/hooks/usePermissions";
import { useAppData } from "@/hooks/useAppData";
import { getUserCooperativaId, normalizeCnpj } from "@/utils/cooperativa";
import {
  convertCreditCashbackToReceivable,
  createCooperadoReceberIntent,
  fetchCreditAccount,
  fetchCreditLedger,
  requestCooperadoPinReset,
  setCreditFinancialPin,
} from "@/services/creditApiService";
import { isCooperadoTransferenciaCreditoEnabled } from "@/config/cooperadoTransferenciaCredito";
import {
  storeHbCreditCooperadoReceberDraft,
} from "@/lib/hb-credit/hbCreditCooperadoReceberDraft";
import { formatCentsBRL } from "@/modules/hb-credit/engine/money";
import { normalizeHbPaymentLimiteDisponivel } from "@/modules/hb-credit/engine/paymentAffordability";
import { round2 } from "@/utils/calculations";
import { getData, preloadAppData, updateData, waitForAppDataWarm } from "@/services/dataStore";
import { pushOperacionalToCloud } from "@/services/cooperativaSyncCloudService";
import { resolveCooperativaCnpj } from "@/services/notaPedidoCloudService";
import {
  CASHBACK_HB_CREDITO_MOTIVO_AVULSO,
  criarValorAvulsoReceber,
  temCashbackHbCreditoPendenteMes,
} from "@/services/valoresAvulsosReceberService";
import type { ContaCoopLedgerEntry, ContaCoopLimiteCooperado } from "@/modules/hb-credit/types";
import { FINANCIAL_PIN_MIN_LENGTH } from "@/modules/hb-credit/config";
import { formatLedgerEntryLabel } from "@/lib/hb-credit/ledgerLabels";
import { cooperadoLeituraFinanceiraExibicao } from "@/lib/cooperado/cooperadoLeituraFinanceiraExibicao";
import { hbCreditMesPrincipal } from "@/lib/hb-credit/hbCreditLeituraBic";
import { isContaCoopValorReceberPilot } from "@/utils/contaCoopUiVisibility";
import { notifyHbCreditAccountLoaded } from "@/lib/hb-credit/hbCreditEntryEvents";
import { HB_CREDIT_LIMITE_SYNCED_EVENT, notifyHbCreditAccountCacheUpdated } from "@/lib/hb-credit/hbCreditLimiteSyncEvents";
import {
  aplicarHbCreditAccountPersistido,
  gravarHbCreditAccountPersistido,
  HB_CREDIT_ACCOUNT_STORAGE_VERSION,
  lerHbCreditAccountPersistido,
  lerHbCreditAccountPersistidoFlex,
} from "@/lib/hb-credit/hbCreditAccountPersistencia";
import { useSyncContaCoopValorReceberPilot } from "@/hooks/useSyncContaCoopValorReceberPilot";
import { useHbCreditAccountRevisionPoll } from "@/hooks/useHbCreditAccountRevisionPoll";
import { PageSkeleton } from "@/components/ui/PageSkeleton";
import { cn } from "@/utils/format";
import { resolveHbCreditApiCooperadoId } from "@/lib/hb-credit/resolveHbCreditApiCooperadoId";
import {
  gravarHbCreditLedgerPersistido,
  lerHbCreditLedgerPersistido,
} from "@/lib/hb-credit/hbCreditLedgerPersistencia";
import {
  hbCooperadoHeroCard,
  hbCooperadoHeroGlow,
  hbCooperadoHubPage,
  hbCooperadoPrimaryBtn,
} from "@/lib/hb-credit/hbCreditCooperadoUi";
import { HbCreditCooperadoInicioPilot } from "@/components/hb-credit/HbCreditCooperadoInicioPilot";
import { HbCreditCooperadoLoadingShellPilot } from "@/components/hb-credit/HbCreditCooperadoLoadingShellPilot";
import { CooperadoHbCreditHubPilotChrome } from "@/components/hb-credit/CooperadoHbCreditHubPilotChrome";
import {
  cooperadoPilotHbCreditHubIntroDone,
  isCooperadoMobilePilotHbCreditUi,
} from "@/lib/cooperado/cooperadoMobilePilotHbCredit";
import { resolveCooperadoHbCreditCnpjDigits } from "@/lib/hb-credit/resolveCooperadoHbCreditCnpj";
import { isV2HbOnlyClient } from "@/lib/product/v2HbOnly";
import { hbCreditCooperadoInicioV2Totais } from "@/lib/hb-credit/hbCreditCooperadoInicioV2";
import { HB_FICHA_PLANO_UPDATED_EVENT } from "@/lib/hb-credit/hbCreditFichaPlanoEvents";
import { formatMesReferencia, getCurrentMesReferencia } from "@/utils/format";
import { useCooperadoFinanceiroRemoto } from "@/hooks/useCooperadoFinanceiroRemoto";
import { useCooperadoTabPanelActive } from "@/hooks/useCooperadoTabPanelActive";

type Tab = "inicio" | "pagar" | "receber" | "extrato";

function parseValorHbReais(raw: string): number {
  const cleaned = raw.trim().replace(/\./g, "").replace(",", ".");
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : NaN;
}

export default function MinhaContaCoopPage() {
  return (
    <CreditFeatureGate>
      <CloudSessionGate optimistic>
        <MinhaContaCoopContent />
      </CloudSessionGate>
    </CreditFeatureGate>
  );
}

function MinhaContaCoopContent() {
  const router = useRouter();
  const { user, cooperadoId, coopId } = usePermissions();
  const tabActive = useCooperadoTabPanelActive("/minha-conta-coop");
  const data = useAppData();
  const [tab, setTab] = useState<Tab>("inicio");
  const [tabEverOpened, setTabEverOpened] = useState<Partial<Record<Tab, boolean>>>({ inicio: true });

  const handleTabChange = useCallback((next: Tab) => {
    setTabEverOpened((prev) => (prev[next] ? prev : { ...prev, [next]: true }));
    setTab(next);
  }, []);

  const tabPanelHidden = useCallback((id: Tab) => (id !== tab ? "hidden" : undefined), [tab]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [account, setAccount] = useState<ContaCoopLimiteCooperado | null>(null);
  const [updatedAt, setUpdatedAt] = useState<string | null>(null);
  const [hasPin, setHasPin] = useState(false);
  const [pinResetPending, setPinResetPending] = useState(false);
  const [ledger, setLedger] = useState<ContaCoopLedgerEntry[]>([]);
  const [ledgerLoading, setLedgerLoading] = useState(false);
  const [ledgerLoaded, setLedgerLoaded] = useState(false);
  const [pinSetup, setPinSetup] = useState("");
  const [qrInput, setQrInput] = useState("");
  const [showManualQr, setShowManualQr] = useState(false);
  const [busy, setBusy] = useState(false);
  const [isOffline, setIsOffline] = useState(false);
  const [accountRefreshing, setAccountRefreshing] = useState(false);
  const [planoBrutoCents, setPlanoBrutoCents] = useState<number | null>(null);
  const [hbV2ValorLiberadoCents, setHbV2ValorLiberadoCents] = useState<number | null>(null);
  /** Aux syncs (ficha) só após o primeiro fetchCreditAccount — limite vem da nuvem + poll (aba Limites do responsável). */
  const [auxSyncEnabled, setAuxSyncEnabled] = useState(false);
  const auxEntrySignaledRef = useRef(false);
  const createReceberIdempotencyRef = useRef<string | null>(null);
  const [valorReceberReais, setValorReceberReais] = useState("");
  const [descricaoReceber, setDescricaoReceber] = useState("");

  const transferenciaCooperadoAtiva = isCooperadoTransferenciaCreditoEnabled();
  const v2HbOnly = isV2HbOnlyClient();
  const financeiroRemoto = useCooperadoFinanceiroRemoto({
    active: tabActive && !v2HbOnly && user?.role === "cooperado",
    userId: user?.id,
    cooperadoId,
    cooperativaId: coopId ?? user?.cooperativaId,
  });
  const pilotHbUi = isCooperadoMobilePilotHbCreditUi(user);
  const hbIntroPendente = pilotHbUi && user?.id ? !cooperadoPilotHbCreditHubIntroDone(user.id) : false;

  const VALOR_RECEBER_SYNC_DEFER_MS = pilotHbUi ? 2_500 : 1_500;

  const hbApiCooperadoId = useMemo(
    () => resolveHbCreditApiCooperadoId(user, cooperadoId),
    [user, cooperadoId]
  );

  const cnpj = useMemo(() => resolveCooperadoHbCreditCnpjDigits(user, data), [user, data]);
  const cooperadoNome = useMemo(() => {
    if (!data || !cooperadoId) return user?.name ?? "";
    return data.cooperados.find((c) => c.id === cooperadoId)?.nomeCompleto ?? user?.name ?? "";
  }, [data, cooperadoId, user?.name]);

  const valorAReceberFicha = useMemo(() => {
    const cooperativaId = data && user ? getUserCooperativaId(user, data) : undefined;
    const paridade = financeiroRemoto?.paridade ??
      (data && cooperadoId && cooperativaId
        ? cooperadoLeituraFinanceiraExibicao(data, cooperadoId, cooperativaId)
        : null);
    if (!paridade) return { valor: 0, mesLabel: "" };
    return {
      valor: paridade.valorLiquido > 0.005 ? paridade.valorLiquido : 0,
      mesLabel: paridade.mesLabel?.trim() ?? "",
    };
  }, [data, cooperadoId, user, financeiroRemoto]);

  const contaCoopValorSync = useMemo(() => {
    if (!data || !cooperadoId || !user || !cnpj) return undefined;
    const coopId = getUserCooperativaId(user, data);
    if (!coopId || !isContaCoopValorReceberPilot(cooperadoId, cooperadoNome)) return undefined;
    const paridade = cooperadoLeituraFinanceiraExibicao(data, cooperadoId, coopId);
    const mesReferencia =
      paridade.mesesResumo[paridade.mesesResumo.length - 1] ??
      paridade.mesesResumo[0] ??
      hbCreditMesPrincipal(data, cooperadoId, coopId);
    return {
      cooperadoId,
      mesReferencia,
      cooperativaId: coopId,
      cooperadoNome,
      user,
      enabled: true as const,
    };
  }, [cnpj, cooperadoId, cooperadoNome, data, user]);

  const mesReferenciaReceber = useMemo(() => {
    if (!data || !cooperadoId || !user) return "";
    const coopId = getUserCooperativaId(user, data);
    if (!coopId) return "";
    const paridade = cooperadoLeituraFinanceiraExibicao(data, cooperadoId, coopId);
    return (
      paridade.mesesResumo[paridade.mesesResumo.length - 1] ??
      paridade.mesesResumo[0] ??
      hbCreditMesPrincipal(data, cooperadoId, coopId)
    );
  }, [data, cooperadoId, user]);

  const cashbackJaNaFicha = useMemo(() => {
    if (!data || !cooperadoId || !mesReferenciaReceber) return false;
    const coopId = user ? getUserCooperativaId(user, data) : undefined;
    return temCashbackHbCreditoPendenteMes(data, cooperadoId, mesReferenciaReceber, coopId);
  }, [data, cooperadoId, mesReferenciaReceber, user]);

  const segmentTabs = useMemo(() => {
    const tabs: { id: Tab; label: string }[] = [
      { id: "inicio", label: "Início" },
      { id: "pagar", label: "Pagar" },
    ];
    if (transferenciaCooperadoAtiva) {
      tabs.push({ id: "receber", label: "Receber" });
    }
    tabs.push({ id: "extrato", label: "Extrato" });
    return tabs;
  }, [transferenciaCooperadoAtiva]);

  useSyncContaCoopValorReceberPilot(
    !v2HbOnly && contaCoopValorSync
      ? { ...contaCoopValorSync, initialDelayMs: VALOR_RECEBER_SYNC_DEFER_MS }
      : undefined
  );

  useEffect(() => {
    if (!pilotHbUi) return;
    try {
      router.prefetch("/minha-conta-coop/escanear");
    } catch {
      /* ignore */
    }
  }, [pilotHbUi, router]);

  useEffect(() => {
    const sync = () => setIsOffline(!navigator.onLine);
    sync();
    window.addEventListener("online", sync);
    window.addEventListener("offline", sync);
    return () => {
      window.removeEventListener("online", sync);
      window.removeEventListener("offline", sync);
    };
  }, []);

  const loadLedger = useCallback(
    async (opts?: { background?: boolean }) => {
      if (!cnpj || !hbApiCooperadoId) return;
      const cached = lerHbCreditLedgerPersistido(cnpj, hbApiCooperadoId);
      if (cached?.length) {
        setLedger(cached);
        setLedgerLoaded(true);
      }
      const showBlockingLoader = !cached?.length && !opts?.background;
      if (showBlockingLoader) setLedgerLoading(true);
      try {
        const lg = await fetchCreditLedger(cnpj, hbApiCooperadoId);
        setLedger(lg);
        setLedgerLoaded(true);
        gravarHbCreditLedgerPersistido(cnpj, hbApiCooperadoId, lg);
      } catch (e) {
        if (!cached?.length) {
          setError(e instanceof Error ? e.message : "Erro ao carregar extrato.");
        }
      } finally {
        if (showBlockingLoader) setLedgerLoading(false);
      }
    },
    [cnpj, hbApiCooperadoId]
  );

  const reload = useCallback(async (opts?: { background?: boolean }) => {
    if (!cnpj || !hbApiCooperadoId) return;
    const background = opts?.background ?? false;
    if (!background) setLoading(true);
    else setAccountRefreshing(true);
    if (!background) setLedgerLoaded(false);
    setError("");
    try {
      const acc = await fetchCreditAccount(cnpj, hbApiCooperadoId);
      const accObj = (acc.account as ContaCoopLimiteCooperado) ?? null;
      setAccount(accObj);
      setUpdatedAt(acc.updatedAt ?? null);
      setHasPin(Boolean(acc.hasPin));
      setPinResetPending(Boolean(acc.pinResetPending));
      gravarHbCreditAccountPersistido(cnpj, hbApiCooperadoId, {
        v: HB_CREDIT_ACCOUNT_STORAGE_VERSION,
        account: accObj,
        updatedAt: acc.updatedAt ?? null,
        hasPin: Boolean(acc.hasPin),
        pinResetPending: Boolean(acc.pinResetPending),
        savedAt: new Date().toISOString(),
      });
      notifyHbCreditAccountCacheUpdated();
      if (v2HbOnly) {
        setPlanoBrutoCents(acc.fichaPlanoBrutoCents ?? accObj?.manualValorBrutoCents ?? null);
        setHbV2ValorLiberadoCents(acc.hbV2ValorLiberadoCents ?? null);
      } else {
        setPlanoBrutoCents(null);
        setHbV2ValorLiberadoCents(null);
      }
    } catch (e) {
      if (!background) {
        setError(e instanceof Error ? e.message : "Erro ao carregar conta.");
      }
    } finally {
      setLoading(false);
      setAccountRefreshing(false);
      if (!auxEntrySignaledRef.current) {
        auxEntrySignaledRef.current = true;
        setAuxSyncEnabled(true);
        notifyHbCreditAccountLoaded();
      }
    }
  }, [cnpj, hbApiCooperadoId, v2HbOnly]);

  useEffect(() => {
    preloadAppData();
  }, []);

  useEffect(() => {
    if (!user || cnpj.length === 14) return;
    preloadAppData();
    let cancelled = false;
    void waitForAppDataWarm(12_000).then(() => {
      if (cancelled) return;
      const cnpjNow = resolveCooperadoHbCreditCnpjDigits(user, getData());
      if (cnpjNow.length === 14) return;
      if (!hbApiCooperadoId) {
        setLoading(false);
        setError(
          "Não foi possível abrir a HB Créditos: falta vínculo do seu login com o cooperado. Saia, entre de novo e use Atualizar na tela inicial."
        );
      }
    });
    const timer = window.setTimeout(() => {
      if (cancelled) return;
      const cid = resolveHbCreditApiCooperadoId(user, cooperadoId);
      const cnpjNow = resolveCooperadoHbCreditCnpjDigits(user, getData());
      if (!cid) {
        setLoading(false);
        setError(
          "Não foi possível abrir a HB Créditos: falta vínculo do seu login com o cooperado. Saia, entre de novo e use Atualizar na tela inicial."
        );
        return;
      }
      if (cnpjNow.length !== 14) {
        setLoading(false);
        setError(
          "Ainda não temos o CNPJ da cooperativa neste aparelho. Volte ao Início, toque em Atualizar e abra a HB Créditos de novo."
        );
      }
    }, 8_000);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [user, cooperadoId, hbApiCooperadoId, cnpj]);

  useEffect(() => {
    if (!cnpj || !hbApiCooperadoId) return;
    const cachedLedger = lerHbCreditLedgerPersistido(cnpj, hbApiCooperadoId);
    if (cachedLedger?.length) {
      setLedger(cachedLedger);
      setLedgerLoaded(true);
    }
    const snap =
      lerHbCreditAccountPersistido(cnpj, hbApiCooperadoId) ??
      lerHbCreditAccountPersistidoFlex(hbApiCooperadoId, cnpj) ??
      (cooperadoId && cooperadoId !== hbApiCooperadoId
        ? lerHbCreditAccountPersistido(cnpj, cooperadoId) ??
          lerHbCreditAccountPersistidoFlex(cooperadoId, cnpj)
        : null);
    let background = false;
    if (snap?.account) {
      const applied = aplicarHbCreditAccountPersistido(snap);
      setAccount(applied.account);
      setUpdatedAt(applied.updatedAt);
      setHasPin(applied.hasPin);
      setPinResetPending(applied.pinResetPending);
      setLoading(false);
      background = true;
      if (!auxEntrySignaledRef.current) {
        auxEntrySignaledRef.current = true;
        setAuxSyncEnabled(true);
        notifyHbCreditAccountLoaded();
      }
    }
    void reload({ background });
  }, [cnpj, hbApiCooperadoId, cooperadoId, reload]);

  useEffect(() => {
    const onLimiteSynced = () => {
      void reload({ background: true });
      void loadLedger({ background: true });
    };
    window.addEventListener(HB_CREDIT_LIMITE_SYNCED_EVENT, onLimiteSynced);
    return () => window.removeEventListener(HB_CREDIT_LIMITE_SYNCED_EVENT, onLimiteSynced);
  }, [reload, loadLedger]);

  useEffect(() => {
    if (!v2HbOnly) return;
    const onFicha = () => void reload({ background: true });
    window.addEventListener(HB_FICHA_PLANO_UPDATED_EVENT, onFicha);
    return () => window.removeEventListener(HB_FICHA_PLANO_UPDATED_EVENT, onFicha);
  }, [v2HbOnly, reload]);

  useHbCreditAccountRevisionPoll({
    cnpj,
    cooperadoId: hbApiCooperadoId ?? "",
    enabled: auxSyncEnabled && Boolean(cnpj && hbApiCooperadoId),
    onRevisionChange: () => {
      void reload({ background: true });
    },
  });

  useEffect(() => {
    if (!auxSyncEnabled || !cnpj || !hbApiCooperadoId) return;
    if (pilotHbUi) {
      const run = () => void loadLedger({ background: true });
      if (typeof requestIdleCallback === "function") {
        const id = requestIdleCallback(run, { timeout: 1_800 });
        return () => cancelIdleCallback(id);
      }
      const t = window.setTimeout(run, 400);
      return () => window.clearTimeout(t);
    }
    void loadLedger({ background: true });
  }, [auxSyncEnabled, cnpj, hbApiCooperadoId, loadLedger, pilotHbUi]);

  useEffect(() => {
    if (tab !== "extrato" || ledgerLoaded || ledgerLoading) return;
    if (!cnpj || !hbApiCooperadoId) return;
    void loadLedger();
  }, [tab, ledgerLoaded, ledgerLoading, cnpj, hbApiCooperadoId, loadLedger]);

  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === "visible") void reload({ background: true });
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [reload]);

  const processarQr = useCallback(
    (payload: string) => {
      if (!cnpj || !hbApiCooperadoId || !payload.trim()) return;
      setError("");
      setSuccess("");
      try {
        prepareAndOpenHbCreditPaymentFromQrScan(router, {
          cnpj,
          cooperadoId: hbApiCooperadoId,
          qrPayload: payload.trim(),
        });
      } catch (e) {
        setError(e instanceof Error ? e.message : "Código inválido ou expirado.");
      }
    },
    [cnpj, hbApiCooperadoId, router]
  );

  const salvarPin = async () => {
    if (!cnpj || !hbApiCooperadoId) return;
    setBusy(true);
    setError("");
    try {
      await setCreditFinancialPin(cnpj, hbApiCooperadoId, pinSetup);
      setHasPin(true);
      setPinResetPending(false);
      setPinSetup("");
      setSuccess("PIN cadastrado. Agora você pode pagar nos mercados parceiros.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Erro ao salvar PIN.");
    } finally {
      setBusy(false);
    }
  };

  const solicitarResetPin = async () => {
    if (!cnpj || !hbApiCooperadoId) return;
    const msg =
      "Solicitar reset do PIN de pagamento?\n\n" +
      "O responsável da cooperativa receberá o pedido em Conta Coop → Limites e precisará confirmar o reset. " +
      "Depois você cadastra um PIN novo aqui.";
    if (!window.confirm(msg)) return;

    setBusy(true);
    setError("");
    setSuccess("");
    try {
      const data = await requestCooperadoPinReset(cnpj, hbApiCooperadoId);
      setPinResetPending(true);
      setSuccess(data.message ?? "Solicitação enviada à cooperativa.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Erro ao solicitar reset do PIN.");
    } finally {
      setBusy(false);
    }
  };

  const handleCashbackParaReceber = async () => {
    if (!cnpj || !hbApiCooperadoId || !user || !data || !mesReferenciaReceber || busy || isOffline) return;
    const coopId = getUserCooperativaId(user, data);
    if (!coopId) return;
    if (cashbackJaNaFicha) {
      setError("Este cashback já está no valor a receber deste mês.");
      return;
    }
    const valorAvulsoId = `var_cb_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    setBusy(true);
    setError("");
    setSuccess("");
    try {
      const res = await convertCreditCashbackToReceivable({
        cnpj,
        cooperadoId: hbApiCooperadoId,
        mesReferencia: mesReferenciaReceber,
        valorAvulsoId,
      });
      const amountCents = res.amountCents ?? 0;
      if (amountCents <= 0 && !res.idempotent) throw new Error("Não há cashback disponível.");
      if (amountCents > 0 && !cashbackJaNaFicha) {
        updateData((d) =>
          criarValorAvulsoReceber(d, {
            id: valorAvulsoId,
            cooperativaId: coopId,
            cooperadoId: cooperadoId ?? hbApiCooperadoId,
            mesReferencia: mesReferenciaReceber,
            motivo: CASHBACK_HB_CREDITO_MOTIVO_AVULSO,
            valor: round2(amountCents / 100),
            responsavel: cooperadoNome || user.name,
          })
        );
        const d = getData();
        const cnpjSync = await resolveCooperativaCnpj(d, coopId, user);
        if (cnpjSync) {
          await pushOperacionalToCloud(cnpjSync, d, coopId, { authoritative: true });
        }
      }
      setSuccess(
        `${formatCentsBRL(amountCents)} somado ao valor a receber (${mesReferenciaReceber}). Histórico: ${CASHBACK_HB_CREDITO_MOTIVO_AVULSO}.`
      );
      await reload({ background: true });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Não foi possível somar o cashback.");
    } finally {
      setBusy(false);
    }
  };

  if (loading && !account && !error) {
    if (pilotHbUi) {
      return (
        <CooperadoHbCreditHubPilotChrome enabled>
          <HbCreditCooperadoLoadingShellPilot />
        </CooperadoHbCreditHubPilotChrome>
      );
    }
    return (
      <div className="mx-auto max-w-lg space-y-3 pb-8">
        <PageSkeleton />
        <p className="text-center text-xs text-gray-500">Carregando HB Créditos…</p>
      </div>
    );
  }

  if (!hbApiCooperadoId || cnpj.length !== 14) {
    return (
      <div className="mx-auto max-w-lg space-y-4 px-4 pb-8 pt-2">
        <AlertBanner variant="error" title="HB Créditos indisponível">
          {error ||
            "Seu login não está ligado ao cadastro do cooperado na nuvem. Desconecte, entre de novo e use Atualizar na tela inicial."}
        </AlertBanner>
      </div>
    );
  }

  const v2HbTotais =
    account && v2HbOnly
      ? hbCreditCooperadoInicioV2Totais(account, {
          brutoFichaPlanoCents: planoBrutoCents,
          valorLiberadoCents: hbV2ValorLiberadoCents,
        })
      : null;

  const saldoHb = account
    ? v2HbTotais
      ? v2HbTotais.saldoMercadoCents
      : normalizeHbPaymentLimiteDisponivel(account).valorDisponivelCents
    : 0;

  const mesLabelV2 = formatMesReferencia(getCurrentMesReferencia());
  const exibicaoFichaHb = v2HbTotais
    ? {
        brutoCents: v2HbTotais.brutoFichaCents,
        aReceberCents: v2HbTotais.aReceberCents,
        mesLabel: mesLabelV2,
      }
    : {
        brutoCents: 0,
        aReceberCents: Math.round(valorAReceberFicha.valor * 100),
        mesLabel: valorAReceberFicha.mesLabel,
      };
  const mostrarBlocoFichaHb = v2HbOnly
    ? exibicaoFichaHb.brutoCents > 0 || exibicaoFichaHb.aReceberCents > 0
    : exibicaoFichaHb.aReceberCents > 0;
  const baseManualCents = v2HbOnly ? account?.manualValorBrutoCents ?? 0 : 0;
  const mostrarBrutoFichaHb =
    v2HbOnly && exibicaoFichaHb.brutoCents > 0 && exibicaoFichaHb.brutoCents !== baseManualCents;
  const cashback = account?.cashbackDisponivelCents ?? 0;
  const podeLiberarCashback =
    cashback > 0 && !cashbackJaNaFicha && Boolean(mesReferenciaReceber) && !isOffline && !busy;
  const pagamentoBloqueado = !hasPin || account?.bloqueado || isOffline;

  const criarCobrancaCooperado = async () => {
    if (!cnpj || !hbApiCooperadoId) return;
    const amount = parseValorHbReais(valorReceberReais);
    if (!Number.isFinite(amount) || amount <= 0) {
      setError("Informe um valor válido.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const idempotencyKey =
        createReceberIdempotencyRef.current ??
        (createReceberIdempotencyRef.current =
          typeof crypto !== "undefined" && crypto.randomUUID
            ? `cr_${crypto.randomUUID()}`
            : `cr_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`);
      const res = await createCooperadoReceberIntent(amount, descricaoReceber.trim() || undefined, {
        idempotencyKey,
        receiverNome: cooperadoNome,
        cnpj,
        cooperadoId: hbApiCooperadoId,
      });
      createReceberIdempotencyRef.current = null;
      if (res.qrPayload && res.intent) {
        storeHbCreditCooperadoReceberDraft({
          v: 1,
          qrPayload: res.qrPayload,
          amountCents: res.intent.amountCents,
          descricao: res.intent.descricao,
          intentId: res.intent.id,
          expiresAt: res.intent.expiresAt,
          receiverNome: cooperadoNome,
        });
        setValorReceberReais("");
        setDescricaoReceber("");
        router.push("/minha-conta-coop/receber");
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Erro ao criar cobrança.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <CooperadoHbCreditHubPilotChrome enabled={pilotHbUi}>
    <div className={cn(hbCooperadoHubPage, "px-4")}>
      <header className="space-y-1 pt-1">
        <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-emerald-600">
          HB Créditos
        </p>
        <h1 className="text-2xl font-bold tracking-tight text-gray-900">
          Sua conta
        </h1>
        <p className="text-sm leading-relaxed text-gray-500">
          Pague no mercado com QR e PIN{transferenciaCooperadoAtiva ? ", ou receba de outro cooperado" : ""}.
        </p>
      </header>

      {error && <AlertBanner variant="error">{error}</AlertBanner>}
      {success && (
        <AlertBanner variant="info" title="Tudo certo">
          {success}
        </AlertBanner>
      )}
      {account?.bloqueado && (
        <AlertBanner variant="warning" title="Conta pausada">
          Pagamentos suspensos. Entre em contato com a cooperativa.
        </AlertBanner>
      )}
      {isOffline && (
        <div className="flex items-center gap-2 rounded-xl border border-gray-200 bg-gray-50 px-3 py-2 text-sm text-gray-600">
          <span className="h-2 w-2 shrink-0 rounded-full bg-amber-500" />
          Sem internet — valores podem estar desatualizados
        </div>
      )}

      <div className={hbCooperadoHeroCard}>
        <span className={hbCooperadoHeroGlow} aria-hidden />
        {accountRefreshing && (
          <span className="absolute right-4 top-4 z-10 rounded-full bg-white/15 px-2 py-0.5 text-[10px] font-medium text-green-50">
            Atualizando…
          </span>
        )}
        <p className="relative text-sm font-medium text-white/75">Disponível para pagar</p>
        <p className="relative mt-1 text-4xl font-bold tracking-tight tabular-nums sm:text-5xl">
          {formatCentsBRL(saldoHb)}
        </p>
        {(mostrarBlocoFichaHb || baseManualCents > 0) && (
          <div className="relative mt-4 space-y-2.5 rounded-2xl border border-white/20 bg-white/10 px-3 py-2.5">
            {baseManualCents > 0 && (
              <div>
                <p className="text-xs font-medium text-green-100">Base de cálculo cadastrada manualmente</p>
                <p className="text-base font-bold tabular-nums">{formatCentsBRL(baseManualCents)}</p>
                <p className="text-[11px] text-green-100/85">
                  Referência cadastrada pela cooperativa para calcular o limite do HB Créditos.
                </p>
              </div>
            )}
            {v2HbOnly && exibicaoFichaHb.brutoCents > 0 ? (
              <div className="space-y-2">
                {mostrarBrutoFichaHb && (
                <div>
                  <p className="text-xs font-medium text-green-100">Bruto da ficha HB</p>
                  <p className="text-base font-bold tabular-nums">{formatCentsBRL(exibicaoFichaHb.brutoCents)}</p>
                  <p className="text-[11px] text-green-100/85">
                    Mesmo valor lançado pelo responsável (entregas 1–5 − desconto).
                  </p>
                </div>
                )}
                {v2HbTotais && v2HbTotais.limiteLiberadoCents > 0 ? (
                  <div>
                    <p className="text-xs font-medium text-green-100">Valor liberado (HB Créditos)</p>
                    <p className="text-base font-bold tabular-nums">
                      {formatCentsBRL(v2HbTotais.limiteLiberadoCents)}
                    </p>
                    <p className="text-[11px] text-green-100/85">Percentual aplicado sobre o bruto da ficha.</p>
                  </div>
                ) : null}
              </div>
            ) : null}
            {exibicaoFichaHb.aReceberCents > 0 ? (
              <div>
                <p className="text-xs font-medium text-green-100">
                  {v2HbOnly ? "A receber (ficha HB)" : "Valor a receber (ficha)"}
                </p>
                <p className="text-lg font-bold tabular-nums">
                  {formatCentsBRL(exibicaoFichaHb.aReceberCents)}
                  {exibicaoFichaHb.mesLabel ? (
                    <span className="ml-2 text-sm font-medium text-green-100/90">
                      · {exibicaoFichaHb.mesLabel}
                    </span>
                  ) : null}
                </p>
              </div>
            ) : null}
            {saldoHb <= 0 && exibicaoFichaHb.brutoCents > 0 ? (
              <p className="text-xs text-green-100/90">
                A cooperativa ainda não liberou o percentual deste valor na aba Limites.
              </p>
            ) : null}
          </div>
        )}

        {cashback > 0 && (
          <div className="mt-4 flex flex-wrap items-center gap-2 rounded-2xl border border-white/15 bg-white/10 px-3 py-2.5">
            <div className="min-w-0 flex-1">
              <p className="text-xs font-medium text-green-100">Cashback acumulado</p>
              <p className="text-base font-bold">{formatCentsBRL(cashback)}</p>
            </div>
            <Button
              type="button"
              size="sm"
              variant="inverse"
              className="shrink-0"
              disabled={!podeLiberarCashback}
              title={
                cashbackJaNaFicha
                  ? "Cashback já somado ao valor a receber"
                  : !mesReferenciaReceber
                    ? "Aguardando mês de recebimento"
                    : "Somar cashback ao valor a receber"
              }
              onClick={() => void handleCashbackParaReceber()}
            >
              {cashbackJaNaFicha ? "Na ficha" : "Liberar na ficha"}
            </Button>
          </div>
        )}

        {updatedAt && (
          <p className="mt-4 text-[11px] text-green-200/75">
            Sincronizado {new Date(updatedAt).toLocaleString("pt-BR")}
          </p>
        )}
      </div>

      <ContaCoopSegmentTabs
        tabs={segmentTabs}
        active={tab}
        onChange={handleTabChange}
        variant="cooperado"
      />

      {tabEverOpened.inicio && (
        <div className={cn("space-y-4", tabPanelHidden("inicio"))}>
          {pilotHbUi && user?.id ? (
            <HbCreditCooperadoInicioPilot
              userId={user.id}
              darkHub={false}
              showIntro={hbIntroPendente}
              hasPin={hasPin}
              pinResetPending={pinResetPending}
              pagamentoBloqueado={pagamentoBloqueado}
              accountBlocked={Boolean(account?.bloqueado)}
              busy={busy}
              pinSetup={pinSetup}
              onPinSetupChange={setPinSetup}
              onSalvarPin={() => void salvarPin()}
              onSolicitarResetPin={solicitarResetPin}
              showReceber={transferenciaCooperadoAtiva}
              ledgerPreview={ledger.slice(0, 3)}
              ledgerLoading={ledgerLoading && !ledger.length}
              onTabPagar={() => handleTabChange("pagar")}
              onTabReceber={() => handleTabChange("receber")}
              onTabExtrato={() => handleTabChange("extrato")}
              onEscanearQr={() => router.push("/minha-conta-coop/escanear")}
            />
          ) : !hasPin ? (
            <Card className="space-y-3 border-amber-200 bg-amber-50/40 !p-4">
              <div>
                <h3 className="font-semibold text-gray-900">Crie seu PIN de pagamento</h3>
                <p className="mt-1 text-sm text-gray-600">
                  Você precisa de um PIN numérico para autorizar compras nos mercados.
                </p>
              </div>
              <div>
                <Label>PIN ({FINANCIAL_PIN_MIN_LENGTH} a 8 dígitos)</Label>
                <Input
                  type="password"
                  inputMode="numeric"
                  autoComplete="off"
                  value={pinSetup}
                  onChange={(e) => setPinSetup(e.target.value.replace(/\D/g, ""))}
                  maxLength={8}
                  className="mt-1 text-lg tracking-widest"
                  placeholder="••••"
                />
              </div>
              <Button
                className="w-full"
                onClick={salvarPin}
                disabled={busy || pinSetup.length < FINANCIAL_PIN_MIN_LENGTH}
              >
                Cadastrar PIN
              </Button>
              {pinResetPending && (
                <p className="text-sm text-cyan-800 bg-cyan-50 border border-cyan-200 rounded-lg px-3 py-2">
                  Solicitação de reset enviada. Aguarde o responsável em Conta Coop → Limites.
                </p>
              )}
            </Card>
          ) : (
            <>
              <Button
                size="lg"
                className={cn("w-full", hbCooperadoPrimaryBtn)}
                onClick={() => router.push("/minha-conta-coop/escanear")}
                disabled={account?.bloqueado}
              >
                Pagar com QR Code
              </Button>
              {pinResetPending ? (
                <p className="text-sm text-cyan-800 bg-cyan-50 border border-cyan-200 rounded-lg px-3 py-2">
                  Solicitação de reset enviada. Aguarde o responsável da cooperativa em Conta Coop → Limites.
                </p>
              ) : (
                <Button variant="secondary" className="w-full" onClick={() => void solicitarResetPin()} disabled={busy}>
                  Esqueci meu PIN — solicitar reset
                </Button>
              )}
            </>
          )}
        </div>
      )}

      {transferenciaCooperadoAtiva && tabEverOpened.receber && (
        <div className={cn("space-y-4", tabPanelHidden("receber"))}>
          <Card className="space-y-4 !p-5">
            <div>
              <h3 className="font-semibold text-gray-900">Receber de outro cooperado</h3>
              <p className="mt-1 text-sm text-gray-600">
                Gere um QR para outro cooperado transferir saldo HB para você.
              </p>
            </div>
            <div>
              <Label htmlFor="coop-receber-valor">Valor (R$)</Label>
              <Input
                id="coop-receber-valor"
                inputMode="decimal"
                placeholder="0,00"
                value={valorReceberReais}
                onChange={(e) => setValorReceberReais(e.target.value)}
                className="mt-1 text-lg"
                disabled={busy || isOffline || account?.bloqueado}
              />
            </div>
            <div>
              <Label htmlFor="coop-receber-descricao">Descrição (opcional)</Label>
              <Input
                id="coop-receber-descricao"
                value={descricaoReceber}
                onChange={(e) => setDescricaoReceber(e.target.value)}
                maxLength={120}
                className="mt-1"
                disabled={busy || isOffline || account?.bloqueado}
              />
            </div>
            <Button
              className="w-full"
              size="lg"
              onClick={() => void criarCobrancaCooperado()}
              disabled={busy || isOffline || account?.bloqueado || !valorReceberReais.trim()}
            >
              Gerar QR para receber
            </Button>
          </Card>
        </div>
      )}

      {tabEverOpened.pagar && (
        <div className={cn("space-y-4", tabPanelHidden("pagar"))}>
          {!hasPin ? (
            <Card className="!p-5 text-center text-sm text-gray-600">
              Cadastre seu PIN na aba Início antes de pagar.
              <Button variant="secondary" className="mt-3 w-full" onClick={() => handleTabChange("inicio")}>
                Ir para Início
              </Button>
            </Card>
          ) : (
            <Card className="space-y-4 !p-5">
              <div className="text-center space-y-2">
                <p className="text-sm text-gray-600">Escaneie o QR Code gerado no mercado parceiro.</p>
                <Button
                  size="lg"
                  className={cn("w-full", hbCooperadoPrimaryBtn)}
                  onClick={() => router.push("/minha-conta-coop/escanear")}
                  disabled={pagamentoBloqueado || busy}
                >
                  Escanear QR Code
                </Button>
              </div>

              <button
                type="button"
                className="w-full text-center text-sm font-medium text-green-700 underline-offset-2 hover:underline"
                onClick={() => setShowManualQr((v) => !v)}
              >
                {showManualQr ? "Ocultar colar código" : "Colar código manualmente"}
              </button>

              {showManualQr && (
                <div className="space-y-3 border-t border-gray-100 pt-4">
                  <Label>Código do QR (hb-credit://…)</Label>
                  <Input
                    value={qrInput}
                    onChange={(e) => setQrInput(e.target.value)}
                    placeholder="hb-credit://pay/..."
                  />
                  <Button
                    className="w-full"
                    onClick={() => void processarQr(qrInput)}
                    disabled={busy || pagamentoBloqueado || !qrInput.trim()}
                  >
                    Continuar para pagamento
                  </Button>
                </div>
              )}
            </Card>
          )}
        </div>
      )}

      {tabEverOpened.extrato && (
        <div className={tabPanelHidden("extrato")}>
        <Card className="!p-0 overflow-hidden">
          <div className="border-b border-gray-100 px-5 py-4">
            <h3 className="font-semibold text-gray-900">Movimentações</h3>
            <p className="text-xs text-gray-500">Pagamentos e ajustes do seu crédito</p>
          </div>
          {ledgerLoading && !ledger.length ? (
            <div className="px-5 py-10">
              <PageSkeleton />
            </div>
          ) : (
          <div className="divide-y divide-gray-100">
            {ledger.map((entry) => (
              <div key={entry.id} className="flex items-center justify-between gap-3 px-5 py-4">
                <div className="min-w-0">
                  <p className="font-medium text-gray-900">{formatLedgerEntryLabel(entry)}</p>
                  <p className="text-xs text-gray-500">{new Date(entry.createdAt).toLocaleString("pt-BR")}</p>
                  {entry.memo && String(entry.tipo) !== "PAYMENT" && (
                    <p className="truncate text-xs text-gray-400">{entry.memo}</p>
                  )}
                  {entry.memo && String(entry.tipo) === "PAYMENT" && !/^\d+$/.test(entry.memo.trim()) && (
                    <p className="truncate text-xs text-gray-400">{entry.memo}</p>
                  )}
                </div>
                <p
                  className={cn(
                    "shrink-0 text-base font-semibold tabular-nums",
                    entry.amountCents < 0 ? "text-red-600" : "text-green-700"
                  )}
                >
                  {formatCentsBRL(entry.amountCents)}
                </p>
              </div>
            ))}
            {!ledger.length && (
              <p className="px-5 py-10 text-center text-sm text-gray-500">Nenhuma movimentação ainda.</p>
            )}
          </div>
          )}
        </Card>
        </div>
      )}
    </div>
    </CooperadoHbCreditHubPilotChrome>
  );
}
