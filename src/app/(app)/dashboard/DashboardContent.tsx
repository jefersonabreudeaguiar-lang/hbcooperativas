"use client";

import {
  useCallback,
  useDeferredValue,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  startTransition,
} from "react";
import type { AppData, User } from "@/types";
import Link from "next/link";
import dynamic from "next/dynamic";
import { usePathname, useRouter } from "next/navigation";
import {
  useAppDataSelector,
  useAppDataSelectorWhenActive,
  useAppDataReady,
  useAppDataDomainsRevisionWhenActive,
  useAppDataSelectorForDomainsWhenActive,
} from "@/hooks/useAppData";
import { useCooperadoTabPanelActive } from "@/hooks/useCooperadoTabPanelActive";
import { setCooperadoOptimisticTab } from "@/lib/performance/cooperadoOptimisticTabNavigation";
import { cooperadoTabWarmOnPointerDown } from "@/lib/performance/cooperadoTabPointerWarmup";
import type { AppDataNotifyDomain } from "@/lib/performance/appDataDomainNotify";
import { getData, getDataRevision, isAppDataWarm, preloadAppData } from "@/services/dataStore";
import { dismissCooperadoBootShell } from "@/lib/performance/cooperadoBootShell";
import {
  cooperadoGaDispatchPrimeiraCargaSilenciosa,
  scheduleCooperadoGaPrimeiraCargaSilenciosa,
} from "@/lib/cooperado/cooperadoGaColdBootstrap";
import { markCooperadoInicioAberturaQuiescence } from "@/lib/cooperado/cooperadoInicioAberturaQuiescence";
import { useCooperadoInicioAberturaQuiescenceActive } from "@/hooks/useCooperadoInicioAberturaQuiescenceActive";
import { peekStaffGestaoLastGood } from "@/lib/staff/staffGestaoSnapshotGuard";
import {
  staffGestaoAppDataParaPainel,
  escolherStaffGestaoSnapshotParaLeitura,
  staffGestaoPainelDataRevisionToken,
} from "@/lib/staff/staffGestaoPainelLeitura";
import { useAuth } from "@/modules/auth/AuthProvider";
import { ExtratoAnualInicio } from "@/components/cooperado/ExtratoAnualInicio";
import { evaluateResponsavelPainelAbertura } from "@/lib/responsavel/responsavelPainelContrato";
import { cooperadoSessaoNuncaPainelGestaoMobile } from "@/lib/responsavel/responsavelIdentidade";
import { canAccessPainelResponsavelSession } from "@/lib/security/responsavelPanelAccess";
import { shouldRenderStaffPainelUi } from "@/lib/staffNavigationUser";
import { isMobileCooperativaApp } from "@/lib/mobileExperience";
import { usePainelResponsavelMobilePref } from "@/hooks/usePainelResponsavelMobilePref";
import { StatCard } from "@/components/ui/Card";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { AlertBanner } from "@/components/ui/AlertBanner";
import {
  CooperadoInicioAssinaturaOnboardingLive,
  CooperadoInicioCooperadoLiveRoot,
  CooperadoInicioOláTitulo,
} from "@/components/cooperado/CooperadoInicioCooperadoLiveLeaf";
import { CooperadoMensalidadesPagarPanel } from "@/components/cooperado/CooperadoMensalidadesPagarPanel";
import { ValoresAvulsosDashboardCard } from "@/components/ficha/ValoresAvulsosReceberPanel";
import { V2HbOnlyDashboardRedirect } from "@/components/product/V2HbOnlyDashboardRedirect";
import { isV2HbOnlyClient } from "@/lib/product/v2HbOnly";
import { cooperadoEnvioFotosEntregaEnabled } from "@/lib/cooperado/cooperadoEnvioFotosEntrega";
import { getAdminStatsCached } from "@/services/dashboardService";
import { requestAdminStatsFromWorker } from "@/services/adminStatsWorkerClient";
import { isRqlAdminStatsWorkerEnabled } from "@/lib/performance/rqlAdminStats85";
import type { AdminDashboardStats } from "@/services/dashboardService";
import type { FilaDoDiaItem } from "@/services/filaDoDiaService";
import { getFilaDoDiaCached } from "@/services/filaDoDiaService";
import { FilaDoDiaPanel } from "@/components/dashboard/FilaDoDiaPanel";
const CooperadoHbCreditResumoCard = dynamic(
  () =>
    import("@/components/hb-credit/CooperadoHbCreditResumoCard").then(
      (m) => m.CooperadoHbCreditResumoCard
    ),
  { ssr: false, loading: () => null }
);
import { useHbCreditEnabled } from "@/hooks/useHbCreditEnabled";
import { useReconciliarLivroCaixaGestao } from "@/hooks/useReconciliarLivroCaixaGestao";
import { StaffPainelSafeRoot } from "@/components/responsavel/StaffPainelSafeRoot";
import { bicCentralMesPrincipalQuantoVouReceber } from "@/services/bicLeituraCentralCooperado";
import { resolverCooperadoIdCanonico } from "@/services/cooperadoCloudService";
import { cooperadoLeituraFinanceiraExibicao } from "@/lib/cooperado/cooperadoLeituraFinanceiraExibicao";
import { cooperadoFinanceiroDesatualizado } from "@/services/fichaSyncGuard";
import {
  requestCooperadoFinanceiroRecoverySync,
  requestVotacaoOperacionalSync,
} from "@/services/syncRequest";
import { cooperadoGaExibicaoZeradaPrecisaRecoveryNuvem } from "@/lib/cooperado/cooperadoGaExibicaoFinanceiraRecovery";
import { useSyncStatus } from "@/components/sync/CooperativaSyncProvider";
import { staffGestaoHydrateIncompleto } from "@/lib/staff/staffOperacionalColdHydrate";
import { syncOperacionalFromCloud } from "@/services/cooperativaSyncCloudService";
import { syncNotasPedidoFromCloudStaffCoalesced } from "@/lib/performance/staffNotasPullCoordinator";
import { getRelatorioLancamentosEmAbertoResponsavel } from "@/services/responsavelPainelIndex";
import { useCooperadoFluxoPadrao } from "@/hooks/useCooperadoFluxoPadrao";
import { useCooperadoInicioValorReceberCardState } from "@/hooks/useCooperadoInicioValorReceberCardState";
import { useHbV2InicioValorReceberCard } from "@/hooks/useHbV2InicioValorReceberCard";
import { AvisosInicioSection } from "@/components/comunicado/AvisosInicioSection";
import { PrestacaoContasDashboardBanner } from "@/components/prestacao/PrestacaoContasDashboardBanner";
import { getComunicadosCooperado } from "@/services/comunicadoService";
import { useAvisosCooperado } from "@/hooks/useAvisosCooperado";
import { prestacaoExigeAtencaoCooperado, prestacoesAtivasCooperado } from "@/services/prestacaoContasService";
import { secureApiFetch } from "@/lib/security/clientSession";
import type { PrestacaoContas } from "@/types";
import { InicioResolvidosPanel } from "@/components/cooperado/InicioResolvidosPanel";
import {
  resumoAssinaturaCadastroApp,
} from "@/services/cooperadoAssinaturaService";
import { VotacaoPautasInicioPanel } from "@/components/votacao/VotacaoPautasInicioPanel";
import { VotacaoResultadoPanel } from "@/components/votacao/VotacaoResultadoPanel";
import { bicCentralBuildValorExibicaoCooperadoOpts } from "@/services/bicLeituraCentralFicha";
import { useSyncContaCoopValorReceberPilot } from "@/hooks/useSyncContaCoopValorReceberPilot";
import { useContaCoopDescontosRevisionWhenLive } from "@/hooks/useContaCoopDescontosRevision";
import { formatCurrency, formatMesReferencia, getCurrentMesReferencia } from "@/utils/format";
import { getUserCooperativaId, getUserCooperativaNome, normalizeCnpj, resolveGestaoCooperativaId } from "@/utils/cooperativa";
import { Camera, Wallet, ClipboardList, Users, Vote, Download, PenLine } from "lucide-react";
import { usePermissions } from "@/hooks/usePermissions";
import { resumoInstalacaoApp } from "@/services/cooperadoAppInstallService";
import { PageSkeleton } from "@/components/ui/PageSkeleton";
import {
  appLocalResumeReady,
  cooperadoInstantShellReady,
  cooperadoLocalResumeReady,
  isCooperadoInstantResumeEnabled,
  isCooperadoManualOperacionalSync,
  shouldSkipCooperadoSecondaryMountSync,
} from "@/lib/performance/cooperadoColdStart";
import { warmupCooperadoFinanceiroTabChunk } from "@/lib/performance/cooperadoFinanceiroTabWarmup";
import { RestoreOperacionalPanel } from "@/components/sync/RestoreOperacionalPanel";
import {
  isStaffPrimeiroDiaContratosVazio,
  isStaffPrimeiroDiaInicio,
  shouldShowStaffPrimeiroDiaCobranca,
  shouldShowStaffPrimeiroDiaConviteCooperado,
  shouldShowStaffPrimeiroDiaSenhaCadastro,
  STAFF_PRIMEIRO_DIA_COBRANCA_TEXTO,
  STAFF_PRIMEIRO_DIA_COBRANCA_TITULO,
  STAFF_PRIMEIRO_DIA_CONTRATOS_HREF,
  STAFF_PRIMEIRO_DIA_CONTRATOS_TEXTO,
  STAFF_PRIMEIRO_DIA_CONTRATOS_TITULO,
  STAFF_PRIMEIRO_DIA_CONVITE_HREF,
  STAFF_PRIMEIRO_DIA_CONVITE_TEXTO,
  STAFF_PRIMEIRO_DIA_CONVITE_TITULO,
  STAFF_PRIMEIRO_DIA_INICIO_TEXTO,
  STAFF_PRIMEIRO_DIA_INICIO_TITULO,
  STAFF_PRIMEIRO_DIA_SENHA_HREF,
  STAFF_PRIMEIRO_DIA_SENHA_TEXTO,
  STAFF_PRIMEIRO_DIA_SENHA_TITULO,
} from "@/lib/staff/staffPrimeiroDiaContratos";
import { CooperadoInicioValorReceberCard } from "@/components/cooperado/CooperadoInicioValorReceberCard";
import { CooperadoInicioSafeRoot } from "@/components/cooperado/CooperadoInicioSafeRoot";
import {
  COOPERADO_PWA_LEVE_UI_SNAPSHOT_REFRESH_EVENT,
  isCooperadoPwaMobileLeveUi,
} from "@/lib/cooperado/cooperadoPwaLeveUi";
import {
  buildCooperadoPwaInicioDashboardView,
  persistirCooperadoPwaInicioDashboardSnapshot,
  type CooperadoPwaInicioDashboardView,
} from "@/lib/cooperado/cooperadoPwaInicioDashboardSnapshot";
import { cooperadoPwaInstantPaintReady, lerCooperadoPwaInicioDashboardViewForResume } from "@/lib/cooperado/cooperadoPwaInstantResume";
import {
  cooperadoPwaUiSubscribesAppData,
  isCooperadoPwaMessengerMode,
} from "@/lib/cooperado/cooperadoPwaMessengerMode";
import { isCooperadoAppUser } from "@/permissions";
import { getSession } from "@/services/dataStore";
import { cooperadoGaInicioSomenteCasca, isCooperadoMobileGaPromoted } from "@/lib/cooperado/cooperadoMobilePilot";
import { isCooperadoJefersonSomenteAtualizarPilot } from "@/lib/cooperado/cooperadoJefersonSomenteAtualizarPilot";
import {
  isCooperadoJefersonRebuildInicioAtivo,
  shouldRenderCooperadoJefersonRebuildShell,
} from "@/lib/cooperado/cooperadoJefersonRebuildPilot";
import { CooperadoJefersonRebuildTabCorpo } from "@/components/cooperado/CooperadoJefersonRebuildTabCorpo";
import { CooperadoJefersonRebuildInicioPage } from "@/components/cooperado/CooperadoJefersonRebuildInicioPage";
import { cooperadoMobilePilotSnapshotFirstInicio } from "@/lib/cooperado/cooperadoMobilePilotPerf";
import {
  scheduleCooperadoHbCreditLimiteAndAccountWarmup,
  scheduleCooperadoPilotHbCreditRouteWarmup,
} from "@/lib/cooperado/cooperadoMobilePilotHbCreditWarmup";
import { resolveCooperadoHbCreditCnpjDigits } from "@/lib/hb-credit/resolveCooperadoHbCreditCnpj";
import type { HbCreditFlagState } from "@/hooks/useHbCreditEnabled";

