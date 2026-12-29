"use client";

import Link from "next/link";
import dynamic from "next/dynamic";
import { useMemo, useState, useEffect, useCallback, useRef } from "react";
import { useSearchParams } from "next/navigation";
import { QrCode, XCircle, Wallet, CheckCircle2, FileDown, PenLine, BookOpen, CreditCard, History, Users, ChevronDown, Pencil, RefreshCw, Eye } from "lucide-react";
import { projetarAnoAtivoCooperado } from "@/services/fechamentoAnual";
import { useAppDataSelectorForDomainsWhenActive } from "@/hooks/useAppData";
import { useEnsureAppDataWarm } from "@/hooks/useEnsureAppDataWarm";
import type { AppDataNotifyDomain } from "@/lib/performance/appDataDomainNotify";
import { isAppDataWarm } from "@/services/dataStore";
import { useCooperadoTabPanelActive } from "@/hooks/useCooperadoTabPanelActive";
import { useCooperadoFinanceiroUiSnapshot } from "@/hooks/useCooperadoFinanceiroUiSnapshot";
import { useCooperadoFinanceiroRemotoState } from "@/hooks/useCooperadoFinanceiroRemoto";
import { useCooperadoMessengerReadModelRevision } from "@/hooks/useCooperadoMessengerReadModelRevision";
import { useCooperadoDormantAppData } from "@/hooks/useCooperadoDormantAppData";
import {
  lerCooperadoPwaFichaResumoSnapshot,
  resolveParidadeFromFichaResumoSnapshot,
  type CooperadoPwaFichaResumoSnapshot,
} from "@/lib/cooperado/cooperadoPwaFichaResumoSnapshot";
import {
  aplicarDebitoHbHibridoNaParidade,
  HB_A_RECEBER_HIBRIDO_EVENT,
  linhasOverlayDebitoHbAReceber,
} from "@/lib/hb-credit/hbAReceberHibrido";
import { rematerializarCooperadoPwaSnapshotsSeNecessario } from "@/lib/cooperado/cooperadoPwaMessengerSnapshotHydrate";
import { cooperadoTabSwitchQuiescenceActive } from "@/lib/cooperado/cooperadoTabSwitchQuiescence";
import { rematerializarCooperadoValorCardLeve } from "@/lib/cooperado/cooperadoGaRevisionLightSync";
import { cooperadoMobilePilotSnapshotFirstInicio } from "@/lib/cooperado/cooperadoMobilePilotPerf";
import {
  cooperadoPilotAppDataTemFinanceiroLocal,
  cooperadoPilotFinanceiroExibirComSnapshotsLocais,
} from "@/lib/cooperado/cooperadoMobilePilotFinanceReadRecovery";
import { COOPERADO_PWA_LEVE_UI_SNAPSHOT_REFRESH_EVENT } from "@/lib/cooperado/cooperadoPwaLeveUi";
import {
  cooperadoPwaUiSubscribesAppData,
  isCooperadoPwaMessengerMode,
} from "@/lib/cooperado/cooperadoPwaMessengerMode";
import { usePermissions } from "@/hooks/usePermissions";
import { getUserCooperativaId, resolveGestaoCooperativaId } from "@/utils/cooperativa";
import { AbaLastGoodSafeRoot } from "@/components/responsavel/AbaLastGoodSafeRoot";
import { saveAbaLastGoodFromData } from "@/lib/responsavel/abaLastGoodCheckpoint";
import { tryReaplicarPagarLastGoodSeRegrediuInStore } from "@/lib/responsavel/abaLastGoodStore";
import { staffGestaoPerfilReaplicarAbaLastGoodPermitido } from "@/lib/staff/staffGestaoPerfilDesktop";
import {
  abaInicialPagarCooperadosResponsavel,
  RESPONSAVEL_PAGAR_COOPERADOS_TITULO,
} from "@/lib/responsavel/responsavelPagarCooperadosContrato";
import { peekStaffGestaoLastGood } from "@/lib/staff/staffGestaoSnapshotGuard";
import { useAuth } from "@/modules/auth/AuthProvider";
import { shouldRenderCooperadoJefersonRebuildShell } from "@/lib/cooperado/cooperadoJefersonRebuildPilot";
import { CooperadoJefersonRebuildTabCorpo } from "@/components/cooperado/CooperadoJefersonRebuildTabCorpo";
import { CooperadoItensEntregues, CooperadoPagamentosResumo } from "@/components/cooperado/CooperadoPagamentosResumo";
import { escolherItensFichaExibicao, projetarQuitacaoRemotaNasFichas } from "@/lib/cooperado/cooperadoFichaItensCache";
import { getInstituicoesCatalogo } from "@/services/catalogoContratosService";
import {
  resumoFromPagamento,
  registrarPagamentoCooperado,
  confirmarPagamentoCooperado,
  reenviarSolicitacaoAssinaturaRecibo,
  marcarReciboPagamentoVerificadoResponsavel,
  getPagamentoAguardandoCooperado,
  getPagamentoPendenteAssinaturaReciboCooperado,
  getMensalidadeFixaMes,
  getStatusCotaCooperado,
  setCotaIngressoCooperado,
  getArquivoMensalCooperado,
  upsertArquivoMensal,
  getAjustesCompartilhadosFichaMes,
  aplicarAjustesFichaMesTodosCooperados,
  upsertAjustesFichaMesCooperativa,
  agregarItensFichaMes,
  agregarItensFichaMeses,
  getResumoPagamentoConsolidadoCooperado,
  getMesesReferenciaPagamento,
  listarFichasEmAbertoPagamento,
  reconciliarFichaFromNotasConferidas,
} from "@/services/notaPedidoService";
import {
  bicCentralBuildValorExibicaoCooperadoOpts,
  bicCentralGetResumoPagamentoExibicao,
  bicCentralGetValorExibicaoCooperado,
} from "@/services/bicLeituraCentralFicha";
import { buildFichaCorridaStaffQueues } from "@/lib/responsavel/fichaCorridaStaffQueues";
import {
  appDataParaPagarCooperadosResponsavel,
  cooperadoTemNotaConferidaSemPix,
  listarMesesNotaConferidaSemPix,
} from "@/services/responsavelPainelIndex";
import {
  cooperativaCnpjDigitsFromAppData,
  pickResumoStaffFichaPagar,
  responsavelBadgeFilaPagarCount,
  responsavelFichaAppDataDomains,
} from "@/lib/responsavel/responsavelGestaoLeitura";
import { getCooperadoNomeResolvido, resolverCooperadoParaPagamento, listCooperadosDaCooperativa } from "@/services/cooperadoCloudService";
import { resolveCooperativaCnpj, patchNotaPedidoInCloud } from "@/services/notaPedidoCloudService";
import { useSyncContaCoopValorReceberPilot } from "@/hooks/useSyncContaCoopValorReceberPilot";
import { useContaCoopDescontosRevisionWhenLive } from "@/hooks/useContaCoopDescontosRevision";
import { refreshContaCoopLimiteFromFicha } from "@/lib/hb-credit/syncContaCoopLimiteFromFicha";
import {
  pushOperacionalToCloud,
  pushNotasPagasToCloud,
  clearOperacionalPushFingerprint,
  confirmarPagamentoCooperadoNaNuvem,
  registrarPagamentoCooperadoNaNuvem,
  syncContratosFromCloud,
  syncOperacionalFromCloud,
} from "@/services/cooperativaSyncCloudService";
import { pushCooperadoToCloud } from "@/services/cooperadoCloudService";
import {
  bicCentralCooperadoTemValorPendente,
  bicCentralGetConsolidadoFinanceiroCooperado,
  bicCentralListarMesesPendentesQuantoVouReceber,
  bicCentralMesPrincipalQuantoVouReceber,
  bicCentralQuantoVouReceberParaExibicao,
} from "@/services/bicLeituraCentralCooperado";
import { cooperadoUsarFluxoReciboAssinaturaNaUi } from "@/lib/bic/cooperadoBicCentralUi";
import { listarResumosFichaEmAbertoCooperado } from "@/services/cooperadoFichaTimelineService";
import { cooperadoLeituraFinanceiraExibicao } from "@/lib/cooperado/cooperadoLeituraFinanceiraExibicao";
import { isBicCentralReadAuthorityEnabled } from "@/lib/bic/bicCentralReadAuthority";
import { isCooperadoFinanceiroAppDataLiveRead } from "@/lib/cooperado/cooperadoFinanceiroAppDataLiveRead";
import { isCooperadoBicExibicaoPadraoAtiva } from "@/lib/cooperado/cooperadoBicMobileAuthority";
import { cooperadoBicFinanceiroSyncHintForUi } from "@/lib/bic/cooperadoBicSonataSyncUi";
import {
  cooperadoMesQuitado,
  cooperadoPendentePagamentoResponsavel,
  listarMesesEmAbertoPagamentoResponsavel,
  mesReferenciaPagamentoResponsavelEmAberto,
  getPagamentoConfirmadoMes,
  getPagamentoRegistradoMes,
  listarMesesComPagamentoRegistradoCooperado,
  getResumoMesEntregasCooperado,
} from "@/services/cooperadoEntregasService";
import {
  COOPERADO_FINANCEIRO_FOTO_A_RECEBER_LABEL,
  listarResumosFotosAReceber,
} from "@/lib/cooperado/cooperadoFotosFichaContrato";

const CooperadoFichaFotosPanel = dynamic(
  () =>
    import("@/components/cooperado/CooperadoFichaFotosPanel").then((m) => ({
      default: m.CooperadoFichaFotosPanel,
    })),
  { loading: () => <p className="text-sm text-gray-500 py-4">Carregando fotos…</p> }
);
import { PageHeader, FilterBar, Modal } from "@/components/ui/Table";
import { Select, FormField, Input, Textarea } from "@/components/ui/Form";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { AlertBanner } from "@/components/ui/AlertBanner";
import { PixQrModal } from "@/components/pix/PixQrModal";
import { ConfirmDialog, PromptDialog } from "@/components/ui/ConfirmDialog";
import { SignaturePad } from "@/components/ui/SignaturePad";
import { AssinarComCadastroBlock } from "@/components/cooperado/AssinarComCadastroBlock";
import {
  cooperadoPodeUsarAssinaturaEmDocumentos,
  cooperadoPrecisaCadastrarAssinatura,
  getAssinaturaCadastroDataUrl,
} from "@/services/cooperadoAssinaturaService";
import { PageSkeleton } from "@/components/ui/PageSkeleton";
import { FinanceiroTabSkeleton } from "@/components/ui/FinanceiroTabSkeleton";
import { PagarStepper } from "@/components/ficha/PagarStepper";
import { ReciboResumoView } from "@/components/ficha/ReciboResumoView";
import { HistoricoHbCreditosResumo } from "@/components/ficha/HistoricoHbCreditosResumo";
import { ResumoDescontosMes } from "@/components/ficha/ResumoDescontosMes";
import { CooperadoHistoricoPagamentoMes } from "@/components/cooperado/CooperadoHistoricoPagamentoMes";
import {
  CooperadoFinanceiroSecoesNav,
  type CooperadoFinanceiroSecao,
} from "@/components/cooperado/CooperadoFinanceiroSecoesNav";
import { useSyncStatus } from "@/components/sync/CooperativaSyncProvider";
import { DivisaoEntregaModal } from "@/components/ficha/DivisaoEntregaModal";
import { ValoresAvulsosReceberPanel } from "@/components/ficha/ValoresAvulsosReceberPanel";
import {
  dividirEntregaEntreCooperados,
  nomesParticipantesDivisao,
  textoInformativoDivisaoEntrega,
  isDivisaoEntregaHabilitada,
} from "@/services/divisaoEntregaService";
import { descontosDoCooperadoNoMes, TIPO_DESCONTO_LABELS, descontoManualDuplicaContaCoop } from "@/services/descontosService";
import {
  criarValorAvulsoReceber,
  cancelarValorAvulsoReceber,
  mesReferenciaLancamentoAvulsoPagar,
} from "@/services/valoresAvulsosReceberService";
import { cooperadoPrecisaCadastrarPix } from "@/utils/pix";
import { baixarRecibo, resumoReciboFromPagamento, nomeArquivoRecibo } from "@/utils/recibo";
import { updateData, addAuditEntry, getData } from "@/services/dataStore";
import {
  cooperadoLocalResumeReady,
  ensureAppDataEagerWarm,
  isCooperadoInstantResumeEnabled,
  isCooperadoManualOperacionalSync,
} from "@/lib/performance/cooperadoColdStart";
import { requestAppSync, requestAppSyncImmediate } from "@/services/syncRequest";
import { pagamentoIdFromOrigemId } from "@/services/livroCaixaService";
import { runCooperadoForegroundOperacionalCheck } from "@/lib/performance/cooperadoForegroundOperacionalSync";
import { cooperadoGaPausaTrabalhoFinanceiroPesado } from "@/lib/cooperado/cooperadoGaPausaTrabalhoPesado";
import { useCooperadoExibirAguardandoAssinatura } from "@/hooks/useCooperadoExibirAguardandoAssinatura";
import { materializarCooperadoPwaAposAssinaturaReciboLocal } from "@/lib/cooperado/cooperadoPwaLeveUi";
import { CooperadoApresentacaoFinanceiraGate } from "@/components/cooperado/CooperadoApresentacaoFinanceiraGate";
import { useCooperadoApresentacaoFinanceiraConsolidada } from "@/hooks/useCooperadoApresentacaoFinanceiraConsolidada";
import { cooperadoBicAutorizaZerarCardInicio } from "@/lib/cooperadoInicioCardPolicy";
import { formatCurrency, formatDate, formatMesReferencia, formatMesesReferenciaRotulo, getCurrentMesReferencia, cn } from "@/utils/format";
import type { PagamentoCooperadoRegistro, FichaCorrida, NotaPedido } from "@/types";