const DASHBOARD_INICIO_DOMAINS: AppDataNotifyDomain[] = ["shell", "notas", "financeiro", "operacional"];

function CooperadoHbCreditInicioSection({
  hbCredit,
  cnpjDigits,
}: {
  hbCredit: HbCreditFlagState;
  cnpjDigits: string;
}) {
  if (!hbCredit.navEnabled) return null;
  return <CooperadoHbCreditResumoCard cnpj={cnpjDigits.length === 14 ? cnpjDigits : ""} />;
}

function contaCoopValorReceberPilotOptsFromData(
  data: AppData | null,
  user: Omit<User, "password"> | null | undefined,
  apresentacaoConsolidada: boolean
) {
  if (!data || !user?.cooperadoId) return null;
  const coopId = getUserCooperativaId(user, data);
  if (!coopId) return null;
  const cooperadoId = resolverCooperadoIdCanonico(data, user.cooperadoId, coopId);
  const paridade = cooperadoLeituraFinanceiraExibicao(data, cooperadoId, coopId, {
    apresentacaoConsolidada,
  });
  const mesHb =
    paridade.mesesResumo[paridade.mesesResumo.length - 1] ??
    paridade.mesesResumo[0] ??
    bicCentralMesPrincipalQuantoVouReceber(data, cooperadoId, coopId, { apresentacaoConsolidada });
  const exibicaoOpts = bicCentralBuildValorExibicaoCooperadoOpts(data, cooperadoId, mesHb, coopId);
  return {
    cooperadoId,
    mesReferencia: exibicaoOpts.mesReferencia,
    cooperativaId: coopId,
    cooperadoNome: exibicaoOpts.cooperadoNome,
  };
}

function EnviarFotoEntregaInicioCard({ onEnviar }: { onEnviar: () => void }) {
  return (
    <div className="bg-white border-2 border-green-200 rounded-2xl p-6 flex flex-col justify-between">
      <div>
        <Camera size={28} className="text-green-700 mb-3" />
        <p className="font-semibold text-gray-900">Registrar entrega na escola</p>
        <p className="text-sm text-gray-500 mt-1">Tire foto do pedido assinado e envie para a cooperativa.</p>
      </div>
      <Button type="button" className="mt-4 w-full" size="lg" onClick={onEnviar}>
        Enviar foto da entrega
      </Button>
    </div>
  );
}

function CooperadoMuralInicio() {
  const { user, coopId, cooperadoId } = usePermissions();
  const tabActive = useCooperadoTabPanelActive("/dashboard");
  const titularId = user?.cooperadoId ?? cooperadoId;
  const userId = user?.id;
  const avisosNuvem = useAvisosCooperado(userId, tabActive && Boolean(titularId));
  const [prestacoesNuvem, setPrestacoesNuvem] = useState<{
    sessionUserId: string;
    prestacoes: PrestacaoContas[];
  } | null>(null);
  useEffect(() => {
    if (!tabActive || !userId || !titularId) return;
    const controller = new AbortController();
    let pendente = false;
    async function atualizarPrestacoes() {
      if (pendente || document.hidden) return;
      pendente = true;
      try {
        const response = await secureApiFetch("/api/cooperado/prestacoes-pendentes", {
          cache: "no-store", signal: controller.signal,
        });
        if (!response.ok) return;
        const result = await response.json() as NonNullable<typeof prestacoesNuvem>;
        if (!controller.signal.aborted && result.sessionUserId === userId && Array.isArray(result.prestacoes)) {
          setPrestacoesNuvem(result);
        }
      } catch {
        // A leitura local continua disponível durante a reconexão.
      } finally {
        pendente = false;
      }
    }
    void atualizarPrestacoes();
    window.addEventListener("focus", atualizarPrestacoes);
    window.addEventListener("online", atualizarPrestacoes);
    return () => {
      controller.abort();
      window.removeEventListener("focus", atualizarPrestacoes);
      window.removeEventListener("online", atualizarPrestacoes);
    };
  }, [tabActive, userId, titularId, coopId]);
  const mural = useAppDataSelectorForDomainsWhenActive(
    tabActive && Boolean(coopId && titularId),
    ["operacional", "shell"],
    (data) => {
      if (!coopId || !titularId) return null;
      return {
        avisos: getComunicadosCooperado(data, coopId, cooperadoId ?? titularId).filter((aviso) => !aviso.virtual),
        prestacoes: prestacoesAtivasCooperado(data, titularId, coopId).filter(prestacaoExigeAtencaoCooperado),
      };
    },
    [coopId, cooperadoId, titularId]
  );

  const avisosMural = avisosNuvem ?? mural?.avisos ?? [];
  const avisos = avisosMural.length;
  const prestacoes = prestacoesNuvem && prestacoesNuvem.sessionUserId === userId
    ? prestacoesNuvem.prestacoes : mural?.prestacoes ?? [];
  const pendencias = prestacoes.length;

  return (
    <section aria-label="Mural da cooperativa" className="mt-6 max-w-3xl space-y-3">
      <nav aria-label="Atalhos do mural" className="grid grid-cols-2 gap-2 sm:gap-3">
        <Link href="/comunicados" className="flex flex-col gap-1 rounded-xl border border-green-200 bg-white px-3 py-3 text-sm font-semibold text-green-900 hover:bg-green-50">
          <span>Avisos</span>
          {avisos > 0 && (
            <span className="w-fit rounded-full bg-amber-100 px-2 py-0.5 text-xs text-amber-950">
              {avisos === 1 ? "1 aviso disponível" : `${avisos} avisos disponíveis`}
            </span>
          )}
        </Link>
        <Link href="/prestacao-contas" className="flex flex-col gap-1 rounded-xl border border-green-200 bg-white px-3 py-3 text-sm font-semibold text-green-900 hover:bg-green-50">
          <span>Prestação de contas</span>
          {pendencias > 0 && (
            <span className="w-fit rounded-full bg-violet-100 px-2 py-0.5 text-xs text-violet-950">
              {pendencias === 1 ? "1 prestação pendente" : `${pendencias} prestações pendentes`}
            </span>
          )}
        </Link>
      </nav>
      <AvisosInicioSection comunicados={avisosMural} hideWhenEmpty />
      {prestacoes.map((prestacao) => <PrestacaoContasDashboardBanner key={prestacao.id} prestacao={prestacao} />)}
    </section>
  );
}

function CooperadoDashboard() {
  const { user } = useAuth();
  const cnpj = normalizeCnpj(user?.cooperativaCnpj ?? "");
  const avisoExtrato = user?.role === "cooperado" && cnpj.length === 14
    ? <ExtratoAnualInicio key={`${cnpj}:${user.id}`} cnpj={cnpj} /> : null;
  if (user && shouldRenderCooperadoJefersonRebuildShell("inicio", user)) {
    return (
      <CooperadoInicioSafeRoot>
        {avisoExtrato}
        <CooperadoJefersonRebuildTabCorpo tab="inicio" user={user} />
        <CooperadoMuralInicio />
      </CooperadoInicioSafeRoot>
    );
  }
  if (user && isCooperadoJefersonRebuildInicioAtivo(user)) {
    return (
      <CooperadoInicioSafeRoot>
        {avisoExtrato}
        <CooperadoJefersonRebuildInicioPage user={user} />
        <CooperadoMuralInicio />
      </CooperadoInicioSafeRoot>
    );
  }
  return (
    <>
      {avisoExtrato}
      <CooperadoDashboardMain />
      <CooperadoMuralInicio />
    </>
  );
}