function TabelaResumoItens({
  itens,
  entregas,
}: {
  itens: ReturnType<typeof agregarItensFichaMes>["itens"];
  entregas: number;
}) {
  if (itens.length === 0) {
    return (
      <p className="text-sm text-gray-500">
        Nenhuma entrega conferida neste mês ainda.
      </p>
    );
  }

  return (
    <div>
      <p className="text-sm text-gray-600 mb-3">
        {entregas} entrega{entregas !== 1 ? "s" : ""} no mês · totais consolidados por item
      </p>
      <div className="border border-gray-200 rounded-xl overflow-hidden">
        <table className="w-full text-sm">
          <thead className="bg-green-700 text-white">
            <tr>
              <th className="text-left px-4 py-2.5 font-semibold">Item</th>
              <th className="text-right px-4 py-2.5 font-semibold w-28">Quantidade</th>
              <th className="text-right px-4 py-2.5 font-semibold w-36">Preço</th>
              <th className="text-right px-4 py-2.5 font-semibold w-32">Valor</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {itens.map((i) => (
              <tr key={i.produtoInstituicaoId || `${i.produtoNome}-${i.unidade}`} className="hover:bg-green-50/40">
                <td className="px-4 py-2.5 font-medium text-gray-900">{i.produtoNome}</td>
                <td className="px-4 py-2.5 text-right text-gray-700">
                  {i.quantidade} {i.unidade || "un"}
                </td>
                <td className="px-4 py-2.5 text-right text-gray-700">
                  {formatCurrency(i.precoUnitario)}/{i.unidade || "un"}
                </td>
                <td className="px-4 py-2.5 text-right font-medium">{formatCurrency(i.valorBruto)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot className="bg-gray-50 border-t border-gray-200">
            <tr>
              <td className="px-4 py-2.5 font-semibold text-gray-800" colSpan={3}>
                Total
              </td>
              <td className="px-4 py-2.5 text-right font-bold text-gray-900">
                {formatCurrency(itens.reduce((s, i) => s + i.valorBruto, 0))}
              </td>
            </tr>
          </tfoot>
        </table>
      </div>
    </div>
  );
}

/** Gate no próprio Pagar: cooperado não usa last-good do responsável (evita trabalho pesado na abertura). */
function FichaCorridaPageBody() {
  const { isCooperado } = usePermissions();
  const inner = <FichaCorridaPageInner />;
  if (isCooperado) return inner;
  return <AbaLastGoodSafeRoot aba="pagar">{inner}</AbaLastGoodSafeRoot>;
}

export default function FichaCorridaPage() {
  const { user } = useAuth();
  if (user?.role === "cooperado" && shouldRenderCooperadoJefersonRebuildShell("financeiro", user)) {
    return <CooperadoJefersonRebuildTabCorpo tab="financeiro" user={user} />;
  }
  return (
    <CooperadoApresentacaoFinanceiraGate>
      <FichaCorridaPageBody />
    </CooperadoApresentacaoFinanceiraGate>
  );
}

function FichaCorridaPageInner() {
  const ready = useEnsureAppDataWarm();
  const tabActive = useCooperadoTabPanelActive("/ficha-corrida");
  const { user, isCooperado, cooperadoId, check, coopId: coopIdPerm } = usePermissions();
  const financeiroConsulta = useCooperadoFinanceiroRemotoState({
    active: tabActive && isCooperado, requireFreshOnActivation: true, userId: user?.id, cooperadoId,
    cooperativaId: coopIdPerm ?? user?.cooperativaId,
  });
  const financeiroRemoto = financeiroConsulta.data;
  const fichaAppDataDomains = useMemo(
    (): AppDataNotifyDomain[] => responsavelFichaAppDataDomains(isCooperado),
    [isCooperado]
  );
  /** Celular/PWA: Financeiro com resumo de entregas e mês pago como antes da separação desktop. */
  const messenger = isCooperadoPwaMessengerMode();
  const pilotFinanceiroLeve = cooperadoMobilePilotSnapshotFirstInicio(user);
  const readModelsRevision = useCooperadoMessengerReadModelRevision();
  const [fichaResumoSnap, setFichaResumoSnap] = useState<CooperadoPwaFichaResumoSnapshot | null>(
    () => {
      if (typeof window === "undefined" || !user?.cooperadoId || !user.cooperativaId) return null;
      if (!messenger && !pilotFinanceiroLeve) return null;
      return lerCooperadoPwaFichaResumoSnapshot(user.cooperadoId, user.cooperativaId);
    }
  );
  /** Piloto: dados ao vivo na aba Financeiro (snapshot vazio/stale congelava R$ 0). Mensageiro PWA mantém dormant. */
  const financeiroDormant = useMemo(() => {
    if (!isCooperado) return false;
    if (messenger) return true;
    if (pilotFinanceiroLeve) return false;
    return false;
  }, [isCooperado, messenger, pilotFinanceiroLeve]);
  /** PWA leve só desliga subscribe do AppData para cooperado; responsável continua com dados ao vivo. */
  const appDataPanelActive =
    tabActive && (isCooperado ? cooperadoPwaUiSubscribesAppData() : true);
  const dataLive = useAppDataSelectorForDomainsWhenActive(
    appDataPanelActive,
    fichaAppDataDomains,
    (d) => d,
    [fichaAppDataDomains]
  );
  const [appDataWarmTick, setAppDataWarmTick] = useState(0);
  const dataDormant = useCooperadoDormantAppData(
    tabActive && financeiroDormant,
    readModelsRevision + appDataWarmTick
  );
  const dadosBrutos = financeiroDormant
    ? dataDormant
    : dataLive ??
      (!isCooperado ? (isAppDataWarm() ? getData() : peekStaffGestaoLastGood()) : null);
  const anosFechados = financeiroRemoto?.anosFechados;
  const data = useMemo(() => dadosBrutos && isCooperado && anosFechados?.length
    ? projetarAnoAtivoCooperado(dadosBrutos, anosFechados)
    : dadosBrutos, [dadosBrutos, isCooperado, anosFechados]);
  const hbDescontosRevision = useContaCoopDescontosRevisionWhenLive(!financeiroDormant);
  const financeiroUiEpoch = financeiroDormant ? readModelsRevision : hbDescontosRevision;
  const searchParams = useSearchParams();
  const [mesFilter, setMesFilter] = useState(searchParams.get("mes") ?? getCurrentMesReferencia());
  const [cooperadoFilter, setCooperadoFilter] = useState(searchParams.get("cooperado") ?? "");
  const [aba, setAba] = useState<"ficha" | "pagar">(() =>
    abaInicialPagarCooperadosResponsavel({
      abaQuery: searchParams.get("aba"),
      filaQuery: searchParams.get("fila"),
    })
  );
  const [abaMesCooperado, setAbaMesCooperado] = useState<"aberto" | string>("aberto");
  const [abaSecaoCooperado, setAbaSecaoCooperado] = useState<CooperadoFinanceiroSecao>("resumo");
  const [abaMesPagamentoResponsavel, setAbaMesPagamentoResponsavel] = useState<"pendente" | string>("pendente");
  const [pixStepVisited, setPixStepVisited] = useState(false);
  const coopIdEarly =
    (user && data
      ? isCooperado
        ? getUserCooperativaId(user, data)
        : resolveGestaoCooperativaId(user, data)
      : undefined) ??
    coopIdPerm ??
    user?.cooperativaId ??
    undefined;

  useEffect(() => {
    if (!tabActive || !(messenger || pilotFinanceiroLeve) || !isCooperado) return;
    /** Já quente: não parsear nem forçar tick — isso travava a troca de aba. */
    if (isAppDataWarm()) return;
    const run = () => {
      ensureAppDataEagerWarm();
      if (isAppDataWarm()) setAppDataWarmTick((n) => n + 1);
      else {
        void import("@/services/dataStore").then(({ waitForAppDataWarm }) =>
          waitForAppDataWarm().then((ok) => ok && setAppDataWarmTick((n) => n + 1))
        );
      }
    };
    if (typeof requestIdleCallback !== "undefined") {
      const id = requestIdleCallback(run, { timeout: 800 });
      return () => cancelIdleCallback(id);
    }
    const t = window.setTimeout(run, 0);
    return () => window.clearTimeout(t);
  }, [tabActive, messenger, pilotFinanceiroLeve, isCooperado]);

  useEffect(() => {
    if (!(messenger || pilotFinanceiroLeve) || !cooperadoId || !coopIdEarly) {
      setFichaResumoSnap(null);
      return;
    }
    setFichaResumoSnap(lerCooperadoPwaFichaResumoSnapshot(cooperadoId, coopIdEarly));
  }, [messenger, pilotFinanceiroLeve, cooperadoId, coopIdEarly, readModelsRevision]);

  useEffect(() => {
    if (!(messenger || pilotFinanceiroLeve) || !cooperadoId || !coopIdEarly) return;
    const onRefresh = () => {
      setFichaResumoSnap(lerCooperadoPwaFichaResumoSnapshot(cooperadoId, coopIdEarly));
      if (isAppDataWarm()) setAppDataWarmTick((n) => n + 1);
    };
    window.addEventListener(COOPERADO_PWA_LEVE_UI_SNAPSHOT_REFRESH_EVENT, onRefresh);
    window.addEventListener(HB_A_RECEBER_HIBRIDO_EVENT, onRefresh);
    return () => {
      window.removeEventListener(COOPERADO_PWA_LEVE_UI_SNAPSHOT_REFRESH_EVENT, onRefresh);
      window.removeEventListener(HB_A_RECEBER_HIBRIDO_EVENT, onRefresh);
    };
  }, [messenger, pilotFinanceiroLeve, cooperadoId, coopIdEarly]);

  useEffect(() => {
    if (!tabActive || !isCooperado || !user || user.role !== "cooperado") return;
    if (cooperadoTabSwitchQuiescenceActive()) return;
    const run = () => {
      if (cooperadoTabSwitchQuiescenceActive()) return;
      rematerializarCooperadoValorCardLeve(user);
    };
    if (typeof requestIdleCallback !== "undefined") {
      const id = requestIdleCallback(run, { timeout: 1_200 });
      return () => cancelIdleCallback(id);
    }
    const t = window.setTimeout(run, 400);
    return () => window.clearTimeout(t);
  }, [tabActive, isCooperado, user?.id, appDataWarmTick]);

  useEffect(() => {
    if (!tabActive || !(messenger || pilotFinanceiroLeve) || !user || user.role !== "cooperado") {
      return;
    }
    if (cooperadoTabSwitchQuiescenceActive()) return;
    const run = () => {
      if (cooperadoTabSwitchQuiescenceActive()) return;
      if (cooperadoGaPausaTrabalhoFinanceiroPesado(user)) return;
      rematerializarCooperadoPwaSnapshotsSeNecessario(user);
    };
    if (typeof requestIdleCallback !== "undefined") {
      const id = requestIdleCallback(run, { timeout: 600 });
      return () => cancelIdleCallback(id);
    }
    const t = window.setTimeout(run, 0);
    return () => window.clearTimeout(t);
  }, [tabActive, messenger, pilotFinanceiroLeve, user?.id, readModelsRevision]);

  useEffect(() => {
    const c = searchParams.get("cooperado");
    const m = searchParams.get("mes");
    const a = searchParams.get("aba");
    const fila = searchParams.get("fila");
    if (c && !isCooperado) setCooperadoFilter(c);
    if (m) setMesFilter(m);
    if (!isCooperado && (a === "ficha" || a === "pagar" || fila === "assinaturas" || fila === "verificar-recibos")) {
      setAba(abaInicialPagarCooperadosResponsavel({ abaQuery: a, filaQuery: fila }));
    }
  }, [searchParams, isCooperado]);

  useEffect(() => {
    setPixStepVisited(false);
  }, [cooperadoFilter, mesFilter]);

  const [pixModalOpen, setPixModalOpen] = useState(false);
  const [confirmPagamento, setConfirmPagamento] = useState(false);
  const [pixInvalidoOpen, setPixInvalidoOpen] = useState(false);
  const [motivoPix, setMotivoPix] = useState("");
  const [pixEditarOpen, setPixEditarOpen] = useState(false);
  const [chavePixEdit, setChavePixEdit] = useState("");
  const [pagoMsg, setPagoMsg] = useState("");
  const [pagoMsgVariant, setPagoMsgVariant] = useState<"success" | "error">("success");
  const [assinaturaModal, setAssinaturaModal] = useState(false);
  const [reciboSucessoOpen, setReciboSucessoOpen] = useState(false);
  const [assinatura, setAssinatura] = useState<string | null>(null);
  const [pagamentoConfirmado, setPagamentoConfirmado] = useState<PagamentoCooperadoRegistro | null>(null);

  const [mensalidadeInput, setMensalidadeInput] = useState("");
  const [descontoAvulsoInput, setDescontoAvulsoInput] = useState("");
  const [descontoAvulsoMotivo, setDescontoAvulsoMotivo] = useState("");
  const [avulsoReceberMotivo, setAvulsoReceberMotivo] = useState("");
  const [avulsoReceberValor, setAvulsoReceberValor] = useState("");
  const [avulsoReceberData, setAvulsoReceberData] = useState(() => new Date().toISOString().split("T")[0]);
  const [avulsoReceberNatureza, setAvulsoReceberNatureza] = useState<"credito" | "debito">("credito");
  const [divisaoFicha, setDivisaoFicha] = useState<FichaCorrida | null>(null);
  const [divisaoSelecionados, setDivisaoSelecionados] = useState<string[]>([]);
  const [divisaoSalvando, setDivisaoSalvando] = useState(false);
  const [lancamentosPagarExpandido, setLancamentosPagarExpandido] = useState(false);
  const [historicoEntregasExpandido, setHistoricoEntregasExpandido] = useState(false);
  const [assinaturaBusyId, setAssinaturaBusyId] = useState<string | null>(null);
  const [coopCnpjResumo, setCoopCnpjResumo] = useState("");

  const coopId: string | undefined =
    (user && data
      ? isCooperado
        ? getUserCooperativaId(user, data)
        : resolveGestaoCooperativaId(user, data)
      : undefined) ??
    coopIdPerm ??
    undefined;
  const dataPagar = useMemo(() => {
    if (!data || isCooperado || !coopId) return data;
    return appDataParaPagarCooperadosResponsavel(data, coopId);
  }, [data, isCooperado, coopId]);
  const fluxoReciboAssinatura = cooperadoUsarFluxoReciboAssinaturaNaUi();
  const {
    apresentacaoConsolidada,
    carregandoValoresFinanceiros,
    cooperadoPagamentosHydrated: pagamentosHydratedCooperado,
  } = useCooperadoApresentacaoFinanceiraConsolidada();
  const apresentacaoFinanceiroUi =
    apresentacaoConsolidada ||
    (isCooperado &&
      (cooperadoPilotFinanceiroExibirComSnapshotsLocais(user) ||
        cooperadoPilotAppDataTemFinanceiroLocal(user) ||
        (pagamentosHydratedCooperado &&
          isCooperadoInstantResumeEnabled() &&
          cooperadoLocalResumeReady(user))));

  useEffect(() => {
    if (!tabActive || messenger) return;
    const run = () => {
      if (isCooperado && user && cooperadoGaPausaTrabalhoFinanceiroPesado(user)) {
        return;
      }
      if (isCooperado && isCooperadoManualOperacionalSync() && user && data && coopIdEarly) {
        void resolveCooperativaCnpj(data, coopIdEarly, user).then((cnpj) => {
          if (cnpj) void runCooperadoForegroundOperacionalCheck(cnpj);
        });
        return;
      }
      if (!isCooperado) {
        // Pagar cooperados: não puxa operacional ao abrir a aba (evita retroceder o painel).
        return;
      }
      requestAppSync();
    };
    const idleTimeout =
      isCooperado && apresentacaoFinanceiroUi && isAppDataWarm() ? 6_000 : 2_500;
    if (typeof requestIdleCallback !== "undefined") {
      const id = requestIdleCallback(run, { timeout: idleTimeout });
      return () => cancelIdleCallback(id);
    }
    const t = window.setTimeout(run, idleTimeout > 3_000 ? 400 : 0);
    return () => window.clearTimeout(t);
  }, [messenger, isCooperado, tabActive, user, data, coopIdEarly, apresentacaoFinanceiroUi]);

  useEffect(() => {
    if (!tabActive || !data || !coopId || !user) {
      setCoopCnpjResumo("");
      return;
    }
    let cancel = false;
    void resolveCooperativaCnpj(data, coopId, user).then((c) => {
      if (!cancel) setCoopCnpjResumo(c ?? "");
    });
    return () => {
      cancel = true;
    };
  }, [data, coopId, user?.id, tabActive]);

  useEffect(() => {
    if (isCooperado || !coopId || !isAppDataWarm()) return;
    if (!staffGestaoPerfilReaplicarAbaLastGoodPermitido()) return;
    tryReaplicarPagarLastGoodSeRegrediuInStore(coopId);
  }, [isCooperado, coopId]);

  useEffect(() => {
    if (isCooperado || !data || !coopId) return;
    saveAbaLastGoodFromData(dataPagar ?? data, coopId, "pagar");
  }, [isCooperado, data, dataPagar, coopId]);

  useEffect(() => {
    if (isCooperado || !user || !coopId || !data) return;
    if (getInstituicoesCatalogo(data, coopId).length > 0) return;
    let cancel = false;
    void resolveCooperativaCnpj(data, coopId, user).then((cnpj) => {
      if (cancel || !cnpj) return;
      void syncContratosFromCloud(cnpj);
    });
    return () => {
      cancel = true;
    };
    // Uma vez por cooperativa: pull pontual se o catálogo local está vazio.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isCooperado, user?.id, coopId]);

  /** Uma leitura BIC/paridade por revisão — cooperado mobile. */
  const paridadeCooperadoMobile = useMemo(() => {
    if (!tabActive || !isCooperado || !cooperadoId) return null;
    if (financeiroRemoto) return financeiroRemoto.paridade;
    const readParidade = (d: NonNullable<typeof data>) =>
      cooperadoLeituraFinanceiraExibicao(d, cooperadoId, coopId, {
        apresentacaoConsolidada: apresentacaoFinanceiroUi,
      });
    const store = (isAppDataWarm() ? getData() : data) ?? data;
    const live = store && coopId ? readParidade(store) : null;
    const fromSnapGuard = fichaResumoSnap
      ? resolveParidadeFromFichaResumoSnapshot(fichaResumoSnap)
      : null;
    const liveValor = live?.valorLiquido ?? 0;
    const snapValor = fromSnapGuard?.valorLiquido ?? 0;
    const overlayHb = linhasOverlayDebitoHbAReceber(cooperadoId, coopId);
    const withHybrid = (p: typeof live) =>
      p ? aplicarDebitoHbHibridoNaParidade(p, overlayHb) : p;
    const liquidadoPeloResponsavel = Boolean(
      store &&
        coopId &&
        cooperadoBicAutorizaZerarCardInicio(store, cooperadoId, coopId)
    );
    if (fromSnapGuard && snapValor > 0.005 && liveValor <= 0.005 && !liquidadoPeloResponsavel) {
      return withHybrid(fromSnapGuard);
    }
    if (liveValor > 0.005) return withHybrid(live);
    if (liquidadoPeloResponsavel) return withHybrid(live ?? fromSnapGuard);
    if (isCooperadoFinanceiroAppDataLiveRead()) {
      if (!store) return withHybrid(fromSnapGuard && snapValor > 0.005 ? fromSnapGuard : null);
      return withHybrid(live ?? (fromSnapGuard && snapValor > 0.005 ? fromSnapGuard : null));
    }
    if (financeiroDormant && fromSnapGuard && snapValor > 0.005) {
      const bicPadrao = isCooperadoBicExibicaoPadraoAtiva();
      if (bicPadrao && live && isAppDataWarm()) {
        const drift = Math.abs(snapValor - liveValor) > 0.02;
        if (drift && liveValor > 0.005) return withHybrid(live);
        return withHybrid(fromSnapGuard);
      }
      if (isBicCentralReadAuthorityEnabled() && live && isAppDataWarm() && liveValor > 0.005) {
        return withHybrid(live);
      }
      if (live && liveValor > 0.005 && Math.abs(snapValor - liveValor) > 0.02) return withHybrid(live);
      return withHybrid(fromSnapGuard);
    }
    if (!store) return withHybrid(fromSnapGuard && snapValor > 0.005 ? fromSnapGuard : null);
    return withHybrid(live ?? (fromSnapGuard && snapValor > 0.005 ? fromSnapGuard : null));
  }, [
    tabActive,
    isCooperado,
    data,
    cooperadoId,
    coopId,
    financeiroUiEpoch,
    financeiroDormant,
    fichaResumoSnap,
    apresentacaoFinanceiroUi,
    appDataWarmTick,
    financeiroRemoto,
  ]);

  const mesEmAberto = useMemo(() => {
    if (!tabActive || !cooperadoId) return getCurrentMesReferencia();
    if (isCooperado && paridadeCooperadoMobile?.mesesResumo.length) {
      const meses = paridadeCooperadoMobile.mesesResumo;
      return meses[meses.length - 1] ?? meses[0]!;
    }
    if ((messenger || pilotFinanceiroLeve) && fichaResumoSnap?.mesPrincipal) {
      return fichaResumoSnap.mesPrincipal;
    }
    if (!data) return getCurrentMesReferencia();
    return bicCentralMesPrincipalQuantoVouReceber(data, cooperadoId, coopId, {
      apresentacaoConsolidada: apresentacaoFinanceiroUi,
    });
  }, [
    tabActive,
    data,
    cooperadoId,
    coopId,
    isCooperado,
    paridadeCooperadoMobile,
    financeiroUiEpoch,
    apresentacaoFinanceiroUi,
    messenger,
    fichaResumoSnap,
  ]);

  const valorReceberConsolidado = useMemo(() => {
    if (!tabActive || !data || !cooperadoId) return null;
    if (isCooperado && paridadeCooperadoMobile) {
      const meses = paridadeCooperadoMobile.mesesResumo;
      const mes = meses[0] ?? "";
      return {
        mes,
        meses,
        mesLabel: paridadeCooperadoMobile.mesLabel,
        valor: paridadeCooperadoMobile.valorLiquido,
        valorRecibo: paridadeCooperadoMobile.valorLiquido,
        aguardandoAssinatura: paridadeCooperadoMobile.consolidado.aguardandoAssinatura,
      };
    }
    return bicCentralQuantoVouReceberParaExibicao(data, cooperadoId, coopId, {
      apresentacaoConsolidada: apresentacaoFinanceiroUi,
    }).value;
  }, [
    tabActive,
    data,
    cooperadoId,
    coopId,
    isCooperado,
    paridadeCooperadoMobile,
    apresentacaoFinanceiroUi,
    financeiroUiEpoch,
  ]);

  const mesesPendentesQuantoVouReceber = useMemo(() => {
    if (!tabActive || !data || !cooperadoId || !isCooperado) return [];
    if (paridadeCooperadoMobile?.mesesResumo.length) return paridadeCooperadoMobile.mesesResumo;
    return bicCentralListarMesesPendentesQuantoVouReceber(data, cooperadoId, coopId, {
      apresentacaoConsolidada: apresentacaoFinanceiroUi,
    });
  }, [
    tabActive,
    cooperadoId,
    coopId,
    data,
    isCooperado,
    paridadeCooperadoMobile,
    financeiroUiEpoch,
    apresentacaoFinanceiroUi,
  ]);

  const mesesHistoricoPagamentoCooperado = useMemo(() => {
    if (!data || !cooperadoId) return [];
    return listarMesesComPagamentoRegistradoCooperado(data, cooperadoId, coopId);
  }, [data, cooperadoId, coopId]);

  const mesesHistoricoPagamentoResponsavel = useMemo(() => {
    if (!data || !coopId || isCooperado || !cooperadoFilter) return [];
    return listarMesesComPagamentoRegistradoCooperado(data, cooperadoFilter, coopId);
  }, [coopId, cooperadoFilter, data, isCooperado]);

  const visualizandoHistorico = isCooperado && abaMesCooperado !== "aberto";
  const visualizandoHistoricoPagamentoResponsavel =
    !isCooperado && aba === "pagar" && abaMesPagamentoResponsavel !== "pendente";

  const mesAtivo = isCooperado
    ? visualizandoHistorico
      ? abaMesCooperado
      : mesEmAberto
    : visualizandoHistoricoPagamentoResponsavel
      ? abaMesPagamentoResponsavel
      : mesFilter;

  const mesAtivoExibicao = mesAtivo;

  useEffect(() => {
    if (!isCooperado) return;
    if (searchParams.get("mes")) {
      const m = searchParams.get("mes")!;
      if (mesesHistoricoPagamentoCooperado.includes(m)) {
        setAbaMesCooperado(m);
      }
    }
  }, [isCooperado, searchParams, mesesHistoricoPagamentoCooperado]);

  const meses = useMemo(() => {
    if (!data) return [getCurrentMesReferencia()];
    const set = new Set((data.fichaCorrida ?? []).map((f) => f.mesReferencia));
    set.add(getCurrentMesReferencia());
    return [...set].sort().reverse();
  }, [data]);

  const {
    cooperadosComFicha,
    cooperadosParaPagar,
    pagamentosAguardandoAssinatura,
    pagamentosAguardandoVerificacao,
  } = useMemo(() => buildFichaCorridaStaffQueues({
    active: tabActive, isCooperado, data, cooperativaId: coopId, mes: mesAtivo,
  }), [tabActive, isCooperado, data, coopId, mesAtivo]);

  const coopCnpjDigits = useMemo(
    () => cooperativaCnpjDigitsFromAppData(data, coopId),
    [data, coopId]
  );

  const totalBadgeFilaPagar = useMemo(
    () =>
      responsavelBadgeFilaPagarCount({
        cooperadosParaPagarCount: cooperadosParaPagar.length,
        aguardandoAssinaturaCount: pagamentosAguardandoAssinatura.length,
        aguardandoVerificacaoCount: pagamentosAguardandoVerificacao.length,
        cnpjDigits: coopCnpjDigits || coopCnpjResumo,
      }),
    [
      coopCnpjDigits,
      coopCnpjResumo,
      cooperadosParaPagar.length,
      pagamentosAguardandoAssinatura.length,
      pagamentosAguardandoVerificacao.length,
    ]
  );

  const cooperadosNoSelect = !isCooperado && aba === "pagar" ? cooperadosParaPagar : cooperadosComFicha;

  useEffect(() => {
    if (isCooperado || aba !== "pagar" || !cooperadoFilter || !data || !coopId) return;
    if (cooperadosParaPagar.some((c) => c.id === cooperadoFilter)) return;
    const leitura = dataPagar ?? data;
    if (
      !cooperadoPendentePagamentoResponsavel(leitura, cooperadoFilter, undefined, coopId) &&
      !cooperadoTemNotaConferidaSemPix(leitura, cooperadoFilter, coopId)
    ) {
      setCooperadoFilter("");
    }
  }, [isCooperado, aba, cooperadoFilter, data, dataPagar, coopId, mesAtivo, cooperadosParaPagar]);

  useEffect(() => {
    setAbaMesPagamentoResponsavel("pendente");
  }, [cooperadoFilter, aba]);

  useEffect(() => {
    if (!isCooperado && aba === "pagar") {
      setPagamentoConfirmado(null);
    }
  }, [isCooperado, aba, cooperadoFilter]);

  const cooperadoSelecionadoId = isCooperado ? cooperadoId : cooperadoFilter;

  const financeiroAberto = useMemo(() => {
    if (!tabActive || !data || !cooperadoSelecionadoId) return null;
    if (isCooperado) return paridadeCooperadoMobile?.consolidado ?? null;
    return bicCentralGetConsolidadoFinanceiroCooperado(
      dataPagar ?? data,
      cooperadoSelecionadoId,
      coopId
    );
  }, [
    tabActive,
    data,
    dataPagar,
    cooperadoSelecionadoId,
    coopId,
    isCooperado,
    paridadeCooperadoMobile,
    financeiroUiEpoch,
  ]);

  /** Meses do resumo consolidado — mesma lista que Pagar/responsável (paridade universal). */
  const mesesFinanceiroCooperado = useMemo(() => {
    if (!isCooperado) return [];
    if (paridadeCooperadoMobile?.mesesResumo.length) return paridadeCooperadoMobile.mesesResumo;
    return mesesPendentesQuantoVouReceber;
  }, [isCooperado, paridadeCooperadoMobile, mesesPendentesQuantoVouReceber]);

  const resumosMesEmAbertoCooperado = useMemo(() => {
    if (!tabActive || !isCooperado || !data || !cooperadoSelecionadoId) return [];
    const list = listarResumosFichaEmAbertoCooperado(data, cooperadoSelecionadoId, coopId);
    if (list.length > 0) {
      return [...list].sort((a, b) => b.mesReferencia.localeCompare(a.mesReferencia));
    }
    if (mesesFinanceiroCooperado.length === 0) return [];
    return mesesFinanceiroCooperado
      .filter((mes) => !cooperadoMesQuitado(data, cooperadoSelecionadoId, mes))
      .map((mes) => getResumoMesEntregasCooperado(data, cooperadoSelecionadoId, mes, coopId))
      .filter((r) => r.valorAReceber > 0.005 || r.conferidas > 0)
      .sort((a, b) => b.mesReferencia.localeCompare(a.mesReferencia));
  }, [
    tabActive,
    isCooperado,
    data,
    cooperadoSelecionadoId,
    coopId,
    mesesFinanceiroCooperado,
    financeiroUiEpoch,
  ]);

  const mesReferenciaHbCooperado = useMemo(() => {
    if (!isCooperado) return mesAtivo;
    return mesesFinanceiroCooperado[0] ?? mesAtivo;
  }, [isCooperado, mesesFinanceiroCooperado, mesAtivo]);

  const mesesPendentesPagamento = useMemo(() => {
    if (!data || !cooperadoSelecionadoId || isCooperado || !coopId) return [];
    const leitura = dataPagar ?? data;
    const meses = listarMesesEmAbertoPagamentoResponsavel(leitura, cooperadoSelecionadoId, coopId);
    if (meses.length) return meses;
    return listarMesesNotaConferidaSemPix(leitura, cooperadoSelecionadoId, coopId);
  }, [coopId, cooperadoSelecionadoId, data, dataPagar, isCooperado]);

  const mesLancamentoAvulsoPagar = useMemo(() => {
    if (isCooperado || aba !== "pagar" || visualizandoHistoricoPagamentoResponsavel) {
      return mesAtivo;
    }
    return mesReferenciaLancamentoAvulsoPagar(mesesPendentesPagamento, mesAtivo);
  }, [
    isCooperado,
    aba,
    visualizandoHistoricoPagamentoResponsavel,
    mesesPendentesPagamento,
    mesAtivo,
  ]);

  const resumoPagamentoConsolidado = useMemo(() => {
    if (!data || !cooperadoSelecionadoId || isCooperado || !mesesPendentesPagamento.length) return null;
    return getResumoPagamentoConsolidadoCooperado(
      dataPagar ?? data,
      cooperadoSelecionadoId,
      mesesPendentesPagamento,
      coopId
    );
  }, [coopId, cooperadoSelecionadoId, data, dataPagar, isCooperado, mesesPendentesPagamento]);

  useEffect(() => {
    setLancamentosPagarExpandido(false);
    setHistoricoEntregasExpandido(false);
  }, [cooperadoSelecionadoId, mesAtivo, aba]);

  const cooperadoSelecionado = useMemo(() => {
    if (!data || !cooperadoSelecionadoId) return undefined;
    return (
      resolverCooperadoParaPagamento(data, cooperadoSelecionadoId, coopId) ??
      data.cooperados.find((c) => c.id === cooperadoSelecionadoId) ??
      cooperadosComFicha.find((c) => c.id === cooperadoSelecionadoId)
    );
  }, [data, cooperadoSelecionadoId, cooperadosComFicha, coopId]);

  const nomeCooperado = useMemo(() => {
    if (!data || !cooperadoSelecionadoId) return "";
    return getCooperadoNomeResolvido(data, cooperadoSelecionadoId, coopId);
  }, [data, cooperadoSelecionadoId, coopId]);

  const arquivoMes = useMemo(() => {
    if (!data || !cooperadoSelecionadoId) return undefined;
    return getArquivoMensalCooperado(data, cooperadoSelecionadoId, mesAtivo, coopId);
  }, [data, cooperadoSelecionadoId, mesAtivo, coopId]);

  const ajustesCompartilhadosMes = useMemo(() => {
    if (!data || !coopId) return undefined;
    return getAjustesCompartilhadosFichaMes(data, coopId, mesAtivo);
  }, [data, coopId, mesAtivo]);

  const mensalidadePadrao = useMemo(() => {
    if (!data || !cooperadoSelecionadoId) return 0;
    return getMensalidadeFixaMes(data, cooperadoSelecionadoId, mesAtivo, coopId);
  }, [data, cooperadoSelecionadoId, mesAtivo, coopId]);

  const statusCota = useMemo(() => {
    if (!data || !cooperadoSelecionadoId) return "sem_cota" as const;
    return getStatusCotaCooperado(data, cooperadoSelecionadoId, mesAtivo);
  }, [data, cooperadoSelecionadoId, mesAtivo]);

  useEffect(() => {
    if (!coopId || !data) return;
    if (isCooperado) {
      if (!cooperadoSelecionadoId) return;
      setMensalidadeInput(String(mensalidadePadrao || ""));
      setDescontoAvulsoInput(String(arquivoMes?.descontoAvulso ?? ajustesCompartilhadosMes?.descontoAvulso ?? ""));
      setDescontoAvulsoMotivo(arquivoMes?.descontoAvulsoMotivo ?? ajustesCompartilhadosMes?.descontoAvulsoMotivo ?? "");
      return;
    }
    const mensalidade =
      ajustesCompartilhadosMes?.mensalidadeFixa ??
      (cooperadoSelecionadoId
        ? getMensalidadeFixaMes(data, cooperadoSelecionadoId, mesAtivo, coopId)
        : data.cooperativas.find((c) => c.id === coopId)?.mensalidadeConfig?.valorPadrao ?? 0);
    setMensalidadeInput(String(mensalidade ?? ""));
    setDescontoAvulsoInput(String(ajustesCompartilhadosMes?.descontoAvulso ?? ""));
    setDescontoAvulsoMotivo(ajustesCompartilhadosMes?.descontoAvulsoMotivo ?? "");
  }, [
    isCooperado,
    cooperadoSelecionadoId,
    mesAtivo,
    mensalidadePadrao,
    arquivoMes,
    ajustesCompartilhadosMes,
    coopId,
    data,
  ]);

  const salvarAjustesFicha = useCallback(() => {
    if (!user || !data || !coopId || isCooperado) return;
    const mensalidadeFixa = parseFloat(mensalidadeInput.replace(",", ".")) || 0;
    const descontoAvulso = parseFloat(descontoAvulsoInput.replace(",", ".")) || 0;
    const patch = {
      mensalidadeFixa,
      descontoAvulso,
      descontoAvulsoMotivo: descontoAvulsoMotivo.trim() || undefined,
    };
    updateData((d) => {
      const ajustesFichaMes = upsertAjustesFichaMesCooperativa(d, coopId, mesAtivo, patch);
      return addAuditEntry(
        {
          ...d,
          ajustesFichaMes,
          arquivosMensais: aplicarAjustesFichaMesTodosCooperados({ ...d, ajustesFichaMes }, coopId, mesAtivo, patch),
        },
        {
          entityType: "ficha_corrida",
          entityId: coopId,
          action: "editar",
          userId: user.id,
          userName: user.name,
          changes: `Mensalidade e desconto avulso de ${formatMesReferencia(mesAtivo)} aplicados a todos os cooperados`,
        }
      );
    });
    void (async () => {
      const d = getData();
      const cnpj = await resolveCooperativaCnpj(d, coopId, user);
      if (cnpj) await pushOperacionalToCloud(cnpj, d, coopId, { authoritative: true });
    })();
  }, [user, data, coopId, isCooperado, mensalidadeInput, descontoAvulsoInput, descontoAvulsoMotivo, mesAtivo]);

  const pushOperacional = useCallback(() => {
    void (async () => {
      if (!user || !coopId) return;
      const d = getData();
      const cnpj = await resolveCooperativaCnpj(d, coopId, user);
      if (cnpj) await pushOperacionalToCloud(cnpj, d, coopId, { authoritative: true });
    })();
  }, [user, coopId]);

  const handleLancarAvulsoReceber = useCallback(
    (params: {
      motivo: string;
      valor: number;
      dataLancamento: string;
      natureza: "credito" | "debito";
    }) => {
      if (!user || !coopId || !cooperadoSelecionadoId || isCooperado) return;
      const ehDebito = params.natureza === "debito";
      updateData((d) => {
        const next = criarValorAvulsoReceber(d, {
          cooperativaId: coopId,
          cooperadoId: cooperadoSelecionadoId,
          mesReferencia: mesLancamentoAvulsoPagar,
          motivo: params.motivo,
          valor: params.valor,
          natureza: params.natureza,
          responsavel: user.name,
          dataLancamento: params.dataLancamento,
        });
        return addAuditEntry(next, {
          entityType: "ficha_corrida",
          entityId: cooperadoSelecionadoId,
          action: "criar",
          userId: user.id,
          userName: user.name,
          changes: `${ehDebito ? "Débito avulso" : "Valor avulso a receber"}: ${formatCurrency(params.valor)} · ${params.motivo}`,
        });
      });
      setAvulsoReceberMotivo("");
      setAvulsoReceberValor("");
      setAvulsoReceberData(new Date().toISOString().split("T")[0]);
      pushOperacional();
    },
    [user, coopId, cooperadoSelecionadoId, isCooperado, mesLancamentoAvulsoPagar, pushOperacional]
  );

  const handleRemoverAvulsoReceber = useCallback(
    (id: string) => {
      if (!user || isCooperado) return;
      updateData((d) =>
        addAuditEntry(cancelarValorAvulsoReceber(d, id), {
          entityType: "ficha_corrida",
          entityId: id,
          action: "excluir",
          userId: user.id,
          userName: user.name,
          changes: "Valor avulso a receber removido",
        })
      );
      pushOperacional();
    },
    [user, isCooperado, pushOperacional]
  );

  const [cotaSaving, setCotaSaving] = useState(false);
  const [cotaError, setCotaError] = useState("");
  const cotaSavingRef = useRef(false);
  const confirmarCotaIngressoPaga = useCallback(() => {
    if (cotaSavingRef.current) return;
    if (!user || !cooperadoSelecionadoId || !coopId || isCooperado) return;
    if (!check("ficha_corrida", "edit")) return;
    if (getStatusCotaCooperado(getData(), cooperadoSelecionadoId, mesAtivo) === "paga" && !cotaError) return;
    cotaSavingRef.current = true; setCotaSaving(true); setCotaError("");

    const next = updateData((d) =>
      addAuditEntry(setCotaIngressoCooperado(d, cooperadoSelecionadoId, coopId, mesAtivo, true), {
        entityType: "cooperado",
        entityId: cooperadoSelecionadoId,
        action: "editar",
        userId: user.id,
        userName: user.name,
        changes: `Cota de ingresso · ${formatMesReferencia(mesAtivo)} · paga`,
      })
    );

    void (async () => {
      try {
        const cnpj = await resolveCooperativaCnpj(next, coopId, user);
        if (!cnpj) throw new Error("Não foi possível identificar a cooperativa para salvar a cota.");
        await pushOperacionalToCloud(cnpj, next, coopId, { authoritative: true, throwOnError: true, skipBulkCooperadosCloudPush: true });
      } catch (e) { setCotaError(e instanceof Error ? e.message : "Não foi possível salvar a cota na nuvem."); }
      finally { cotaSavingRef.current = false; setCotaSaving(false); }
    })();
  }, [user, cooperadoSelecionadoId, coopId, isCooperado, mesAtivo, check, cotaError]);

  useEffect(() => { const timer = window.setTimeout(() => setCotaError(""), 0); return () => window.clearTimeout(timer); }, [cooperadoSelecionadoId, mesAtivo]);

  const blocoCotaIngressoResponsavel =
    !isCooperado && cooperadoSelecionadoId && check("ficha_corrida", "edit") ? (
      <div className="flex flex-wrap items-center gap-3 mb-4">
        {cotaError && <div className="w-full text-sm text-red-700" role="alert">{cotaError}<Button size="sm" variant="secondary" className="ml-2" onClick={confirmarCotaIngressoPaga} disabled={cotaSaving}>Tentar salvar novamente</Button></div>}
        {statusCota === "paga" ? (
          <span className="inline-flex items-center gap-1 text-sm font-medium text-green-700 bg-green-50 px-3 py-1 rounded-full">
            <CheckCircle2 size={14} /> {cotaSaving ? "Salvando cota…" : cotaError ? "Cota pendente de sincronização" : "Cota paga"} · {formatMesReferencia(mesAtivo)}
          </span>
        ) : (
          <>
            <span className="inline-flex items-center gap-1 text-sm font-bold text-red-600 bg-red-50 px-3 py-1 rounded-full border border-red-200">
              Cota não paga · {formatMesReferencia(mesAtivo)}
            </span>
            <Button size="sm" variant="secondary" onClick={confirmarCotaIngressoPaga} disabled={cotaSaving}>
              {cotaSaving ? "Salvando cota…" : "Confirmar cota paga"}
            </Button>
          </>
        )}
      </div>
    ) : null;

  const resumoItensMes = useMemo(() => {
    if (!data || !cooperadoSelecionadoId) return { itens: [], entregas: 0, valorBruto: 0 };
    return agregarItensFichaMes(data, cooperadoSelecionadoId, mesAtivo, coopId);
  }, [data, cooperadoSelecionadoId, mesAtivo, coopId]);

  const fichasPendentesMes = useMemo(() => {
    if (!data || !cooperadoSelecionadoId) return [];
    const meses =
      isCooperado && !visualizandoHistorico && mesesFinanceiroCooperado.length > 1
        ? mesesFinanceiroCooperado
        : !isCooperado && aba === "pagar" && mesesPendentesPagamento.length
          ? mesesPendentesPagamento
          : [mesAtivo];
    return meses.flatMap((mes) =>
      listarFichasEmAbertoPagamento(data, cooperadoSelecionadoId, mes, coopId)
    );
  }, [
    data,
    cooperadoSelecionadoId,
    mesAtivo,
    coopId,
    isCooperado,
    aba,
    mesesPendentesPagamento,
    mesesFinanceiroCooperado,
    visualizandoHistorico,
  ]);

  const cooperadosParaDivisao = useMemo(() => {
    if (!tabActive || isCooperado || !data || !coopId || !cooperadoSelecionadoId) return [];
    return listCooperadosDaCooperativa(data, coopId).filter((c) => c.id !== cooperadoSelecionadoId);
  }, [tabActive, isCooperado, data, coopId, cooperadoSelecionadoId]);

  const notaDivisaoAtual = useMemo(() => {
    if (!data || !divisaoFicha) return undefined;
    return data.notasPedido.find((n) => n.id === divisaoFicha.notaPedidoId);
  }, [data, divisaoFicha]);

  const resumoAjustes = useMemo(() => {
    if (isCooperado) return undefined;
    return {
      mensalidadeFixa: parseFloat(mensalidadeInput.replace(",", ".")) || 0,
      descontoAvulso: parseFloat(descontoAvulsoInput.replace(",", ".")) || 0,
      descontoAvulsoMotivo: descontoAvulsoMotivo.trim() || undefined,
    };
  }, [isCooperado, mensalidadeInput, descontoAvulsoInput, descontoAvulsoMotivo]);

  const pagamentoAguardando = useMemo(() => {
    if (!data || !cooperadoSelecionadoId) return undefined;
    return isCooperado
      ? getPagamentoPendenteAssinaturaReciboCooperado(data, cooperadoSelecionadoId)
      : getPagamentoAguardandoCooperado(data, cooperadoSelecionadoId);
  }, [data, cooperadoSelecionadoId, isCooperado]);

  const { exibirAguardandoAssinatura, conferindoPagamentoNuvem } =
    useCooperadoExibirAguardandoAssinatura(isCooperado && !!pagamentoAguardando);
  const { syncingForUi: syncCooperadoFinanceiro, cooperadoPagamentosHydrated } = useSyncStatus();
  const syncCooperadoFinanceiroUi = cooperadoBicFinanceiroSyncHintForUi(syncCooperadoFinanceiro, {
    onFinanceiroScreen: tabActive && isCooperado,
    cooperadoBicAuthority: isCooperadoBicExibicaoPadraoAtiva(),
  });

  const financeiroUiSnapshot = useCooperadoFinanceiroUiSnapshot({
    active: tabActive && isCooperado,
    data,
    cooperadoId: cooperadoId ?? undefined,
    cooperativaId: coopId,
    frozenFinanceiroEpoch: financeiroDormant ? readModelsRevision : undefined,
    opts: {
      apresentacaoConsolidada: apresentacaoFinanceiroUi,
      carregandoNuvem: !apresentacaoFinanceiroUi && syncCooperadoFinanceiroUi,
      financeiroSincronizando: !apresentacaoFinanceiroUi && syncCooperadoFinanceiroUi,
      dataReady: apresentacaoFinanceiroUi || cooperadoPagamentosHydrated,
      conferindoPagamentoNuvem,
    },
  });

  const pagamentoAguardandoExibicao = useMemo(() => {
    if (!fluxoReciboAssinatura) return undefined;
    if (!isCooperado) {
      if (visualizandoHistoricoPagamentoResponsavel) return undefined;
      return pagamentoAguardando;
    }
    if (!pagamentoAguardando || !exibirAguardandoAssinatura) return undefined;
    if (abaMesCooperado === "aberto") return undefined;
    const mesesPg = getMesesReferenciaPagamento(pagamentoAguardando);
    if (!mesesPg.includes(abaMesCooperado)) return undefined;
    return pagamentoAguardando;
  }, [
    fluxoReciboAssinatura,
    isCooperado,
    pagamentoAguardando,
    exibirAguardandoAssinatura,
    abaMesCooperado,
    visualizandoHistoricoPagamentoResponsavel,
  ]);

  useEffect(() => {
    if (!isCooperado || !fluxoReciboAssinatura || searchParams.get("assinar") !== "1") return;
    if (!pagamentoAguardando || !exibirAguardandoAssinatura) return;
    const mesesPg = getMesesReferenciaPagamento(pagamentoAguardando);
    const mesAlvo = mesesPg[0];
    if (!mesAlvo) return;
    if (abaMesCooperado !== mesAlvo) {
      setAbaMesCooperado(mesAlvo);
      return;
    }
    setAssinaturaModal(true);
  }, [
    isCooperado,
    fluxoReciboAssinatura,
    searchParams,
    pagamentoAguardando,
    exibirAguardandoAssinatura,
    abaMesCooperado,
  ]);

  useEffect(() => {
    if (!assinaturaModal || !isCooperado || !cooperadoSelecionado) return;
    const url = getAssinaturaCadastroDataUrl(cooperadoSelecionado);
    if (url && cooperadoPodeUsarAssinaturaEmDocumentos(cooperadoSelecionado)) {
      setAssinatura((prev) => prev ?? url);
    }
  }, [assinaturaModal, isCooperado, cooperadoSelecionado]);

  const resumoItensPagamento = useMemo(() => {
    if (!data || !cooperadoSelecionadoId) return resumoItensMes;
    if (pagamentoAguardandoExibicao) {
      return agregarItensFichaMeses(
        data,
        cooperadoSelecionadoId,
        getMesesReferenciaPagamento(pagamentoAguardandoExibicao),
        coopId
      );
    }
    if (!isCooperado && mesesPendentesPagamento.length > 1) {
      return agregarItensFichaMeses(
        dataPagar ?? data,
        cooperadoSelecionadoId,
        mesesPendentesPagamento,
        coopId,
        {
          apenasPendentes: true,
        }
      );
    }
    if (!isCooperado && mesesPendentesPagamento.length === 1) {
      return agregarItensFichaMes(
        dataPagar ?? data,
        cooperadoSelecionadoId,
        mesesPendentesPagamento[0],
        coopId,
        {
          apenasPendentes: true,
        }
      );
    }
    return resumoItensMes;
  }, [
    coopId,
    data,
    dataPagar,
    cooperadoSelecionadoId,
    isCooperado,
    mesesPendentesPagamento,
    pagamentoAguardandoExibicao,
    resumoItensMes,
  ]);

  const pagamentoConfirmadoMes = useMemo(() => {
    if (!data || !cooperadoSelecionadoId) return undefined;
    return getPagamentoConfirmadoMes(data, cooperadoSelecionadoId, mesAtivoExibicao);
  }, [data, cooperadoSelecionadoId, mesAtivoExibicao]);

  const pagamentoRegistradoMes = useMemo(() => {
    if (!data || !cooperadoSelecionadoId) return undefined;
    return getPagamentoRegistradoMes(data, cooperadoSelecionadoId, mesAtivoExibicao);
  }, [data, cooperadoSelecionadoId, mesAtivoExibicao]);

  const cooperadoVistaMesHistorico =
    (isCooperado && visualizandoHistorico && !!pagamentoRegistradoMes) ||
    (visualizandoHistoricoPagamentoResponsavel && !!pagamentoRegistradoMes);

  const exibicaoOpts = useMemo(() => {
    if (!data || !cooperadoSelecionadoId) return undefined;
    return bicCentralBuildValorExibicaoCooperadoOpts(data, cooperadoSelecionadoId, mesAtivo, coopId);
  }, [data, cooperadoSelecionadoId, mesAtivo, coopId]);

  useSyncContaCoopValorReceberPilot(
    !financeiroDormant && tabActive && exibicaoOpts && cooperadoSelecionadoId && coopId
      ? {
          cooperadoId: cooperadoSelecionadoId,
          mesReferencia: isCooperado ? mesReferenciaHbCooperado : mesAtivo,
          cooperativaId: coopId,
          cooperadoNome: exibicaoOpts.cooperadoNome,
          user,
          initialDelayMs: 600,
        }
      : undefined
  );

  const resumo = useMemo(() => {
    if (!data || !cooperadoSelecionadoId) return null;
    const staffFichaPagarPendente =
      !isCooperado && aba === "pagar" && !visualizandoHistoricoPagamentoResponsavel;
    if (staffFichaPagarPendente) {
      const staffResumo = pickResumoStaffFichaPagar({
        data: dataPagar ?? data,
        cooperadoId: cooperadoSelecionadoId,
        cooperativaId: coopId,
        mesesPendentesPagamento,
        resumoPagamentoConsolidado,
        financeiroAberto,
        pagamentoAguardando: pagamentoAguardandoExibicao ?? pagamentoAguardando,
        mesAtivo,
        resumoAjustes,
        fluxoReciboAssinatura,
      });
      if (staffResumo) return staffResumo;
      if (financeiroAberto && !pagamentoAguardando) {
        return financeiroAberto.resumo;
      }
      if (resumoPagamentoConsolidado) {
        return resumoPagamentoConsolidado;
      }
    }
    if (!isCooperado && aba === "ficha" && cooperadoSelecionadoId) {
      const mesAberto = mesReferenciaPagamentoResponsavelEmAberto(
        data,
        cooperadoSelecionadoId,
        mesAtivo,
        coopId
      );
      if (!mesAberto && pagamentoConfirmadoMes) {
        return resumoFromPagamento(pagamentoConfirmadoMes);
      }
    }
    if (isCooperado && !visualizandoHistorico && paridadeCooperadoMobile) {
      if (conferindoPagamentoNuvem && paridadeCooperadoMobile.valorLiquido > 0) {
        return paridadeCooperadoMobile.resumo;
      }
      if (
        fluxoReciboAssinatura &&
        pagamentoAguardandoExibicao &&
        paridadeCooperadoMobile.consolidado.aguardandoAssinatura &&
        paridadeCooperadoMobile.valorLiquido <= 0
      ) {
        return resumoFromPagamento(pagamentoAguardandoExibicao);
      }
      if (
        !fluxoReciboAssinatura ||
        paridadeCooperadoMobile.valorLiquido > 0 ||
        (paridadeCooperadoMobile.resumo.descontosExtras?.length ?? 0) > 0 ||
        paridadeCooperadoMobile.resumo.valorEntregas > 0
      ) {
        return paridadeCooperadoMobile.resumo;
      }
    }
    if (isCooperado && !visualizandoHistorico && conferindoPagamentoNuvem) {
      return bicCentralGetResumoPagamentoExibicao(
        data,
        cooperadoSelecionadoId,
        mesAtivo,
        coopId,
        ajustesCompartilhadosMes
      );
    }
    if (
      pagamentoConfirmado &&
      (!isCooperado || visualizandoHistorico) &&
      !staffFichaPagarPendente
    ) {
      return resumoFromPagamento(pagamentoConfirmado);
    }
    const aguardandoResumo = fluxoReciboAssinatura
      ? isCooperado
        ? pagamentoAguardandoExibicao
        : pagamentoAguardando
      : undefined;
    if (
      aguardandoResumo &&
      !(staffFichaPagarPendente && mesesPendentesPagamento.length > 0)
    ) {
      const temEntregaNova =
        isCooperado &&
        !visualizandoHistorico &&
        (paridadeCooperadoMobile?.valorLiquido ?? 0) > 0;
      if (!temEntregaNova) return resumoFromPagamento(aguardandoResumo);
    }
    if (visualizandoHistorico && pagamentoConfirmadoMes) {
      return resumoFromPagamento(pagamentoConfirmadoMes);
    }
    if (!isCooperado && aba !== "ficha" && financeiroAberto && !pagamentoAguardando && !staffFichaPagarPendente) {
      return financeiroAberto.resumo;
    }
    if (!isCooperado && aba !== "ficha" && resumoPagamentoConsolidado && !staffFichaPagarPendente) {
      return resumoPagamentoConsolidado;
    }
    return bicCentralGetResumoPagamentoExibicao(
      data,
      cooperadoSelecionadoId,
      mesAtivo,
      coopId,
      isCooperado ? ajustesCompartilhadosMes : resumoAjustes
    );
  }, [
    data,
    dataPagar,
    cooperadoSelecionadoId,
    mesAtivo,
    coopId,
    resumoAjustes,
    isCooperado,
    ajustesCompartilhadosMes,
    pagamentoAguardando,
    pagamentoAguardandoExibicao,
    pagamentoConfirmado,
    visualizandoHistorico,
    pagamentoConfirmadoMes,
    resumoPagamentoConsolidado,
    mesesPendentesQuantoVouReceber,
    financeiroAberto,
    financeiroUiEpoch,
    valorReceberConsolidado?.valor,
    conferindoPagamentoNuvem,
    paridadeCooperadoMobile,
    fluxoReciboAssinatura,
    aba,
    visualizandoHistoricoPagamentoResponsavel,
  ]);

  const resumoExibicao =
    resumo ??
    (isCooperado && paridadeCooperadoMobile?.resumo ? paridadeCooperadoMobile.resumo : null);

  const mesesResumoHbFicha = useMemo(() => {
    if (!data || !cooperadoSelecionadoId) return [];
    if (visualizandoHistorico && mesAtivo) return [mesAtivo];
    if (isCooperado && paridadeCooperadoMobile?.mesesResumo.length) {
      return paridadeCooperadoMobile.mesesResumo;
    }
    if (aba === "pagar") {
      const { mesesResumo } = cooperadoLeituraFinanceiraExibicao(
        dataPagar ?? data,
        cooperadoSelecionadoId,
        coopId
      );
      if (mesesResumo.length > 0) return mesesResumo;
    }
    return mesAtivo ? [mesAtivo] : [];
  }, [
    data,
    dataPagar,
    cooperadoSelecionadoId,
    coopId,
    isCooperado,
    paridadeCooperadoMobile,
    aba,
    visualizandoHistorico,
    mesAtivo,
    financeiroUiEpoch,
  ]);

  const totalPendente = isCooperado
    ? visualizandoHistorico
      ? resumoExibicao && exibicaoOpts
        ? bicCentralGetValorExibicaoCooperado(resumoExibicao, exibicaoOpts)
        : 0
      : (paridadeCooperadoMobile?.valorLiquido ?? financeiroAberto?.valorLiquido ?? 0)
    : visualizandoHistorico
      ? resumoExibicao && exibicaoOpts
        ? bicCentralGetValorExibicaoCooperado(resumoExibicao, exibicaoOpts)
        : 0
      : (resumoExibicao?.valorLiquido ?? financeiroAberto?.valorLiquido ?? 0);

  const descontosExtrasResumo = useMemo(() => {
    if (isCooperado && !visualizandoHistorico && paridadeCooperadoMobile) {
      return paridadeCooperadoMobile.descontosExtras;
    }
    if (!data || !cooperadoSelecionadoId) return [];
    if (visualizandoHistorico && resumoExibicao) {
      return resumoExibicao.descontosExtras;
    }
    if (isCooperado && paridadeCooperadoMobile) {
      return paridadeCooperadoMobile.descontosExtras;
    }
    if (aba === "pagar") {
      if (resumoExibicao) return resumoExibicao.descontosExtras ?? [];
      return cooperadoLeituraFinanceiraExibicao(dataPagar ?? data, cooperadoSelecionadoId, coopId)
        .descontosExtras;
    }
    return [];
  }, [
    data,
    dataPagar,
    cooperadoSelecionadoId,
    coopId,
    isCooperado,
    paridadeCooperadoMobile,
    aba,
    visualizandoHistorico,
    resumoExibicao,
    financeiroUiEpoch,
  ]);

  const pagarStep: 1 | 2 | 3 | 4 = (isCooperado ? pagamentoAguardandoExibicao : pagamentoAguardando)
    ? 4
    : confirmPagamento
      ? 3
      : pixStepVisited || pixModalOpen
        ? 2
        : 1;
  const totalExibido =
    visualizandoHistorico && pagamentoConfirmadoMes
      ? pagamentoConfirmadoMes.valorLiquido
      : totalPendente;

  const pendentePagamentoResponsavel = useMemo(() => {
    if (!data || !cooperadoSelecionadoId) return false;
    const leitura = dataPagar ?? data;
    return (
      cooperadoPendentePagamentoResponsavel(leitura, cooperadoSelecionadoId, undefined, coopId) ||
      (!isCooperado && cooperadoTemNotaConferidaSemPix(leitura, cooperadoSelecionadoId, coopId))
    );
  }, [data, dataPagar, cooperadoSelecionadoId, coopId, isCooperado]);

  const resumoItensExibicao = useMemo(() => {
    const cacheEntregas =
      isCooperado && (fichaResumoSnap?.itensEntregas?.itens.length ?? 0) > 0
        ? fichaResumoSnap!.itensEntregas!
        : null;
    const comCache = (vivo: ReturnType<typeof agregarItensFichaMes>) =>
      escolherItensFichaExibicao(vivo, cacheEntregas, isCooperado && !visualizandoHistorico, Boolean(data));
    if (!data || !cooperadoSelecionadoId) return comCache(resumoItensMes);
    if (!isCooperado && aba === "pagar") return resumoItensPagamento;
    if (isCooperado && !visualizandoHistorico) {
      const leitura = projetarQuitacaoRemotaNasFichas(data, financeiroRemoto, cooperadoSelecionadoId, coopId ?? "");
      if (mesesFinanceiroCooperado.length > 1) {
        return comCache(
          agregarItensFichaMeses(leitura, cooperadoSelecionadoId, mesesFinanceiroCooperado, coopId, {
            apenasPendentes: true,
          })
        );
      }
      return comCache(
        agregarItensFichaMes(leitura, cooperadoSelecionadoId, mesAtivo, coopId, {
          apenasPendentes: true,
        })
      );
    }
    if (
      !visualizandoHistorico &&
      (pendentePagamentoResponsavel || pagamentoAguardando)
    ) {
      if (isCooperado && mesesFinanceiroCooperado.length > 1) {
        return comCache(
          agregarItensFichaMeses(data, cooperadoSelecionadoId, mesesFinanceiroCooperado, coopId, {
            apenasPendentes: true,
          })
        );
      }
      if (!isCooperado && mesesPendentesPagamento.length > 1) {
        return agregarItensFichaMeses(
          dataPagar ?? data,
          cooperadoSelecionadoId,
          mesesPendentesPagamento,
          coopId,
          {
            apenasPendentes: true,
          }
        );
      }
      return comCache(
        agregarItensFichaMes(dataPagar ?? data, cooperadoSelecionadoId, mesAtivo, coopId, {
          apenasPendentes: true,
        })
      );
    }
    return comCache(resumoItensMes);
  }, [
    aba,
    coopId,
    cooperadoSelecionadoId,
    data,
    dataPagar,
    isCooperado,
    mesAtivo,
    mesesPendentesPagamento,
    mesesFinanceiroCooperado,
    pagamentoAguardando,
    pagamentoAguardandoExibicao,
    pendentePagamentoResponsavel,
    paridadeCooperadoMobile,
    resumoItensMes,
    fichaResumoSnap,
    financeiroRemoto,
    resumoItensPagamento,
    visualizandoHistorico,
  ]);

  const descontosRegistradosMes = useMemo(() => {
    if (!data || !cooperadoSelecionadoId) return [];
    const lista = descontosDoCooperadoNoMes(data, cooperadoSelecionadoId, mesAtivo);
    const temContaCoopNoResumo = (resumoExibicao?.descontosExtras ?? []).some((d) => d.tipo === "conta_coop");
    if (!temContaCoopNoResumo) return lista;
    return lista.filter((d) => !descontoManualDuplicaContaCoop(d));
  }, [data, cooperadoSelecionadoId, mesAtivo, resumoExibicao?.descontosExtras]);

  const getEscolaLabelCooperadoFinanceiro = useCallback(
    (n: NotaPedido) => {
      const inst = data?.instituicoes.find((i) => i.id === n.instituicaoId);
      return inst?.nome ?? "Escola";
    },
    [data?.instituicoes]
  );

  const resumosFotosMesAbertoCooperado = useMemo(() => {
    if (!isCooperado || !cooperadoSelecionadoId || visualizandoHistorico) return [];
    if (data) {
      const extra = [
        ...mesesFinanceiroCooperado,
        ...resumosMesEmAbertoCooperado.map((r) => r.mesReferencia),
      ];
      return listarResumosFotosAReceber(data, cooperadoSelecionadoId, coopId, extra);
    }
    return fichaResumoSnap?.fotosAReceber ?? [];
  }, [
    data,
    isCooperado,
    cooperadoSelecionadoId,
    coopId,
    visualizandoHistorico,
    mesesFinanceiroCooperado,
    resumosMesEmAbertoCooperado,
    fichaResumoSnap,
  ]);

  const resumoReciboPagamento = useMemo(() => {
    const pg = isCooperado ? pagamentoAguardandoExibicao : pagamentoAguardando;
    if (!pg) return null;
    return resumoReciboFromPagamento(pg, resumoItensPagamento);
  }, [isCooperado, pagamentoAguardando, pagamentoAguardandoExibicao, resumoItensPagamento]);

  const handlePixInvalido = () => {
    if (!cooperadoSelecionado || !user || !motivoPix.trim()) return;
    updateData((d) => {
      const updated = {
        ...d,
        cooperados: d.cooperados.map((c) =>
          c.id === cooperadoSelecionado.id
            ? { ...c, pixValido: false, pixInvalidoMotivo: motivoPix.trim(), updatedAt: new Date().toISOString() }
            : c
        ),
      };
      return addAuditEntry(updated, {
        entityType: "cooperado", entityId: cooperadoSelecionado.id, action: "editar",
        userId: user.id, userName: user.name, changes: `PIX inválido: ${motivoPix.trim()}`,
      });
    });
    void (async () => {
      const d = getData();
      const cnpj = await resolveCooperativaCnpj(d, coopId, user);
      const coop = d.cooperados.find((c) => c.id === cooperadoSelecionado.id);
      if (cnpj && coop) await pushCooperadoToCloud(cnpj, coop);
    })();
    setPixInvalidoOpen(false);
    setMotivoPix("");
  };

  const handleSalvarPixCooperado = () => {
    if (!cooperadoSelecionado || !user || !chavePixEdit.trim()) return;
    const chave = chavePixEdit.trim();
    updateData((d) => {
      const updated = {
        ...d,
        cooperados: d.cooperados.map((c) =>
          c.id === cooperadoSelecionado.id
            ? {
                ...c,
                chavePix: chave,
                pixValido: true,
                pixInvalidoMotivo: undefined,
                updatedAt: new Date().toISOString(),
              }
            : c
        ),
      };
      return addAuditEntry(updated, {
        entityType: "cooperado",
        entityId: cooperadoSelecionado.id,
        action: "editar",
        userId: user.id,
        userName: user.name,
        changes: "Chave PIX atualizada pelo responsável",
      });
    });
    void (async () => {
      const d = getData();
      const cnpj = await resolveCooperativaCnpj(d, coopId, user);
      const coop = d.cooperados.find((c) => c.id === cooperadoSelecionado.id);
      if (cnpj && coop) await pushCooperadoToCloud(cnpj, coop);
    })();
    setPixEditarOpen(false);
    setChavePixEdit("");
  };

  const abrirDivisaoEntrega = (ficha: FichaCorrida) => {
    if (!isDivisaoEntregaHabilitada()) return;
    const nota = data?.notasPedido.find((n) => n.id === ficha.notaPedidoId);
    const divisao = ficha.divisaoEntrega ?? nota?.divisaoEntrega;
    const origemId = divisao?.cooperadoOrigemId ?? ficha.cooperadoId;
    const outros =
      divisao?.participantes.filter((p) => p.cooperadoId !== origemId).map((p) => p.cooperadoId) ?? [];
    setDivisaoSelecionados(outros);
    setDivisaoFicha(ficha);
  };

  const toggleCooperadoDivisao = (cooperadoId: string) => {
    setDivisaoSelecionados((prev) =>
      prev.includes(cooperadoId) ? prev.filter((id) => id !== cooperadoId) : [...prev, cooperadoId]
    );
  };

  const handleConfirmarDivisao = async () => {
    if (!isDivisaoEntregaHabilitada()) return;
    if (!user || !coopId || !divisaoFicha || divisaoSelecionados.length === 0) return;
    setDivisaoSalvando(true);
    try {
      let notaAtualizada: NotaPedido | undefined;
      updateData((d) => {
        const next = dividirEntregaEntreCooperados(
          d,
          divisaoFicha.notaPedidoId,
          divisaoSelecionados,
          coopId
        );
        notaAtualizada = next.notasPedido.find((n) => n.id === divisaoFicha.notaPedidoId);
        return addAuditEntry(next, {
          entityType: "ficha_corrida",
          entityId: divisaoFicha.notaPedidoId,
          action: "editar",
          userId: user.id,
          userName: user.name,
          changes: `Entrega dividida entre ${1 + divisaoSelecionados.length} cooperados · ${divisaoFicha.descricao}`,
        });
      });
      const d = getData();
      const cnpj = await resolveCooperativaCnpj(d, coopId, user);
      if (cnpj && notaAtualizada) await patchNotaPedidoInCloud(cnpj, notaAtualizada);
      if (cnpj) await pushOperacionalToCloud(cnpj, d, coopId, { authoritative: true });
      setDivisaoFicha(null);
      setDivisaoSelecionados([]);
    } finally {
      setDivisaoSalvando(false);
    }
  };

  const handleConfirmarPagamento = () => {
    if (!cooperadoSelecionado || !user || !data || !coopId || totalPendente <= 0) return;
    const mesesPagar = mesesPendentesPagamento.length ? mesesPendentesPagamento : [mesAtivo];
    const mesPrincipal = mesesPagar[0];
    const mensalidadeFixa = parseFloat(mensalidadeInput.replace(",", ".")) || 0;
    const descontoAvulso = parseFloat(descontoAvulsoInput.replace(",", ".")) || 0;
    const patch = {
      mensalidadeFixa,
      descontoAvulso,
      descontoAvulsoMotivo: descontoAvulsoMotivo.trim() || undefined,
    };
    const ajustesPorMes = Object.fromEntries(mesesPagar.map((mes) => [mes, patch]));
    const leituraPagar = dataPagar ?? data;
    const pendenteAntes =
      cooperadoPendentePagamentoResponsavel(leituraPagar, cooperadoSelecionado.id, undefined, coopId) ||
      cooperadoTemNotaConferidaSemPix(leituraPagar, cooperadoSelecionado.id, coopId);
    const nextData = updateData((d) => {
      let comAjustes = reconciliarFichaFromNotasConferidas(d);
      for (const mes of mesesPagar) {
        const ajustesFichaMes = upsertAjustesFichaMesCooperativa(comAjustes, coopId, mes, patch);
        comAjustes = {
          ...comAjustes,
          ajustesFichaMes,
          arquivosMensais: aplicarAjustesFichaMesTodosCooperados(
            { ...comAjustes, ajustesFichaMes },
            coopId,
            mes,
            patch
          ),
        };
      }
      comAjustes = addAuditEntry(comAjustes, {
        entityType: "ficha_corrida",
        entityId: cooperadoSelecionado.id,
        action: "editar",
        userId: user.id,
        userName: user.name,
        changes: `Mensalidade e desconto avulso aplicados · ${formatMesesReferenciaRotulo(mesesPagar)}`,
      });
      const ajustesPorMesInner = Object.fromEntries(mesesPagar.map((mes) => [mes, patch]));
      const resumoPagInner = getResumoPagamentoConsolidadoCooperado(
        comAjustes,
        cooperadoSelecionado.id,
        mesesPagar,
        coopId,
        ajustesPorMesInner
      );
      return addAuditEntry(
        registrarPagamentoCooperado(comAjustes, cooperadoSelecionado.id, mesPrincipal, user.name, resumoPagInner, {
          mesesReferencia: mesesPagar,
        }),
        {
          entityType: "ficha_corrida",
          entityId: cooperadoSelecionado.id,
          action: "aprovar",
          userId: user.id,
          userName: user.name,
          changes: `Pagamento consolidado (${formatMesesReferenciaRotulo(mesesPagar)}): ${formatCurrency(resumoPagInner.valorLiquido)}`,
        }
      );
    });
    const pendenteDepois = cooperadoPendentePagamentoResponsavel(
      nextData,
      cooperadoSelecionado.id,
      undefined,
      coopId
    );
    if (pendenteAntes && pendenteDepois) {
      setPagoMsgVariant("error");
      setPagoMsg(
        "Não foi possível concluir o pagamento neste aparelho. Atualize os dados (sync) e tente de novo; se persistir, fale com o suporte."
      );
      setConfirmPagamento(false);
      return;
    }
    saveAbaLastGoodFromData(nextData, coopId, "pagar");
    void (async () => {
      const cnpj = await resolveCooperativaCnpj(nextData, coopId, user);
      if (!cnpj) {
        setPagoMsgVariant("error");
        setPagoMsg(
          "Pagamento salvo neste aparelho, mas o CNPJ da cooperativa não foi encontrado — não foi possível publicar na nuvem."
        );
        return;
      }
      const pagamento = [...nextData.pagamentosCooperado]
        .filter(
          (p) =>
            p.cooperadoId === cooperadoSelecionado.id &&
            p.cooperativaId === coopId &&
            p.status === "confirmado"
        )
        .sort(
          (a, b) =>
            new Date(b.createdAt ?? 0).getTime() - new Date(a.createdAt ?? 0).getTime()
        )[0];
      if (!pagamento) {
        setPagoMsgVariant("error");
        setPagoMsg("Pagamento local registrado, mas não foi possível identificar o registro para enviar à nuvem.");
        return;
      }
      const arquivosMensais = nextData.arquivosMensais.filter(
        (a) =>
          a.cooperadoId === cooperadoSelecionado.id &&
          a.cooperativaId === coopId &&
          mesesPagar.includes(a.mesReferencia)
      );
      const ajustesFichaMes = nextData.ajustesFichaMes.filter(
        (a) => a.cooperativaId === coopId && mesesPagar.includes(a.mesReferencia)
      );
      const livroCaixa = (nextData.livroCaixa ?? []).filter(
        (l) => pagamentoIdFromOrigemId(l.origemId) === pagamento.id
      );
      const nuvem = await registrarPagamentoCooperadoNaNuvem(cnpj, {
        pagamento,
        arquivosMensais: arquivosMensais.length ? arquivosMensais : undefined,
        ajustesFichaMes: ajustesFichaMes.length ? ajustesFichaMes : undefined,
        livroCaixa: livroCaixa.length ? livroCaixa : undefined,
      });
      if (!nuvem.ok) {
        setPagoMsgVariant("error");
        setPagoMsg(
          nuvem.error ??
            "Pagamento ficou neste aparelho. A nuvem não aceitou o registro — tente de novo ou fale com o suporte."
        );
        return;
      }
      // A API já persistiu pagamento e caixa e executou a reconciliação HB.
      // Atualizar fotos/notas e recarregar o painel não altera essa confirmação.
      setPagoMsgVariant("success");
      setPagoMsg(
        `Pagamento confirmado! ${formatCurrency(pagamento.valorLiquido)} registrado para ${nomeCooperado.split(" ")[0]}. O recibo já está disponível na ficha.`
      );
      clearOperacionalPushFingerprint(cnpj, true);
      try {
        await pushNotasPagasToCloud(
          cnpj,
          getResumoPagamentoConsolidadoCooperado(
            nextData,
            cooperadoSelecionado.id,
            mesesPagar,
            coopId,
            ajustesPorMes
          ).notaPedidoIds,
          nextData
        );
        await syncOperacionalFromCloud(cnpj);
        await refreshContaCoopLimiteFromFicha({
          cnpj,
          cooperadoId: cooperadoSelecionado.id,
          cooperativaId: coopId,
          cooperadoNome: cooperadoSelecionado.nomeCompleto,
        }).catch(() => {});
      } catch {
        setPagoMsgVariant("success");
        setPagoMsg("Pagamento confirmado na nuvem. A atualização das entregas neste aparelho está pendente; atualize os dados antes de outro lançamento.");
      } finally {
        requestAppSync();
      }
    })().catch(() => {
      setPagoMsgVariant("error");
      setPagoMsg("Não foi possível confirmar a resposta da nuvem. Atualize os dados e confira o registro antes de tentar novamente, para evitar duplicidade.");
    });
    setConfirmPagamento(false);
    setAbaMesPagamentoResponsavel(mesPrincipal);
    setAba("pagar");
    setPixStepVisited(false);
  };

  const handleEnviarAssinatura = () => {
    const pgAssinar = pagamentoAguardandoExibicao ?? pagamentoAguardando;
    if (!pgAssinar || !assinatura || !user) return;
    let pagamentoConfirmadoLocal: PagamentoCooperadoRegistro | undefined;
    updateData((d) => {
      const next = confirmarPagamentoCooperado(d, pgAssinar.id, assinatura);
      const pg = next.pagamentosCooperado.find((p) => p.id === pgAssinar.id);
      if (pg) {
        pagamentoConfirmadoLocal = pg;
        const mesesPg = getMesesReferenciaPagamento(pg);
        const aindaTemValor = bicCentralCooperadoTemValorPendente(next, pg.cooperadoId, coopId);
        if (!aindaTemValor) {
          setPagamentoConfirmado(pg);
          if (mesesPg.length) setAbaMesCooperado(mesesPg[mesesPg.length - 1]!);
        } else {
          setPagamentoConfirmado(null);
        }
      }
      return addAuditEntry(next, {
        entityType: "pagamento", entityId: pgAssinar.id, action: "aprovar",
        userId: user.id, userName: user.name, changes: "Cooperado confirmou pagamento com assinatura",
      });
    });
    if (isCooperado) {
      materializarCooperadoPwaAposAssinaturaReciboLocal(user, apresentacaoFinanceiroUi, pgAssinar.id);
    }
    void (async () => {
      const pg = pagamentoConfirmadoLocal ?? getData().pagamentosCooperado.find((p) => p.id === pgAssinar.id);
      const cnpj = await resolveCooperativaCnpj(getData(), coopId, user);
      if (cnpj && pg?.status === "confirmado") {
        const confirmNuvem = await confirmarPagamentoCooperadoNaNuvem(cnpj, pg);
        console.info("[H8.17I] confirmação nuvem", {
          ok: confirmNuvem.ok,
          status: confirmNuvem.status,
          code: confirmNuvem.code,
          error: confirmNuvem.error,
        });
        if (confirmNuvem.ok) await syncOperacionalFromCloud(cnpj);
      }
      if (isCooperado && isCooperadoManualOperacionalSync()) {
        requestAppSyncImmediate();
      } else {
        requestAppSync();
      }
    })();
    setAssinaturaModal(false);
    setAssinatura(null);
    setReciboSucessoOpen(true);
  };

  const syncPagamentoOperacional = async () => {
    if (!user || !coopId) return;
    const cnpj = await resolveCooperativaCnpj(getData(), coopId, user);
    if (!cnpj) return;
    clearOperacionalPushFingerprint(cnpj, true);
    await pushOperacionalToCloud(cnpj, getData(), coopId, { authoritative: true, forceOperacionalPush: true });
    requestAppSync();
  };

  const handleReenviarAssinaturaRecibo = (pagamento: PagamentoCooperadoRegistro) => {
    if (!user || !coopId || !data) return;
    setAssinaturaBusyId(pagamento.id);
    updateData((d) => {
      const next = reenviarSolicitacaoAssinaturaRecibo(d, pagamento.id, user.name);
      return addAuditEntry(next, {
        entityType: "pagamento",
        entityId: pagamento.id,
        action: "editar",
        userId: user.id,
        userName: user.name,
        changes: "Solicitação de assinatura do recibo reenviada ao cooperado",
      });
    });
    const nome = getCooperadoNomeResolvido(data, pagamento.cooperadoId, coopId).split(" ")[0];
    void syncPagamentoOperacional()
      .then(() => {
        setPagoMsgVariant("success");
        setPagoMsg(`${nome} verá de novo o pedido de assinatura no início do app.`);
      })
      .finally(() => setAssinaturaBusyId(null));
  };

  const abrirReciboPagamentoResponsavel = (pagamento: PagamentoCooperadoRegistro) => {
    if (!data) return;
    setAba("ficha");
    setCooperadoFilter(pagamento.cooperadoId);
    setMesFilter(pagamento.mesReferencia);
    if (pagamento.reciboHtml) {
      const nome = getCooperadoNomeResolvido(data, pagamento.cooperadoId, coopId);
      void baixarRecibo(pagamento.reciboHtml, nomeArquivoRecibo(pagamento.mesReferencia, nome));
    }
  };

  const handleVerificarReciboAssinado = (pagamento: PagamentoCooperadoRegistro) => {
    if (!user || !coopId || !data) return;
    setAssinaturaBusyId(pagamento.id);
    updateData((d) => {
      const next = marcarReciboPagamentoVerificadoResponsavel(d, pagamento.id, user.id, user.name);
      return addAuditEntry(next, {
        entityType: "pagamento",
        entityId: pagamento.id,
        action: "aprovar",
        userId: user.id,
        userName: user.name,
        changes: "Recibo assinado conferido pelo responsável",
      });
    });
    void syncPagamentoOperacional().finally(() => setAssinaturaBusyId(null));
  };

  const reciboAtual = pagamentoConfirmado ?? pagamentoConfirmadoMes;

  const mesQuitadoCooperado =
    data && cooperadoSelecionadoId ? cooperadoMesQuitado(data, cooperadoSelecionadoId, mesAtivo) : false;
  const exibirQuantoVouReceber =
    !isCooperado ||
    (!!data &&
      !!cooperadoId &&
      ((carregandoValoresFinanceiros && !apresentacaoFinanceiroUi) ||
        (fluxoReciboAssinatura && !!pagamentoAguardandoExibicao) ||
        (fluxoReciboAssinatura && conferindoPagamentoNuvem) ||
        !!pagamentoConfirmado ||
        (paridadeCooperadoMobile?.valorLiquido ?? 0) > 0 ||
        Boolean(paridadeCooperadoMobile?.consolidado.aguardandoAssinatura) ||
        (!fluxoReciboAssinatura && (valorReceberConsolidado?.valor ?? 0) > 0)));

  const exibirRelatorioMes =
    !!cooperadoSelecionadoId &&
    (isCooperado || aba === "ficha") &&
    (visualizandoHistorico
      ? !!pagamentoConfirmadoMes || !!pagamentoConfirmado
      : exibirQuantoVouReceber || !!pagamentoConfirmado);

  const exibirPagamento =
    !!cooperadoSelecionadoId &&
    (isCooperado || aba === "pagar") &&
    (isCooperado
      ? visualizandoHistorico
        ? false
        : exibirQuantoVouReceber
      : visualizandoHistoricoPagamentoResponsavel
        ? false
        : pendentePagamentoResponsavel);

  const baixarReciboAtual = () => {
    const pg = reciboAtual;
    if (!pg?.reciboHtml) return;
    void baixarRecibo(pg.reciboHtml, nomeArquivoRecibo(pg.mesReferencia, nomeCooperado || "cooperado"));
  };

  const baixarReciboMesHistorico = () => {
    const pg = pagamentoConfirmadoMes;
    if (!pg?.reciboHtml) return;
    void baixarRecibo(pg.reciboHtml, nomeArquivoRecibo(pg.mesReferencia, nomeCooperado || "cooperado"));
  };

  const cooperadoInstant =
    isCooperado &&
    isCooperadoInstantResumeEnabled() &&
    Boolean(user) &&
    cooperadoLocalResumeReady(user);
  const secaoCooperadoAberta = isCooperado && !visualizandoHistorico;
  const verResumoCooperado = !secaoCooperadoAberta || abaSecaoCooperado === "resumo";
  const verFichaCooperado = !secaoCooperadoAberta || abaSecaoCooperado === "ficha";
  const verCreditosCooperado = secaoCooperadoAberta && abaSecaoCooperado === "creditos";
  const verFotosCooperado = secaoCooperadoAberta && abaSecaoCooperado === "fotos";
  const verEntregasCooperado = verResumoCooperado || verFichaCooperado;

  if (isCooperado && !financeiroRemoto) {
    return <div><PageHeader title="Financeiro" subtitle="Conferindo os valores atualizados na nuvem" />
      {financeiroConsulta.error ? <div role="alert" className="rounded-xl border bg-white p-6"><p>{financeiroConsulta.error}</p><Button onClick={financeiroConsulta.retry} className="mt-4">Tentar novamente</Button></div> : <FinanceiroTabSkeleton />}
    </div>;
  }
  if (!data) {
    if (isCooperado) {
      return (
        <div>
          <PageHeader
            title="Financeiro"
            subtitle="Mês em aberto com valores pendentes — meses pagos ficam nas abas ao lado"
          />
          {financeiroRemoto && <CooperadoPagamentosResumo financeiro={financeiroRemoto} />}
          {financeiroRemoto ? <Card title="Resumo financeiro">
            <ResumoDescontosMes
              valorBruto={financeiroRemoto.paridade.resumo.valorBruto}
              descontoCooperativa={financeiroRemoto.paridade.resumo.descontoCooperativa}
              descontoPadraoPct={0}
              valorEntregas={financeiroRemoto.paridade.resumo.valorEntregas}
              descontosExtras={financeiroRemoto.paridade.descontosExtras}
              totalLiquido={financeiroRemoto.paridade.valorLiquido}
            />
          </Card> :
          <p className="text-sm text-gray-600 bg-white border border-gray-200 rounded-2xl px-4 py-6">
            Buscando a ficha em aberto da cooperativa…
          </p>}
        </div>
      );
    }
    if (!ready && !cooperadoInstant && !isAppDataWarm()) return <FinanceiroTabSkeleton />;
    return <PageSkeleton compact />;
  }

  const resumoFichaAberto = paridadeCooperadoMobile?.resumo ?? resumoExibicao;
  const descontosFichaAberto = paridadeCooperadoMobile?.descontosExtras ?? descontosExtrasResumo;
  const totalEmAbertoFicha =
    paridadeCooperadoMobile != null
      ? paridadeCooperadoMobile.valorLiquido
      : (valorReceberConsolidado?.valor ?? resumoFichaAberto?.valorLiquido ?? 0);

  const pixOk = cooperadoSelecionado && !cooperadoPrecisaCadastrarPix(cooperadoSelecionado.chavePix, cooperadoSelecionado.pixValido);
  const mostrarPagar = isCooperado || aba === "pagar";
  const precisaCadastroAssinaturaRecibo =
    isCooperado &&
    cooperadoSelecionado &&
    cooperadoPrecisaCadastrarAssinatura(cooperadoSelecionado.id, cooperadoSelecionado);

  return (
    <div>
      <PageHeader
        title={isCooperado ? "Financeiro" : RESPONSAVEL_PAGAR_COOPERADOS_TITULO}
        subtitle={
          isCooperado
            ? "Mês em aberto com valores pendentes — meses pagos ficam nas abas ao lado"
            : "Ficha consolidada das entregas; na aba Pagar fica o valor e o PIX"
        }
      />

      {isCooperado && financeiroRemoto && <CooperadoPagamentosResumo financeiro={financeiroRemoto} mostrarItens={verResumoCooperado} />}

      {pagoMsg && (
        <AlertBanner variant={pagoMsgVariant} className="mb-4" onDismiss={() => setPagoMsg("")}>
          {pagoMsg}
        </AlertBanner>
      )}

      {isCooperado && fluxoReciboAssinatura && !visualizandoHistorico && conferindoPagamentoNuvem && (
        <AlertBanner variant="info" title="Conferindo pagamento na nuvem" className="mb-4">
          Aguarde alguns segundos com internet — atualizamos o status do recibo antes de pedir assinatura.
        </AlertBanner>
      )}

      <FilterBar>
        {!isCooperado && (
          <FormField label="Cooperado">
            <Select value={cooperadoFilter} onChange={(e) => setCooperadoFilter(e.target.value)} className="min-w-[220px]">
              <option value="">
                {aba === "pagar" ? "Escolha quem pagar..." : "Escolha o cooperado..."}
              </option>
              {cooperadosNoSelect.map((c) => (
                <option key={c.id} value={c.id}>{getCooperadoNomeResolvido(data, c.id, coopId)}</option>
              ))}
            </Select>
          </FormField>
        )}
        {isCooperado ? (
          <div className="flex items-center gap-2 py-1">
            <span className="text-sm text-gray-600">Período:</span>
            <span className="text-sm font-bold text-green-800 bg-green-100 px-3 py-1.5 rounded-full">
              {visualizandoHistorico
                ? formatMesReferencia(mesAtivo)
                : valorReceberConsolidado?.mesLabel?.trim() ||
                  (mesEmAberto ? formatMesReferencia(mesEmAberto) : "Mês em aberto")}
            </span>
          </div>
        ) : (
          <FormField label="Mês">
            <Select value={mesFilter} onChange={(e) => setMesFilter(e.target.value)} className="min-w-[180px]">
              {meses.map((m) => {
                let extra = "";
                if (data && cooperadoSelecionadoId) {
                  extra = mesReferenciaPagamentoResponsavelEmAberto(
                    data,
                    cooperadoSelecionadoId,
                    m,
                    coopId
                  )
                    ? " · em aberto"
                    : getPagamentoConfirmadoMes(data, cooperadoSelecionadoId, m) ||
                        cooperadoMesQuitado(data, cooperadoSelecionadoId, m, coopId)
                      ? " · pago"
                      : "";
                }
                return (
                  <option key={m} value={m}>
                    {formatMesReferencia(m)}
                    {extra}
                  </option>
                );
              })}
            </Select>
          </FormField>
        )}
      </FilterBar>

      {isCooperado && (
        <div className="flex flex-wrap gap-2 mb-6 border-b border-gray-200">
          <button
            type="button"
            onClick={() => setAbaMesCooperado("aberto")}
            className={`px-4 py-2.5 text-sm font-medium border-b-2 -mb-px flex items-center gap-2 ${
              abaMesCooperado === "aberto"
                ? "border-green-600 text-green-700"
                : "border-transparent text-gray-500 hover:text-gray-700"
            }`}
          >
            <Wallet size={16} /> Mês em aberto
          </button>
          {mesesHistoricoPagamentoCooperado.map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => setAbaMesCooperado(m)}
              className={`px-4 py-2.5 text-sm font-medium border-b-2 -mb-px flex items-center gap-2 ${
                abaMesCooperado === m
                  ? "border-green-600 text-green-700"
                  : "border-transparent text-gray-500 hover:text-gray-700"
              }`}
            >
              <History size={16} /> {formatMesReferencia(m)}
            </button>
          ))}
        </div>
      )}

      {secaoCooperadoAberta && (
        <CooperadoFinanceiroSecoesNav value={abaSecaoCooperado} onChange={setAbaSecaoCooperado} />
      )}
      {secaoCooperadoAberta && verFichaCooperado && financeiroRemoto && (
        <section aria-label="Total de itens entregues" className="mb-4 space-y-3">
          <CooperadoItensEntregues financeiro={financeiroRemoto} />
        </section>
      )}

      {isCooperado &&
        !visualizandoHistorico &&
        pagamentoAguardando &&
        fluxoReciboAssinatura &&
        exibirAguardandoAssinatura && (
          <AlertBanner variant="info" className="mb-6" title="Valor pago neste período">
            O PIX já foi registrado. Abra a aba{" "}
            <strong>
              {formatMesReferencia(getMesesReferenciaPagamento(pagamentoAguardando)[0] ?? mesEmAberto)}
            </strong>{" "}
            para ver o valor pago e assinar o recibo.
          </AlertBanner>
        )}

      {verResumoCooperado && isCooperado && !visualizandoHistorico && mesQuitadoCooperado && (!pagamentoAguardando || !fluxoReciboAssinatura) && (
        <div className="text-center py-14 px-6 bg-white rounded-2xl border border-emerald-200 mb-6">
          <CheckCircle2 size={52} className="mx-auto text-emerald-600 mb-4" />
          <h2 className="text-xl font-bold text-gray-900">Pagamento confirmado</h2>
          <p className="text-gray-600 mt-2 max-w-md mx-auto">
            O mês de {formatMesReferencia(mesAtivo)} já foi quitado. Consulte o histórico na aba{" "}
            <strong>{formatMesReferencia(mesAtivo)}</strong> ou veja entregas em{" "}
            <strong>Entregas</strong>.
          </p>
          <Link href="/notas-pedido" className="inline-block mt-6">
            <Button size="lg">
              <History size={18} /> Ver entregas
            </Button>
          </Link>
        </div>
      )}

      {verResumoCooperado &&
        isCooperado &&
        !visualizandoHistorico &&
        !mesQuitadoCooperado &&
        !resumoFichaAberto && (
          <p className="text-sm text-gray-600 bg-white border border-gray-200 rounded-2xl px-4 py-6 mb-6">
            Buscando a ficha em aberto da cooperativa…
          </p>
        )}

      {verCreditosCooperado && cooperadoSelecionadoId && coopCnpjResumo && !exibirPagamento && (
        <Card title="HB Créditos pendentes" className="mb-6">
          <HistoricoHbCreditosResumo
            cnpj={coopCnpjResumo}
            cooperadoId={cooperadoSelecionadoId}
            mesReferencia={mesAtivo}
            valorEntregas={resumoExibicao?.valorEntregas ?? 0}
            descontosExtras={descontosExtrasResumo}
            variant="cooperado"
            somentePendentes
            pagamentosRevision={financeiroRemoto?.fetchedAt}
          />
        </Card>
      )}
      {verFotosCooperado && !exibirPagamento && (
        <Card title={COOPERADO_FINANCEIRO_FOTO_A_RECEBER_LABEL} className="mb-6">
          {resumosFotosMesAbertoCooperado.length > 0 ? (
            <CooperadoFichaFotosPanel
              resumos={resumosFotosMesAbertoCooperado}
              getEscolaLabel={getEscolaLabelCooperadoFinanceiro}
              cooperativaId={coopId}
            />
          ) : (
            <p className="text-sm text-gray-500">Ainda não há fotos deste mês a receber.</p>
          )}
        </Card>
      )}

      {!isCooperado && (
        <div className="flex gap-2 mb-6 border-b border-gray-200">
          <button
            type="button"
            onClick={() => setAba("ficha")}
            className={`px-4 py-2.5 text-sm font-medium border-b-2 -mb-px flex items-center gap-2 ${aba === "ficha" ? "border-green-600 text-green-700" : "border-transparent text-gray-500 hover:text-gray-700"}`}
          >
            <BookOpen size={16} /> Ficha
          </button>
          <button
            type="button"
            onClick={() => setAba("pagar")}
            className={`px-4 py-2.5 text-sm font-medium border-b-2 -mb-px flex items-center gap-2 ${aba === "pagar" ? "border-green-600 text-green-700" : "border-transparent text-gray-500 hover:text-gray-700"}`}
          >
            <CreditCard size={16} /> Pagar
            {totalBadgeFilaPagar > 0 && (
              <span className="bg-amber-500 text-white text-xs font-bold px-1.5 py-0.5 rounded-full">
                {totalBadgeFilaPagar}
              </span>
            )}
          </button>
        </div>
      )}

      {!isCooperado && aba === "pagar" && cooperadoFilter && mesesHistoricoPagamentoResponsavel.length > 0 && (
        <div className="flex flex-wrap gap-2 mb-6 border-b border-gray-200">
          <button
            type="button"
            onClick={() => setAbaMesPagamentoResponsavel("pendente")}
            className={`px-4 py-2.5 text-sm font-medium border-b-2 -mb-px flex items-center gap-2 ${
              abaMesPagamentoResponsavel === "pendente"
                ? "border-green-600 text-green-700"
                : "border-transparent text-gray-500 hover:text-gray-700"
            }`}
          >
            <CreditCard size={16} /> A pagar
          </button>
          {mesesHistoricoPagamentoResponsavel.map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => setAbaMesPagamentoResponsavel(m)}
              className={`px-4 py-2.5 text-sm font-medium border-b-2 -mb-px flex items-center gap-2 ${
                abaMesPagamentoResponsavel === m
                  ? "border-green-600 text-green-700"
                  : "border-transparent text-gray-500 hover:text-gray-700"
              }`}
            >
              <History size={16} /> Pago · {formatMesReferencia(m)}
            </button>
          ))}
        </div>
      )}

      {!isCooperado && aba === "pagar" && (
        <div className="mb-6 space-y-4">
          {cooperadoSelecionadoId && !pagamentoAguardando && (
            <PagarStepper currentStep={pagarStep} />
          )}

          {aba === "pagar" && blocoCotaIngressoResponsavel}

          {pagamentosAguardandoAssinatura.length > 0 && (
            <Card
              title={`Pagamento registrado — falta assinar recibo (${pagamentosAguardandoAssinatura.length})`}
              className="border-violet-200"
            >
              <p className="text-sm text-gray-600 mb-3">
                Pagamento já registrado — o cooperado precisa abrir o app e confirmar o recibo. Use{" "}
                <strong>Reenviar ao cooperado</strong> se ele não estiver vendo o aviso no início do app.
              </p>
              <ul className="space-y-2">
                {pagamentosAguardandoAssinatura.map((p) => {
                  const nome = getCooperadoNomeResolvido(data!, p.cooperadoId, coopId);
                  return (
                    <li
                      key={p.id}
                      className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 rounded-xl border border-violet-100 bg-violet-50/50 px-3 py-2.5"
                    >
                      <div className="min-w-0">
                        <p className="font-medium text-gray-900 truncate">{nome}</p>
                        <p className="text-xs text-gray-500">
                          {formatMesReferencia(p.mesReferencia)} · pago em {formatDate(p.pagoEm)}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <span className="text-sm font-bold text-violet-800">{formatCurrency(p.valorLiquido)}</span>
                        <Button
                          size="sm"
                          variant="secondary"
                          disabled={assinaturaBusyId === p.id}
                          onClick={() => handleReenviarAssinaturaRecibo(p)}
                        >
                          <RefreshCw size={14} /> Reenviar ao cooperado
                        </Button>
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() => {
                            setAba("ficha");
                            setCooperadoFilter(p.cooperadoId);
                            setMesFilter(p.mesReferencia);
                          }}
                        >
                          <PenLine size={14} /> Ver ficha
                        </Button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </Card>
          )}

          {pagamentosAguardandoVerificacao.length > 0 && (
            <Card title={`Já pago — conferir recibo (${pagamentosAguardandoVerificacao.length})`} className="border-emerald-200">
              <p className="text-sm text-gray-600 mb-3">
                O cooperado já assinou. Confira o recibo e marque como verificado.
              </p>
              <ul className="space-y-2">
                {pagamentosAguardandoVerificacao.map((p) => {
                  const nome = getCooperadoNomeResolvido(data!, p.cooperadoId, coopId);
                  return (
                    <li
                      key={p.id}
                      className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 rounded-xl border border-emerald-100 bg-emerald-50/50 px-3 py-2.5"
                    >
                      <div className="min-w-0">
                        <p className="font-medium text-gray-900 truncate">{nome}</p>
                        <p className="text-xs text-gray-500">
                          {formatMesReferencia(p.mesReferencia)}
                          {p.assinadoEm ? ` · assinado em ${formatDate(p.assinadoEm.split("T")[0])}` : ""}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <span className="text-sm font-bold text-emerald-800">{formatCurrency(p.valorLiquido)}</span>
                        <Button size="sm" variant="secondary" onClick={() => abrirReciboPagamentoResponsavel(p)}>
                          <Eye size={14} /> Ver recibo
                        </Button>
                        <Button
                          size="sm"
                          disabled={assinaturaBusyId === p.id}
                          onClick={() => handleVerificarReciboAssinado(p)}
                        >
                          <CheckCircle2 size={14} /> Marcar verificado
                        </Button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </Card>
          )}
        </div>
      )}

      {verEntregasCooperado && cooperadoSelecionadoId && !cooperadoVistaMesHistorico && (
        <ValoresAvulsosReceberPanel
          cooperadoId={cooperadoSelecionadoId}
          cooperativaId={coopId}
          mesReferencia={mesLancamentoAvulsoPagar}
          modo={isCooperado ? "cooperado" : "responsavel"}
          filtrarHistoricoPorMes={isCooperado && visualizandoHistorico}
          onLancar={!isCooperado && check("ficha_corrida", "edit") ? handleLancarAvulsoReceber : undefined}
          onRemover={!isCooperado && check("ficha_corrida", "edit") ? handleRemoverAvulsoReceber : undefined}
          lancamentoForm={
            !isCooperado && check("ficha_corrida", "edit")
              ? {
                  motivo: avulsoReceberMotivo,
                  valor: avulsoReceberValor,
                  data: avulsoReceberData,
                  onMotivo: setAvulsoReceberMotivo,
                  onValor: setAvulsoReceberValor,
                  onData: setAvulsoReceberData,
                  natureza: avulsoReceberNatureza,
                  onNatureza: setAvulsoReceberNatureza,
                }
              : undefined
          }
        />
      )}

      {!isCooperado && aba === "pagar" && cooperadosParaPagar.length === 0 && pagamentosAguardandoAssinatura.length === 0 && (
        <AlertBanner variant="success" className="mb-6" title="Nenhum pagamento pendente">
          Todos os cooperados com valor neste mês já tiveram pagamento registrado e assinatura não está pendente.
        </AlertBanner>
      )}

      {!isCooperado && aba === "pagar" && cooperadosParaPagar.length === 0 && pagamentosAguardandoAssinatura.length > 0 && (
        <AlertBanner variant="info" className="mb-6" title="Só falta a assinatura">
          Não há mais PIX a registrar neste mês. Acompanhe quem ainda não assinou na lista acima.
        </AlertBanner>
      )}

      {!isCooperado && aba === "ficha" && cooperadoSelecionadoId && pagamentoConfirmadoMes && (
        <AlertBanner variant="success" className="mb-6" title="Pagamento confirmado">
          {formatCurrency(pagamentoConfirmadoMes.valorLiquido)} · registrado por {pagamentoConfirmadoMes.pagoPor ?? "cooperativa"} em{" "}
          {pagamentoConfirmadoMes.pagoEm ? formatDate(pagamentoConfirmadoMes.pagoEm.split("T")[0]) : formatMesReferencia(mesAtivo)}.
        </AlertBanner>
      )}

      {cooperadoVistaMesHistorico && pagamentoRegistradoMes && cooperadoSelecionadoId && (
        <CooperadoHistoricoPagamentoMes
          pagamento={pagamentoRegistradoMes}
          mesReferencia={mesAtivoExibicao}
          descontoPadraoPct={data.config.descontoPadraoCooperativa}
          cnpj={coopCnpjResumo}
          cooperadoId={cooperadoSelecionadoId}
          cooperadoNome={nomeCooperado}
          onBaixarRecibo={
            pagamentoRegistradoMes.status === "confirmado" && pagamentoRegistradoMes.reciboHtml
              ? baixarReciboMesHistorico
              : undefined
          }
          aguardandoAssinatura={
            isCooperado &&
            fluxoReciboAssinatura &&
            pagamentoRegistradoMes.status === "aguardando_confirmacao"
          }
          onAssinarRecibo={
            isCooperado && fluxoReciboAssinatura ? () => setAssinaturaModal(true) : undefined
          }
          detalheEntregas={
            resumoItensMes.entregas > 0 ? (
              <div className="rounded-2xl border border-gray-200 bg-white overflow-hidden shadow-sm">
                <button
                  type="button"
                  onClick={() => setHistoricoEntregasExpandido((v) => !v)}
                  className="w-full flex items-center justify-between gap-3 px-5 py-4 text-left hover:bg-gray-50 transition-colors"
                  aria-expanded={historicoEntregasExpandido}
                >
                  <div>
                    <p className="font-semibold text-gray-900">Detalhe das entregas</p>
                    <p className="text-sm text-gray-500 mt-0.5">
                      {resumoItensMes.entregas} entrega{resumoItensMes.entregas !== 1 ? "s" : ""} ·{" "}
                      {historicoEntregasExpandido ? "ocultar" : "ver lista"}
                    </p>
                  </div>
                  <ChevronDown
                    size={20}
                    className={cn(
                      "text-gray-400 shrink-0 transition-transform",
                      historicoEntregasExpandido && "rotate-180"
                    )}
                  />
                </button>
                {historicoEntregasExpandido && (
                  <div className="border-t border-gray-200 px-5 pb-5 pt-3">
                    <TabelaResumoItens itens={resumoItensMes.itens} entregas={resumoItensMes.entregas} />
                  </div>
                )}
              </div>
            ) : undefined
          }
        />
      )}

      {(isCooperado
        ? !visualizandoHistorico && !!resumoFichaAberto
        : exibirRelatorioMes) && !cooperadoVistaMesHistorico && (
        <>
          {verResumoCooperado && <Card
            title={
              isCooperado
                ? "Resumo financeiro"
                : `Ficha — ${nomeCooperado}`
            }
            className="mb-6"
          >
            {isCooperado ? (
              <div className="flex flex-wrap items-center gap-3 mb-4">
                {statusCota === "paga" ? (
                  <span className="inline-flex items-center gap-1 text-sm font-medium text-green-700 bg-green-50 px-3 py-1 rounded-full">
                    <CheckCircle2 size={14} /> Cota paga
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 text-sm font-bold text-red-600 bg-red-50 px-3 py-1 rounded-full border border-red-200">
                    Cota não paga
                  </span>
                )}
              </div>
            ) : (
              blocoCotaIngressoResponsavel
            )}

            {isCooperado && resumoExibicao && visualizandoHistorico && (
              <ResumoDescontosMes
                valorBruto={resumoExibicao.valorBruto}
                descontoCooperativa={resumoExibicao.descontoCooperativa}
                descontoPadraoPct={data.config.descontoPadraoCooperativa}
                valorEntregas={resumoExibicao.valorEntregas}
                descontosExtras={descontosExtrasResumo}
                totalLiquido={
                  exibicaoOpts
                    ? bicCentralGetValorExibicaoCooperado(resumoExibicao, exibicaoOpts)
                    : resumoExibicao.valorEntregas
                }
                rotuloTotal="Total recebido"
              />
            )}
            {isCooperado && resumoFichaAberto && !visualizandoHistorico && (
                <div className="mb-4">
                  <p className="text-sm text-gray-600 mb-3">
                    {paridadeCooperadoMobile?.mesLabel ??
                      valorReceberConsolidado?.mesLabel ??
                      formatMesReferencia(mesAtivo)}
                    {" · ficha em aberto"}
                  </p>
                  <ResumoDescontosMes
                    valorBruto={resumoFichaAberto.valorBruto}
                    descontoCooperativa={resumoFichaAberto.descontoCooperativa}
                    descontoPadraoPct={data.config.descontoPadraoCooperativa}
                    valorEntregas={resumoFichaAberto.valorEntregas}
                    descontosExtras={descontosFichaAberto}
                    totalLiquido={totalEmAbertoFicha}
                    rotuloTotal="Total em aberto"
                  />
                </div>
              )}
            {visualizandoHistorico &&
              resumoExibicao &&
              cooperadoSelecionadoId &&
              coopCnpjResumo && (
                <HistoricoHbCreditosResumo
                  cnpj={coopCnpjResumo}
                  cooperadoId={cooperadoSelecionadoId}
                  mesReferencia={mesAtivoExibicao}
                  valorEntregas={resumoExibicao.valorEntregas}
                  descontosExtras={descontosExtrasResumo}
                  somenteMesReferencia
                />
              )}

            {!isCooperado && check("ficha_corrida", "edit") && (
              <div className="rounded-xl border border-amber-200 bg-amber-50/70 px-4 py-3 text-sm text-amber-900 mb-4">
                Mensalidade e desconto avulso valem para <strong>todos os cooperados</strong> em{" "}
                {formatMesReferencia(mesAtivo)}.
              </div>
            )}

            {!isCooperado && check("ficha_corrida", "edit") && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-4">
                <FormField label="Mensalidade fixa (todos os cooperados)" hint="Descontada no pagamento de cada cooperado neste mês">
                  <Input
                    type="number"
                    min={0}
                    step="0.01"
                    value={mensalidadeInput}
                    onChange={(e) => setMensalidadeInput(e.target.value)}
                    onBlur={salvarAjustesFicha}
                  />
                </FormField>
                <FormField label="Desconto avulso (todos os cooperados)">
                  <Input
                    type="number"
                    min={0}
                    step="0.01"
                    value={descontoAvulsoInput}
                    onChange={(e) => setDescontoAvulsoInput(e.target.value)}
                    onBlur={salvarAjustesFicha}
                  />
                </FormField>
                <div className="sm:col-span-2">
                <FormField label="Motivo do desconto avulso">
                  <Textarea
                    value={descontoAvulsoMotivo}
                    onChange={(e) => setDescontoAvulsoMotivo(e.target.value)}
                    onBlur={salvarAjustesFicha}
                    placeholder="Ex.: ajuste de entrega anterior"
                    rows={2}
                  />
                </FormField>
                </div>
                <div className="sm:col-span-2">
                  <Button type="button" variant="secondary" onClick={salvarAjustesFicha}>
                    Salvar mensalidade e desconto avulso
                  </Button>
                </div>
              </div>
            )}

            {!isCooperado && resumoExibicao && (
              <ResumoDescontosMes
                valorBruto={resumoExibicao.valorBruto}
                descontoCooperativa={resumoExibicao.descontoCooperativa}
                descontoPadraoPct={data.config.descontoPadraoCooperativa}
                valorEntregas={resumoExibicao.valorEntregas}
                descontosExtras={descontosExtrasResumo}
                totalLiquido={totalExibido}
                rotuloTotal="Total a pagar"
              />
            )}

            {!isCooperado &&
              resumoExibicao &&
              cooperadoSelecionadoId &&
              coopCnpjResumo &&
              descontosExtrasResumo.some((d) => d.tipo === "conta_coop") && (
                <HistoricoHbCreditosResumo
                  cnpj={coopCnpjResumo}
                  cooperadoId={cooperadoSelecionadoId}
                  mesReferencia={mesAtivo}
                  valorEntregas={resumoExibicao.valorEntregas}
                  descontosExtras={descontosExtrasResumo}
                />
              )}

            {descontosRegistradosMes.length > 0 && (
              <div className="rounded-xl border border-amber-200 bg-amber-50/50 p-4 text-sm space-y-2 mb-4">
                <p className="font-semibold text-amber-900">Descontos registrados no mês</p>
                <ul className="divide-y divide-amber-100">
                  {descontosRegistradosMes.map((d) => (
                    <li key={d.id} className="py-2 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1">
                      <div>
                        <p className="font-medium text-gray-900">{TIPO_DESCONTO_LABELS[d.tipo] ?? d.tipo}</p>
                        <p className="text-xs text-gray-600">{d.motivo}</p>
                      </div>
                      <div className="text-right shrink-0">
                        <p className="text-xs text-gray-500">Bruto {formatCurrency(d.valorBruto)}</p>
                        <p className="font-semibold text-red-700">- {formatCurrency(d.valorDescontado)}</p>
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </Card>}

          {verEntregasCooperado && <Card
            title={
              isCooperado
                ? visualizandoHistorico ? "Histórico de entregas por itens" : "Entregas em aberto por itens"
                : `Resumo das entregas · ${
                    mesesPendentesPagamento.length > 1
                      ? formatMesesReferenciaRotulo(mesesPendentesPagamento)
                      : formatMesReferencia(mesAtivo)
                  }`
            }
            className="mb-6"
          >
            {isCooperado && !visualizandoHistorico && resumoItensExibicao.entregas === 0 ? (
              <p className="text-sm text-gray-600">Nenhuma entrega pendente de pagamento. As entregas quitadas permanecem no histórico.</p>
            ) : <TabelaResumoItens itens={resumoItensExibicao.itens} entregas={resumoItensExibicao.entregas} />}
            {fichasPendentesMes.some((f) => f.divisaoEntrega && f.divisaoEntrega.participantes.length > 1) && (
              <div className="mt-4 space-y-2">
                {fichasPendentesMes
                  .filter((f) => f.divisaoEntrega && f.divisaoEntrega.participantes.length > 1)
                  .map((f) => (
                    <div
                      key={f.id}
                      className="rounded-xl border border-blue-200 bg-blue-50/80 px-4 py-3 text-sm text-blue-900"
                    >
                      <p className="font-medium">{textoInformativoDivisaoEntrega(f.divisaoEntrega!)}</p>
                      <p className="text-xs text-blue-800 mt-1">{f.descricao}</p>
                      <p className="text-xs text-blue-700 mt-1">{nomesParticipantesDivisao(f.divisaoEntrega!)}</p>
                    </div>
                  ))}
              </div>
            )}
          </Card>}
          {isCooperado && verResumoCooperado && (
            <div className="rounded-2xl bg-green-700 text-white px-5 py-4 mb-6 flex items-center justify-between gap-3">
              <span className="font-semibold">Total em aberto</span>
              <span className="text-2xl font-bold tabular-nums">{formatCurrency(totalEmAbertoFicha)}</span>
            </div>
          )}
        </>
      )}

      {cooperadoSelecionadoId && exibirPagamento && (
        <>
          {isCooperado ? (
            <>
              {verCreditosCooperado && cooperadoSelecionadoId && coopCnpjResumo && (
                <Card title="HB Créditos pendentes" className="mb-6">
                  <HistoricoHbCreditosResumo
                    cnpj={coopCnpjResumo}
                    cooperadoId={cooperadoSelecionadoId}
                    mesReferencia={mesAtivo}
                    valorEntregas={resumoExibicao?.valorEntregas ?? 0}
                    descontosExtras={descontosExtrasResumo}
                    variant="cooperado"
                    somentePendentes
                    pagamentosRevision={financeiroRemoto?.fetchedAt}
                  />
                </Card>
              )}
              {verFotosCooperado && (
                <Card title={COOPERADO_FINANCEIRO_FOTO_A_RECEBER_LABEL} className="mb-6">
                  {resumosFotosMesAbertoCooperado.length > 0 ? (
                    <>
                      <p className="text-sm text-gray-600 mb-4">
                        Comprovantes das entregas em aberto. Novas fotos vão na aba Entregas.
                      </p>
                      <CooperadoFichaFotosPanel
                        resumos={resumosFotosMesAbertoCooperado}
                        getEscolaLabel={getEscolaLabelCooperadoFinanceiro}
                        cooperativaId={coopId}
                      />
                    </>
                  ) : (
                    <p className="text-sm text-gray-500">
                      Ainda não há fotos deste mês a receber.
                    </p>
                  )}
                </Card>
              )}
            </>
          ) : (
            <div className="bg-gradient-to-br from-green-700 to-green-800 text-white rounded-2xl p-6 mb-6 shadow-sm">
              <p className="text-green-100 text-sm">
                Valor a pagar ·{" "}
                {pagamentoAguardandoExibicao ?? pagamentoAguardando
                  ? formatMesesReferenciaRotulo(
                      getMesesReferenciaPagamento((pagamentoAguardandoExibicao ?? pagamentoAguardando)!)
                    )
                  : mesesPendentesPagamento.length
                    ? formatMesesReferenciaRotulo(mesesPendentesPagamento)
                    : formatMesReferencia(mesAtivo)}
              </p>
              <p className="text-3xl sm:text-4xl font-bold mt-2">{formatCurrency(totalExibido)}</p>
              {nomeCooperado && <p className="text-green-100 text-sm mt-2">{nomeCooperado}</p>}
              {resumoExibicao &&
                (resumoExibicao.valorBruto > 0 || totalPendente > 0 || descontosExtrasResumo.length > 0) && (
                  <ResumoDescontosMes
                    valorBruto={resumoExibicao.valorBruto}
                    descontoCooperativa={resumoExibicao.descontoCooperativa}
                    descontoPadraoPct={data.config.descontoPadraoCooperativa}
                    valorEntregas={resumoExibicao.valorEntregas}
                    descontosExtras={descontosExtrasResumo}
                    totalLiquido={totalExibido}
                    rotuloTotal="Total líquido a pagar"
                    tema="escuro"
                  />
                )}
            </div>
          )}

          {!isCooperado &&
            aba === "pagar" &&
            (resumoItensPagamento.entregas > 0 || fichasPendentesMes.length > 0) && (
              <div className="mb-6 rounded-xl border border-gray-200 bg-white overflow-hidden shadow-sm">
                <button
                  type="button"
                  onClick={() => setLancamentosPagarExpandido((v) => !v)}
                  className="w-full flex items-center justify-between gap-3 px-4 py-3.5 text-left hover:bg-gray-50 transition-colors"
                  aria-expanded={lancamentosPagarExpandido}
                >
                  <div>
                    <p className="font-semibold text-gray-900">
                      Lançamentos ·{" "}
                      {mesesPendentesPagamento.length
                        ? formatMesesReferenciaRotulo(mesesPendentesPagamento)
                        : formatMesReferencia(mesAtivo)}
                    </p>
                    <p className="text-sm text-gray-500 mt-0.5">
                      {fichasPendentesMes.length} entrega{fichasPendentesMes.length !== 1 ? "s" : ""}
                      {resumoItensPagamento.itens.length > 0 &&
                        ` · ${resumoItensPagamento.itens.length} item${resumoItensPagamento.itens.length !== 1 ? "s" : ""}`}
                      {" · "}
                      {lancamentosPagarExpandido ? "toque para ocultar" : "toque para ver detalhes"}
                    </p>
                  </div>
                  <ChevronDown
                    size={20}
                    className={cn(
                      "text-gray-400 shrink-0 transition-transform",
                      lancamentosPagarExpandido && "rotate-180"
                    )}
                  />
                </button>
                {lancamentosPagarExpandido && (
                  <div className="border-t border-gray-200 px-4 pb-4 pt-3 space-y-5">
                    {resumoItensPagamento.entregas > 0 && (
                      <TabelaResumoItens
                        itens={resumoItensPagamento.itens}
                        entregas={resumoItensPagamento.entregas}
                      />
                    )}
                    {fichasPendentesMes.length > 0 && (
                      <div>
                        <p className="text-sm font-semibold text-gray-800 mb-3">Entregas pendentes de pagamento</p>
                        <div className="space-y-3">
                          {fichasPendentesMes.map((f) => {
                            const divisao = f.divisaoEntrega;
                            const dividida = divisao && divisao.participantes.length > 1;
                            return (
                              <div
                                key={f.id}
                                className="rounded-xl border border-gray-200 bg-gray-50/80 p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3"
                              >
                                <div className="min-w-0">
                                  <p className="font-medium text-gray-900 truncate">{f.descricao}</p>
                                  <p className="text-sm text-green-700 font-semibold mt-0.5">
                                    {formatCurrency(f.valorLiquido)}
                                    {dividida && (
                                      <span className="text-gray-500 font-normal ml-1">
                                        (parte de {divisao!.participantes.length})
                                      </span>
                                    )}
                                  </p>
                                  {dividida && (
                                    <p className="text-xs text-blue-800 mt-2 rounded-lg bg-blue-50 border border-blue-100 px-2 py-1.5">
                                      {textoInformativoDivisaoEntrega(divisao!)}
                                    </p>
                                  )}
                                </div>
                                {isDivisaoEntregaHabilitada() ? (
                                <Button
                                  type="button"
                                  variant="secondary"
                                  size="sm"
                                  className="shrink-0"
                                  onClick={() => abrirDivisaoEntrega(f)}
                                >
                                  <Users size={16} />
                                  {dividida ? "Alterar divisão" : "Dividir valor"}
                                </Button>
                                ) : null}
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

          {!isCooperado && cooperadoSelecionado && check("ficha_corrida", "edit") && (
            <Card title={`Pagamento — ${nomeCooperado.split(" ")[0]}`} className="mb-6">
              <div className="space-y-4">
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  <Wallet size={18} className="text-gray-500" />
                  <span>Chave PIX:</span>
                  {cooperadoSelecionado.chavePix ? (
                    <code className="bg-gray-100 px-2 py-1 rounded text-xs break-all">{cooperadoSelecionado.chavePix}</code>
                  ) : (
                    <span className="text-red-600 font-medium">Não cadastrada</span>
                  )}
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => {
                      setChavePixEdit(cooperadoSelecionado.chavePix ?? "");
                      setPixEditarOpen(true);
                    }}
                  >
                    <Pencil size={14} /> Editar PIX
                  </Button>
                </div>
                <div className="flex flex-col gap-3">
                  <Button
                    onClick={() => {
                      salvarAjustesFicha();
                      setPixStepVisited(true);
                      setPixModalOpen(true);
                    }}
                    disabled={!pixOk || totalPendente <= 0}
                    size="lg"
                    className="w-full"
                  >
                    <QrCode size={20} /> Gerar QR Code PIX
                  </Button>
                  <Button
                    size="lg"
                    className="w-full bg-green-600 hover:bg-green-700 text-white"
                    onClick={() => {
                      setPixStepVisited(true);
                      setConfirmPagamento(true);
                    }}
                    disabled={totalPendente <= 0}
                  >
                    <CheckCircle2 size={20} /> Pagamento realizado
                  </Button>
                  <Button variant="secondary" onClick={() => { setMotivoPix("Chave PIX não encontrada ou incorreta."); setPixInvalidoOpen(true); }}>
                    <XCircle size={18} /> Chave PIX com problema
                  </Button>
                </div>
              </div>
            </Card>
          )}
        </>
      )}

      {!cooperadoSelecionadoId && !isCooperado && (
        <AlertBanner variant="info" className="mb-6">
          {aba === "pagar"
            ? "Escolha um cooperado com valor pendente de pagamento neste mês."
            : "Escolha um cooperado que já tenha entregas lançadas neste mês para ver a ficha corrida ou pagar."}
        </AlertBanner>
      )}

      {reciboAtual && (
        <Card title="Recibo assinado" className="mb-6">
          <p className="text-sm text-gray-600 mb-3">
            Recebimento confirmado · {formatMesReferencia(mesAtivo)}
            {reciboAtual.assinadoEm ? ` · ${formatDate(reciboAtual.assinadoEm.split("T")[0])}` : ""}
          </p>
          {reciboAtual.assinaturaCooperado && (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={reciboAtual.assinaturaCooperado}
              alt="Assinatura do cooperado"
              className="h-16 object-contain border-b-2 border-gray-800 mb-4 max-w-xs"
            />
          )}
          <div className="flex flex-col sm:flex-row gap-2">
            <Button onClick={baixarReciboAtual} size="lg" className="w-full sm:w-auto">
              <FileDown size={18} /> Baixar recibo assinado
            </Button>
            {!isCooperado && (
              <p className="text-xs text-gray-500 self-center">Arquivado na ficha do cooperado.</p>
            )}
          </div>
        </Card>
      )}

      {cooperadoSelecionado && pixOk && (
        <PixQrModal open={pixModalOpen} onClose={() => setPixModalOpen(false)} chavePix={cooperadoSelecionado.chavePix} nome={nomeCooperado} valor={totalPendente} />
      )}

      <DivisaoEntregaModal
        open={isDivisaoEntregaHabilitada() && Boolean(divisaoFicha)}
        onClose={() => {
          if (divisaoSalvando) return;
          setDivisaoFicha(null);
          setDivisaoSelecionados([]);
        }}
        ficha={divisaoFicha}
        cooperadoOrigemNome={
          divisaoFicha?.divisaoEntrega?.cooperadoOrigemNome ??
          notaDivisaoAtual?.cooperadoNomeSnapshot ??
          nomeCooperado
        }
        valorLiquidoTotal={notaDivisaoAtual?.valorLiquido ?? divisaoFicha?.valorLiquido}
        cooperadosDisponiveis={cooperadosParaDivisao}
        selecionados={divisaoSelecionados}
        onToggle={toggleCooperadoDivisao}
        onConfirm={() => void handleConfirmarDivisao()}
        salvando={divisaoSalvando}
        divisaoAtual={divisaoFicha?.divisaoEntrega ?? notaDivisaoAtual?.divisaoEntrega}
      />

      <ConfirmDialog
        open={confirmPagamento}
        onClose={() => setConfirmPagamento(false)}
        onConfirm={handleConfirmarPagamento}
        title="Confirmar pagamento"
        message={`Registrar pagamento de ${formatCurrency(totalPendente)} para ${nomeCooperado}? O cooperado receberá aviso para assinar o recibo.`}
        confirmLabel="Sim, pagamento realizado"
      />

      <PromptDialog
        open={pixInvalidoOpen}
        onClose={() => setPixInvalidoOpen(false)}
        title="Chave PIX com problema"
        label="O que o cooperado precisa corrigir?"
        confirmLabel="Avisar cooperado"
        suggestions={["Chave PIX não encontrada", "Chave pertence a outra pessoa", "CPF incorreto na chave"]}
        value={motivoPix}
        onChange={setMotivoPix}
        onConfirm={handlePixInvalido}
      />

      <PromptDialog
        open={pixEditarOpen}
        onClose={() => setPixEditarOpen(false)}
        title="Editar chave PIX"
        label="Informe a chave PIX correta do cooperado"
        confirmLabel="Salvar PIX"
        value={chavePixEdit}
        onChange={setChavePixEdit}
        onConfirm={handleSalvarPixCooperado}
      />

      <Modal
        open={assinaturaModal}
        onClose={() => {
          setAssinaturaModal(false);
          setAssinatura(null);
        }}
        title="Assinar recibo"
        size="md"
        footer={
          <div className="flex flex-col gap-2 w-full">
            {precisaCadastroAssinaturaRecibo ? (
              <>
                <p className="text-sm text-amber-900 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2 text-center">
                  Cadastre sua assinatura em <strong>Meu cadastro</strong> para finalizar o recibo.
                </p>
                <Link href="/meu-cadastro" className="w-full" onClick={() => setAssinaturaModal(false)}>
                  <Button size="lg" className="w-full" type="button">
                    Ir para Meu cadastro
                  </Button>
                </Link>
              </>
            ) : (
              <Button size="lg" className="w-full" disabled={!assinatura} onClick={handleEnviarAssinatura}>
                <PenLine size={18} /> Finalizar e enviar recibo
              </Button>
            )}
          </div>
        }
      >
        <div className="space-y-4">
          {!assinatura && !precisaCadastroAssinaturaRecibo && (
            <>
              <p className="text-sm text-gray-600">
                O resumo do pagamento continua na tela de trás. Assine abaixo para confirmar o recebimento.
              </p>
              <div className="bg-green-50 border border-green-200 rounded-xl p-3">
                <p className="text-center text-green-900 font-semibold mb-3">Sua assinatura</p>
                {isCooperado && cooperadoSelecionado ? (
                  <AssinarComCadastroBlock
                    cooperadoId={cooperadoSelecionado.id}
                    cooperado={cooperadoSelecionado}
                    assinatura={assinatura}
                    onAssinaturaChange={setAssinatura}
                    contexto="este recibo de pagamento"
                  />
                ) : (
                  <SignaturePad onChange={setAssinatura} />
                )}
              </div>
            </>
          )}
          {assinatura && !precisaCadastroAssinaturaRecibo && (
            <p className="text-sm text-center text-green-800 font-medium py-2">
              Assinatura pronta. Use o botão abaixo para enviar o recibo à cooperativa.
            </p>
          )}
        </div>
      </Modal>

      <Modal
        open={reciboSucessoOpen}
        onClose={() => setReciboSucessoOpen(false)}
        title="Recebimento confirmado!"
        size="sm"
        footer={
          <div className="flex flex-col gap-2 w-full">
            <Button size="lg" className="w-full" onClick={() => { baixarReciboAtual(); setReciboSucessoOpen(false); }}>
              <FileDown size={18} /> Baixar recibo assinado
            </Button>
            <Button variant="secondary" className="w-full" onClick={() => setReciboSucessoOpen(false)}>
              Fechar
            </Button>
          </div>
        }
      >
        <div className="text-center py-2">
          <CheckCircle2 size={48} className="mx-auto text-green-600 mb-3" />
          <p className="text-gray-700">
            Sua assinatura foi registrada. O recibo foi enviado para a ficha na cooperativa e você pode baixá-lo agora.
          </p>
        </div>
      </Modal>
    </div>
  );
}