function CooperadoDashboardMain() {
  const tabActive = useCooperadoTabPanelActive("/dashboard");
  const v2HbOnly = isV2HbOnlyClient();
  const messenger = isCooperadoPwaMessengerMode();
  const inicioPwaLeve = isCooperadoPwaMobileLeveUi();
  const appDataUiOn = cooperadoPwaUiSubscribesAppData() && tabActive;
  const { user } = useAuth();
  const cooperadoMotorAoVivo = user?.role === "cooperado" && isCooperadoMobileGaPromoted(user);
  const gaInicioSomenteCasca = cooperadoGaInicioSomenteCasca(user);
  /** GA: card e casca leves primeiro; viewLive em idle substitui sem motor pesado na thread principal. */
  const inicioSnapshotFirst =
    inicioPwaLeve || cooperadoMobilePilotSnapshotFirstInicio(user);

  const inicioAberturaQuiet = useCooperadoInicioAberturaQuiescenceActive();
  useLayoutEffect(() => {
    if (user?.role !== "cooperado") return;
    markCooperadoInicioAberturaQuiescence();
  }, [user?.id, user?.role]);

  useEffect(() => {
    if (!user || user.role !== "cooperado") return;
    if (isCooperadoJefersonSomenteAtualizarPilot(user)) return;
    const runBackground = () => {
      if (!isAppDataWarm()) preloadAppData();
      if (!gaInicioSomenteCasca) {
        scheduleCooperadoGaPrimeiraCargaSilenciosa(user);
        if (cooperadoGaExibicaoZeradaPrecisaRecoveryNuvem(user)) {
          cooperadoGaDispatchPrimeiraCargaSilenciosa(user, { allowRepeat: true });
        }
      }
    };
    if (typeof requestIdleCallback !== "undefined") {
      const id = requestIdleCallback(runBackground, { timeout: 5_000 });
      return () => cancelIdleCallback(id);
    }
    const t = window.setTimeout(runBackground, 800);
    return () => window.clearTimeout(t);
  }, [user?.id, user?.role, gaInicioSomenteCasca]);

  const router = useRouter();
  const envioFotosHabilitado = cooperadoEnvioFotosEntregaEnabled();
  const irEnviarFotoEntrega = useCallback(() => {
    if (!cooperadoEnvioFotosEntregaEnabled()) return;
    setCooperadoOptimisticTab("/notas-pedido");
    cooperadoTabWarmOnPointerDown("/notas-pedido");
    startTransition(() => {
      router.push("/notas-pedido?anexar=1");
    });
  }, [router]);
  const hbCredit = useHbCreditEnabled(user);
  const appDataReady = useAppDataReady();
  const cnpjHbDigits = useMemo(
    () => resolveCooperadoHbCreditCnpjDigits(user),
    [user?.id, user?.cooperativaId, user?.cooperativaCnpj, appDataReady]
  );
  const { syncingForUi, lastSyncedAt } = useSyncStatus();
  const fluxo = useCooperadoFluxoPadrao();
  const { apresentacaoConsolidada, carregandoValoresFinanceiros } = fluxo;
  const recoverySyncRef = useRef(false);
  const hbDescontosRevision = useContaCoopDescontosRevisionWhenLive(appDataUiOn);

  const financeiroAusente = useAppDataSelectorForDomainsWhenActive(
    appDataUiOn,
    DASHBOARD_INICIO_DOMAINS,
    (data) => {
      if (!data || !user?.cooperadoId) return false;
      const coopId = getUserCooperativaId(user, data);
      if (!coopId) return false;
      const cooperadoId = resolverCooperadoIdCanonico(data, user.cooperadoId, coopId);
      return cooperadoFinanceiroDesatualizado(data, cooperadoId, coopId);
    },
    [user?.id, user?.cooperadoId, user?.cooperativaId, hbDescontosRevision]
  );

  useEffect(() => {
    recoverySyncRef.current = false;
  }, [user?.id]);

  useEffect(() => {
    const warm = () => warmupCooperadoFinanceiroTabChunk();
    if (!inicioSnapshotFirst && !cooperadoMotorAoVivo) {
      warm();
      return;
    }
    if (typeof requestIdleCallback === "function") {
      const id = requestIdleCallback(warm, { timeout: 1_500 });
      return () => cancelIdleCallback(id);
    }
    const t = window.setTimeout(warm, 200);
    return () => window.clearTimeout(t);
  }, [inicioSnapshotFirst, cooperadoMotorAoVivo]);

  useEffect(() => {
    if (!hbCredit.navEnabled || !user) return;
    const run = () => scheduleCooperadoPilotHbCreditRouteWarmup(user, (href) => router.prefetch(href));
    if (typeof requestIdleCallback !== "undefined") {
      const id = requestIdleCallback(run, { timeout: 6_000 });
      return () => cancelIdleCallback(id);
    }
    const t = window.setTimeout(run, 1_500);
    return () => window.clearTimeout(t);
  }, [hbCredit.navEnabled, user?.id, router]);

  useEffect(() => {
    if (!hbCredit.navEnabled || !user || user.role !== "cooperado") return;
    const run = () => scheduleCooperadoHbCreditLimiteAndAccountWarmup(user);
    if (typeof requestIdleCallback !== "undefined") {
      const id = requestIdleCallback(run, { timeout: 8_000 });
      return () => cancelIdleCallback(id);
    }
    const t = window.setTimeout(run, 2_000);
    return () => window.clearTimeout(t);
  }, [hbCredit.navEnabled, user?.id, user?.cooperadoId]);

  useEffect(() => {
    if (messenger || isCooperadoManualOperacionalSync()) return;
    if (user && isCooperadoJefersonSomenteAtualizarPilot(user)) return;
    if (!user?.cooperadoId || typeof navigator === "undefined" || !navigator.onLine) return;
    if (shouldSkipCooperadoSecondaryMountSync()) return;
    requestVotacaoOperacionalSync();
  }, [messenger, user?.id, user?.cooperadoId, user]);

  useEffect(() => {
    if (user && isCooperadoJefersonSomenteAtualizarPilot(user)) return;
    if (
      !financeiroAusente ||
      recoverySyncRef.current ||
      typeof navigator === "undefined" ||
      !navigator.onLine
    ) {
      return;
    }
    if (user && isCooperadoMobileGaPromoted(user) && !cooperadoGaExibicaoZeradaPrecisaRecoveryNuvem(user)) {
      return;
    }
    recoverySyncRef.current = true;
    requestCooperadoFinanceiroRecoverySync();
    scheduleCooperadoGaPrimeiraCargaSilenciosa(user ?? undefined);
  }, [financeiroAusente, user?.id, user?.role, user]);

  const contaCoopSync = useAppDataSelectorForDomainsWhenActive(
    appDataUiOn && hbCredit.navEnabled,
    DASHBOARD_INICIO_DOMAINS,
    (data) => contaCoopValorReceberPilotOptsFromData(data, user, apresentacaoConsolidada),
    [hbCredit.navEnabled, user?.id, user?.cooperadoId, user?.cooperativaId, hbDescontosRevision, apresentacaoConsolidada]
  );

  /** Modo mensageiro: HB só no runSync (Atualizar) — sem pilot periódico na UI. */
  useSyncContaCoopValorReceberPilot(
    isV2HbOnlyClient()
      ? undefined
      : contaCoopSync && (cooperadoMotorAoVivo || (!messenger && !inicioSnapshotFirst))
        ? { ...contaCoopSync, user, initialDelayMs: 3_000 }
        : undefined
  );

  const inicioCardCtx = fluxo.cooperadoId
    ? {
        data: fluxo.data,
        cooperadoId: fluxo.cooperadoId,
        cooperativaId: fluxo.cooperativaId,
        dataReady: fluxo.dataReady,
      }
    : null;

  const cooperadoIdCard = inicioCardCtx?.cooperadoId ?? user?.cooperadoId;
  const cooperativaIdCard = inicioCardCtx?.cooperativaId ?? user?.cooperativaId;

  const v2InicioHb = useHbV2InicioValorReceberCard({
    user,
    cooperadoId: cooperadoIdCard,
    cooperativaId: cooperativaIdCard,
    tabAtiva: tabActive,
  });
  const legacyInicioCard = useCooperadoInicioValorReceberCardState({
    data: inicioCardCtx?.data ?? null,
    cooperadoId: cooperadoIdCard,
    cooperativaId: cooperativaIdCard,
    dataReady: inicioCardCtx?.dataReady ?? isAppDataWarm(),
    syncing: syncingForUi,
    apresentacaoConsolidada,
    carregandoValoresFinanceiros,
    leituraSomentePwa: messenger || inicioSnapshotFirst,
    tabAtiva: tabActive,
    skipBicMotor: v2HbOnly,
  });
  const valorReceberCard = v2HbOnly ? v2InicioHb.snapshot : legacyInicioCard.snapshot;
  const cardFinanceiroAtualizando = v2HbOnly
    ? v2InicioHb.atualizando
    : legacyInicioCard.atualizando;

  const exibicaoZeroRecoveryRef = useRef(false);
  useEffect(() => {
    if (!user || user.role !== "cooperado" || !isCooperadoMobileGaPromoted(user)) return;
    if (typeof navigator !== "undefined" && !navigator.onLine) return;
    if (exibicaoZeroRecoveryRef.current) return;
    if (!cooperadoGaExibicaoZeradaPrecisaRecoveryNuvem(user)) return;
    exibicaoZeroRecoveryRef.current = true;
    scheduleCooperadoHbCreditLimiteAndAccountWarmup(user);
  }, [user?.id, user?.role, valorReceberCard.valor, hbCredit.navEnabled]);

  const [pwaInicioView, setPwaInicioView] = useState<CooperadoPwaInicioDashboardView | null>(() => {
    if (typeof window === "undefined" || !isCooperadoPwaMobileLeveUi()) return null;
    const session = getSession();
    if (!session?.cooperadoId) return null;
    if (
      session.role === "cooperado" &&
      typeof window !== "undefined" &&
      window.matchMedia("(max-width: 1023px)").matches
    ) {
      return null;
    }
    return lerCooperadoPwaInicioDashboardViewForResume(
      session.cooperadoId,
      session.cooperativaId
    );
  });
  const pwaInicioViewStickyRef = useRef<CooperadoPwaInicioDashboardView | null>(pwaInicioView);
  if (pwaInicioView) pwaInicioViewStickyRef.current = pwaInicioView;

  const refreshPwaInicioView = useCallback(
    (opts?: { rebuildFromAppData?: boolean }) => {
      if (!inicioSnapshotFirst || !user?.cooperadoId) return;
      const coopId = cooperativaIdCard ?? user.cooperativaId;
      const cooperadoId = cooperadoIdCard ?? user.cooperadoId;
      if (!coopId || !cooperadoId) return;

      if (!opts?.rebuildFromAppData) {
        const fromResume = lerCooperadoPwaInicioDashboardViewForResume(cooperadoId, coopId);
        if (fromResume) {
          setPwaInicioView(fromResume);
          return;
        }
      }

      if (!isAppDataWarm()) return;
      const built = persistirCooperadoPwaInicioDashboardSnapshot(cooperadoId, coopId, user, true);
      if (built?.view) setPwaInicioView(built.view);
    },
    [inicioSnapshotFirst, user, cooperadoIdCard, cooperativaIdCard]
  );

  useEffect(() => {
    if (!messenger || !user?.cooperadoId) return;
    refreshPwaInicioView();
  }, [messenger, user?.id, user?.cooperadoId, cooperativaIdCard, cooperadoIdCard, refreshPwaInicioView]);

  useEffect(() => {
    if (!messenger || lastSyncedAt == null) return;
    // Sync provider já materializa snapshots; só reler cache local (evita rebuild duplo).
    refreshPwaInicioView();
  }, [messenger, lastSyncedAt, refreshPwaInicioView]);

  useEffect(() => {
    if (!inicioSnapshotFirst || !user?.cooperadoId) return;
    if (!apresentacaoConsolidada || lastSyncedAt == null) return;
    void import("@/lib/cooperado/cooperadoPwaFinanceiroSnapshotRefresh").then((mod) => {
      mod.cooperadoPwaMaterializarSnapshotsFinanceirosPosSync(user);
      if (cooperadoMotorAoVivo && !messenger) {
        refreshPwaInicioView();
        return;
      }
      refreshPwaInicioView({ rebuildFromAppData: true });
    });
  }, [
    inicioSnapshotFirst,
    cooperadoMotorAoVivo,
    messenger,
    apresentacaoConsolidada,
    lastSyncedAt,
    user?.id,
    user?.cooperadoId,
    refreshPwaInicioView,
  ]);

  useEffect(() => {
    if (!inicioSnapshotFirst) return;
    const onRefresh = () => {
      // Snapshots já foram gravados pelo sync; só reler cache (evita rebuild pesado do AppData).
      refreshPwaInicioView();
    };
    window.addEventListener(COOPERADO_PWA_LEVE_UI_SNAPSHOT_REFRESH_EVENT, onRefresh);
    return () => window.removeEventListener(COOPERADO_PWA_LEVE_UI_SNAPSHOT_REFRESH_EVENT, onRefresh);
  }, [inicioSnapshotFirst, refreshPwaInicioView]);

  useEffect(() => {
    if (!inicioSnapshotFirst || !tabActive || gaInicioSomenteCasca) return;
    const id = requestAnimationFrame(() => refreshPwaInicioView());
    return () => cancelAnimationFrame(id);
  }, [inicioSnapshotFirst, tabActive, gaInicioSomenteCasca, refreshPwaInicioView]);

  const inicioDomainsRevision = useAppDataDomainsRevisionWhenActive(appDataUiOn, DASHBOARD_INICIO_DOMAINS);
  const deferredInicioRevision = useDeferredValue(inicioDomainsRevision);

  const shouldBuildViewLive =
    !inicioAberturaQuiet &&
    tabActive &&
    appDataUiOn &&
    Boolean(deferredInicioRevision) &&
    Boolean(user?.cooperadoId);

  const [viewLive, setViewLive] = useState<CooperadoPwaInicioDashboardView | null>(null);

  useEffect(() => {
    /** GA mobile: só casca + card leve + snapshot PWA — `viewLive` derrubava o renderer (Chrome “erro ao exibir”). */
    if (!shouldBuildViewLive || !user?.cooperadoId || cooperadoMotorAoVivo) {
      setViewLive(null);
      return;
    }
    let cancelled = false;
    const run = () => {
      if (cancelled || !isAppDataWarm()) return;
      try {
        const built = buildCooperadoPwaInicioDashboardView(getData(), user, apresentacaoConsolidada);
        const nomeOk = Boolean(built?.cooperado?.nomeCompleto?.trim());
        setViewLive(nomeOk ? built : null);
      } catch {
        setViewLive(null);
      }
    };
    run();
    return () => {
      cancelled = true;
    };
  }, [
    shouldBuildViewLive,
    cooperadoMotorAoVivo,
    deferredInicioRevision,
    user?.id,
    user?.cooperadoId,
    user?.cooperativaId,
    hbDescontosRevision,
    apresentacaoConsolidada,
  ]);

  const viewRaw = cooperadoMotorAoVivo
    ? pwaInicioView ?? pwaInicioViewStickyRef.current
    : messenger || inicioSnapshotFirst
      ? pwaInicioView ?? pwaInicioViewStickyRef.current
      : viewLive;
  const view = tabActive ? viewRaw : null;
  /** GA mobile: só casca + card; desktop GA pode usar snapshot PWA. */
  const viewUi = gaInicioSomenteCasca
    ? null
    : cooperadoMotorAoVivo
      ? pwaInicioView ?? pwaInicioViewStickyRef.current ?? null
      : view;

  const mesAtual = getCurrentMesReferencia();
  const nomeFromSnapshot =
    view?.cooperado?.nomeCompleto?.split(" ")[0] ??
    pwaInicioViewStickyRef.current?.cooperado?.nomeCompleto?.split(" ")[0];
  const coopNomeEarly =
    view?.coopNome ?? (user && isAppDataWarm() ? getUserCooperativaNome(user, getData()) : "");

  useEffect(() => {
    if (!tabActive || user?.role !== "cooperado") return;
    dismissCooperadoBootShell();
  }, [tabActive, user?.role, viewUi]);

  return (
    <CooperadoInicioSafeRoot>
      <CooperadoInicioCooperadoLiveRoot
        cooperadoIdCard={cooperadoIdCard}
        cooperativaIdCard={cooperativaIdCard}
      >
        {!viewUi ? (
        <div
          className="space-y-6 max-w-3xl"
          data-cooperado-inicio-shell="1"
          data-cooperado-inicio-loading={cooperadoMotorAoVivo ? "1" : undefined}
        >
          <div>
            <h1 className="text-2xl font-bold text-gray-900">
              <CooperadoInicioOláTitulo nomeFromView={nomeFromSnapshot} />
            </h1>
            <p className="text-sm text-gray-500 mt-1">
              {coopNomeEarly ? `${coopNomeEarly} · ` : ""}
              {formatMesReferencia(mesAtual)}
            </p>
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <CooperadoInicioValorReceberCard
              snapshot={valorReceberCard}
              atualizando={cardFinanceiroAtualizando}
              exibirReciboAssinatura={!v2HbOnly}
            />
            {envioFotosHabilitado ? <EnviarFotoEntregaInicioCard onEnviar={irEnviarFotoEntrega} /> : null}
          </div>
          <CooperadoHbCreditInicioSection hbCredit={hbCredit} cnpjDigits={cnpjHbDigits} />
        </div>
      ) : (
        <CooperadoDashboardInicioView
          view={viewUi!}
          valorReceberCard={valorReceberCard}
          cardFinanceiroAtualizando={cardFinanceiroAtualizando}
          irEnviarFotoEntrega={irEnviarFotoEntrega}
          envioFotosHabilitado={envioFotosHabilitado}
          hbCredit={hbCredit}
          cnpjHbFallback={cnpjHbDigits}
          v2HbOnly={v2HbOnly}
        />
        )}
      </CooperadoInicioCooperadoLiveRoot>
    </CooperadoInicioSafeRoot>
  );
}

function CooperadoDashboardInicioView({
  view,
  valorReceberCard,
  cardFinanceiroAtualizando,
  irEnviarFotoEntrega,
  envioFotosHabilitado,
  hbCredit,
  cnpjHbFallback,
  v2HbOnly,
}: {
  view: CooperadoPwaInicioDashboardView;
  valorReceberCard: ReturnType<typeof useCooperadoInicioValorReceberCardState>["snapshot"];
  cardFinanceiroAtualizando: boolean;
  irEnviarFotoEntrega: () => void;
  envioFotosHabilitado: boolean;
  hbCredit: ReturnType<typeof useHbCreditEnabled>;
  cnpjHbFallback: string;
  v2HbOnly: boolean;
}) {
  const {
    cooperadoId,
    mes,
    cooperado,
    coopNome,
    precisaPix,
    rejeitadas,
    fotosEmAnalise,
    exibirCardAvulsosSeparado,
    pautasAbertas,
    resultadoVotacao,
    resolvidos,
    temSecaoPendencias,
    coopId: viewCoopId,
    mostrarAssinaturaPilot,
    cnpjDigits,
  } = view;

  const nomePrimeiro = cooperado?.nomeCompleto?.split(" ")[0];

  return (
    <div
      className="space-y-6 max-w-3xl"
      data-cooperado-inicio-shell="1"
      data-cooperado-inicio-ready="1"
    >
      <div>
        <h1 className="text-2xl font-bold text-gray-900">
          <CooperadoInicioOláTitulo nomeFromView={nomePrimeiro} />
        </h1>
        <p className="text-sm text-gray-500 mt-1">{coopNome} · {formatMesReferencia(mes)}</p>
      </div>

      <CooperadoInicioAssinaturaOnboardingLive
        cooperado={cooperado}
        cooperadoId={cooperadoId}
        mostrarAssinaturaPilot={mostrarAssinaturaPilot}
        precisaPix={precisaPix}
      />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <CooperadoInicioValorReceberCard
          snapshot={valorReceberCard}
          atualizando={cardFinanceiroAtualizando}
          exibirReciboAssinatura={!v2HbOnly}
        />
        {envioFotosHabilitado ? <EnviarFotoEntregaInicioCard onEnviar={irEnviarFotoEntrega} /> : null}
      </div>

      <CooperadoHbCreditInicioSection
        hbCredit={hbCredit}
        cnpjDigits={cnpjDigits.length === 14 ? cnpjDigits : cnpjHbFallback}
      />

      {pautasAbertas.length > 0 && <VotacaoPautasInicioPanel pautas={pautasAbertas} />}

      {pautasAbertas.length === 0 && resultadoVotacao && (
        <VotacaoResultadoPanel resumo={resultadoVotacao.resumo} />
      )}

      <CooperadoMensalidadesPagarPanel cooperadoId={cooperadoId} />

      {exibirCardAvulsosSeparado && (
        <ValoresAvulsosDashboardCard cooperadoId={cooperadoId} cooperativaId={viewCoopId} />
      )}

      {temSecaoPendencias && (
        <p className="text-xs font-semibold uppercase tracking-wide text-gray-500">Pendências</p>
      )}

      {rejeitadas.length > 0 && envioFotosHabilitado && (
        <AlertBanner variant="error" title="Entrega precisa de correção">
          Você tem {rejeitadas.length} entrega(s) que a cooperativa pediu para corrigir.{" "}
          <Link href="/notas-pedido" className="font-semibold underline">Ver e enviar de novo</Link>
        </AlertBanner>
      )}

      {fotosEmAnalise > 0 && (
        <AlertBanner variant="info" title="Entregas em análise">
          {fotosEmAnalise} foto{fotosEmAnalise === 1 ? "" : "s"} aguardando conferência da cooperativa. Você será avisado quando o valor for lançado.
        </AlertBanner>
      )}

      <InicioResolvidosPanel itens={resolvidos} />
    </div>
  );
}

function AdminDashboard() {
  const tabActive = useCooperadoTabPanelActive("/dashboard");
  const pathname = usePathname() ?? "";
  const { user, accountUser } = useAuth();
  const gestaoUser = accountUser ?? user;
  const adminDataRevision = useAppDataSelectorWhenActive(
    tabActive,
    () => {
      const token = staffGestaoPainelDataRevisionToken();
      if (token < 0) return -1;
      return isAppDataWarm() ? getDataRevision() : token;
    },
    []
  );
  const navUser = useMemo(() => {
    if (!gestaoUser) return null;
    if (canAccessPainelResponsavelSession(gestaoUser, isAppDataWarm() ? getData() : null)) {
      return gestaoUser;
    }
    if (!isAppDataWarm()) return gestaoUser;
    const data = getData();
    if (shouldRenderStaffPainelUi(gestaoUser, data)) return gestaoUser;
    if (canAccessPainelResponsavelSession(gestaoUser, null)) return gestaoUser;
    return null;
  }, [
    gestaoUser?.id,
    gestaoUser?.role,
    gestaoUser?.email,
    gestaoUser?.cooperadoId,
    adminDataRevision,
  ]);
  const { check } = usePermissions();
  const creditFlag = useHbCreditEnabled(navUser ?? undefined);
  const { syncing } = useSyncStatus();

  const meta = useMemo(() => {
    if (!navUser) return null;
    const mes = getCurrentMesReferencia();
    try {
      const data = isAppDataWarm() ? getData() : peekStaffGestaoLastGood();
      if (!data) {
        const coopId = navUser.cooperativaId ?? "";
        const cnpj = navUser.cooperativaCnpj ? normalizeCnpj(navUser.cooperativaCnpj) : "";
        return {
          coopNome: coopId ? "Carregando…" : "",
          mes,
          instalacao: null,
          assinatura: null,
          cnpj,
          coopId,
        };
      }
      const coopId = resolveGestaoCooperativaId(navUser, data);
      const coopNome = getUserCooperativaNome(navUser, data);
      const instalacao = coopId ? resumoInstalacaoApp(data, coopId) : null;
      const assinatura = coopId ? resumoAssinaturaCadastroApp(data, coopId) : null;
      let cnpj = "";
      if (navUser.cooperativaCnpj) cnpj = normalizeCnpj(navUser.cooperativaCnpj);
      else {
        const coop = data.cooperativas.find((c) => c.id === coopId);
        if (coop?.cnpj) cnpj = normalizeCnpj(coop.cnpj);
      }
      return { coopNome, mes, instalacao, assinatura, cnpj, coopId: coopId ?? "" };
    } catch {
      return {
        coopNome: navUser.cooperativaId ? "Cooperativa" : "",
        mes,
        instalacao: null,
        assinatura: null,
        cnpj: navUser.cooperativaCnpj ? normalizeCnpj(navUser.cooperativaCnpj) : "",
        coopId: navUser.cooperativaId ?? "",
      };
    }
  }, [navUser?.id, navUser?.cooperativaId, navUser?.role, adminDataRevision]);
  const primeiroDiaInicio = useMemo(() => {
    if (!navUser || !isAppDataWarm()) return false;
    try {
      const data = getData();
      const activeCoopId = resolveGestaoCooperativaId(navUser, data);
      return isStaffPrimeiroDiaInicio({
        role: navUser.role,
        coopId: activeCoopId,
        data,
        warm: true,
      });
    } catch {
      return false;
    }
  }, [navUser?.id, navUser?.role, navUser?.cooperativaId, adminDataRevision]);
  useReconciliarLivroCaixaGestao(meta?.coopId, false);

  const dataRevision = useAppDataDomainsRevisionWhenActive(tabActive, ["shell", "notas", "financeiro"]);
  const deferredRevision = useDeferredValue(dataRevision);
  const [financeiroVerificadoCnpj, setFinanceiroVerificadoCnpj] = useState("");
  const tentativaFinanceiraRef = useRef("");

  useEffect(() => {
    const cnpj = meta?.cnpj ?? "";
    if (!tabActive || cnpj.length !== 14 || tentativaFinanceiraRef.current === cnpj) return;
    if (!isAppDataWarm() || !meta?.coopId) return;
    tentativaFinanceiraRef.current = cnpj;
    void Promise.all([
      syncOperacionalFromCloud(cnpj, { skipDestructiveReset: true }),
      syncNotasPedidoFromCloudStaffCoalesced(cnpj, { retryFull: false }),
    ]).then(([result]) => {
      if (result.ok && result.code === "ok") setFinanceiroVerificadoCnpj(cnpj);
    }).catch(() => {});
  }, [tabActive, syncing, meta?.cnpj, meta?.coopId, adminDataRevision]);

  const adminStatsWorker = isRqlAdminStatsWorkerEnabled();
  const [workerHeavy, setWorkerHeavy] = useState<{
    coopId: string;
    revision: string;
    stats: AdminDashboardStats;
    fila: FilaDoDiaItem[];
    financeiroCompleto: boolean;
  } | null>(null);

  const quickStats = useMemo(() => {
    if (!meta || !tabActive || !deferredRevision) return null;
    try {
      const d = escolherStaffGestaoSnapshotParaLeitura(meta.coopId || undefined);
      if (!d) return null;
      return getAdminStatsCached(d, meta.coopId || undefined, { skipValoresAPagar: true });
    } catch {
      return null;
    }
  }, [deferredRevision, meta?.coopId, tabActive]);

  useEffect(() => {
    if (!meta || !tabActive || !deferredRevision) {
      setWorkerHeavy(null);
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(() => {
    try {
      const d = staffGestaoAppDataParaPainel(meta.coopId || undefined);
      if (!d) return;
      const coopScope = meta.coopId || undefined;
      const fila = getFilaDoDiaCached(d, coopScope, meta.mes);
      const financeiroCompleto = financeiroVerificadoCnpj === meta.cnpj ||
        (!meta.cnpj && !staffGestaoHydrateIncompleto(d, coopScope));
      const fonte = isAppDataWarm() ? getData() : d;
      const valoresAPagar = financeiroCompleto && coopScope
        ? getRelatorioLancamentosEmAbertoResponsavel(fonte, coopScope).reduce((total, linha) => total + linha.total, 0)
        : 0;
      if (!adminStatsWorker) {
        const stats = getAdminStatsCached(d, coopScope, { skipValoresAPagar: true });
        setWorkerHeavy({ coopId: meta.coopId, revision: deferredRevision, stats: { ...stats, valoresAPagar }, fila, financeiroCompleto });
        return;
      }
      void requestAdminStatsFromWorker(d, coopScope, { skipValoresAPagar: true }, getDataRevision())
        .then((stats) => {
          if (!cancelled) setWorkerHeavy({ coopId: meta.coopId, revision: deferredRevision, stats: { ...stats, valoresAPagar }, fila, financeiroCompleto });
        })
        .catch(() => {
          /* totais ficam em “…” */
        });
    } catch {
      /* Início sem fila/totais — não tela branca */
    }
    }, 250);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [adminStatsWorker, deferredRevision, financeiroVerificadoCnpj, meta?.cnpj, meta?.coopId, meta?.mes, tabActive]);

  if (!navUser || !meta) return <PageSkeleton />;

  const { coopNome, mes, instalacao, assinatura, cnpj, coopId } = meta;
  const currentHeavy = workerHeavy?.coopId === coopId && workerHeavy.revision === deferredRevision
    ? workerHeavy : null;
  const statsComValores = currentHeavy?.stats;
  const stats = statsComValores ?? quickStats;
  const fila = currentHeavy?.fila ?? [];
  const totaisFinanceirosPendentes = !currentHeavy?.financeiroCompleto || currentHeavy.revision !== dataRevision;

  const primeiroDiaOpts = {
    role: navUser.role,
    coopId,
    data: isAppDataWarm() ? getData() : null,
    warm: isAppDataWarm(),
  };

  return (
    <div className="space-y-6 max-w-3xl">
      <div>
        <h1 className="text-2xl font-bold text-gray-900">Painel da cooperativa</h1>
        <p className="text-sm text-gray-500 mt-1">{coopNome} · {formatMesReferencia(mes)}</p>
        {(syncing || totaisFinanceirosPendentes) && (
          <p className="text-xs text-gray-500 mt-1">Atualizando totais…</p>
        )}
      </div>

      {primeiroDiaInicio && (
        <>
          <AlertBanner variant="info" title={STAFF_PRIMEIRO_DIA_INICIO_TITULO}>
            {STAFF_PRIMEIRO_DIA_INICIO_TEXTO}
          </AlertBanner>
          {isStaffPrimeiroDiaContratosVazio(primeiroDiaOpts) && (
            <AlertBanner variant="info" title={STAFF_PRIMEIRO_DIA_CONTRATOS_TITULO}>
              {STAFF_PRIMEIRO_DIA_CONTRATOS_TEXTO}{" "}
              <Link href={STAFF_PRIMEIRO_DIA_CONTRATOS_HREF} className="font-semibold underline">
                Abrir Contratos
              </Link>
            </AlertBanner>
          )}
          {shouldShowStaffPrimeiroDiaSenhaCadastro(primeiroDiaOpts) && (
            <AlertBanner variant="info" title={STAFF_PRIMEIRO_DIA_SENHA_TITULO}>
              {STAFF_PRIMEIRO_DIA_SENHA_TEXTO}{" "}
              <Link href={STAFF_PRIMEIRO_DIA_SENHA_HREF} className="font-semibold underline">
                Abrir Meu perfil
              </Link>
            </AlertBanner>
          )}
          {shouldShowStaffPrimeiroDiaConviteCooperado(primeiroDiaOpts) && (
            <AlertBanner variant="info" title={STAFF_PRIMEIRO_DIA_CONVITE_TITULO}>
              {STAFF_PRIMEIRO_DIA_CONVITE_TEXTO}{" "}
              <Link href={STAFF_PRIMEIRO_DIA_CONVITE_HREF} className="font-semibold underline">
                Abrir Cadastro
              </Link>
            </AlertBanner>
          )}
          {shouldShowStaffPrimeiroDiaCobranca(primeiroDiaOpts) && (
            <AlertBanner variant="info" title={STAFF_PRIMEIRO_DIA_COBRANCA_TITULO}>
              {STAFF_PRIMEIRO_DIA_COBRANCA_TEXTO}
            </AlertBanner>
          )}
        </>
      )}

      {cnpj.length === 14 && coopId && (
        <RestoreOperacionalPanel cnpj={cnpj} coopId={coopId} />
      )}

      {instalacao && instalacao.semApp > 0 && (
        <Link
          href="/cooperados"
          className="flex items-center gap-4 rounded-2xl border-2 border-amber-200 bg-gradient-to-r from-amber-50 to-orange-50 px-5 py-4 hover:border-amber-300 transition-colors"
        >
          <span className="flex h-12 w-12 items-center justify-center rounded-xl bg-amber-600 text-white shrink-0">
            <Download size={24} />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block font-bold text-gray-900">
              {instalacao.semApp} cooperado{instalacao.semApp === 1 ? "" : "s"} sem o app
            </span>
            <span className="block text-sm text-gray-600 mt-0.5">
              {instalacao.comApp} já instalaram · veja a lista em Cooperados
            </span>
          </span>
          <span className="text-sm font-semibold text-amber-800 shrink-0">Ver →</span>
        </Link>
      )}

      {assinatura && assinatura.comApp > 0 && assinatura.emAnalise > 0 && (
        <Link
          href="/cooperados"
          className="flex items-center gap-4 rounded-2xl border-2 border-amber-300 bg-gradient-to-r from-amber-50 to-yellow-50 px-5 py-4 hover:border-amber-400 transition-colors"
        >
          <span className="flex h-12 w-12 items-center justify-center rounded-xl bg-amber-600 text-white shrink-0">
            <PenLine size={24} />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block font-bold text-gray-900">
              {assinatura.emAnalise} assinatura{assinatura.emAnalise === 1 ? "" : "s"} aguardando análise
            </span>
            <span className="block text-sm text-gray-600 mt-0.5">
              Confira em Cooperados se a foto está conforme e confirme ou devolva para reenvio
            </span>
          </span>
          <span className="text-sm font-semibold text-amber-800 shrink-0">Conferir →</span>
        </Link>
      )}

      {assinatura && assinatura.comApp > 0 && assinatura.semAssinatura > 0 && (
        <Link
          href="/cooperados"
          className="flex items-center gap-4 rounded-2xl border-2 border-indigo-200 bg-gradient-to-r from-indigo-50 to-violet-50 px-5 py-4 hover:border-indigo-300 transition-colors"
        >
          <span className="flex h-12 w-12 items-center justify-center rounded-xl bg-indigo-600 text-white shrink-0">
            <PenLine size={24} />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block font-bold text-gray-900">
              {assinatura.semAssinatura} cooperado{assinatura.semAssinatura === 1 ? "" : "s"} sem assinatura
            </span>
            <span className="block text-sm text-gray-600 mt-0.5">
              {assinatura.comAssinatura} de {assinatura.comApp} que aderiram ao app já enviaram · peça o cadastro em Meu cadastro
            </span>
          </span>
          <span className="text-sm font-semibold text-indigo-700 shrink-0">Ver →</span>
        </Link>
      )}

      {check("votacoes", "view") && (
        <Link
          href="/votacoes"
          className="flex items-center gap-4 rounded-2xl border-2 border-indigo-200 bg-gradient-to-r from-indigo-50 to-violet-50 px-5 py-4 hover:border-indigo-300 transition-colors"
        >
          <span className="flex h-12 w-12 items-center justify-center rounded-xl bg-indigo-600 text-white shrink-0">
            <Vote size={24} />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block font-bold text-gray-900">Votações</span>
            <span className="block text-sm text-gray-600 mt-0.5">
              Criar pauta, lançar enquete e publicar resultado para os cooperados
            </span>
          </span>
          <span className="text-sm font-semibold text-indigo-700 shrink-0">Abrir →</span>
        </Link>
      )}

      {currentHeavy ? (
        <FilaDoDiaPanel items={fila} />
      ) : (
        <div className="rounded-2xl border border-gray-200 bg-gray-50 p-6 animate-pulse min-h-[8rem]" aria-busy="true" />
      )}

      {creditFlag.navEnabled && check("conta_coop", "view") && cnpj.length === 14 && (
        <Link
          href="/conta-coop"
          className="flex items-center gap-4 rounded-2xl border-2 border-emerald-200 bg-gradient-to-r from-emerald-50 to-green-50 px-5 py-4 hover:border-emerald-300 transition-colors"
        >
          <span className="flex h-12 w-12 items-center justify-center rounded-xl bg-emerald-700 text-white shrink-0">
            <Wallet size={24} />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block font-bold text-gray-900">HB Créditos</span>
            <span className="block text-sm text-gray-600 mt-0.5">
              Limites, mercados parceiros, liquidação e estornos
            </span>
          </span>
          <span className="text-sm font-semibold text-emerald-800 shrink-0">Abrir →</span>
        </Link>
      )}


      {stats ? (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <StatCard
            title="Saldo líquido a pagar"
            value={
              totaisFinanceirosPendentes ? "…" : formatCurrency(stats.valoresAPagar)
            }
            icon={<Wallet size={24} />}
            subtitle={totaisFinanceirosPendentes
              ? "Conferindo pagamentos e lançamentos"
              : "Inclui entregas, cashback convertido e descontos pendentes"}
            variant="warning"
          />
          <StatCard
            title="Entregas p/ conferir"
            value={String(stats.entregasPendentes)}
            icon={<ClipboardList size={24} />}
            variant="gold"
          />
          <StatCard
            title="Cooperados ativos"
            value={String(stats.cooperadosAtivos)}
            icon={<Users size={24} />}
          />
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 animate-pulse">
          <div className="h-24 bg-white rounded-xl border border-gray-200" />
          <div className="h-24 bg-white rounded-xl border border-gray-200" />
          <div className="h-24 bg-white rounded-xl border border-gray-200" />
        </div>
      )}
    </div>
  );
}

export default function DashboardPage() {
  const { user, accountUser } = useAuth();
  const authSubject = accountUser ?? user;
  const contadorRouter = useRouter();
  useEffect(() => {
    if (authSubject?.role === 'contador' && authSubject.active !== false) contadorRouter.replace('/contador/dashboard');
  }, [authSubject?.role, authSubject?.active, contadorRouter]);
  const dataReady = useAppDataReady();
  const instantResume =
    isCooperadoInstantResumeEnabled() &&
    Boolean(user) &&
    (user?.role === "cooperado"
      ? cooperadoInstantShellReady(user) ||
        cooperadoPwaInstantPaintReady(user) ||
        (isCooperadoPwaMobileLeveUi()
          ? false
          : cooperadoLocalResumeReady(user))
      : appLocalResumeReady(user));
  const dataRevision = useAppDataSelector(() => (isAppDataWarm() ? getDataRevision() : -1), []);
  const mobile = isMobileCooperativaApp();
  const preferPainel = usePainelResponsavelMobilePref();
  const painelAbertura = useMemo(() => {
    const data = isAppDataWarm() ? getData() : peekStaffGestaoLastGood();
    const warmReady = Boolean(dataReady && data);
    return evaluateResponsavelPainelAbertura({
      accountUser,
      authSubject,
      data,
      dataReady: warmReady,
      mobile,
      preferPainelResponsavel: preferPainel,
    });
  }, [
    dataReady,
    dataRevision,
    accountUser?.id,
    accountUser?.role,
    accountUser?.cooperadoId,
    authSubject?.id,
    authSubject?.role,
    authSubject?.cooperadoId,
    authSubject?.cooperativaId,
    mobile,
    preferPainel,
  ]);

  if (!authSubject) return <PageSkeleton />;

  const v2HomeRedirect = <V2HbOnlyDashboardRedirect />;

  if (
    cooperadoSessaoNuncaPainelGestaoMobile(user ?? authSubject, mobile) ||
    cooperadoSessaoNuncaPainelGestaoMobile(authSubject, mobile)
  ) {
    return (
      <>
        {v2HomeRedirect}
        <CooperadoDashboard />
      </>
    );
  }

  if (painelAbertura.staffPainelUi || painelAbertura.showAdminPainel) {
    return (
      <>
        {v2HomeRedirect}
        <StaffPainelSafeRoot>
          <AdminDashboard />
        </StaffPainelSafeRoot>
      </>
    );
  }

  if (
    painelAbertura.modo === "cooperado" ||
    isCooperadoAppUser(user ?? authSubject) ||
    user?.role === "cooperado"
  ) {
    return (
      <>
        {v2HomeRedirect}
        <CooperadoDashboard />
      </>
    );
  }

  if (painelAbertura.canGestao) {
    return (
      <>
        {v2HomeRedirect}
        <StaffPainelSafeRoot>
          <AdminDashboard />
        </StaffPainelSafeRoot>
      </>
    );
  }

  if (!dataReady && !instantResume) {
    return (
      <>
        {v2HomeRedirect}
        <PageSkeleton />
      </>
    );
  }

  return (
    <>
      {v2HomeRedirect}
      <PageSkeleton />
    </>
  );
}
