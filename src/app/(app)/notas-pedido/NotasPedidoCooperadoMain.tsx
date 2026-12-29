"use client";

import { useState, useMemo, useEffect, useRef, useCallback, startTransition, useTransition, useDeferredValue } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import Link from "next/link";
import {
  Camera, CheckCircle, FileText, XCircle, RefreshCw, ChevronRight, Eye, Building2, Pencil, UserPlus, X, ImagePlus, Trash2, FileSignature, BookOpen, Package, Users,
} from "lucide-react";
import { useAppDataSelector, useAppDataSelectorWhenActive } from "@/hooks/useAppData";
import { useEnsureAppDataWarm } from "@/hooks/useEnsureAppDataWarm";
import { useCooperadoTabPanelActive } from "@/hooks/useCooperadoTabPanelActive";
import { useCooperadoPanelAppData } from "@/hooks/useCooperadoPanelAppData";
import { useResponsavelFilaConferencia } from "@/hooks/useResponsavelFilaConferencia";
import { usePermissions } from "@/hooks/usePermissions";
import { getUserCooperativaId } from "@/utils/cooperativa";
import { PageHeader, DataTable, FilterBar, Modal } from "@/components/ui/Table";
import { Button } from "@/components/ui/Button";
import { Input, Select, FormField, Textarea } from "@/components/ui/Form";
import { NotaStatusBadge } from "@/components/ui/NotaStatusBadge";
import { NotaStatusTimeline } from "@/components/notas/NotaStatusTimeline";
import { CameraEntrega } from "@/components/notas/CameraEntrega";
import { AlertBanner } from "@/components/ui/AlertBanner";
import { PromptDialog, ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { Card } from "@/components/ui/Card";
import { NotaFotoImg } from "@/components/ui/NotaFotoImg";
import {
  FOTO_ENTREGA_THUMB_IMG,
  FOTO_ENTREGA_VIEW_MODAL_IMG,
} from "@/components/notas/fotoEntregaDisplay";
import {
  updateData,
  updateDataSafe,
  generateId,
  addAuditEntry,
  getData,
  getDataRevision,
  isAppDataWarm,
} from "@/services/dataStore";
import {
  requestAppSync,
  requestAppSyncImmediate,
  requestAppSyncLight,
  requestCooperadoPostEntregaSync,
} from "@/services/syncRequest";
import {
  isCooperadoManualOperacionalSync,
  scheduleCooperadoPostInteractiveTask,
} from "@/lib/performance/cooperadoColdStart";
import { cooperadoCooperadoEntregasLeveUiForUser } from "@/lib/cooperado/cooperadoMobilePilotPerf";
import { cooperadoEnvioFotosEntregaEnabled } from "@/lib/cooperado/cooperadoEnvioFotosEntrega";
import {
  ensureCooperadoNotasFreshForEnvio,
  type CooperadoPwaEnvioSyncResult,
} from "@/lib/cooperado/cooperadoPwaEntregasEnvioSync";
import {
  clearCooperadoEntregaFlowActive,
  markCooperadoEntregaFlowActive,
} from "@/lib/cooperado/cooperadoEntregaFlowGuard";
import {
  COOPERADO_PWA_ENTREGAS_SNAPSHOT_REFRESH_EVENT,
  persistirCooperadoPwaEntregasResumosSnapshot,
  type CooperadoPwaEntregasResumosSnapshot,
} from "@/lib/cooperado/cooperadoPwaEntregasResumosSnapshot";
import {
  cooperadoPwaInstantPaintReady,
  lerCooperadoPwaEntregasResumosForResume,
} from "@/lib/cooperado/cooperadoPwaInstantResume";
import { CooperadoTabRouteLoading } from "@/components/performance/CooperadoTabRouteLoading";
import {
  cooperadoPwaUiSubscribesAppData,
  isCooperadoPwaMessengerMode,
} from "@/lib/cooperado/cooperadoPwaMessengerMode";
import { getSession } from "@/services/dataStore";
import { markRqlColdStartPhase } from "@/lib/performance/rqlMarks";
import { cooperadoNotasPendentesListPerfClass } from "@/lib/performance/cooperadoNotasListPerf";
import {
  loadCooperadoAnexarPipeline,
  prefetchCooperadoAnexarPipeline,
} from "@/lib/performance/prefetchCooperadoAnexarPipeline";
import {
  getConferenciaFotoBlobCachedIfLoaded,
  invalidateConferenciaFotoBlobIfLoaded,
  loadConferenciaFotoPrefetchModule,
  prefetchConferenciaFotoPrefetchModule,
} from "@/lib/performance/loadConferenciaFotoPrefetch";
import { prefetchConferenciaModalUiChunks } from "@/lib/performance/prefetchConferenciaModalUi";
import {
  prefetchStaffNotasCorrecoesChunk,
  prefetchStaffNotasHistoricoChunk,
  prefetchStaffNotasLancamentosAbertoChunk,
  prefetchStaffNotasPedidoUiChunks,
} from "@/lib/performance/prefetchStaffNotasPedidoUi";
import { notaBloqueadaConferenciaPorExclusaoPendente } from "@/lib/conferencia/conferenciaAbrirGuard";
import { bloquearAcaoFinalConferencia } from "@/lib/conferencia/conferenciaAprovarGuard";
import {
  enriquecerMensagemRetomadaMultiFotoComDraft,
  fotoIdxAtualAposRetomadaFicha,
} from "@/lib/conferencia/conferenciaRetomadaMensagens";
import {
  COOPERADO_ENTREGA_REMOVIDA_EVENT,
  type CooperadoEntregaRemovidaDetail,
} from "@/lib/cooperadoEntregaRemovidaNotify";
import { forceNextFullNotasSync, shouldResponsavelForceFullNotasOnEntry } from "@/services/syncMetaService";
import { useSyncStatus } from "@/components/sync/CooperativaSyncProvider";
import {
  responsavelBloquearNavegacaoConferencia,
  responsavelPreservarAbaDuranteSync,
} from "@/lib/conferencia/responsavelConferenciaNavigateGuard";
import {
  clearConferenciaDraftMemoria,
  getConferenciaDraftMemoria,
  restaurarLancamentosPorFoto,
  serializarLancamentosPorFoto,
  setConferenciaDraftMemoria,
} from "@/lib/conferencia/conferenciaDraftMemoria";
import {
  conferenciaParcialPendenteFinalizacao,
  encontrarPrimeiraFotoPendente,
  encontrarProximaFotoPendenteApos,
  descricaoFichaCorrespondeFoto,
  fichaJaTemLancamentoFoto,
  mesclarProgressoMultiFotoSessaoNaFicha,
  reidratarProgressoMultiFotoConferencia,
  lancamentosOrdenadosPorFoto,
  validarTodasFotosLancadasConferencia,
} from "@/lib/conferencia/conferenciaFichaHydrate";
import {
  calcularTotaisConferenciaItens,
  resolveConferenciaItensLive,
} from "@/lib/conferencia/conferenciaItensLive";
import type { ConferenciaItemRow } from "@/components/notas/NotasPedidoConferirItensTable";
import {
  calcularItensNota,
  gerarNumeroNota,
  isNumeroNotaJaConferidaParaCooperado,
  buildFichaFromNota,
  aplicarItensNaNota,
  upsertArquivoMensal,
  consolidarItensLancamentoPorFoto,
  criarDivisaoEntregaFromParticipantes,
  buildFichasDivisaoFromNota,
  rebuildFichasNota,
  finalizarFichasConferenciaMultiFoto,
  fichasValoresAlinhadosComNota,
  excluirEntregaNota,
  isNotaPedidoExcluida,
  podeExcluirEntregaNota,
  mensagemBloqueioExclusaoEntrega,
  relancarEntregaNota,
  normalizarTotaisNotaDesdeItens,
} from "@/services/notaPedidoService";
import { isDivisaoEntregaHabilitada } from "@/lib/conferencia/divisaoEntregaPolicy";
import {
  getCooperativaCnpj,
  patchNotaPedidoInCloud,
  pushNotasPedidoToCloud,
  pushReparoFilaConferenciaSanitizadoToCloud,
  syncOfflineDeliveryImages,
  publicarEntregaCooperadoNaNuvem,
  deleteFotoRascunhoFromCloud,
  confirmNotaDeletedFromCloud,
  deleteNotaPedidoFromCloud,
  queueNotaDelete,
  unqueueNotaDelete,
  flushPendingNotaDeletes,
  fetchNotasPedidoFromCloud,
  getPendingNotaDeleteIds,
  ensureNotaComFoto,
  resolveCooperativaCnpj,
  resolveFotosNotaParaExibicao,
  syncNotasPedidoFromCloud,
} from "@/services/notaPedidoCloudService";
import {
  revokePreviewUrl,
  AVISO_COOPERADO_FOTOS_MEMORIA_INSUFICIENTE,
  shouldWarnCooperadoFotosUmaPorVez,
  type ImagePipelineStep,
} from "@/services/imagePipelineService";
import {
  enqueuePendingDeliveryImage,
  buildPendingImageId,
} from "@/services/offlineImageQueueService";
import {
  countCooperadoOfflinePhotosPending,
  ensureCooperadoDeliveryQueueOnlineListener,
  runCooperadoDeliveryQueueMaintenance,
  subscribeCooperadoDeliveryQueueFlush,
} from "@/services/cooperadoDeliveryQueueCoordinator";
import {
  countPendingEntregaPublish,
  queuePendingEntregaPublish,
  reconcilePendingEntregaPublish,
  unqueuePendingEntregaPublish,
} from "@/services/pendingEntregaPublishService";
import { putLocalNotaMedia, readNotaFotoAtIndex } from "@/services/localMediaStore";
import { listCooperadosDaCooperativa, pushCooperadoToCloud, resolverCooperadoIdCanonico, getCooperadoNomeResolvido, notaPertenceCooperado } from "@/services/cooperadoCloudService";
import { pushOperacionalToCloud, syncContratosFromCloud } from "@/services/cooperativaSyncCloudService";
import {
  scheduleConferenciaAprovacaoNuvemSync,
  scheduleConferenciaRejeicaoNuvemSync,
} from "@/services/conferenciaDecisaoNuvemSync";
import { getProdutosContrato } from "@/services/catalogoContratosService";
import { countCooperadosLancamentosEmAbertoResponsavel } from "@/services/responsavelPainelIndex";
import { filtrarResumosEntregasPendentes, notaPendenteCooperado } from "@/services/cooperadoEntregasService";
import {
  listarResumosFichaCompletaCooperado,
  mesclarResumosFichaCompletaFontes,
  mesclarResumosEntregasComHistorico,
  mesclarResumosFichaComMesesAnteriores,
} from "@/lib/cooperado/cooperadoFotosFichaContrato";
import { lerCooperadoPwaFichaResumoSnapshot } from "@/lib/cooperado/cooperadoPwaFichaResumoSnapshot";
import {
  bicCentralListarResumosMensaisEntregas,
  bicCentralMesPrincipalQuantoVouReceber,
} from "@/services/bicLeituraCentralCooperado";
import { secureApiFetch as secureApiFetchAnos } from "@/lib/security/clientSession";
import { pertenceAno } from "@/services/fechamentoAnual";
import dynamic from "next/dynamic";
import { useContaCoopDescontosRevision } from "@/hooks/useContaCoopDescontosRevision";
import { loadCooperadoNotasSecondaryChunks } from "@/lib/performance/loadCooperadoNotasSecondaryChunks";

const CooperadoEntregasPorMes = dynamic(
  () =>
    import("@/components/cooperado/CooperadoEntregasPorMes").then((m) => ({
      default: m.CooperadoEntregasPorMes,
    })),
  {
    loading: () => (
      <div className="py-8 text-center text-sm text-gray-500 bg-white rounded-2xl border border-gray-100">
        Carregando entregas…
      </div>
    ),
  }
);

const CooperadoMinhaFichaTab = dynamic(
  () =>
    import("@/components/cooperado/CooperadoMinhaFichaTab").then((m) => ({
      default: m.CooperadoMinhaFichaTab,
    })),
  {
    loading: () => (
      <div className="py-10 text-center text-sm text-gray-500 bg-white rounded-2xl border">Carregando ficha…</div>
    ),
  }
);
import { useSyncContaCoopValorReceberPilot } from "@/hooks/useSyncContaCoopValorReceberPilot";

const CorrecoesEntregasPanel = dynamic(
  () =>
    import("@/components/notas/CorrecoesEntregasPanel").then((m) => ({
      default: m.CorrecoesEntregasPanel,
    })),
  { loading: () => <div className="py-6 text-center text-sm text-gray-500">Carregando correções…</div> }
);

const LancamentosEmAbertoPainel = dynamic(
  () =>
    import("@/components/notas/LancamentosEmAbertoPainel").then((m) => ({
      default: m.LancamentosEmAbertoPainel,
    })),
  { loading: () => <div className="py-6 text-center text-sm text-gray-500">Carregando lançamentos…</div> }
);

const NotasPedidoHistoricoResponsavel = dynamic(
  () =>
    import("@/components/notas/NotasPedidoHistoricoResponsavel").then((m) => ({
      default: m.NotasPedidoHistoricoResponsavel,
    })),
  { loading: () => <div className="py-8 text-center text-sm text-gray-500">Carregando histórico…</div> }
);

const ResponsavelFilaCooperadosList = dynamic(
  () =>
    import("@/components/notas/ResponsavelFilaCooperadosList").then((m) => ({
      default: m.ResponsavelFilaCooperadosList,
    })),
  { loading: () => <div className="py-6 text-center text-sm text-gray-500">Carregando fila…</div> }
);

const NotasPedidoConferirItensTable = dynamic(
  () =>
    import("@/components/notas/NotasPedidoConferirItensTable").then((m) => ({
      default: m.NotasPedidoConferirItensTable,
    })),
  { loading: () => <div className="py-6 text-center text-sm text-gray-500">Carregando itens…</div> }
);

const NotasPedidoConferirFotoPainel = dynamic(
  () =>
    import("@/components/notas/NotasPedidoConferirFotoPainel").then((m) => ({
      default: m.NotasPedidoConferirFotoPainel,
    })),
  { loading: () => <div className="py-12 text-center text-sm text-white/70 bg-gray-900">Carregando fotos…</div> }
);

const ConferenciaFotoLightbox = dynamic(
  () => import("@/components/ui/FotoLightbox").then((m) => ({ default: m.FotoLightbox })),
  { ssr: false }
);
import {
  getContratoLabel,
  getContratosEntrega,
  listarContratosParaEnvioCooperado,
  resolverContratoEntrega,
} from "@/utils/contratosEntrega";
import { cn, formatCurrency, formatDate, formatMesReferencia, getCurrentMesReferencia } from "@/utils/format";
import { labelUnidade } from "@/utils/unidades";
import {
  getInstituicaoPadraoId,
  setInstituicaoPadraoId,
  clearInstituicaoPadraoId,
  resolverInstituicaoConferencia,
} from "@/utils/instituicaoPreferida";
import { getCooperadoNome } from "@/utils/calculations";
import {
  fingerprintFotoFile,
  getFotoExibicaoNota,
  getFotosExibicaoNota,
  notaPertenceCooperativa,
  compactarFotosNoArmazenamento,
  liberarEspacoArmazenamento,
  agruparPendentesPorCooperado,
  getChaveGrupoConferencia,
  notaPertenceGrupoConferencia,
  contarFotosEnviadasNota,
  contarFotosEnviadasNotas,
  notaTemFotoArmazenadaNaNuvem,
  resolverAbaConferenciaAtiva,
  MAX_FOTOS_POR_SESSAO_ENTREGA,
  AVISO_FOTOS_SESSAO_EM,
  fotosSessaoAtingiuLimite,
  fotosRestantesNaSessao,
  mensagemLimiteFotosSessao,
  mergeNotaComFotos,
  resolveFotoInlineConferenciaNota,
  isFotoInlineMiniaturaFallback,
} from "@/utils/fotoEntrega";
import {
  isNotaNaFilaConferenciaResponsavel,
  isNotaRelancamentoPayload,
  isNotaSaiuDaFilaConferencia,
  isNotaZombieNaFilaConferencia,
  notaElegivelParaFilaConferenciaResponsavel,
  notaPassaFiltroStatusListaConferencia,
  sanitizarNotaParaFilaConferencia,
} from "@/utils/notaStatus";
import { repararNotasPedidoFilaConferencia } from "@/services/conferenciaFilaRepair";
import {
  loadFotoDraftMeta,
  clearFotoDraft,
  appendFotoDraftMeta,
  countFotoDraft,
  countFotosUploadedDraft,
  isFotoDraftDuplicadaByFingerprint,
  getOrCreatePendingNotaId,
  removeFotoDraftAt,
  markFotoDraftUploaded,
  saveDraftNotaIdentity,
  getDraftNotaIdentity,
} from "@/utils/fotoDraftStore";
import type { NotaPedido, NotaPedidoItem, Cooperado, AppData } from "@/types";

const NOVO_AVULSO = "__novo__";

const REJEICAO_SUGESTOES = [
  "Foto escura ou ilegível",
  "Pedido sem assinatura",
  "Escola incorreta",
  "Foto cortada — mostre o pedido inteiro",
];

interface ItemForm {
  produtoInstituicaoId: string;
  produtoNome: string;
  unidade: string;
  precoUnitario: number;
  quantidade: number;
}

function getEscolaNotaLabel(
  nota: NotaPedido,
  instituicoes: { id: string; nome: string }[]
): string {
  if (nota.escolaAvulsaNome?.trim()) return nota.escolaAvulsaNome.trim();
  const inst = instituicoes.find((i) => i.id === nota.instituicaoId);
  if (inst) return inst.nome;
  return "Escola na nota";
}

function loadItensFromInstituicao(
  data: AppData,
  instituicaoId: string,
  cooperativaId?: string,
  existing?: NotaPedidoItem[]
): ItemForm[] {
  return getProdutosContrato(data, instituicaoId, cooperativaId).map((p) => {
      const prev = existing?.find((i) => i.produtoInstituicaoId === p.id);
      return {
        produtoInstituicaoId: p.id,
        produtoNome: p.nome,
        unidade: p.unidade,
        precoUnitario: p.precoUnitario,
        quantidade: prev?.quantidade ?? 0,
      };
    });
}

function qtyInputClassName(filled: boolean, extra?: string) {
  return cn(
    "min-h-[3.25rem] px-3 py-2 text-center text-2xl font-bold tabular-nums rounded-xl border-2 shadow-sm transition-colors",
    "focus:outline-none focus:ring-4",
    filled
      ? "bg-green-50 border-green-500 text-green-900 placeholder:text-green-400 focus:border-green-600 focus:ring-green-200/80"
      : "bg-amber-50 border-amber-500 text-gray-900 placeholder:text-amber-600 focus:border-amber-600 focus:ring-amber-200/80",
    extra
  );
}

export default function NotasPedidoCooperadoMain() {
  const ready = useEnsureAppDataWarm();
  const tabActive = useCooperadoTabPanelActive("/notas-pedido");
  const messenger = isCooperadoPwaMessengerMode();
  const appDataUiOn = cooperadoPwaUiSubscribesAppData() && tabActive;
  const data = useCooperadoPanelAppData(appDataUiOn, ["notas", "shell", "financeiro", "operacional"]);
  const { check, user, isCooperado, isDiretoria, cooperadoId } = usePermissions();
  const cnpjFechamento = isCooperado ? user?.cooperativaCnpj : undefined;
  const [anosFechados, setAnosFechados] = useState<{ cnpj: string; anos: number[] }>();
  const [erroAnosFechados, setErroAnosFechados] = useState(false);
  useEffect(() => {
    if (!cnpjFechamento || !tabActive) return;
    const controller = new AbortController();
    setErroAnosFechados(false);
    void secureApiFetchAnos(
      `/api/extratos-anuais?view=fechados&cnpj=${encodeURIComponent(cnpjFechamento)}`,
      { signal: controller.signal, cache: "no-store" }
    ).then(async (res) => {
      if (!res.ok) throw new Error("Falha ao consultar os anos finalizados");
      const { anos } = await res.json();
      if (!controller.signal.aborted) setAnosFechados({ cnpj: cnpjFechamento, anos });
    }).catch(() => {
      if (!controller.signal.aborted) setErroAnosFechados(true);
    });
    return () => controller.abort();
  }, [cnpjFechamento, tabActive]);
  const anosDaCooperativa = anosFechados?.cnpj === cnpjFechamento ? anosFechados?.anos : undefined;
  const mesAtivo = useCallback((mes: string) =>
    !anosDaCooperativa?.some((ano) => pertenceAno(ano, mes)), [anosDaCooperativa]);
  const cooperadoPodeEnviarFotos = cooperadoEnvioFotosEntregaEnabled();
  const entregasPwaLeve = isCooperado && cooperadoCooperadoEntregasLeveUiForUser(user);
  const { syncing, syncingForUi } = useSyncStatus();
  const searchParams = useSearchParams();
  const router = useRouter();

  const [statusFilter, setStatusFilter] = useState("");
  const filtroResponsavelIniciado = useRef(false);
  const [anexarModal, setAnexarModal] = useState(false);
  const [cameraAnexar, setCameraAnexar] = useState(false);
  const [pwaPreparandoEnvio, setPwaPreparandoEnvio] = useState(false);
  const [pwaEntregasResumosSnap, setPwaEntregasResumosSnap] =
    useState<CooperadoPwaEntregasResumosSnapshot | null>(() => {
      if (typeof window === "undefined") return null;
      const sessionUser = getSession();
      if (!sessionUser?.cooperadoId || !cooperadoCooperadoEntregasLeveUiForUser(sessionUser)) {
        return null;
      }
      return lerCooperadoPwaEntregasResumosForResume(
        sessionUser.cooperadoId,
        sessionUser.cooperativaId
      );
    });
  const [conferirModal, setConferirModal] = useState(false);
  const [rejectModal, setRejectModal] = useState(false);
  const [viewModal, setViewModal] = useState(false);
  const [viewFotoUrls, setViewFotoUrls] = useState<string[]>([]);
  const [viewFotosCarregando, setViewFotosCarregando] = useState(false);
  const [successMsg, setSuccessMsg] = useState("");
  const [lancadoMsg, setLancadoMsg] = useState("");
  const [conferenciaRetomadaFichaMsg, setConferenciaRetomadaFichaMsg] = useState("");

  const [formErrors, setFormErrors] = useState<{ foto?: string; escolaAvulsa?: string; contrato?: string }>({});
  const [usarEscolaAvulsa, setUsarEscolaAvulsa] = useState(false);
  const [escolaAvulsaNome, setEscolaAvulsaNome] = useState("");
  const [instituicaoId, setInstituicaoId] = useState("");
  const [localEntrega, setLocalEntrega] = useState("");
  const [fotosSessaoCount, setFotosSessaoCount] = useState(0);
  const [fotosConfirmadasNaSessao, setFotosConfirmadasNaSessao] = useState(0);
  const [fotosNaNuvemCount, setFotosNaNuvemCount] = useState(0);
  const [fotosOfflineFilaCount, setFotosOfflineFilaCount] = useState(0);
  const [publicacaoLocalPendente, setPublicacaoLocalPendente] = useState(0);
  const [fotoAtualPreview, setFotoAtualPreview] = useState<string | null>(null);
  const [envioProgresso, setEnvioProgresso] = useState<{ sent: number; total: number } | null>(null);
  const [fotoDuplicadaMsg, setFotoDuplicadaMsg] = useState("");
  const [fotoPipelineStep, setFotoPipelineStep] = useState<ImagePipelineStep | "idle">("idle");
  const [fotoValidationWarning, setFotoValidationWarning] = useState("");
  const [avisoMemoriaFotosAnexar, setAvisoMemoriaFotosAnexar] = useState(false);
  const [processandoFoto, setProcessandoFoto] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [erroEnvio, setErroEnvio] = useState("");
  const [observacoes, setObservacoes] = useState("");
  const [reenviarNotaId, setReenviarNotaId] = useState<string | null>(null);
  const fotoInputRef = useRef<HTMLInputElement>(null);
  const pendingCameraOnAnexarRef = useRef(false);
  const fotoPreviewUrlRef = useRef<string | null>(null);

  const [selectedNota, setSelectedNota] = useState<NotaPedido | null>(null);
  const [conferenciaItens, setConferenciaItens] = useState<ItemForm[]>([]);
  const conferenciaItensLiveRef = useRef<ItemForm[]>([]);
  const [conferenciaTotaisUi, setConferenciaTotaisUi] = useState({
    liquido: 0,
    bruto: 0,
    desconto: 0,
  });
  const [conferenciaCooperadoId, setConferenciaCooperadoId] = useState("");
  /** 0 = não dividir; 1–5 = quantidade de cooperados na divisão. */
  const [conferenciaDivisaoQtd, setConferenciaDivisaoQtd] = useState(0);
  const [conferenciaDivisaoIds, setConferenciaDivisaoIds] = useState<string[]>([]);
  const [conferenciaDescontoPct, setConferenciaDescontoPct] = useState(5);
  const [conferenciaInstId, setConferenciaInstId] = useState("");
  const [conferenciaLocal, setConferenciaLocal] = useState("");
  const [conferenciaEscolaAvulsa, setConferenciaEscolaAvulsa] = useState("");
  const [motivoRejeicao, setMotivoRejeicao] = useState("");
  const [conferenciaNumeroNotaManual, setConferenciaNumeroNotaManual] = useState("");
  const [conferirErrors, setConferirErrors] = useState<{ itens?: string; divisao?: string; numeroNota?: string }>({});
  const [instituicaoPadraoId, setInstituicaoPadraoIdState] = useState("");
  const [alterarInstConferencia, setAlterarInstConferencia] = useState(false);

  const [avulsoModal, setAvulsoModal] = useState(false);
  const [avulsoCooperadoId, setAvulsoCooperadoId] = useState("");
  const [avulsoNovoNome, setAvulsoNovoNome] = useState("");
  const [avulsoInstId, setAvulsoInstId] = useState("");
  const [avulsoDataEntrega, setAvulsoDataEntrega] = useState("");
  const [avulsoAssinatura, setAvulsoAssinatura] = useState("");
  const [avulsoItens, setAvulsoItens] = useState<ItemForm[]>([]);
  const avulsoInstIdAnteriorRef = useRef("");
  const [avulsoErrors, setAvulsoErrors] = useState<{ cooperado?: string; instituicao?: string; assinatura?: string; itens?: string }>({});

  const [filtroCooperadoId, setFiltroCooperadoId] = useState("");
  const [abaConferenciaKey, setAbaConferenciaKey] = useState("");
  /** Fila = só nomes pendentes; cooperado = notas daquele; historico = tabela; correcoes = apagar/re-lançar. */
  const [vistaResponsavel, setVistaResponsavel] = useState<
    "fila" | "cooperado" | "historico" | "correcoes" | "aberto"
  >("fila");
  const [, startVistaTransition] = useTransition();
  const trocarVistaResponsavel = useCallback(
    (v: "fila" | "cooperado" | "historico" | "correcoes" | "aberto") => {
      startVistaTransition(() => setVistaResponsavel(v));
    },
    []
  );
  const vistaConteudo = useDeferredValue(vistaResponsavel);
  const [abaCooperado, setAbaCooperado] = useState<"entregas" | "ficha">("entregas");

  useEffect(() => {
    if (!tabActive) return;
    if (!isCooperado) {
      loadCooperadoNotasSecondaryChunks(vistaConteudo);
      return;
    }
    if (abaCooperado === "ficha") {
      loadCooperadoNotasSecondaryChunks("fila", { cooperadoFichaTab: true });
    }
  }, [tabActive, isCooperado, vistaConteudo, abaCooperado]);

  const trocarAbaCooperado = useCallback((aba: "entregas" | "ficha") => {
    startTransition(() => {
      setAbaCooperado(aba);
    });
  }, []);
  const [contratoInstId, setContratoInstId] = useState("");
  const [catalogoContratosSyncFeito, setCatalogoContratosSyncFeito] = useState(false);
  const [anexarSucesso, setAnexarSucesso] = useState(false);
  const [ultimaNotaEnviadaIds, setUltimaNotaEnviadaIds] = useState<string[]>([]);
  const [excluirNotaTarget, setExcluirNotaTarget] = useState<NotaPedido | null>(null);
  const [excluirComoResponsavel, setExcluirComoResponsavel] = useState(false);
  const [excluindo, setExcluindo] = useState(false);
  const [rascunhoFotosCount, setRascunhoFotosCount] = useState(0);
  const [rascunhoUploadedCount, setRascunhoUploadedCount] = useState(0);
  const [rascunhoContratoId, setRascunhoContratoId] = useState("");
  const [confirmDescartarRascunho, setConfirmDescartarRascunho] = useState(false);
  const [descartandoRascunho, setDescartandoRascunho] = useState(false);

  const anexarParamHandledRef = useRef(false);
  const fotoProcessandoRef = useRef(false);
  const fotoAbortRef = useRef<AbortController | null>(null);
  const uploadPendingRef = useRef<Set<Promise<void>>>(new Set());
  const uploadSlotsActiveRef = useRef(0);
  const uploadSlotWaitersRef = useRef<Array<() => void>>([]);
  const fotoAppSyncTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastFotoFileRef = useRef<File | null>(null);
  const lancandoRef = useRef(false);
  const filaConferenciaRef = useRef<{ total: number; concluidas: number; chave: string } | null>(null);
  const zombieRepairRevisionRef = useRef(-1);
  const cooperadoUrlParamRef = useRef<string | null>(null);
  const [filaConferenciaPos, setFilaConferenciaPos] = useState(0);
  const [filaConferenciaTotal, setFilaConferenciaTotal] = useState(0);
  const [conferenciaTransicao, setConferenciaTransicao] = useState(false);
  const [conferenciaFotoErro, setConferenciaFotoErro] = useState("");
  const [conferenciaFotoIdx, setConferenciaFotoIdx] = useState(0);
  const [lancamentoSequencia, setLancamentoSequencia] = useState<{
    url: string;
    displayIdx: number;
    total: number;
  } | null>(null);
  const lancamentoSequenciaTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const conferenciaFotoCacheRef = useRef<Map<string, string>>(new Map());
  const conferenciaFotoLoadGenRef = useRef(0);
  const conferenciaCnpjRef = useRef<string | undefined>(undefined);
  const conferenciaNotaEnriquecidaRef = useRef<{ notaId: string; nota: NotaPedido } | null>(null);

  const conferenciaFotoCacheKey = (notaId: string, index: number) => `${notaId}:${index}`;
  const fotosLancadasConferenciaRef = useRef<Set<number>>(new Set());
  const lancamentosFotoConferenciaRef = useRef<Map<number, NotaPedidoItem[]>>(new Map());
  const [conferenciaFotoAtualUrl, setConferenciaFotoAtualUrl] = useState<string | null>(null);
  const [conferenciaFotoCarregando, setConferenciaFotoCarregando] = useState(false);
  const [conferenciaFotoSomenteLeitura, setConferenciaFotoSomenteLeitura] = useState(false);
  const [conferenciaFotoAmpliada, setConferenciaFotoAmpliada] = useState(false);
  const [fotosLancadasUi, setFotosLancadasUi] = useState<Set<number>>(() => new Set());

  const coopId = user
    ? data
      ? getUserCooperativaId(user, data)
      : user.cooperativaId
    : undefined;
  const hbDescontosRevision = useContaCoopDescontosRevision();
  const cooperadoCanonico =
    isCooperado && data && cooperadoId && coopId
      ? resolverCooperadoIdCanonico(data, cooperadoId, coopId)
      : undefined;

  const refreshPwaEntregasIdleRef = useRef<number | null>(null);
  const pwaEntregasResumosSnapRef = useRef(pwaEntregasResumosSnap);
  pwaEntregasResumosSnapRef.current = pwaEntregasResumosSnap;

  const refreshPwaEntregasResumosSnap = useCallback(() => {
    if (!entregasPwaLeve || !cooperadoCanonico || !coopId) return;
    const cancelIdle = () => {
      if (refreshPwaEntregasIdleRef.current != null && typeof cancelIdleCallback !== "undefined") {
        cancelIdleCallback(refreshPwaEntregasIdleRef.current);
        refreshPwaEntregasIdleRef.current = null;
      }
    };
    const runFull = () => {
      refreshPwaEntregasIdleRef.current = null;
      const built = persistirCooperadoPwaEntregasResumosSnapshot(cooperadoCanonico, coopId);
      if (built) setPwaEntregasResumosSnap(built);
    };
    cancelIdle();
    if (isAppDataWarm()) {
      const prevHist = pwaEntregasResumosSnapRef.current?.pagamentosRealizados;
      const prevFotos = pwaEntregasResumosSnapRef.current?.fotosFichaLiquidada;
      const builtLight = persistirCooperadoPwaEntregasResumosSnapshot(
        cooperadoCanonico,
        coopId,
        getData(),
        {
          omitirPagamentosHistorico: true,
          pagamentosRealizadosAnteriores: prevHist,
          fotosFichaLiquidadaAnteriores: prevFotos,
        }
      );
      if (builtLight) setPwaEntregasResumosSnap(builtLight);
    }
    if (typeof requestIdleCallback !== "undefined") {
      refreshPwaEntregasIdleRef.current = requestIdleCallback(runFull, { timeout: 2_500 });
      return;
    }
    runFull();
  }, [entregasPwaLeve, cooperadoCanonico, coopId]);

  useEffect(() => {
    if (!entregasPwaLeve || !cooperadoCanonico || !coopId) return;
    const stored = lerCooperadoPwaEntregasResumosForResume(cooperadoCanonico, coopId);
    if (stored) {
      setPwaEntregasResumosSnap(stored);
      return;
    }
    refreshPwaEntregasResumosSnap();
  }, [entregasPwaLeve, cooperadoCanonico, coopId, refreshPwaEntregasResumosSnap]);

  useEffect(() => {
    if (!entregasPwaLeve) return;
    const onRefresh = () => refreshPwaEntregasResumosSnap();
    window.addEventListener(COOPERADO_PWA_ENTREGAS_SNAPSHOT_REFRESH_EVENT, onRefresh);
    return () => window.removeEventListener(COOPERADO_PWA_ENTREGAS_SNAPSHOT_REFRESH_EVENT, onRefresh);
  }, [entregasPwaLeve, refreshPwaEntregasResumosSnap]);

  useEffect(() => {
    if (!isCooperado || abaCooperado !== "ficha") return;
    if (!cooperadoId || !coopId || !isAppDataWarm()) return;
    refreshPwaEntregasResumosSnap();
  }, [isCooperado, abaCooperado, cooperadoId, coopId, refreshPwaEntregasResumosSnap]);
  const mesHbSync =
    data && cooperadoCanonico && coopId
      ? bicCentralMesPrincipalQuantoVouReceber(data, cooperadoCanonico, coopId)
      : undefined;
  useSyncContaCoopValorReceberPilot(
    isCooperado && cooperadoCanonico && coopId && mesHbSync && user
      ? {
          cooperadoId: cooperadoCanonico,
          mesReferencia: mesHbSync,
          cooperativaId: coopId,
          cooperadoNome: data?.cooperados.find((c) => c.id === cooperadoCanonico)?.nomeCompleto,
          user,
        }
      : undefined
  );
  const ANEXAR_DRAFT_KEY = coopId ? `hb_anexar_draft_${coopId}` : "";

  useEffect(() => {
    if (data && coopId) {
      conferenciaCnpjRef.current = getCooperativaCnpj(data, coopId);
    }
  }, [data, coopId]);

  const revokeFotoPreview = useCallback(() => {
    revokePreviewUrl(fotoPreviewUrlRef.current);
    fotoPreviewUrlRef.current = null;
    setFotoAtualPreview(null);
  }, []);

  const clearConferenciaFotoLocalCache = useCallback((onlyNotaId?: string) => {
    for (const [key, url] of [...conferenciaFotoCacheRef.current.entries()]) {
      if (onlyNotaId && !key.startsWith(`${onlyNotaId}:`)) continue;
      revokePreviewUrl(url);
      conferenciaFotoCacheRef.current.delete(key);
    }
    if (!onlyNotaId) {
      conferenciaNotaEnriquecidaRef.current = null;
      setConferenciaFotoAtualUrl(null);
      setConferenciaFotoCarregando(false);
    }
  }, []);

  const revokeConferenciaFotoCache = useCallback(() => {
    clearConferenciaFotoLocalCache();
  }, [clearConferenciaFotoLocalCache]);

  const loadConferenciaFoto = useCallback(
    async (nota: NotaPedido, index: number): Promise<string | null> => {
      prefetchConferenciaFotoPrefetchModule();
      const loadGen = ++conferenciaFotoLoadGenRef.current;
      const stillActive = () => loadGen === conferenciaFotoLoadGenRef.current;

      setConferenciaFotoErro("");
      const cacheKey = conferenciaFotoCacheKey(nota.id, index);
      const cached = conferenciaFotoCacheRef.current.get(cacheKey);
      if (cached) {
        if (!stillActive()) return null;
        setConferenciaFotoAtualUrl(cached);
        setConferenciaFotoCarregando(false);
        return cached;
      }

      const cnpjRapido =
        nota.cooperativaCnpj ??
        (data && coopId ? getCooperativaCnpj(data, coopId) : undefined) ??
        conferenciaCnpjRef.current;
      if (cnpjRapido) {
        const globalHit = getConferenciaFotoBlobCachedIfLoaded(cnpjRapido, nota.id, index);
        if (globalHit) {
          if (!stillActive()) return null;
          conferenciaFotoCacheRef.current.set(cacheKey, globalHit);
          setConferenciaFotoAtualUrl(globalHit);
          setConferenciaFotoCarregando(false);
          return globalHit;
        }
      }

      const localInline = resolveFotoInlineConferenciaNota(nota, index);
      if (localInline && !isFotoInlineMiniaturaFallback(nota, index, localInline)) {
        if (!stillActive()) return null;
        conferenciaFotoCacheRef.current.set(cacheKey, localInline);
        setConferenciaFotoAtualUrl(localInline);
        setConferenciaFotoCarregando(false);
        return localInline;
      }

      if (!stillActive()) return null;
      setConferenciaFotoCarregando(true);

      let cnpj =
        nota.cooperativaCnpj ??
        (data && coopId ? getCooperativaCnpj(data, coopId) : undefined) ??
        conferenciaCnpjRef.current;
      if (!cnpj && user && coopId && notaTemFotoArmazenadaNaNuvem(nota)) {
        cnpj = await resolveCooperativaCnpj(data ?? getData(), coopId, user);
      }
      if (cnpj) conferenciaCnpjRef.current = cnpj;

      let notaEnriquecida = nota;
      const cachedEnriched = conferenciaNotaEnriquecidaRef.current;
      if (cachedEnriched?.notaId === nota.id) {
        notaEnriquecida = cachedEnriched.nota;
      }
      const totalFotosNota = contarFotosEnviadasNota(notaEnriquecida);
      const needCloud = Boolean(cnpj) && notaTemFotoArmazenadaNaNuvem(notaEnriquecida);

      if (!needCloud) {
        const idbOnly = await readNotaFotoAtIndex(nota, index);
        if (!stillActive()) return null;
        if (idbOnly) {
          conferenciaFotoCacheRef.current.set(cacheKey, idbOnly);
          setConferenciaFotoAtualUrl(idbOnly);
          setConferenciaFotoCarregando(false);
          return idbOnly;
        }
        if (localInline) {
          conferenciaFotoCacheRef.current.set(cacheKey, localInline);
          setConferenciaFotoAtualUrl(localInline);
          setConferenciaFotoCarregando(false);
          return localInline;
        }
        setConferenciaFotoAtualUrl(null);
        setConferenciaFotoCarregando(false);
        return null;
      }

      if (!cnpj) {
        if (!stillActive()) return null;
        setConferenciaFotoErro("CNPJ da cooperativa não encontrado para carregar fotos.");
        setConferenciaFotoAtualUrl(null);
        setConferenciaFotoCarregando(false);
        return null;
      }

      if (!stillActive()) return null;
      try {
        const enrichedInline = resolveFotoInlineConferenciaNota(notaEnriquecida, index);
        if (enrichedInline && !isFotoInlineMiniaturaFallback(notaEnriquecida, index, enrichedInline)) {
          conferenciaFotoCacheRef.current.set(cacheKey, enrichedInline);
          setConferenciaFotoAtualUrl(enrichedInline);
          return enrichedInline;
        }

        const conferenciaPrefetch = await loadConferenciaFotoPrefetchModule();
        const [idbFoto, url] = await Promise.all([
          readNotaFotoAtIndex(notaEnriquecida, index),
          conferenciaPrefetch.fetchConferenciaFotoPartCached(cnpj, notaEnriquecida.id, index, totalFotosNota, {
            preview: true,
          }),
        ]);
        if (!stillActive()) return null;

        if (idbFoto && !isFotoInlineMiniaturaFallback(notaEnriquecida, index, idbFoto)) {
          conferenciaFotoCacheRef.current.set(cacheKey, idbFoto);
          setConferenciaFotoAtualUrl(idbFoto);
          conferenciaPrefetch.prefetchAdjacentConferenciaFotos(cnpj, notaEnriquecida.id, index, totalFotosNota);
          return idbFoto;
        }
        if (url) {
          conferenciaFotoCacheRef.current.set(cacheKey, url);
          setConferenciaFotoAtualUrl(url);
          conferenciaPrefetch.prefetchAdjacentConferenciaFotos(cnpj, notaEnriquecida.id, index, totalFotosNota);
          return url;
        }
        conferenciaFotoCacheRef.current.delete(cacheKey);
        if (localInline) {
          conferenciaFotoCacheRef.current.set(cacheKey, localInline);
          setConferenciaFotoAtualUrl(localInline);
          return localInline;
        }
        setConferenciaFotoErro(
          "Não foi possível carregar esta foto da nuvem. Verifique a conexão e toque em «Tentar de novo»."
        );
        return null;
      } finally {
        if (stillActive()) {
          setConferenciaFotoCarregando(false);
        }
      }
    },
    [data, coopId, user]
  );

  const tentarRecarregarFotosConferencia = useCallback(async () => {
    if (!selectedNota || !coopId) return;
    setConferenciaFotoErro("");
    setConferenciaTransicao(true);
    try {
      const idx = conferenciaFotoIdx;
      const d = getData() ?? data;
      let nota = selectedNota;
      if (d) {
        nota = await ensureNotaComFoto(d, nota, coopId);
        conferenciaNotaEnriquecidaRef.current = { notaId: nota.id, nota };
        setSelectedNota((prev) =>
          prev && prev.id === nota.id
            ? prev.status === "aguardando_conferencia"
              ? { ...nota, status: "aguardando_conferencia" as const }
              : nota
            : prev
        );
      }
      for (const [key, url] of conferenciaFotoCacheRef.current.entries()) {
        if (key.startsWith(`${nota.id}:`)) {
          revokePreviewUrl(url);
          conferenciaFotoCacheRef.current.delete(key);
        }
      }
      await loadConferenciaFoto(nota, idx);
    } finally {
      setConferenciaTransicao(false);
    }
  }, [selectedNota, coopId, data, conferenciaFotoIdx, loadConferenciaFoto]);

  const resetConferenciaPorFoto = useCallback(() => {
    fotosLancadasConferenciaRef.current = new Set();
    lancamentosFotoConferenciaRef.current = new Map();
    setConferenciaFotoSomenteLeitura(false);
    setFotosLancadasUi(new Set());
  }, []);

  const persistirDraftConferenciaEmMemoria = useCallback(() => {
    if (!conferirModal || !selectedNota) return;
    setConferenciaDraftMemoria({
      notaId: selectedNota.id,
      updatedAt: Date.now(),
      instId: conferenciaInstId,
      local: conferenciaLocal,
      descontoPct: conferenciaDescontoPct,
      cooperadoId: conferenciaCooperadoId,
      divisaoQtd: conferenciaDivisaoQtd,
      divisaoIds: conferenciaDivisaoIds,
      escolaAvulsa: conferenciaEscolaAvulsa,
      numeroNotaManual: conferenciaNumeroNotaManual,
      fotoIdx: conferenciaFotoIdx,
      itens: resolveConferenciaItensLive(conferenciaItensLiveRef, conferenciaItens),
      fotosLancadas: [...fotosLancadasConferenciaRef.current],
      lancamentosPorFoto: serializarLancamentosPorFoto(lancamentosFotoConferenciaRef.current),
    });
  }, [
    conferirModal,
    selectedNota,
    conferenciaInstId,
    conferenciaLocal,
    conferenciaDescontoPct,
    conferenciaCooperadoId,
    conferenciaDivisaoQtd,
    conferenciaDivisaoIds,
    conferenciaEscolaAvulsa,
    conferenciaNumeroNotaManual,
    conferenciaFotoIdx,
  ]);

  useEffect(() => {
    if (!conferirModal || !selectedNota) return;
    const id = window.setTimeout(() => persistirDraftConferenciaEmMemoria(), 150);
    return () => window.clearTimeout(id);
  }, [conferirModal, selectedNota?.id, persistirDraftConferenciaEmMemoria]);

  const aplicarDraftConferenciaSeExistir = useCallback(
    (notaId: string, opts?: { preservarProgressoFotosDaFicha?: boolean }) => {
      const draft = getConferenciaDraftMemoria(notaId);
      if (!draft) return;
      setConferenciaInstId(draft.instId);
      setConferenciaLocal(draft.local);
      setConferenciaDescontoPct(draft.descontoPct);
      setConferenciaCooperadoId(draft.cooperadoId);
      setConferenciaDivisaoQtd(draft.divisaoQtd);
      setConferenciaDivisaoIds(draft.divisaoIds);
      setConferenciaEscolaAvulsa(draft.escolaAvulsa);
      setConferenciaNumeroNotaManual(draft.numeroNotaManual);

      if (opts?.preservarProgressoFotosDaFicha) {
        const draftLancadas = new Set(draft.fotosLancadas);
        const draftLancamentos = restaurarLancamentosPorFoto(draft.lancamentosPorFoto);
        const merged = mesclarProgressoMultiFotoSessaoNaFicha(
          fotosLancadasConferenciaRef.current,
          lancamentosFotoConferenciaRef.current,
          draftLancadas,
          draftLancamentos
        );
        fotosLancadasConferenciaRef.current = merged.lancadas;
        lancamentosFotoConferenciaRef.current = merged.lancamentosPorFoto;
        setFotosLancadasUi(new Set(merged.lancadas));
        return;
      }

      setConferenciaFotoIdx(draft.fotoIdx);
      setConferenciaItens(draft.itens);
      fotosLancadasConferenciaRef.current = new Set(draft.fotosLancadas);
      lancamentosFotoConferenciaRef.current = restaurarLancamentosPorFoto(draft.lancamentosPorFoto);
      setFotosLancadasUi(new Set(draft.fotosLancadas));
      setConferenciaFotoSomenteLeitura(fotosLancadasConferenciaRef.current.has(draft.fotoIdx));
    },
    []
  );

  const carregarItensParaFotoConferencia = useCallback(
    (fotoIdx: number) => {
      const d = getData() ?? data;
      if (!d || !conferenciaInstId) return;
      if (fotosLancadasConferenciaRef.current.has(fotoIdx)) {
        const salvos = lancamentosFotoConferenciaRef.current.get(fotoIdx);
        setConferenciaItens(loadItensFromInstituicao(d, conferenciaInstId, coopId, salvos));
        setConferenciaFotoSomenteLeitura(true);
        return;
      }
      setConferenciaItens(loadItensFromInstituicao(d, conferenciaInstId, coopId));
      setConferenciaFotoSomenteLeitura(false);
    },
    [data, conferenciaInstId, coopId]
  );

  const sincronizarFotosLancadasComFicha = useCallback(
    (
      d: AppData,
      notaId: string,
      totalFotos: number,
      opts?: { mergeOnly?: boolean; fotoIdxAtual?: number }
    ) => {
      if (totalFotos <= 1) {
        if (!opts?.mergeOnly) setConferenciaRetomadaFichaMsg("");
        return;
      }

      const fromFicha = reidratarProgressoMultiFotoConferencia(d, notaId, totalFotos);
      const sessaoLancadas = opts?.mergeOnly ? fotosLancadasConferenciaRef.current : new Set<number>();
      const sessaoLancamentos = opts?.mergeOnly
        ? lancamentosFotoConferenciaRef.current
        : new Map<number, NotaPedidoItem[]>();
      const { lancadas, lancamentosPorFoto } = mesclarProgressoMultiFotoSessaoNaFicha(
        fromFicha.lancadas,
        fromFicha.lancamentosPorFoto,
        sessaoLancadas,
        sessaoLancamentos
      );
      fotosLancadasConferenciaRef.current = lancadas;
      lancamentosFotoConferenciaRef.current = lancamentosPorFoto;
      setFotosLancadasUi(new Set(lancadas));

      if (lancadas.size === 0) {
        if (!opts?.mergeOnly) setConferenciaRetomadaFichaMsg("");
        return;
      }

      if (opts?.mergeOnly) {
        const idxAtual = opts.fotoIdxAtual ?? 0;
        if (
          fotosLancadasConferenciaRef.current.has(idxAtual) &&
          !conferenciaParcialPendenteFinalizacao(d, notaId, totalFotos).todasLancadasNaFicha
        ) {
          const prox = encontrarProximaFotoPendenteApos(
            idxAtual,
            totalFotos,
            fotosLancadasConferenciaRef.current
          );
          if (prox != null) {
            setConferenciaFotoIdx(prox);
            carregarItensParaFotoConferencia(prox);
          }
        }
        return;
      }

      const partial = conferenciaParcialPendenteFinalizacao(d, notaId, totalFotos);
      const firstPending = encontrarPrimeiraFotoPendente(
        totalFotos,
        fotosLancadasConferenciaRef.current
      );

      if (partial.todasLancadasNaFicha) {
        setConferenciaRetomadaFichaMsg(
          `As ${totalFotos} fotos já constam na ficha. Revise os valores e toque em Aprovar para concluir — a entrega só sai da fila após a aprovação final.`
        );
        setConferenciaFotoIdx(totalFotos - 1);
        carregarItensParaFotoConferencia(totalFotos - 1);
        return;
      }

      setConferenciaRetomadaFichaMsg(
        `${partial.lancadas} de ${totalFotos} fotos já foram lançadas na ficha neste aparelho. Continue pela próxima foto pendente.`
      );
      setConferenciaFotoIdx(firstPending);
      carregarItensParaFotoConferencia(firstPending);
    },
    [carregarItensParaFotoConferencia]
  );

  const resolverDivisaoConferencia = useCallback(
    (d: AppData, nota: NotaPedido) => {
      if (!isDivisaoEntregaHabilitada() || !coopId || conferenciaDivisaoQtd < 2) return undefined;
      const ids = conferenciaDivisaoIds.slice(0, conferenciaDivisaoQtd);
      const origemId = resolverCooperadoIdCanonico(
        d,
        nota.cooperadoId,
        coopId,
        nota.cooperadoNomeSnapshot
      );
      const origemNome =
        nota.cooperadoNomeSnapshot?.trim() ||
        getCooperadoNomeResolvido(d, origemId, coopId);
      return criarDivisaoEntregaFromParticipantes(d, coopId, origemId, origemNome, ids);
    },
    [coopId, conferenciaDivisaoQtd, conferenciaDivisaoIds]
  );

  const lancarFotoConferenciaAtual = useCallback(
    (
      fotoIdx: number,
      totalFotos: number,
      opts?: { uiFirst?: boolean }
    ): { ok: boolean; error?: string } => {
      if (!user || !selectedNota) return { ok: false, error: "Entrega não selecionada." };
      if (fotosLancadasConferenciaRef.current.has(fotoIdx)) return { ok: true };

      const dCheck = getData() ?? data;
      if (
        dCheck &&
        fichaJaTemLancamentoFoto(dCheck.fichaCorrida, selectedNota.id, fotoIdx, totalFotos)
      ) {
        fotosLancadasConferenciaRef.current.add(fotoIdx);
        setFotosLancadasUi(new Set(fotosLancadasConferenciaRef.current));
        return { ok: true };
      }

      if (conferenciaDivisaoQtd >= 2 && isDivisaoEntregaHabilitada()) {
        const ids = conferenciaDivisaoIds.slice(0, conferenciaDivisaoQtd);
        if (ids.some((id) => !id)) {
          return { ok: false, error: "Escolha o cooperado em cada parte da divisão." };
        }
        if (new Set(ids).size !== ids.length) {
          return { ok: false, error: "Cada cooperado só pode aparecer uma vez na divisão." };
        }
      }

      const itensAtivos = resolveConferenciaItensLive(conferenciaItensLiveRef, conferenciaItens);
      const r = calcularItensNota(
        itensAtivos.map((i) => ({ ...i, valorBruto: 0 })),
        conferenciaDescontoPct
      );
      if (r.valorLiquido <= 0) {
        return { ok: false, error: "Informe a quantidade de pelo menos um produto nesta foto." };
      }

      const d0 = getData() ?? data;
      if (!d0) return { ok: false, error: "Dados indisponíveis." };

      const coopSel =
        coopId && d0
          ? listCooperadosDaCooperativa(d0, coopId).find((c) => c.id === conferenciaCooperadoId)
          : undefined;
      const nomeCoop =
        coopSel?.nomeCompleto?.trim() ||
        selectedNota.cooperadoNomeSnapshot?.trim() ||
        getCooperadoNomeResolvido(d0, conferenciaCooperadoId, coopId);

      lancamentosFotoConferenciaRef.current.set(fotoIdx, r.itens);
      fotosLancadasConferenciaRef.current.add(fotoIdx);
      setFotosLancadasUi(new Set(fotosLancadasConferenciaRef.current));

      const persistirNaFicha = () => {
        updateData((d) => {
        const cooperadoIdCanonico = resolverCooperadoIdCanonico(
          d,
          conferenciaCooperadoId,
          coopId,
          nomeCoop
        );
        const base = aplicarItensNaNota(
          {
            ...selectedNota,
            cooperadoId: cooperadoIdCanonico,
            cooperadoNomeSnapshot: nomeCoop,
            instituicaoId: conferenciaInstId,
            localEntrega: conferenciaLocal,
            escolaAvulsaNome: conferenciaEscolaAvulsa.trim() || selectedNota.escolaAvulsaNome,
          },
          resolveConferenciaItensLive(conferenciaItensLiveRef, conferenciaItens).map((i) => ({
            ...i,
            valorBruto: 0,
          })),
          conferenciaDescontoPct
        );
        const divisao = resolverDivisaoConferencia(d, selectedNota);

        if (divisao) {
          const jaNaFicha = divisao.participantes.every((p) =>
            d.fichaCorrida.some(
              (f) =>
                f.notaPedidoId === selectedNota.id &&
                f.cooperadoId === p.cooperadoId &&
                descricaoFichaCorrespondeFoto(f.descricao, fotoIdx, totalFotos)
            )
          );
          if (jaNaFicha) return d;

          const fichas = buildFichasDivisaoFromNota(d, base, user.name, divisao, d.fichaCorrida, {
            fotoIndex: fotoIdx,
            totalFotos,
          });
          let arquivosMensais = d.arquivosMensais;
          for (const p of divisao.participantes) {
            arquivosMensais = upsertArquivoMensal(
              { ...d, fichaCorrida: [...d.fichaCorrida, ...fichas], arquivosMensais },
              p.cooperadoId,
              base.cooperativaId,
              base.mesReferencia,
              { notaPedidoIds: [selectedNota.id] }
            );
          }
          return addAuditEntry(
            {
              ...d,
              fichaCorrida: [...d.fichaCorrida, ...fichas],
              arquivosMensais,
            },
            {
              entityType: "nota_pedido",
              entityId: selectedNota.id,
              action: "aprovar",
              userId: user.id,
              userName: user.name,
              changes: `Foto ${fotoIdx + 1}/${totalFotos} lançada · dividida entre ${divisao.participantes.length} cooperados`,
            }
          );
        }

        const ficha = buildFichaFromNota(base, d, user.name, nomeCoop, {
          fotoIndex: fotoIdx,
          totalFotos,
        });

        if (fichaJaTemLancamentoFoto(d.fichaCorrida, selectedNota.id, fotoIdx, totalFotos)) {
          return d;
        }

        const arquivosMensais = upsertArquivoMensal(d, base.cooperadoId, base.cooperativaId, base.mesReferencia, {
          notaPedidoIds: [selectedNota.id],
        });
        return addAuditEntry(
          {
            ...d,
            fichaCorrida: [...d.fichaCorrida, ficha],
            arquivosMensais,
          },
          {
            entityType: "nota_pedido",
            entityId: selectedNota.id,
            action: "aprovar",
            userId: user.id,
            userName: user.name,
            changes: `Foto ${fotoIdx + 1}/${totalFotos} lançada na ficha`,
          }
        );
      });
        persistirDraftConferenciaEmMemoria();
      };

      if (opts?.uiFirst) {
        requestAnimationFrame(() => persistirNaFicha());
      } else {
        persistirNaFicha();
      }

      return { ok: true };
    },
    [
      user,
      selectedNota,
      conferenciaItens,
      conferenciaDescontoPct,
      data,
      conferenciaCooperadoId,
      coopId,
      conferenciaInstId,
      conferenciaLocal,
      conferenciaEscolaAvulsa,
      conferenciaDivisaoQtd,
      conferenciaDivisaoIds,
      resolverDivisaoConferencia,
      persistirDraftConferenciaEmMemoria,
    ]
  );

  const aquecerUiConferencia = useCallback(() => {
    prefetchConferenciaFotoPrefetchModule();
    prefetchConferenciaModalUiChunks();
  }, []);

  const conferenciaFotoJaEmCache = useCallback(
    (notaId: string, idx: number) => {
      const k = conferenciaFotoCacheKey(notaId, idx);
      if (conferenciaFotoCacheRef.current.has(k)) return true;
      const cnpj =
        conferenciaCnpjRef.current ??
        (data && coopId ? getCooperativaCnpj(data, coopId) : undefined);
      return cnpj ? Boolean(getConferenciaFotoBlobCachedIfLoaded(cnpj, notaId, idx)) : false;
    },
    [data, coopId]
  );

  const avancarParaFotoConferencia = useCallback(
    (destIdx: number) => {
      if (!selectedNota) return;
      const total = contarFotosEnviadasNota(selectedNota);
      const clamped = Math.min(Math.max(0, destIdx), Math.max(0, total - 1));
      const cnpj =
        conferenciaCnpjRef.current ??
        selectedNota.cooperativaCnpj ??
        (data && coopId ? getCooperativaCnpj(data, coopId) : undefined);
      if (cnpj) {
        void loadConferenciaFotoPrefetchModule().then((m) => {
          m.prefetchAdjacentConferenciaFotos(cnpj, selectedNota.id, clamped, total);
          void m.fetchConferenciaFotoPartCached(cnpj, selectedNota.id, clamped, total, { preview: true });
        });
      }
      setConferirErrors({});
      setConferenciaFotoErro("");
      const emCache = conferenciaFotoJaEmCache(selectedNota.id, clamped);
      startTransition(() => {
        setConferenciaFotoCarregando(!emCache);
        setConferenciaFotoIdx(clamped);
        setLancamentoSequencia(null);
      });
      carregarItensParaFotoConferencia(clamped);
      void loadConferenciaFoto(selectedNota, clamped);
    },
    [
      selectedNota,
      carregarItensParaFotoConferencia,
      conferenciaFotoJaEmCache,
      loadConferenciaFoto,
    ]
  );

  const irParaFotoConferencia = useCallback(
    (novoIdx: number) => {
      if (!selectedNota) return;
      const total = contarFotosEnviadasNota(selectedNota);
      if (total <= 1) {
        setConferenciaFotoIdx(Math.min(Math.max(0, novoIdx), total - 1));
        return;
      }

      let clamped = Math.min(Math.max(0, novoIdx), total - 1);
      const atual = conferenciaFotoIdx;

      if (clamped > atual && clamped === atual + 1) {
        const proxPendente = encontrarProximaFotoPendenteApos(
          atual,
          total,
          fotosLancadasConferenciaRef.current
        );
        if (proxPendente != null) clamped = proxPendente;
      }

      if (
        fotosLancadasConferenciaRef.current.has(clamped) ||
        fotosLancadasConferenciaRef.current.has(atual)
      ) {
        if (fotosLancadasConferenciaRef.current.has(clamped)) {
          avancarParaFotoConferencia(clamped);
          return;
        }
      }

      if (clamped > atual && !fotosLancadasConferenciaRef.current.has(atual)) {
        const itensAtivos = resolveConferenciaItensLive(conferenciaItensLiveRef, conferenciaItens);
        const r = calcularItensNota(
          itensAtivos.map((i) => ({ ...i, valorBruto: 0 })),
          conferenciaDescontoPct
        );
        if (r.valorLiquido > 0) {
          const lanc = lancarFotoConferenciaAtual(atual, total, { uiFirst: true });
          if (!lanc.ok) {
            setConferirErrors({ itens: lanc.error });
            return;
          }
          setLancadoMsg(`Foto ${atual + 1} lançada na ficha. Preencha a foto ${clamped + 1}.`);
          setTimeout(() => setLancadoMsg(""), 3500);
        } else if (clamped > atual + 1) {
          setConferirErrors({
            itens: `Lance os itens da foto ${atual + 1} antes de pular para a foto ${clamped + 1}.`,
          });
          return;
        }
      }

      avancarParaFotoConferencia(clamped);
    },
    [
      selectedNota,
      conferenciaFotoIdx,
      conferenciaItens,
      conferenciaDescontoPct,
      lancarFotoConferenciaAtual,
      avancarParaFotoConferencia,
    ]
  );

  const resetFotosSessaoUi = useCallback(() => {
    fotoAbortRef.current?.abort();
    fotoAbortRef.current = null;
    revokeFotoPreview();
    setFotosSessaoCount(0);
    setFotosConfirmadasNaSessao(0);
    setFotosNaNuvemCount(0);
    setEnvioProgresso(null);
    setFotoPipelineStep("idle");
    setFotoValidationWarning("");
    lastFotoFileRef.current = null;
  }, [revokeFotoPreview]);

  const syncFotosSessaoFromDraft = useCallback(async () => {
    if (!ANEXAR_DRAFT_KEY) {
      resetFotosSessaoUi();
      return;
    }
    const meta = await loadFotoDraftMeta(ANEXAR_DRAFT_KEY);
    if (!meta?.count) {
      resetFotosSessaoUi();
      return;
    }
    setFotosSessaoCount(meta.count);
    setFotosNaNuvemCount(meta.uploadedCount ?? 0);
    setFotosConfirmadasNaSessao(meta.count);
  }, [ANEXAR_DRAFT_KEY, resetFotosSessaoUi]);

  const limparRascunhoAnexar = useCallback(() => {
    if (ANEXAR_DRAFT_KEY) void clearFotoDraft(ANEXAR_DRAFT_KEY);
    setRascunhoFotosCount(0);
    setRascunhoUploadedCount(0);
    setRascunhoContratoId("");
    resetFotosSessaoUi();
  }, [ANEXAR_DRAFT_KEY, resetFotosSessaoUi]);

  const refreshRascunhoAnexarFromDraft = useCallback(async () => {
    if (!isCooperado || !ANEXAR_DRAFT_KEY || anexarModal) return;
    const meta = await loadFotoDraftMeta(ANEXAR_DRAFT_KEY);
    if (!meta?.count) {
      setRascunhoFotosCount(0);
      setRascunhoUploadedCount(0);
      setRascunhoContratoId("");
      return;
    }
    setRascunhoFotosCount(meta.count);
    setRascunhoUploadedCount(meta.uploadedCount ?? 0);
    if (meta.contratoId) setRascunhoContratoId(meta.contratoId);
  }, [ANEXAR_DRAFT_KEY, anexarModal, isCooperado]);

  const descartarRascunhoEntrega = useCallback(() => {
    void (async () => {
      if (!ANEXAR_DRAFT_KEY) {
        limparRascunhoAnexar();
        return;
      }
      setDescartandoRascunho(true);
      try {
        const meta = await loadFotoDraftMeta(ANEXAR_DRAFT_KEY);
        const notaId = meta?.pendingNotaId;
        const d = data ?? getData();
        if (notaId && d && coopId && user) {
          const cnpj = await resolveCooperativaCnpj(d, coopId, user);
          if (cnpj) void deleteNotaPedidoFromCloud(cnpj, notaId);
        }
        limparRascunhoAnexar();
        setConfirmDescartarRascunho(false);
      } finally {
        setDescartandoRascunho(false);
      }
    })();
  }, [ANEXAR_DRAFT_KEY, coopId, data, limparRascunhoAnexar, user]);

  const fecharAnexarModal = (force = false) => {
    if (!force && (enviando || processandoFoto)) return;
    setCameraAnexar(false);

    if (force) {
      setAnexarModal(false);
      setAnexarSucesso(false);
      resetFotosSessaoUi();
      setFotoDuplicadaMsg("");
      setErroEnvio("");
      setFormErrors({});
      limparRascunhoAnexar();
      return;
    }

    if (fotosSessaoCount > 0 && !anexarSucesso) {
      setRascunhoFotosCount(fotosSessaoCount);
      setRascunhoUploadedCount(fotosNaNuvemCount);
      if (contratoInstId) setRascunhoContratoId(contratoInstId);
      void refreshRascunhoAnexarFromDraft();
    } else if (fotosSessaoCount === 0) {
      limparRascunhoAnexar();
    }

    setAnexarModal(false);
    setAnexarSucesso(false);
    resetFotosSessaoUi();
    setFotoDuplicadaMsg("");
    setErroEnvio("");
    setFormErrors({});
  };

  useEffect(() => {
    if (!conferirModal || !selectedNota?.id) return;
    const fresh =
      getData()?.notasPedido.find((n) => n.id === selectedNota.id) ?? selectedNota;
    void loadConferenciaFoto(fresh, conferenciaFotoIdx);
  }, [conferirModal, selectedNota?.id, conferenciaFotoIdx, loadConferenciaFoto, selectedNota]);

  const conferenciaDataRevision = useAppDataSelectorWhenActive(tabActive, () => getDataRevision(), []);

  useEffect(() => {
    if (!conferirModal || !selectedNota) return;
    const total = contarFotosEnviadasNota(selectedNota);
    if (total <= 1) return;
    const d = getData();
    if (!d) return;
    sincronizarFotosLancadasComFicha(d, selectedNota.id, total, {
      mergeOnly: true,
      fotoIdxAtual: conferenciaFotoIdx,
    });
  }, [
    conferirModal,
    selectedNota?.id,
    conferenciaDataRevision,
    conferenciaFotoIdx,
    selectedNota,
    sincronizarFotosLancadasComFicha,
  ]);

  const refreshCooperadoQueueIndicators = useCallback(async () => {
    if (!isCooperado || !user?.id) return;
    const offline = await countCooperadoOfflinePhotosPending();
    setFotosOfflineFilaCount(offline);
    setPublicacaoLocalPendente(countPendingEntregaPublish({ userId: user.id }));
  }, [isCooperado, user?.id]);

  const cooperadoEntregaMaintenanceBusyRef = useRef(false);
  const cooperadoAnexarPrefetchSessaoRef = useRef(false);

  const runCooperadoEntregaMaintenance = useCallback(
    (opts?: { forceHeavy?: boolean }) => {
      if (cooperadoEntregaMaintenanceBusyRef.current) return;
      cooperadoEntregaMaintenanceBusyRef.current = true;

      const runHeavy = async () => {
        await runCooperadoDeliveryQueueMaintenance();
        await refreshCooperadoQueueIndicators();
        await refreshRascunhoAnexarFromDraft();
      };

      void (async () => {
        try {
          if (opts?.forceHeavy) {
            await runHeavy();
            return;
          }
          if (!user?.id) {
            await refreshCooperadoQueueIndicators();
            return;
          }
          const offline = await countCooperadoOfflinePhotosPending();
          const publishPending = countPendingEntregaPublish({ userId: user.id });
          void refreshCooperadoQueueIndicators();
          void refreshRascunhoAnexarFromDraft();
          if (offline > 0 || publishPending > 0) {
            await runCooperadoDeliveryQueueMaintenance();
            await refreshCooperadoQueueIndicators();
            await refreshRascunhoAnexarFromDraft();
          }
        } finally {
          cooperadoEntregaMaintenanceBusyRef.current = false;
        }
      })();
    },
    [refreshCooperadoQueueIndicators, refreshRascunhoAnexarFromDraft, user?.id]
  );

  useEffect(() => {
    if (isCooperado) return;
    markRqlColdStartPhase("notas_pedido_responsavel_shell");
  }, [isCooperado]);

  useEffect(() => {
    if (!isCooperado) return;
    ensureCooperadoDeliveryQueueOnlineListener();
    const unsub = subscribeCooperadoDeliveryQueueFlush((detail) => {
      setFotosOfflineFilaCount(detail.offlinePhotosRemaining);
      setPublicacaoLocalPendente(detail.publishRemaining);
      if (ANEXAR_DRAFT_KEY) {
        void countFotosUploadedDraft(ANEXAR_DRAFT_KEY).then(setFotosNaNuvemCount);
      }
      void refreshRascunhoAnexarFromDraft();
    });
    return unsub;
  }, [isCooperado, ANEXAR_DRAFT_KEY, refreshRascunhoAnexarFromDraft]);

  useEffect(() => {
    if (!isCooperado || entregasPwaLeve) return;
    runCooperadoEntregaMaintenance({ forceHeavy: true });
  }, [isCooperado, entregasPwaLeve, runCooperadoEntregaMaintenance]);

  useEffect(() => {
    if (!isCooperado) return;
    const envioUrgente = anexarModal || enviando || fotosSessaoCount > 0;
    if (envioUrgente) {
      if (!entregasPwaLeve) {
        runCooperadoEntregaMaintenance({ forceHeavy: true });
      }
      return;
    }
    if (entregasPwaLeve) return;
    if (!tabActive) return;
    markRqlColdStartPhase("notas_pedido_cooperado_shell");
    scheduleCooperadoPostInteractiveTask(() => runCooperadoEntregaMaintenance());
    if (!cooperadoAnexarPrefetchSessaoRef.current) {
      cooperadoAnexarPrefetchSessaoRef.current = true;
      scheduleCooperadoPostInteractiveTask(() => prefetchCooperadoAnexarPipeline());
    }
  }, [
    isCooperado,
    entregasPwaLeve,
    tabActive,
    anexarModal,
    enviando,
    fotosSessaoCount,
    runCooperadoEntregaMaintenance,
  ]);

  useEffect(() => {
    if (!isCooperado) return;
    const fluxoAtivo = anexarModal || enviando || processandoFoto;
    if (fluxoAtivo) {
      markCooperadoEntregaFlowActive();
      return () => clearCooperadoEntregaFlowActive();
    }
    clearCooperadoEntregaFlowActive();
    return undefined;
  }, [isCooperado, anexarModal, enviando, processandoFoto]);

  useEffect(() => {
    if (!isCooperado) return;
    const onRemovida = (ev: Event) => {
      const count = (ev as CustomEvent<CooperadoEntregaRemovidaDetail>).detail?.count ?? 1;
      setSuccessMsg(
        count === 1
          ? "Uma entrega em análise foi apagada pela cooperativa e saiu da sua lista."
          : `${count} entregas em análise foram apagadas pela cooperativa e saíram da sua lista.`
      );
      setTimeout(() => setSuccessMsg(""), 8000);
    };
    window.addEventListener(COOPERADO_ENTREGA_REMOVIDA_EVENT, onRemovida);
    return () => window.removeEventListener(COOPERADO_ENTREGA_REMOVIDA_EVENT, onRemovida);
  }, [isCooperado]);

  const aplicarContratoLocal = useCallback(
    (currentData: NonNullable<ReturnType<typeof getData>>, notaRejeitada?: NotaPedido) => {
      if (!coopId) return;
      const resolved = resolverContratoEntrega(
        currentData,
        coopId,
        notaRejeitada?.instituicaoId,
        { criarPadraoSeVazio: !isCooperado, aceitarPreferenciaSemCatalogo: isCooperado }
      );
      if (resolved.criou) updateData(() => resolved.data);
      setContratoInstId(resolved.instituicaoId);
      if (resolved.instituicaoId) setInstituicaoPadraoId(coopId, resolved.instituicaoId);
    },
    [coopId, isCooperado]
  );

  const sincronizarContratosEmBackground = useCallback(
    async (notaRejeitada?: NotaPedido) => {
      if (!isCooperado || !user || !coopId) return;
      let currentData = getData();
      const cnpj = await resolveCooperativaCnpj(currentData, coopId, user);
      if (cnpj) {
        try {
          await syncContratosFromCloud(cnpj, coopId);
        } catch {
          /* offline — mantém contratos locais */
        }
      }
      currentData = getData();
      if (currentData) aplicarContratoLocal(currentData, notaRejeitada);
      setCatalogoContratosSyncFeito(true);
    },
    [aplicarContratoLocal, coopId, isCooperado, user]
  );

  const abrirCameraAnexar = useCallback(() => {
    if (processandoFoto || enviando) return;
    if (fotosSessaoAtingiuLimite(fotosSessaoCount)) return;
    setCameraAnexar(true);
  }, [enviando, fotosSessaoCount, processandoFoto]);

  const scheduleAbrirCameraAnexar = useCallback(() => {
    pendingCameraOnAnexarRef.current = true;
  }, []);

  useEffect(() => {
    if (!anexarModal || !pendingCameraOnAnexarRef.current) return;
    if (processandoFoto || enviando) return;
    pendingCameraOnAnexarRef.current = false;
    const raf1 = requestAnimationFrame(() => abrirCameraAnexar());
    return () => cancelAnimationFrame(raf1);
  }, [anexarModal, abrirCameraAnexar, enviando, processandoFoto]);

  const limiteFotosSessaoAtingido = fotosSessaoAtingiuLimite(fotosSessaoCount);
  const proximoDoLimiteFotos = fotosSessaoCount >= AVISO_FOTOS_SESSAO_EM && !limiteFotosSessaoAtingido;

  const continuarRascunhoFotos = (abrirCamera = false) => {
    if (rascunhoFotosCount === 0) return;
    prefetchCooperadoAnexarPipeline();
    setFormErrors({});
    setErroEnvio("");
    setAnexarSucesso(false);
    setReenviarNotaId(null);
    setFotoDuplicadaMsg("");
    if (rascunhoContratoId) {
      setContratoInstId(rascunhoContratoId);
      if (coopId) setInstituicaoPadraoId(coopId, rascunhoContratoId);
    }
    setRascunhoFotosCount(0);
    setAnexarModal(true);
    if (abrirCamera) scheduleAbrirCameraAnexar();
    void syncFotosSessaoFromDraft();
    if (entregasPwaLeve && user && coopId) {
      void ensureCooperadoNotasFreshForEnvio(user, coopId, { reason: "anexar" }).then((pull) => {
        if (!pull.ok) setErroEnvio(pull.error ?? "Não foi possível atualizar antes de continuar o envio.");
        else refreshPwaEntregasResumosSnap();
      });
    }
  };

  const iniciarModalAnexar = (notaRejeitada?: NotaPedido, options?: { abrirCamera?: boolean }) => {
    setFormErrors({});
    setErroEnvio("");
    setAnexarSucesso(false);
    setReenviarNotaId(notaRejeitada?.id ?? null);
    setInstituicaoId(notaRejeitada?.instituicaoId ?? "");
    setUsarEscolaAvulsa(Boolean(notaRejeitada?.escolaAvulsaNome?.trim()));
    setEscolaAvulsaNome(notaRejeitada?.escolaAvulsaNome ?? "");
    setFotoDuplicadaMsg("");
    setObservacoes(notaRejeitada?.observacoes ?? "");

    if (options?.abrirCamera) {
      prefetchCooperadoAnexarPipeline();
      resetFotosSessaoUi();
      if (!notaRejeitada) limparRascunhoAnexar();
      const currentData = data ?? getData();
      if (currentData) aplicarContratoLocal(currentData, notaRejeitada);
      setAnexarModal(true);
      scheduleAbrirCameraAnexar();
      void sincronizarContratosEmBackground(notaRejeitada);
      return;
    }

    resetFotosSessaoUi();
    if (!notaRejeitada) {
      limparRascunhoAnexar();
    } else {
      void syncFotosSessaoFromDraft();
    }

    let currentData = data ?? getData();
    if (isCooperado && currentData) {
      const compactar = () => updateDataSafe((d) => compactarFotosNoArmazenamento(d));
      if (typeof requestIdleCallback !== "undefined") {
        requestIdleCallback(compactar, { timeout: 8000 });
      } else {
        setTimeout(compactar, 2000);
      }
      currentData = getData() ?? currentData;
    }

    if (currentData) aplicarContratoLocal(currentData, notaRejeitada);

    setAnexarModal(true);
    if (!notaRejeitada) {
      void syncFotosSessaoFromDraft();
    }
    void sincronizarContratosEmBackground(notaRejeitada);
  };

  const openAnexarPwaThen = (
    notaRejeitada?: NotaPedido,
    options?: { abrirCamera?: boolean }
  ) => {
    iniciarModalAnexar(notaRejeitada, options);
    if (entregasPwaLeve && user && coopId) {
      void ensureCooperadoNotasFreshForEnvio(user, coopId, {
        reason: "anexar",
        notaRejeitada,
      }).then((pull) => {
        if (pull.ok) refreshPwaEntregasResumosSnap();
      });
    }
  };

  const openAnexar = (notaRejeitada?: NotaPedido, options?: { abrirCamera?: boolean }) => {
    if (isCooperado && !cooperadoPodeEnviarFotos) return;
    if (!notaRejeitada) prefetchCooperadoAnexarPipeline();
    if (!notaRejeitada && rascunhoFotosCount > 0) {
      continuarRascunhoFotos(options?.abrirCamera ?? false);
      return;
    }
    openAnexarPwaThen(notaRejeitada, options);
    if (!notaRejeitada && ANEXAR_DRAFT_KEY) {
      void loadFotoDraftMeta(ANEXAR_DRAFT_KEY).then((meta) => {
        if (!meta?.count) return;
        setRascunhoFotosCount(meta.count);
        setRascunhoUploadedCount(meta.uploadedCount ?? 0);
        if (meta.contratoId) {
          setRascunhoContratoId(meta.contratoId);
          setContratoInstId(meta.contratoId);
          if (coopId) setInstituicaoPadraoId(coopId, meta.contratoId);
        }
        void syncFotosSessaoFromDraft();
      });
    }
  };

  const cooperadosCoop =
    useAppDataSelector(
      (d) => {
        if (!coopId || isCooperado) return [];
        return listCooperadosDaCooperativa(d, coopId);
      },
      [coopId, isCooperado]
    ) ?? [];

  useEffect(() => {
    if (!isCooperado && !filtroResponsavelIniciado.current) {
      setStatusFilter("aguardando_conferencia");
      if (!searchParams.get("cooperado")) {
        trocarVistaResponsavel("fila");
      }
      filtroResponsavelIniciado.current = true;
    }
  }, [isCooperado, searchParams, trocarVistaResponsavel]);

  useEffect(() => {
    if (!isCooperado) return;
    if (searchParams.get("aba") === "ficha") {
      setAbaCooperado("ficha");
    }
  }, [isCooperado, searchParams]);

  useEffect(() => {
    if (isCooperado) return;
    const run = () => prefetchStaffNotasPedidoUiChunks();
    if (typeof requestIdleCallback === "function") {
      const id = requestIdleCallback(run, { timeout: 2000 });
      return () => cancelIdleCallback(id);
    }
    const t = window.setTimeout(run, 400);
    return () => window.clearTimeout(t);
  }, [isCooperado]);

  useEffect(() => {
    if (!anexarModal || !isCooperado) {
      setAvisoMemoriaFotosAnexar(false);
      return;
    }
    prefetchCooperadoAnexarPipeline();
    void loadCooperadoAnexarPipeline();
    let cancelled = false;
    void shouldWarnCooperadoFotosUmaPorVez().then((warn) => {
      if (!cancelled) setAvisoMemoriaFotosAnexar(warn);
    });
    return () => {
      cancelled = true;
    };
  }, [anexarModal, isCooperado]);

  const deferredStatusFilter = useDeferredValue(statusFilter);

  const painelCooperadoEntregasAtivo = tabActive && isCooperado;
  const escopoPendencias = `${user?.id ?? ""}:${coopId ?? ""}:${cooperadoId ?? ""}`;
  const [pendenciasConferidas, setPendenciasConferidas] = useState<{
    escopo: string; ausentes: Set<string>; notas: Map<string, NotaPedido>;
  } | null>(null);
  const conferido = pendenciasConferidas?.escopo === escopoPendencias ? pendenciasConferidas : null;

  useEffect(() => {
    if (!painelCooperadoEntregasAtivo || abaCooperado !== "entregas" || !coopId || !user?.id || !cooperadoId) return;
    let ativo = true;
    let consultando = false;
    const atualizar = async () => {
      if (!ativo || consultando || document.hidden || !navigator.onLine || !isAppDataWarm()) return;
      consultando = true;
      try {
        const d = getData();
        const cnpj = getCooperativaCnpj(d, coopId);
        if (!cnpj) return;
        const resultado = await fetchNotasPedidoFromCloud(cnpj, { forceFull: true, repairFila: false, confirmarCompleta: true });
        if (ativo && resultado.ok) {
          const notas = new Map(resultado.notas.filter(nota => notaPertenceCooperado(d, nota, cooperadoId, coopId))
            .map(nota => [nota.id, nota]));
          const ausentes = new Set(d.notasPedido.filter(nota => notaPendenteCooperado(nota.status) &&
            notaPertenceCooperado(d, nota, cooperadoId, coopId) && !notas.has(nota.id)).map(nota => nota.id));
          setPendenciasConferidas({ escopo: escopoPendencias, notas, ausentes });
        }
      } catch {
        // Preserva a última conferência quando a nuvem estiver indisponível.
      } finally {
        consultando = false;
      }
    };
    const inicial = window.setTimeout(() => void atualizar(), 1500);
    const intervalo = window.setInterval(() => void atualizar(), 90_000);
    document.addEventListener("visibilitychange", atualizar);
    window.addEventListener("online", atualizar);
    return () => {
      ativo = false;
      window.clearTimeout(inicial);
      window.clearInterval(intervalo);
      document.removeEventListener("visibilitychange", atualizar);
      window.removeEventListener("online", atualizar);
    };
  }, [painelCooperadoEntregasAtivo, abaCooperado, coopId, user?.id, cooperadoId, escopoPendencias]);

  const resumosMensaisLive =
    useAppDataSelectorWhenActive(
      painelCooperadoEntregasAtivo,
      (d) => {
        if (!cooperadoId || !coopId) return [];
        if (!conferido) return bicCentralListarResumosMensaisEntregas(d, cooperadoId, coopId);
        const idsLocais = new Set(d.notasPedido.map(nota => nota.id));
        const notasPedido = d.notasPedido.flatMap(nota => {
          if (!notaPendenteCooperado(nota.status)) return [nota];
          if (conferido.ausentes.has(nota.id)) return [];
          const remota = conferido.notas.get(nota.id);
          if (!remota || Date.parse(nota.updatedAt ?? nota.createdAt) > Date.parse(remota.updatedAt ?? remota.createdAt)) return [nota];
          return [remota.status === nota.status ? nota : { ...nota, status: remota.status }];
        });
        for (const nota of conferido.notas.values()) if (!idsLocais.has(nota.id)) notasPedido.push(nota);
        return bicCentralListarResumosMensaisEntregas({ ...d, notasPedido }, cooperadoId, coopId);
      },
      [cooperadoId, coopId, conferido, hbDescontosRevision]
    ) ?? [];

  const resumosFichaLive =
    useAppDataSelectorWhenActive(
      painelCooperadoEntregasAtivo,
      (d) => {
        if (!cooperadoId || !coopId) return [];
        return listarResumosFichaCompletaCooperado(d, cooperadoId, coopId);
      },
      [cooperadoId, coopId, hbDescontosRevision]
    ) ?? [];

  const resumosMensaisCooperado = useMemo(() => {
    const finSnap =
      cooperadoId && coopId ? lerCooperadoPwaFichaResumoSnapshot(cooperadoId, coopId) : null;
    let base = mesclarResumosEntregasComHistorico(
      resumosMensaisLive,
      pwaEntregasResumosSnap?.entregasBase,
      pwaEntregasResumosSnap?.fichaExtrato,
      finSnap?.fichaAberto
    );
    if (deferredStatusFilter === "pendentes") base = filtrarResumosEntregasPendentes(base);
    else if (deferredStatusFilter) {
      base = base
        .map((r) => ({
          ...r,
          notas: r.notas.filter((n) => n.status === deferredStatusFilter),
        }))
        .filter((r) => r.notas.length > 0);
    }
    return base;
  }, [
    entregasPwaLeve,
    messenger,
    abaCooperado,
    pwaEntregasResumosSnap,
    deferredStatusFilter,
    resumosMensaisLive,
    cooperadoId,
    coopId,
  ]);

  const resumosFichaCooperado = useMemo(() => {
    const snapExtrato =
      pwaEntregasResumosSnap?.fichaExtrato ??
      mesclarResumosFichaComMesesAnteriores(
        pwaEntregasResumosSnap?.fichaAberto ?? [],
        pwaEntregasResumosSnap?.pagamentosRealizados ?? []
      );
    const finSnap =
      cooperadoId && coopId ? lerCooperadoPwaFichaResumoSnapshot(cooperadoId, coopId) : null;
    const doLastro =
      cooperadoId && coopId && isAppDataWarm()
        ? listarResumosFichaCompletaCooperado(getData(), cooperadoId, coopId)
        : [];
    return mesclarResumosFichaCompletaFontes(
      resumosFichaLive,
      doLastro,
      snapExtrato,
      finSnap?.fichaAberto
    );
  }, [pwaEntregasResumosSnap, resumosFichaLive, cooperadoId, coopId]);

  const getEscolaLabelCooperado = useCallback(
    (n: NotaPedido) => getEscolaNotaLabel(n, data?.instituicoes ?? []),
    [data?.instituicoes]
  );

  const nomeCooperadoExibicao = useMemo(() => {
    if (!data || !cooperadoId) return user?.name ?? "Cooperado";
    return data.cooperados.find((c) => c.id === cooperadoId)?.nomeCompleto ?? user?.name ?? "Cooperado";
  }, [data, cooperadoId, user?.name]);


  const filaDetalhada =
    !isCooperado && (vistaResponsavel === "fila" || vistaResponsavel === "cooperado");

  const {
    pendingDeleteIds,
    pendentesTodas,
    pendentesEstaveis,
    pendentesPorCooperado,
    filaBadgeCount,
    removerNotaDaFilaSticky,
    touchNotaNaFilaSticky,
  } = useResponsavelFilaConferencia(coopId, isCooperado, filaDetalhada);

  useEffect(() => {
    if (!filaDetalhada) return;
    aquecerUiConferencia();
  }, [filaDetalhada, aquecerUiConferencia]);

  const filaNavCount = filaDetalhada ? pendentesEstaveis.length : filaBadgeCount;

  useEffect(() => {
    if (isCooperado || vistaResponsavel !== "cooperado" || !filtroCooperadoId) return;
    const grupo = pendentesPorCooperado.find((g) => g.cooperadoId === filtroCooperadoId);
    if (grupo && grupo.chave !== abaConferenciaKey) {
      setAbaConferenciaKey(grupo.chave);
    }
  }, [isCooperado, vistaResponsavel, filtroCooperadoId, abaConferenciaKey, pendentesPorCooperado]);

  const { chave: abaConferenciaEfetiva, grupo: grupoAbaAtiva } = useMemo(
    () =>
      isCooperado || !filaDetalhada
        ? { chave: "", grupo: undefined }
        : resolverAbaConferenciaAtiva(pendentesPorCooperado, abaConferenciaKey, filtroCooperadoId),
    [isCooperado, filaDetalhada, pendentesPorCooperado, abaConferenciaKey, filtroCooperadoId]
  );

  const pendentesAbaAtiva = useMemo(
    () => (isCooperado || !filaDetalhada ? [] : (grupoAbaAtiva?.notas ?? [])),
    [isCooperado, filaDetalhada, grupoAbaAtiva]
  );

  const podeExcluirEntregaPorNotaId = useMemo(() => {
    const map = new Map<string, boolean>();
    if (isCooperado || !filaDetalhada || !data || !coopId || !check("notas_pedido", "edit")) return map;
    for (const n of pendentesAbaAtiva) {
      map.set(n.id, podeExcluirEntregaNota(data, n.id, coopId).ok);
    }
    return map;
  }, [data, coopId, pendentesAbaAtiva, check, isCooperado, filaDetalhada]);

  const totalFotosPendentes = useMemo(
    () => (isCooperado || !filaDetalhada ? 0 : contarFotosEnviadasNotas(pendentesEstaveis)),
    [isCooperado, filaDetalhada, pendentesEstaveis]
  );

  const fotosAbaAtiva = useMemo(
    () => (isCooperado || !filaDetalhada ? 0 : contarFotosEnviadasNotas(pendentesAbaAtiva)),
    [isCooperado, filaDetalhada, pendentesAbaAtiva]
  );

  useEffect(() => {
    if (isCooperado || vistaResponsavel !== "cooperado") return;

    const aindaNaFila = abaConferenciaKey
      ? pendentesPorCooperado.some((g) => g.chave === abaConferenciaKey)
      : filtroCooperadoId
        ? pendentesPorCooperado.some((g) => g.cooperadoId === filtroCooperadoId)
        : false;

    const bloquearNavegacaoFila = responsavelBloquearNavegacaoConferencia({
      syncingForUi,
      conferirModal,
      lancando: lancandoRef.current,
    });
    /** Evita “pulo” de aba quando a fila oscila durante sync em background. */
    const preservarCooperadoDuranteSync = responsavelPreservarAbaDuranteSync({
      syncingForUi,
      vistaCooperado: vistaResponsavel === "cooperado",
      temFiltroOuAba: Boolean(filtroCooperadoId || abaConferenciaKey),
    });

    // Só congela navegação durante sync enquanto conferir/aprovar — não travar a fila inteira.
    if (!bloquearNavegacaoFila && !preservarCooperadoDuranteSync) {
      if (pendentesPorCooperado.length === 0) {
        startVistaTransition(() => {
          setVistaResponsavel("fila");
          setAbaConferenciaKey("");
          setFiltroCooperadoId("");
        });
        return;
      }

      if (!aindaNaFila) {
        startVistaTransition(() => {
          setVistaResponsavel("fila");
          setAbaConferenciaKey("");
          setFiltroCooperadoId("");
        });
        return;
      }
    }

    if (abaConferenciaEfetiva && abaConferenciaEfetiva !== abaConferenciaKey) {
      setAbaConferenciaKey(abaConferenciaEfetiva);
    }
  }, [
    isCooperado,
    vistaResponsavel,
    syncingForUi,
    conferirModal,
    pendentesPorCooperado,
    abaConferenciaEfetiva,
    abaConferenciaKey,
    filtroCooperadoId,
  ]);

  const selecionarAbaConferencia = (grupo: (typeof pendentesPorCooperado)[number]) => {
    setAbaConferenciaKey(grupo.chave);
    setFiltroCooperadoId(grupo.cooperadoId);
    trocarVistaResponsavel("cooperado");
    if (statusFilter !== "aguardando_conferencia") {
      setStatusFilter("aguardando_conferencia");
    }
  };

  const selecionarCooperadoConferencia = (cooperadoId: string) => {
    const grupo = pendentesPorCooperado.find((g) => g.cooperadoId === cooperadoId);
    if (grupo) {
      selecionarAbaConferencia(grupo);
      return;
    }
    setFiltroCooperadoId(cooperadoId);
    setAbaConferenciaKey("");
    trocarVistaResponsavel("cooperado");
    if (statusFilter !== "aguardando_conferencia") {
      setStatusFilter("aguardando_conferencia");
    }
  };

  useEffect(() => {
    const cid = searchParams.get("cooperado");
    if (!cid || isCooperado) return;
    if (syncingForUi && (conferirModal || lancandoRef.current)) return;
    if (cooperadoUrlParamRef.current === cid && vistaResponsavel === "cooperado") return;
    cooperadoUrlParamRef.current = cid;

    const pendentesGrupo = pendentesPorCooperado.find((g) => g.cooperadoId === cid);
    if (pendentesGrupo) {
      setAbaConferenciaKey(pendentesGrupo.chave);
      setFiltroCooperadoId(pendentesGrupo.cooperadoId);
    } else {
      setFiltroCooperadoId(cid);
      setAbaConferenciaKey("");
    }
    trocarVistaResponsavel("cooperado");
    setStatusFilter((prev) => (prev === "aguardando_conferencia" ? prev : "aguardando_conferencia"));
  }, [searchParams, isCooperado, coopId, pendentesPorCooperado, trocarVistaResponsavel, syncingForUi, conferirModal, vistaResponsavel]);

  const voltarFilaResponsavel = () => {
    trocarVistaResponsavel("fila");
    setAbaConferenciaKey("");
    setFiltroCooperadoId("");
  };

  const abrirHistoricoResponsavel = () => {
    prefetchStaffNotasHistoricoChunk();
    startVistaTransition(() => {
      setVistaResponsavel("historico");
      setAbaConferenciaKey("");
      setFiltroCooperadoId("");
      setStatusFilter("");
    });
  };

  const abrirLancamentosAbertoResponsavel = () => {
    prefetchStaffNotasLancamentosAbertoChunk();
    startVistaTransition(() => {
      setVistaResponsavel("aberto");
      setAbaConferenciaKey("");
      setStatusFilter("");
    });
  };

  const abrirCorrecoesResponsavel = () => {
    prefetchStaffNotasCorrecoesChunk();
    startVistaTransition(() => {
      setVistaResponsavel("correcoes");
      setAbaConferenciaKey("");
      setFiltroCooperadoId("");
    });
  };

  const mostrarCorrecoesResponsavel = isDiretoria && vistaResponsavel === "correcoes";

  const mostrarTabelaResponsavel =
    !isCooperado && vistaConteudo !== "correcoes" && vistaConteudo === "historico";

  const mostrarPainelLancamentosAberto = !isCooperado && vistaConteudo === "aberto";
  const mostrarFilaResponsavelConteudo =
    !isCooperado && (vistaConteudo === "fila" || vistaConteudo === "cooperado");

  const cooperadosComLancamentoAbertoCount =
    useAppDataSelector(
      (d) => (!coopId || isCooperado ? 0 : countCooperadosLancamentosEmAbertoResponsavel(d, coopId)),
      [coopId, isCooperado, hbDescontosRevision]
    ) ?? 0;

  const contratosEntregaRaw = useAppDataSelector(
    (d) => {
      if (!coopId) return null;
      if (!isCooperado) return getContratosEntrega(d, coopId);
      return listarContratosParaEnvioCooperado(d, coopId);
    },
    [coopId, isCooperado]
  );
  const contratosEntrega = contratosEntregaRaw ?? [];
  const catalogoContratosPronto =
    contratosEntrega.length > 0 || catalogoContratosSyncFeito || contratosEntregaRaw !== null;

  const instituicoes = contratosEntrega;

  useEffect(() => {
    if (!coopId || isCooperado) return;
    const saved = getInstituicaoPadraoId(coopId);
    if (saved && instituicoes.some((i) => i.id === saved)) {
      setInstituicaoPadraoIdState(saved);
    } else if (instituicoes.length === 1) {
      setInstituicaoPadraoIdState(instituicoes[0].id);
      setInstituicaoPadraoId(coopId, instituicoes[0].id);
    }
  }, [coopId, isCooperado, instituicoes]);

  useEffect(() => {
    if (!coopId || contratosEntrega.length === 0) return;
    const saved = getInstituicaoPadraoId(coopId);
    if (saved && !contratosEntrega.some((c) => c.id === saved)) {
      clearInstituicaoPadraoId(coopId);
      if (instituicaoPadraoId === saved) setInstituicaoPadraoIdState("");
      if (contratoInstId === saved) setContratoInstId("");
    }
  }, [coopId, contratosEntrega, instituicaoPadraoId, contratoInstId]);

  const contratoSelecionado = useMemo(() => {
    if (!data || !contratoInstId) return contratosEntrega[0];
    return contratosEntrega.find((c) => c.id === contratoInstId) ?? contratosEntrega[0];
  }, [data, contratoInstId, contratosEntrega]);

  const instituicaoPadraoNome = useMemo(() => {
    return instituicoes.find((i) => i.id === instituicaoPadraoId)?.nome ?? "";
  }, [instituicoes, instituicaoPadraoId]);

  const conferenciaInstNome = useMemo(() => {
    return instituicoes.find((i) => i.id === conferenciaInstId)?.nome ?? "";
  }, [instituicoes, conferenciaInstId]);

  const handleInstituicaoPadraoChange = (instId: string) => {
    setInstituicaoPadraoIdState(instId);
    if (coopId && instId) setInstituicaoPadraoId(coopId, instId);
  };

  const handleConferenciaInstChange = (instId: string) => {
    setConferenciaInstId(instId);
    setAlterarInstConferencia(false);
    if (coopId && instId) setInstituicaoPadraoId(coopId, instId);
    setInstituicaoPadraoIdState(instId);
    if (data && instId) {
      const inst = data.instituicoes.find((i) => i.id === instId);
      setConferenciaLocal(inst?.localEntrega ?? inst?.endereco ?? "");
      setConferenciaItens(loadItensFromInstituicao(data, instId, coopId));
    }
  };

  const cooperadoMountSyncRef = useRef(false);
  const responsavelMountSyncRef = useRef(false);
  const responsavelNotasPullAtRef = useRef(0);

  const puxarNotasResponsavelDaNuvem = useCallback(
    (opts?: { forceFull?: boolean }) => {
      if (isCooperado || !coopId) return;
      const d = getData();
      if (!d) return;
      const cnpj = getCooperativaCnpj(d, coopId);
      if (!cnpj) return;
      const now = Date.now();
      if (!opts?.forceFull && now - responsavelNotasPullAtRef.current < 90_000) return;
      responsavelNotasPullAtRef.current = now;
      const retryFull =
        opts?.forceFull === true || shouldResponsavelForceFullNotasOnEntry(cnpj);
      if (retryFull) forceNextFullNotasSync(cnpj);
      void syncNotasPedidoFromCloud(cnpj, { retryFull });
    },
    [isCooperado, coopId]
  );

  useEffect(() => {
    if (!isCooperado || !data) return;
    if (isCooperadoManualOperacionalSync()) return;
    if (cooperadoMountSyncRef.current) return;
    cooperadoMountSyncRef.current = true;
    requestAppSyncLight();
  }, [isCooperado, data]);

  // Responsável: full de notas na 1ª entrada da sessão; depois pull forçado ao usar Conferir.
  useEffect(() => {
    if (isCooperado || !data || !coopId) return;
    if (responsavelMountSyncRef.current) return;
    responsavelMountSyncRef.current = true;
    puxarNotasResponsavelDaNuvem({ forceFull: true });
  }, [isCooperado, data, coopId, puxarNotasResponsavelDaNuvem]);

  useEffect(() => {
    if (isCooperado || !coopId) return;
    if (vistaResponsavel !== "fila" && vistaResponsavel !== "cooperado") return;
    puxarNotasResponsavelDaNuvem();
  }, [vistaResponsavel, isCooperado, coopId, puxarNotasResponsavelDaNuvem]);

  useEffect(() => {
    if (isCooperado || !coopId) return;
    const onVisible = () => {
      if (document.hidden) return;
      if (vistaResponsavel !== "fila" && vistaResponsavel !== "cooperado") return;
      puxarNotasResponsavelDaNuvem();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [isCooperado, coopId, vistaResponsavel, puxarNotasResponsavelDaNuvem]);

  const filaZombieCount = useAppDataSelector(
    (d) => {
      if (isCooperado || !coopId) return 0;
      if (vistaResponsavel !== "fila" && vistaResponsavel !== "cooperado") return 0;
      let count = 0;
      for (const nota of d.notasPedido) {
        if (!notaPertenceCooperativa(d, nota, coopId)) continue;
        if (isNotaZombieNaFilaConferencia(nota)) count += 1;
      }
      return count;
    },
    [isCooperado, coopId, vistaResponsavel]
  );

  useEffect(() => {
    if (isCooperado || !coopId || !data || filaZombieCount === 0) return;
    const revision = getDataRevision();
    if (zombieRepairRevisionRef.current === revision) return;
    const reparo = repararNotasPedidoFilaConferencia(getData() ?? data, coopId);
    zombieRepairRevisionRef.current = revision;
    if (reparo.repaired === 0) return;
    updateData(() => reparo.data);
    const cnpj = getCooperativaCnpj(reparo.data, coopId);
    if (cnpj) void pushReparoFilaConferenciaSanitizadoToCloud(cnpj, reparo.notasCorrigidas);
  }, [isCooperado, coopId, data, filaZombieCount]);

  useEffect(() => {
    if (searchParams.get("anexar") !== "1") {
      anexarParamHandledRef.current = false;
      return;
    }
    if (!tabActive || !isCooperado || anexarParamHandledRef.current) return;
    anexarParamHandledRef.current = true;
    if (!cooperadoPodeEnviarFotos) {
      router.replace("/notas-pedido", { scroll: false });
      return;
    }
    if (!ready && !isAppDataWarm()) return;
    openAnexar(undefined, { abrirCamera: true });
    router.replace("/notas-pedido", { scroll: false });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams, isCooperado, ready, tabActive]);

  useEffect(() => {
    if (!isCooperado || !user || !coopId) return;
    void sincronizarContratosEmBackground();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isCooperado, user?.id, coopId]);

  useEffect(() => {
    if (!anexarModal || !coopId) return;
    const live = getData() ?? data;
    if (!live) return;
    const preferId =
      reenviarNotaId
        ? live.notasPedido.find((n) => n.id === reenviarNotaId)?.instituicaoId
        : contratoInstId || undefined;
    const resolved = resolverContratoEntrega(live, coopId, preferId, {
      criarPadraoSeVazio: !isCooperado,
      aceitarPreferenciaSemCatalogo: isCooperado,
    });
    if (resolved.criou) updateData(() => resolved.data);
    if (resolved.instituicaoId && resolved.instituicaoId !== contratoInstId) {
      setContratoInstId(resolved.instituicaoId);
      setInstituicaoPadraoId(coopId, resolved.instituicaoId);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [anexarModal, data, coopId, reenviarNotaId, isCooperado]);

  useEffect(() => {
    if (!data || !instituicaoId) return;
    const inst = data.instituicoes.find((i) => i.id === instituicaoId);
    setLocalEntrega(inst?.localEntrega ?? inst?.endereco ?? "");
  }, [instituicaoId, data]);

  useEffect(() => {
    if (!data || !avulsoInstId) {
      setAvulsoItens([]);
      avulsoInstIdAnteriorRef.current = "";
      return;
    }
    const instituicaoMudou = avulsoInstIdAnteriorRef.current !== avulsoInstId;
    avulsoInstIdAnteriorRef.current = avulsoInstId;
    setAvulsoItens((prev) => {
      const base = loadItensFromInstituicao(data, avulsoInstId, coopId);
      if (instituicaoMudou || prev.length === 0) return base;
      return base.map((item) => {
        const existente = prev.find((p) => p.produtoInstituicaoId === item.produtoInstituicaoId);
        return existente ? { ...item, quantidade: existente.quantidade } : item;
      });
    });
  }, [avulsoInstId, data, coopId]);

  const avulsoTotais = useMemo(() => {
    if (!avulsoModal || !data) return { liquido: 0 };
    const r = calcularItensNota(
      avulsoItens.map((i) => ({ ...i, valorBruto: i.quantidade * i.precoUnitario })),
      data.config.descontoPadraoCooperativa
    );
    return { liquido: r.valorLiquido };
  }, [avulsoItens, data, avulsoModal]);

  useEffect(() => {
    if (!conferirModal || !data) return;
    const items = resolveConferenciaItensLive(conferenciaItensLiveRef, conferenciaItens);
    setConferenciaTotaisUi(calcularTotaisConferenciaItens(items, conferenciaDescontoPct));
  }, [conferirModal, conferenciaItens, conferenciaDescontoPct, data]);

  const openLancarAvulso = (preCooperadoId?: string) => {
    const instId = instituicaoPadraoId || instituicoes[0]?.id || "";
    const defaultCoop =
      preCooperadoId && cooperadosCoop.some((c) => c.id === preCooperadoId)
        ? preCooperadoId
        : cooperadosCoop[0]?.id ?? NOVO_AVULSO;
    avulsoInstIdAnteriorRef.current = "";
    setAvulsoCooperadoId(defaultCoop);
    setAvulsoNovoNome("");
    setAvulsoInstId(instId);
    setAvulsoDataEntrega(new Date().toISOString().split("T")[0]);
    setAvulsoAssinatura("");
    setAvulsoErrors({});
    setAvulsoModal(true);
  };

  useEffect(() => {
    if (isCooperado || !isDiretoria) return;
    if (searchParams.get("correcoes") === "1") {
      abrirCorrecoesResponsavel();
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams, isCooperado, isDiretoria]);

  useEffect(() => {
    if (searchParams.get("lancar") === "1" && !isCooperado && check("notas_pedido", "create")) {
      openLancarAvulso(searchParams.get("cooperado") ?? undefined);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams, isCooperado]);

  const updateAvulsoQty = (idx: number, qty: number) => {
    setAvulsoItens((prev) => prev.map((item, i) => (i === idx ? { ...item, quantidade: qty } : item)));
    setAvulsoErrors((e) => ({ ...e, itens: undefined }));
  };

  const handleLancarAvulso = () => {
    if (!user || !data || !coopId) return;
    const errors: typeof avulsoErrors = {};
    const usarNovo = avulsoCooperadoId === NOVO_AVULSO;
    if (usarNovo && !avulsoNovoNome.trim()) errors.cooperado = "Informe o nome do cooperado.";
    if (!usarNovo && !avulsoCooperadoId) errors.cooperado = "Escolha o cooperado.";
    if (!avulsoInstId) errors.instituicao = "Escolha a instituição.";
    if (!avulsoAssinatura.trim()) errors.assinatura = "Informe quem assinou na escola.";
    if (avulsoTotais.liquido <= 0) errors.itens = "Informe a quantidade de pelo menos um produto.";
    if (Object.keys(errors).length) {
      setAvulsoErrors(errors);
      return;
    }

    const inst = data.instituicoes.find((i) => i.id === avulsoInstId);
    const local = inst?.localEntrega ?? inst?.endereco ?? "";
    const now = new Date().toISOString();
    const mes = getCurrentMesReferencia();
    let cloudCooperadoId: string | undefined;
    let cloudCooperadoNome: string | undefined;
    let cloudNotaId: string | undefined;

    updateData((d) => {
      let cooperados = d.cooperados;
      let cooperadoId = avulsoCooperadoId;
      if (usarNovo) {
        const novo: Cooperado = {
          id: generateId("c"),
          cooperativaId: coopId,
          nomeCompleto: avulsoNovoNome.trim(),
          cpfCnpj: "",
          telefone: "",
          endereco: "",
          comunidade: "",
          cafDap: "",
          chavePix: "",
          banco: "",
          agencia: "",
          conta: "",
          status: "ativo",
          avulso: true,
          produtos: [],
          observacoes: "",
          createdAt: now,
          updatedAt: now,
        };
        cooperados = [...cooperados, novo];
        cooperadoId = novo.id;
        cloudCooperadoId = novo.id;
        cloudCooperadoNome = novo.nomeCompleto;
      }

      const baseNota: NotaPedido = {
        id: generateId("np"),
        cooperativaId: coopId,
        cooperadoId,
        instituicaoId: avulsoInstId,
        numeroNota: gerarNumeroNota({ ...d, cooperados }, coopId),
        dataEntrega: avulsoDataEntrega || now.split("T")[0],
        localEntrega: local,
        itens: [],
        valorBruto: 0,
        percentualDescontoCooperativa: d.config.descontoPadraoCooperativa,
        valorDesconto: 0,
        valorLiquido: 0,
        status: "conferida",
        lancamentoDireto: true,
        assinaturaRecebedor: avulsoAssinatura.trim(),
        dataAssinatura: avulsoDataEntrega || now.split("T")[0],
        conferidaPor: user.name,
        dataConferencia: now.split("T")[0],
        mesReferencia: mes,
        createdAt: now,
        updatedAt: now,
      };

      const nota = aplicarItensNaNota(
        baseNota,
        avulsoItens.map((i) => ({ ...i, valorBruto: 0 })),
        d.config.descontoPadraoCooperativa
      );
      cloudNotaId = nota.id;
      if (!cloudCooperadoNome) {
        cloudCooperadoNome = cooperados.find((c) => c.id === cooperadoId)?.nomeCompleto;
      }

      if (coopId && avulsoInstId) setInstituicaoPadraoId(coopId, avulsoInstId);

      const ficha = buildFichaFromNota(
        nota,
        { ...d, cooperados },
        user.name,
        cooperados.find((c) => c.id === cooperadoId)?.nomeCompleto
      );
      const arquivosMensais = upsertArquivoMensal({ ...d, cooperados }, cooperadoId, coopId, mes, {
        notaPedidoIds: [nota.id],
      });
      return addAuditEntry(
        {
          ...d,
          cooperados,
          notasPedido: [...d.notasPedido, nota],
          fichaCorrida: [...d.fichaCorrida, ficha],
          arquivosMensais,
        },
        {
          entityType: "nota_pedido",
          entityId: nota.id,
          action: "aprovar",
          userId: user.id,
          userName: user.name,
          changes: "Lançamento avulso sem nota",
        }
      );
    });

    void (async () => {
      const d = getData();
      const cnpj = await resolveCooperativaCnpj(d, coopId, user);
      if (!cnpj) return;
      if (cloudCooperadoId) {
        const coop = d.cooperados.find((c) => c.id === cloudCooperadoId);
        if (coop) await pushCooperadoToCloud(cnpj, coop);
      }
      const nota = cloudNotaId ? d.notasPedido.find((n) => n.id === cloudNotaId) : undefined;
      if (nota) await pushNotasPedidoToCloud(cnpj, [nota], cloudCooperadoNome);
      await pushOperacionalToCloud(cnpj, d, coopId, { authoritative: true });
    })();

    setAvulsoModal(false);
    setLancadoMsg(`Entrega avulsa registrada! ${formatCurrency(avulsoTotais.liquido)} na ficha do cooperado.`);
    setTimeout(() => setLancadoMsg(""), 6000);
  };

  const pipelineStepLabel = (step: ImagePipelineStep | "idle") => {
    switch (step) {
      case "preparing":
        return "Preparando…";
      case "compressing":
        return "Comprimindo…";
      case "uploading":
        return "Sincronizando em segundo plano…";
      case "success":
        return "Foto adicionada";
      default:
        return processandoFoto ? "Preparando…" : "";
    }
  };

  const aguardarFilaUpload = () => {
    const pending = [...uploadPendingRef.current];
    return pending.length ? Promise.all(pending).then(() => undefined) : Promise.resolve();
  };

  const FOTO_UPLOAD_CONCORRENCIA = 6;

  const acquireUploadSlot = async () => {
    if (uploadSlotsActiveRef.current < FOTO_UPLOAD_CONCORRENCIA) {
      uploadSlotsActiveRef.current += 1;
      return;
    }
    await new Promise<void>((resolve) => {
      uploadSlotWaitersRef.current.push(resolve);
    });
    uploadSlotsActiveRef.current += 1;
  };

  const releaseUploadSlot = () => {
    uploadSlotsActiveRef.current = Math.max(0, uploadSlotsActiveRef.current - 1);
    const next = uploadSlotWaitersRef.current.shift();
    if (next) next();
  };

  const scheduleFotoAppSync = () => {
    if (entregasPwaLeve) return;
    if (fotoAppSyncTimerRef.current) clearTimeout(fotoAppSyncTimerRef.current);
    fotoAppSyncTimerRef.current = setTimeout(() => {
      fotoAppSyncTimerRef.current = null;
      // Sync leve após cada foto — evita runSync forçada competindo com uploads em paralelo.
      requestAppSyncLight();
    }, 600);
  };

  const enfileirarUploadFoto = (job: () => Promise<void>) => {
    const task = (async () => {
      await acquireUploadSlot();
      try {
        await job();
      } finally {
        releaseUploadSlot();
      }
    })();
    uploadPendingRef.current.add(task);
    task.finally(() => {
      uploadPendingRef.current.delete(task);
    });
  };

  const processarFotoArquivo = async (file: File) => {
    const shellData = getData() ?? data;
    if (!shellData || !cooperadoId || !ANEXAR_DRAFT_KEY || enviando) return;

    const [pipeline, qtdAtualInicial] = await Promise.all([
      loadCooperadoAnexarPipeline(),
      countFotoDraft(ANEXAR_DRAFT_KEY),
    ]);

    if (fotoProcessandoRef.current) {
      fotoAbortRef.current?.abort();
    }
    const abort = new AbortController();
    fotoAbortRef.current = abort;
    lastFotoFileRef.current = file;

    fotoProcessandoRef.current = true;
    setProcessandoFoto(true);
    setFotoDuplicadaMsg("");
    setErroEnvio("");
    setFotoValidationWarning("");
    setFotoPipelineStep("preparing");

    try {
      const validation = pipeline.validateImageFile(file);
      if (!validation.ok) {
        setErroEnvio(validation.error ?? "Arquivo inválido.");
        setFotoPipelineStep("error");
        return;
      }
      if (validation.warning) setFotoValidationWarning(validation.warning);

      const qtdAtual = qtdAtualInicial;
      if (fotosSessaoAtingiuLimite(qtdAtual)) {
        setErroEnvio(mensagemLimiteFotosSessao());
        setFotoPipelineStep("idle");
        return;
      }

      if (reenviarNotaId && qtdAtual === 0) {
        await clearFotoDraft(ANEXAR_DRAFT_KEY);
        await getOrCreatePendingNotaId(ANEXAR_DRAFT_KEY, () => reenviarNotaId);
      }

      const resolved = resolverContratoEntrega(shellData, coopId!, contratoInstId || undefined, {
        criarPadraoSeVazio: false,
        aceitarPreferenciaSemCatalogo: true,
      });
      const contratoId = resolved.instituicaoId || contratoInstId;
      const cnpjPromise = resolveCooperativaCnpj(shellData, coopId, user);
      const skipDupCheck = qtdAtual === 0 && !reenviarNotaId;

      setFotoPipelineStep("compressing");
      const [cnpj, processed, fileFingerprint] = await Promise.all([
        cnpjPromise,
        pipeline.processDeliveryImage(file, abort.signal, { fastEntrega: true }).then((image) => {
          revokePreviewUrl(image.previewUrl);
          return image;
        }),
        skipDupCheck ? Promise.resolve("") : fingerprintFotoFile(file),
      ]);
      if (!cnpj) {
        setErroEnvio("CNPJ da cooperativa não encontrado. Verifique a conexão.");
        setFotoPipelineStep("error");
        return;
      }

      if (
        !skipDupCheck &&
        fileFingerprint &&
        (await isFotoDraftDuplicadaByFingerprint(ANEXAR_DRAFT_KEY, fileFingerprint))
      ) {
        setFotoDuplicadaMsg("Imagem repetida — esta foto já foi adicionada ou já foi enviada antes.");
        setFotoPipelineStep("idle");
        return;
      }

      const cooperadoNome = getCooperadoNome(shellData.cooperados, cooperadoId);
      const notaId =
        reenviarNotaId ??
        (await getOrCreatePendingNotaId(ANEXAR_DRAFT_KEY, () => generateId("np")));
      const newIndex = await appendFotoDraftMeta(ANEXAR_DRAFT_KEY, contratoId, fileFingerprint);
      const totalCount = newIndex + 1;

      const inst = shellData.instituicoes.find((i) => i.id === contratoId);
      const localEntregaDraft = inst?.localEntrega ?? inst?.endereco ?? "";
      const now = new Date().toISOString();
      const mes = getCurrentMesReferencia();

      let numeroNota: string;
      let createdAt: string;
      let mesReferencia: string;

      if (reenviarNotaId) {
        const base = shellData.notasPedido.find((n) => n.id === reenviarNotaId);
        numeroNota = base?.numeroNota ?? gerarNumeroNota(shellData, coopId!);
        createdAt = base?.createdAt ?? now;
        mesReferencia = base?.mesReferencia ?? mes;
      } else {
        const identity = qtdAtual > 0 ? await getDraftNotaIdentity(ANEXAR_DRAFT_KEY) : null;
        if (identity) {
          numeroNota = identity.numeroNota;
          createdAt = identity.createdAt;
          mesReferencia = identity.mesReferencia;
        } else {
          numeroNota = gerarNumeroNota(shellData, coopId!);
          createdAt = now;
          mesReferencia = mes;
          await saveDraftNotaIdentity(ANEXAR_DRAFT_KEY, { numeroNota, createdAt, mesReferencia });
        }
      }

      const draftNota: NotaPedido = reenviarNotaId
        ? {
            ...(shellData.notasPedido.find((n) => n.id === reenviarNotaId) as NotaPedido),
            instituicaoId: contratoId,
            localEntrega: localEntregaDraft,
            fotosEnviadasCount: totalCount,
            status: "rascunho",
            cooperativaCnpj: cnpj,
            cooperadoNomeSnapshot: cooperadoNome,
            updatedAt: now,
          }
        : {
            id: notaId,
            cooperativaId: coopId!,
            cooperadoId,
            instituicaoId: contratoId,
            numeroNota,
            dataEntrega: now.split("T")[0],
            localEntrega: localEntregaDraft,
            itens: [],
            valorBruto: 0,
            percentualDescontoCooperativa: shellData.config.descontoPadraoCooperativa,
            valorDesconto: 0,
            valorLiquido: 0,
            status: "rascunho",
            fotosEnviadasCount: totalCount,
            mesReferencia,
            cooperativaCnpj: cnpj,
            cooperadoNomeSnapshot: cooperadoNome,
            createdAt,
            updatedAt: now,
          };

      // UI instantânea — libera câmera antes do upload
      setFotosSessaoCount(totalCount);
      setFotosConfirmadasNaSessao(totalCount);
      setFormErrors((err) => ({ ...err, foto: undefined }));
      setFotoPipelineStep("success");
      revokeFotoPreview();
      lastFotoFileRef.current = null;
      if (fotoInputRef.current) fotoInputRef.current.value = "";

      const draftKey = ANEXAR_DRAFT_KEY;
      enfileirarUploadFoto(async () => {
        try {
          const [, uploaded] = await Promise.all([
            putLocalNotaMedia(notaId, newIndex, processed.compressed, {
              thumbnailBlob: processed.thumbnail,
              mimeType: processed.mimeType,
            }),
            pipeline.uploadImageToSupabase({
              cnpj,
              nota: draftNota,
              index: newIndex,
              totalCount,
              blob: processed.compressed,
              mimeType: processed.mimeType,
              cooperadoNome,
            }),
          ]);

          if (!uploaded.ok) {
            if (uploaded.offline) {
              await enqueuePendingDeliveryImage({
                id: buildPendingImageId(notaId, newIndex),
                notaPedidoId: notaId,
                cooperativaId: coopId!,
                cooperadoId,
                cnpj,
                index: newIndex,
                totalCount,
                compressedBlob: processed.compressed,
                thumbnailBlob: processed.thumbnail,
                mimeType: processed.mimeType,
                cooperadoNome,
                notaSnapshot: pipeline.slimNotaDraftForUpload(draftNota),
              });
              await markFotoDraftUploaded(draftKey, newIndex);
              setFotoValidationWarning("Sem internet — foto guardada e será enviada quando voltar a conexão.");
              void countCooperadoOfflinePhotosPending().then(setFotosOfflineFilaCount);
            } else {
              await removeFotoDraftAt(draftKey, newIndex);
              const count = await countFotoDraft(draftKey);
              setFotosSessaoCount(count);
              setFotosConfirmadasNaSessao(count);
              setErroEnvio(uploaded.error ?? "Não foi possível enviar a foto para a nuvem.");
              return;
            }
          } else {
            await markFotoDraftUploaded(draftKey, newIndex);
          }

          setFotosNaNuvemCount(await countFotosUploadedDraft(draftKey));
          scheduleFotoAppSync();
          void refreshRascunhoAnexarFromDraft();
        } catch {
          setErroEnvio("Falha ao enviar foto em segundo plano. Toque em tentar novamente.");
        }
      });
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        setFotoPipelineStep("idle");
        return;
      }
      revokeFotoPreview();
      setErroEnvio(pipeline.userFacingPipelineError(err));
      setFotoPipelineStep("error");
    } finally {
      fotoProcessandoRef.current = false;
      setProcessandoFoto(false);
      setFotoPipelineStep("idle");
      if (fotoAbortRef.current === abort) fotoAbortRef.current = null;
    }
  };

  const handleFoto = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (fotoInputRef.current) fotoInputRef.current.value = "";
    if (!file || fotoProcessandoRef.current) return;
    await processarFotoArquivo(file);
  };

  const retentarUltimaFoto = () => {
    const file = lastFotoFileRef.current;
    if (!file || processandoFoto) return;
    void processarFotoArquivo(file);
  };

  const removerFotoSessao = (idx: number) => {
    if (!ANEXAR_DRAFT_KEY || !data || !coopId) return;
    void (async () => {
      const meta = await loadFotoDraftMeta(ANEXAR_DRAFT_KEY);
      if (!meta?.count || idx < 0 || idx >= meta.count) return;

      const cnpj = await resolveCooperativaCnpj(data, coopId, user);
      const notaId = reenviarNotaId ?? meta.pendingNotaId;
      if (cnpj && notaId && meta.uploadedCount && meta.uploadedCount > 0) {
        const removed = await deleteFotoRascunhoFromCloud(cnpj, notaId, idx, meta.count);
        if (!removed.ok) {
          setErroEnvio(removed.error ?? "Não foi possível remover a foto na nuvem.");
          return;
        }
      }

      await removeFotoDraftAt(ANEXAR_DRAFT_KEY, idx);
      revokeFotoPreview();
      const count = await countFotoDraft(ANEXAR_DRAFT_KEY);
      const uploaded = await countFotosUploadedDraft(ANEXAR_DRAFT_KEY);
      setFotosSessaoCount(count);
      setFotosNaNuvemCount(uploaded);
      setFotosConfirmadasNaSessao(uploaded);

      if (count === 0 && notaId && cnpj) {
        void deleteNotaPedidoFromCloud(cnpj, notaId);
        await clearFotoDraft(ANEXAR_DRAFT_KEY);
      }
    })();
    setFotoDuplicadaMsg("");
    setFormErrors((prev) => ({ ...prev, foto: undefined }));
  };

  const handleAnexarEntrega = async () => {
    const live = getData() ?? data;
    if (!live || !user || !coopId || enviando || processandoFoto) return;
    const cidRaw = cooperadoId ?? user.cooperadoId;
    if (!cidRaw) {
      setErroEnvio("Conta sem vínculo de cooperado. Faça login novamente ou fale com a cooperativa.");
      return;
    }

    const preferId = reenviarNotaId
      ? live.notasPedido.find((n) => n.id === reenviarNotaId)?.instituicaoId
      : contratoInstId || undefined;
    const resolved = resolverContratoEntrega(live, coopId, preferId, {
      criarPadraoSeVazio: !isCooperado,
      aceitarPreferenciaSemCatalogo: isCooperado,
    });
    let workingData = getData() ?? live;
    if (resolved.criou) {
      updateData(() => resolved.data);
      workingData = resolved.data;
    }
    const contratoId = resolved.instituicaoId;
    if (contratoId && contratoId !== contratoInstId) {
      setContratoInstId(contratoId);
      setInstituicaoPadraoId(coopId, contratoId);
    }

    const cid = resolverCooperadoIdCanonico(workingData, cidRaw, coopId);

    const errors: typeof formErrors = {};
    if (usarEscolaAvulsa && !escolaAvulsaNome.trim()) {
      errors.escolaAvulsa = "Informe o nome da escola.";
    }
    if (fotosSessaoCount === 0) errors.foto = "Tire ou escolha pelo menos uma foto do pedido assinado.";
    if (processandoFoto) {
      errors.foto = "Aguarde a compressão da foto atual.";
    }
    if (!contratoId && !isCooperado) {
      errors.contrato = "Contrato da entrega não encontrado. Cadastre itens com preço em Contratos.";
    }
    if (Object.keys(errors).length) {
      setFormErrors(errors);
      return;
    }

    const escolaAvulsa = usarEscolaAvulsa ? escolaAvulsaNome.trim() : undefined;
    const local = escolaAvulsa ?? "";
    const now = new Date().toISOString();
    const mes = getCurrentMesReferencia();
    const cooperadoNome = getCooperadoNome(workingData.cooperados, cid);
    const qtdFotos = fotosSessaoCount;

    setEnviando(true);
    setEnvioProgresso(null);
    setErroEnvio("");

    try {
    const notaRejeitadaSubmit = reenviarNotaId
      ? workingData.notasPedido.find((n) => n.id === reenviarNotaId)
      : undefined;

    if (entregasPwaLeve) setPwaPreparandoEnvio(true);

    const uploadsPendentes = fotosNaNuvemCount < fotosSessaoCount;
    const skipPull = entregasPwaLeve && !notaRejeitadaSubmit?.id;

    if (uploadsPendentes) await aguardarFilaUpload();
    void syncOfflineDeliveryImages();

    if (entregasPwaLeve && !skipPull) {
      const pull = await ensureCooperadoNotasFreshForEnvio(user, coopId, {
        reason: "submit",
        notaRejeitada: notaRejeitadaSubmit,
      });
      if (!pull.ok) {
        setErroEnvio(pull.error ?? "Atualize a internet e tente enviar de novo.");
        return;
      }
    }

    if (entregasPwaLeve) setPwaPreparandoEnvio(false);

    workingData = getData() ?? workingData;

    const cnpj = await resolveCooperativaCnpj(workingData, coopId, user);
    if (!cnpj) {
      setErroEnvio(
        "CNPJ da cooperativa não encontrado. Faça logout e login de novo, ou peça ao responsável para conferir o cadastro."
      );
      return;
    }
    const uploadedAfterFlush = await countFotosUploadedDraft(ANEXAR_DRAFT_KEY);
    setFotosNaNuvemCount(uploadedAfterFlush);
    if (uploadedAfterFlush < fotosSessaoCount) {
      setErroEnvio("Ainda há fotos aguardando conexão para subir. Conecte-se à internet e tente de novo.");
      return;
    }

    const cooperadoRecord = workingData.cooperados.find((c) => c.id === cid);
    if (cooperadoRecord) {
      void pushCooperadoToCloud(cnpj, { ...cooperadoRecord, updatedAt: now }, user.email);
    }

    const inst = workingData.instituicoes.find((i) => i.id === contratoId);
    const localEntrega = inst?.localEntrega ?? inst?.endereco ?? local;

    const buildNotaEntrega = async (d: AppData): Promise<NotaPedido | null> => {
      if (reenviarNotaId) {
        const base = d.notasPedido.find((n) => n.id === reenviarNotaId);
        if (!base) return null;
        return {
          ...base,
          instituicaoId: contratoId,
          localEntrega,
          escolaAvulsaNome: escolaAvulsa,
          fotosEnviadasCount: qtdFotos,
          fotoEnviadaEm: now,
          observacoes,
          status: "aguardando_conferencia",
          motivoRejeicao: undefined,
          rejeitadaPor: undefined,
          dataRejeicao: undefined,
          reenviadaEm: now,
          updatedAt: now,
          cooperativaCnpj: cnpj,
          cooperadoNomeSnapshot: cooperadoNome,
          fotoPedido: undefined,
          fotosPedido: undefined,
        };
      }

      const notaId =
        ANEXAR_DRAFT_KEY
          ? await getOrCreatePendingNotaId(ANEXAR_DRAFT_KEY, () => generateId("np"))
          : generateId("np");

      const draftIdentity = ANEXAR_DRAFT_KEY ? await getDraftNotaIdentity(ANEXAR_DRAFT_KEY) : null;

      return {
        id: notaId,
        cooperativaId: coopId,
        cooperadoId: cid,
        instituicaoId: contratoId,
        numeroNota: draftIdentity?.numeroNota ?? gerarNumeroNota(workingData, coopId),
        dataEntrega: (draftIdentity?.createdAt ?? now).split("T")[0],
        localEntrega,
        escolaAvulsaNome: escolaAvulsa,
        itens: [],
        valorBruto: 0,
        percentualDescontoCooperativa: workingData.config.descontoPadraoCooperativa,
        valorDesconto: 0,
        valorLiquido: 0,
        status: "aguardando_conferencia",
        fotosEnviadasCount: qtdFotos,
        fotoEnviadaEm: now,
        mesReferencia: draftIdentity?.mesReferencia ?? mes,
        observacoes,
        cooperativaCnpj: cnpj,
        cooperadoNomeSnapshot: cooperadoNome,
        createdAt: draftIdentity?.createdAt ?? now,
        updatedAt: now,
      };
    };

    const notaEntrega = await buildNotaEntrega(workingData);
    if (!notaEntrega) {
      setErroEnvio("Não foi possível preparar o envio. Tente novamente.");
      return;
    }

    const persistirLocal = (d: AppData, notaFinal: NotaPedido, compactar = false) => {
      const base = compactar
        ? compactarFotosNoArmazenamento(liberarEspacoArmazenamento(d, 1))
        : liberarEspacoArmazenamento(d, 1);

      if (reenviarNotaId) {
        const updated = base.notasPedido.map((n) => (n.id === reenviarNotaId ? notaFinal : n));
        return addAuditEntry({ ...base, notasPedido: updated }, {
          entityType: "nota_pedido",
          entityId: reenviarNotaId,
          action: "editar",
          userId: user.id,
          userName: user.name,
          changes: notaFinal.fotoNaNuvem ? "Entrega reenviada" : "Entrega em envio",
        });
      }

      const exists = base.notasPedido.some((n) => n.id === notaFinal.id);
      const notasPedido = exists
        ? base.notasPedido.map((n) => (n.id === notaFinal.id ? notaFinal : n))
        : [...base.notasPedido, notaFinal];

      return addAuditEntry({ ...base, notasPedido }, {
        entityType: "nota_pedido",
        entityId: notaFinal.id,
        action: exists ? "editar" : "criar",
        userId: user.id,
        userName: user.name,
        changes: qtdFotos > 1 ? `1 entrega com ${qtdFotos} fotos` : "1 entrega com foto",
      });
    };

    const notaFinalLocal: NotaPedido = {
      ...notaEntrega,
      status: "aguardando_conferencia",
      fotoNaNuvem: false,
      fotoPedido: undefined,
      fotosPedido: undefined,
      fotoPedidoMiniatura: undefined,
      fotosPedidoMiniaturas: undefined,
    };

    let saved = updateDataSafe((d) => persistirLocal(d, notaFinalLocal, false));
    if (!saved.ok) {
      saved = updateDataSafe((d) => persistirLocal(liberarEspacoArmazenamento(d, 2), notaFinalLocal, false));
    }

    if (!saved.ok) {
      saved = updateDataSafe((d) =>
        persistirLocal(liberarEspacoArmazenamento(compactarFotosNoArmazenamento(d), 2), notaFinalLocal, true)
      );
    }

    const compactarDepois = () => {
      updateDataSafe((d) => compactarFotosNoArmazenamento(d));
    };
    if (typeof requestIdleCallback !== "undefined") {
      requestIdleCallback(compactarDepois, { timeout: 12_000 });
    } else {
      window.setTimeout(compactarDepois, 2500);
    }

    const listaLocalOk = saved.ok;

    limparRascunhoAnexar();
    resetFotosSessaoUi();
    setFotoDuplicadaMsg("");
    setUltimaNotaEnviadaIds([notaFinalLocal.id]);
    setAnexarSucesso(true);
    setSuccessMsg(
      qtdFotos === 1
        ? "Entrega enviada! O responsável já pode conferir a foto."
        : `Entrega enviada com ${qtdFotos} fotos! O responsável já pode conferir.`
    );

    const notaPublicar = { ...notaEntrega };
    void (async () => {
      const cloud = await publicarEntregaCooperadoNaNuvem(cnpj, notaPublicar, cooperadoNome);
      if (!cloud.ok) {
        queuePendingEntregaPublish({
          cnpj,
          cooperativaId: coopId,
          userId: user.id,
          userName: user.name,
          cooperadoNome,
          nota: { ...notaFinalLocal, fotoNaNuvem: true },
          reenvio: Boolean(reenviarNotaId),
          qtdFotos,
        });
        await reconcilePendingEntregaPublish({
          cnpj,
          userId: user.id,
          userName: user.name,
        });
        setPublicacaoLocalPendente(countPendingEntregaPublish({ userId: user.id, cnpj }));
        setFotoValidationWarning(
          cloud.error ??
            "Entrega salva no aparelho — publicando para o responsável em segundo plano. Se não aparecer na fila, toque Enviar de novo."
        );
        return;
      }

      const notaNuvem: NotaPedido = {
        ...notaFinalLocal,
        fotoNaNuvem: true,
      };
      updateDataSafe((d) => persistirLocal(d, notaNuvem, false));
      unqueuePendingEntregaPublish(cnpj, notaFinalLocal.id);
      setPublicacaoLocalPendente(countPendingEntregaPublish({ userId: user.id, cnpj }));
      refreshPwaEntregasResumosSnap();
      const schedulePostEntregaSync = () => requestCooperadoPostEntregaSync();
      if (typeof requestIdleCallback !== "undefined") {
        requestIdleCallback(schedulePostEntregaSync, { timeout: 4_000 });
      } else {
        window.setTimeout(schedulePostEntregaSync, 0);
      }
    })();

    if (!listaLocalOk) {
      setFotoValidationWarning(
        "Entrega registrada. Se não constar em Em análise, use Atualizar."
      );
    }
    } catch {
      setErroEnvio("Falha inesperada ao enviar a entrega. Verifique a conexão e tente de novo.");
    } finally {
      setEnviando(false);
      setEnvioProgresso(null);
    }
  };

  const fecharConferirModal = () => {
    const notaIdFechada = selectedNota?.id;
    if (lancamentoSequenciaTimerRef.current) {
      clearTimeout(lancamentoSequenciaTimerRef.current);
      lancamentoSequenciaTimerRef.current = null;
    }
    setLancamentoSequencia(null);
    revokeConferenciaFotoCache();
    resetConferenciaPorFoto();
    filaConferenciaRef.current = null;
    setFilaConferenciaPos(0);
    setFilaConferenciaTotal(0);
    setConferenciaTransicao(false);
    setConferenciaFotoErro("");
    setConferenciaDivisaoQtd(0);
    setConferenciaDivisaoIds([]);
    setConferenciaFotoAmpliada(false);
    setConferirModal(false);
    setSelectedNota(null);
    setConferenciaRetomadaFichaMsg("");
    if (notaIdFechada) clearConferenciaDraftMemoria(notaIdFechada);
  };

  const prepararConferenciaNota = async (nota: NotaPedido, opts?: { transicao?: boolean }) => {
    if (opts?.transicao) setConferenciaTransicao(true);
    try {
    const d = getData() ?? data;
    if (lancamentoSequenciaTimerRef.current) {
      clearTimeout(lancamentoSequenciaTimerRef.current);
      lancamentoSequenciaTimerRef.current = null;
    }
    setLancamentoSequencia(null);
    const notaAnteriorId = selectedNota?.id;
    if (notaAnteriorId && notaAnteriorId !== nota.id) {
      clearConferenciaFotoLocalCache(notaAnteriorId);
      setConferenciaFotoAtualUrl(null);
    } else if (!notaAnteriorId) {
      clearConferenciaFotoLocalCache();
    }
    setConferenciaFotoErro("");
    const mesmaNota = notaAnteriorId === nota.id;
    if (!mesmaNota) {
      setConferenciaFotoIdx(0);
      resetConferenciaPorFoto();
    }

    let notaComFoto = nota;
    if (d && coopId) {
      const base = d.notasPedido.find((n) => n.id === nota.id) ?? nota;
      notaComFoto = base;
      void loadConferenciaFotoPrefetchModule().then((m) => {
        m.scheduleWarmConferenciaNotaFotos(d, coopId, base, { delayMs: 0 });
      });
      void ensureNotaComFoto(d, base, coopId).then((enriched) => {
        conferenciaNotaEnriquecidaRef.current = { notaId: enriched.id, nota: enriched };
        void loadConferenciaFotoPrefetchModule().then((m) => {
          m.scheduleWarmConferenciaNotaFotos(d, coopId, enriched, { delayMs: 0 });
        });
        setSelectedNota((prev) => {
          if (!prev || prev.id !== enriched.id) return prev;
          return prev.status === "aguardando_conferencia"
            ? { ...enriched, status: "aguardando_conferencia" as const }
            : enriched;
        });
      });
    }
    const totalFotos = contarFotosEnviadasNota(notaComFoto);
    setSelectedNota(
      nota.status === "aguardando_conferencia"
        ? {
            ...notaComFoto,
            status: "aguardando_conferencia",
            ...(isNotaRelancamentoPayload(nota)
              ? {
                  itens: nota.itens,
                  valorBruto: nota.valorBruto,
                  valorDesconto: nota.valorDesconto,
                  valorLiquido: nota.valorLiquido,
                  conferidaPor: undefined,
                  dataConferencia: undefined,
                  divisaoEntrega: undefined,
                  rejeitadaPor: undefined,
                  dataRejeicao: undefined,
                  motivoRejeicao: undefined,
                }
              : {}),
          }
        : notaComFoto
    );
    const instId = coopId
      ? resolverInstituicaoConferencia(coopId, instituicoes, nota.instituicaoId)
      : nota.instituicaoId;
    setConferenciaInstId(instId);
    if (d && instId) {
      const inst = d.instituicoes.find((i) => i.id === instId);
      setConferenciaLocal(inst?.localEntrega ?? inst?.endereco ?? "");
      const multiFoto = totalFotos > 1;
      setConferenciaItens(
        loadItensFromInstituicao(d, instId, coopId, multiFoto ? undefined : nota.itens)
      );
      setConferenciaFotoSomenteLeitura(false);
    } else {
      setConferenciaItens([]);
      setConferenciaLocal("");
    }
    setConferenciaDescontoPct(d?.config.descontoPadraoCooperativa ?? 5);
    const coopDonoId =
      d && coopId
        ? resolverCooperadoIdCanonico(d, nota.cooperadoId, coopId, nota.cooperadoNomeSnapshot)
        : nota.cooperadoId;
    setConferenciaCooperadoId(coopDonoId);
    setConferenciaDivisaoQtd(0);
    setConferenciaDivisaoIds([]);
    setConferenciaEscolaAvulsa(nota.escolaAvulsaNome?.trim() ?? "");
    setConferenciaNumeroNotaManual("");
    setAlterarInstConferencia(false);
    setConferirErrors({});
    if (!isCooperado && d && coopId) {
      const chave = getChaveGrupoConferencia(nota, d, coopId);
      setAbaConferenciaKey(chave);
      setFiltroCooperadoId(coopDonoId);
    }
    if (d && totalFotos > 1) {
      sincronizarFotosLancadasComFicha(d, nota.id, totalFotos);
      aplicarDraftConferenciaSeExistir(nota.id, { preservarProgressoFotosDaFicha: true });
      const draftMulti = getConferenciaDraftMemoria(nota.id);
      const lancadasFicha = new Set(fotosLancadasConferenciaRef.current);
      setConferenciaRetomadaFichaMsg((prev) =>
        enriquecerMensagemRetomadaMultiFotoComDraft(
          prev,
          draftMulti,
          lancadasFicha,
          fotoIdxAtualAposRetomadaFicha(d, nota.id, totalFotos, lancadasFicha),
          totalFotos
        )
      );
    } else {
      aplicarDraftConferenciaSeExistir(nota.id);
      const draftSingle = getConferenciaDraftMemoria(nota.id);
      if (draftSingle) {
        setConferenciaRetomadaFichaMsg(
          enriquecerMensagemRetomadaMultiFotoComDraft("", draftSingle, new Set(), 0, totalFotos)
        );
      }
    }
    } finally {
      setConferenciaTransicao(false);
    }
  };

  const listarPendentesConferencia = (
    d: AppData,
    coopIdLocal: string,
    chaveGrupo?: string,
    excludeId?: string
  ) =>
    d.notasPedido
      .filter((n) => {
        const candidata = sanitizarNotaParaFilaConferencia(n);
        if (!notaElegivelParaFilaConferenciaResponsavel(candidata)) return false;
        if (excludeId && n.id === excludeId) return false;
        if (!notaPertenceCooperativa(d, n, coopIdLocal)) return false;
        if (chaveGrupo && getChaveGrupoConferencia(n, d, coopIdLocal) !== chaveGrupo) return false;
        return true;
      })
      .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());

  const openConferir = async (nota: NotaPedido) => {
    aquecerUiConferencia();
    const raw = getData()?.notasPedido.find((n) => n.id === nota.id) ?? nota;
    const fresh = sanitizarNotaParaFilaConferencia(raw);
    if (notaBloqueadaConferenciaPorExclusaoPendente(fresh.id, pendingDeleteIds)) {
      removerNotaDaFilaSticky(fresh.id);
      setSuccessMsg("Esta entrega está sendo excluída. Aguarde a sincronização e atualize a fila.");
      return;
    }
    if (!notaElegivelParaFilaConferenciaResponsavel(fresh)) {
      removerNotaDaFilaSticky(fresh.id);
      setSuccessMsg("Esta entrega já foi lançada. A lista foi atualizada.");
      requestAppSyncLight();
      return;
    }
    const d = getData() ?? data;
    if (!isCooperado && d && coopId) {
      const chave = getChaveGrupoConferencia(fresh, d, coopId);
      const fila = listarPendentesConferencia(d, coopId, chave);
      filaConferenciaRef.current = { total: fila.length, concluidas: 0, chave };
      setFilaConferenciaPos(1);
      setFilaConferenciaTotal(fila.length);
    } else {
      filaConferenciaRef.current = null;
      setFilaConferenciaPos(0);
      setFilaConferenciaTotal(0);
    }
    startTransition(() => setConferirModal(true));
    void prepararConferenciaNota(fresh);
  };

  const obterProximaNotaConferencia = (chaveGrupo: string, notaConcluidaId: string): NotaPedido | null => {
    if (!coopId) return null;
    const d = getData();
    if (!d) return null;

    const mesmaAba = listarPendentesConferencia(d, coopId, chaveGrupo, notaConcluidaId);
    if (mesmaAba.length > 0) return mesmaAba[0];

    const outras = listarPendentesConferencia(d, coopId, undefined, notaConcluidaId);
    if (outras.length > 0) {
      const proximoGrupo = agruparPendentesPorCooperado(d, outras, coopId)[0];
      if (proximoGrupo) {
        selecionarAbaConferencia(proximoGrupo);
        const filaGrupo = outras.filter(
          (n) => getChaveGrupoConferencia(n, d, coopId) === proximoGrupo.chave
        );
        filaConferenciaRef.current = {
          total: filaGrupo.length,
          concluidas: 0,
          chave: proximoGrupo.chave,
        };
        setFilaConferenciaPos(1);
        setFilaConferenciaTotal(filaGrupo.length);
        return filaGrupo[0];
      }
      const fallbackGrupo = agruparPendentesPorCooperado(d, [outras[0]], coopId)[0];
      if (fallbackGrupo) selecionarAbaConferencia(fallbackGrupo);
      return outras[0];
    }
    return null;
  };

  const openView = async (nota: NotaPedido) => {
    let notaComFoto = nota;
    if (data && coopId) {
      notaComFoto = await ensureNotaComFoto(data, nota, coopId);
    }
    setSelectedNota(notaComFoto);
    setViewFotoUrls(getFotosExibicaoNota(notaComFoto));
    setViewFotosCarregando(false);
    setViewModal(true);

    const total = contarFotosEnviadasNota(notaComFoto);
    const inline = getFotosExibicaoNota(notaComFoto);
    if (inline.length >= total && total > 0) return;
    if (!notaTemFotoArmazenadaNaNuvem(notaComFoto) && total <= 0) return;

    setViewFotosCarregando(true);
    try {
      const d = data ?? getData();
      const cnpj =
        notaComFoto.cooperativaCnpj ??
        (d && coopId ? getCooperativaCnpj(d, coopId) : undefined) ??
        (user && d && coopId ? await resolveCooperativaCnpj(d, coopId, user) : undefined);
      if (!cnpj) return;
      const urls = await resolveFotosNotaParaExibicao(notaComFoto, cnpj);
      if (urls.length > 0) setViewFotoUrls(urls);
    } finally {
      setViewFotosCarregando(false);
    }
  };

  const fecharViewModal = useCallback(() => {
    for (const url of viewFotoUrls) {
      revokePreviewUrl(url);
    }
    setViewFotoUrls([]);
    setViewFotosCarregando(false);
    setViewModal(false);
  }, [viewFotoUrls]);

  const handleConferenciaDraftLive = useCallback((items: ConferenciaItemRow[]) => {
    conferenciaItensLiveRef.current = items as ItemForm[];
  }, []);

  const handleConferenciaDraftCommit = useCallback(
    (items: ConferenciaItemRow[]) => {
      conferenciaItensLiveRef.current = items as ItemForm[];
      setConferenciaItens(items as ItemForm[]);
      setConferirErrors((e) => ({ ...e, itens: undefined }));
      setConferenciaTotaisUi(calcularTotaisConferenciaItens(items as ItemForm[], conferenciaDescontoPct));
    },
    [conferenciaDescontoPct]
  );

  useEffect(() => {
    conferenciaItensLiveRef.current = conferenciaItens;
  }, [conferenciaItens]);

  const aguardarSequenciaLancamentoFotos = useCallback(
    async (nota: NotaPedido, total: number, opts?: { rapido?: boolean }): Promise<void> => {
      if (total === 0 || opts?.rapido) return;

      if (lancamentoSequenciaTimerRef.current) {
        clearTimeout(lancamentoSequenciaTimerRef.current);
        lancamentoSequenciaTimerRef.current = null;
      }

      const slideMs = total === 1 ? 550 : 650;

      return new Promise((resolve) => {
        let idx = 0;
        let settled = false;
        const finish = () => {
          if (settled) return;
          settled = true;
          if (lancamentoSequenciaTimerRef.current) {
            clearTimeout(lancamentoSequenciaTimerRef.current);
            lancamentoSequenciaTimerRef.current = null;
          }
          setLancamentoSequencia(null);
          resolve();
        };
        const hardStopMs = Math.min(8000, Math.max(1800, total * slideMs + 900));
        const hardStop = setTimeout(finish, hardStopMs);

        const mostrar = async () => {
          try {
            const cacheKey = conferenciaFotoCacheKey(nota.id, idx);
            const url =
              conferenciaFotoCacheRef.current.get(cacheKey) ??
              (await Promise.race([
                loadConferenciaFoto(nota, idx),
                new Promise<null>((res) => setTimeout(() => res(null), 4000)),
              ]));
            if (url) {
              setLancamentoSequencia({ url, displayIdx: idx, total });
            }
          } catch {
            /* slideshow opcional — não bloquear fila */
          }
        };

        void mostrar();

        const avancar = () => {
          idx += 1;
          if (idx >= total) {
            clearTimeout(hardStop);
            finish();
            return;
          }
          void mostrar();
          lancamentoSequenciaTimerRef.current = setTimeout(avancar, slideMs);
        };

        lancamentoSequenciaTimerRef.current = setTimeout(avancar, slideMs);
      });
    },
    [loadConferenciaFoto]
  );

  const handleLancarNota = () => {
    if (lancandoRef.current || !user || !data || !selectedNota) return;

    const guardFinal = bloquearAcaoFinalConferencia({
      syncingForUi,
      pendingDeleteIds,
      notaId: selectedNota.id,
    });
    if (guardFinal.blocked) {
      setConferirErrors({ itens: guardFinal.mensagem });
      return;
    }

    const qtdFotosAprovadas = contarFotosEnviadasNota(selectedNota);
    const fotoAtual = conferenciaFotoIdx;
    const multiFoto = qtdFotosAprovadas > 1;
    const ultimaFoto = fotoAtual >= qtdFotosAprovadas - 1;
    const itensConferenciaAtivos = resolveConferenciaItensLive(
      conferenciaItensLiveRef,
      conferenciaItens
    );
    const liquidoConferenciaAtual = calcularTotaisConferenciaItens(
      itensConferenciaAtivos,
      conferenciaDescontoPct
    ).liquido;

    if (multiFoto && !ultimaFoto) {
      if (lancamentoSequenciaTimerRef.current) {
        clearTimeout(lancamentoSequenciaTimerRef.current);
        lancamentoSequenciaTimerRef.current = null;
      }
      setLancamentoSequencia(null);
    } else if (lancamentoSequencia) {
      return;
    }

    const errors: typeof conferirErrors = {};
    if (isDivisaoEntregaHabilitada() && conferenciaDivisaoQtd >= 2) {
      const ids = conferenciaDivisaoIds.slice(0, conferenciaDivisaoQtd);
      if (ids.some((id) => !id)) {
        errors.divisao = "Escolha o cooperado em cada parte da divisão.";
      } else if (new Set(ids).size !== ids.length) {
        errors.divisao = "Cada cooperado só pode aparecer uma vez na divisão.";
      }
    } else if (!conferenciaCooperadoId) {
      errors.itens = "Escolha o cooperado dono desta nota.";
    }
    if (Object.keys(errors).length) {
      setConferirErrors(errors);
      return;
    }

    const numeroNotaManual = conferenciaNumeroNotaManual.trim();
    if (numeroNotaManual && coopId) {
      const cooperadoIdParaNumero =
        isDivisaoEntregaHabilitada() && conferenciaDivisaoQtd >= 2
          ? resolverCooperadoIdCanonico(
              data,
              selectedNota.cooperadoId,
              coopId,
              selectedNota.cooperadoNomeSnapshot
            )
          : conferenciaCooperadoId;
      if (
        isNumeroNotaJaConferidaParaCooperado(data, {
          cooperadoId: cooperadoIdParaNumero,
          cooperativaId: coopId,
          numeroNota: numeroNotaManual,
          excludeNotaId: selectedNota.id,
        })
      ) {
        setConferirErrors({ numeroNota: "Nota já conferida para este cooperado." });
        return;
      }
    }

    if (multiFoto && !ultimaFoto) {
      if (conferenciaFotoSomenteLeitura) {
        irParaFotoConferencia(fotoAtual + 1);
        return;
      }
      if (liquidoConferenciaAtual <= 0 && !fotosLancadasConferenciaRef.current.has(fotoAtual)) {
        setConferirErrors({ itens: "Informe a quantidade de pelo menos um produto nesta foto." });
        return;
      }
      const lanc = lancarFotoConferenciaAtual(fotoAtual, qtdFotosAprovadas, { uiFirst: true });
      if (!lanc.ok) {
        setConferirErrors({ itens: lanc.error });
        return;
      }
      setConferirErrors({});
      const proxIdx = Math.min(fotoAtual + 1, qtdFotosAprovadas - 1);
      setLancadoMsg(`Foto ${fotoAtual + 1} de ${qtdFotosAprovadas} lançada. Preencha a foto ${proxIdx + 1}.`);
      setTimeout(() => setLancadoMsg(""), 2800);
      avancarParaFotoConferencia(proxIdx);
      return;
    }

    if (multiFoto) {
      const dSync = getData() ?? data;
      const reid = reidratarProgressoMultiFotoConferencia(dSync, selectedNota.id, qtdFotosAprovadas);
      for (const idx of reid.lancadas) fotosLancadasConferenciaRef.current.add(idx);
      for (const [idx, itens] of reid.lancamentosPorFoto.entries()) {
        lancamentosFotoConferenciaRef.current.set(idx, itens);
      }
      setFotosLancadasUi(new Set(fotosLancadasConferenciaRef.current));

      if (liquidoConferenciaAtual <= 0 && !fotosLancadasConferenciaRef.current.has(fotoAtual)) {
        setConferirErrors({ itens: "Informe a quantidade de pelo menos um produto nesta foto." });
        return;
      }
      if (
        !fotosLancadasConferenciaRef.current.has(fotoAtual) &&
        !conferenciaFotoSomenteLeitura
      ) {
        const lanc = lancarFotoConferenciaAtual(fotoAtual, qtdFotosAprovadas, { uiFirst: true });
        if (!lanc.ok) {
          setConferirErrors({ itens: lanc.error });
          return;
        }
      }

      const gate = validarTodasFotosLancadasConferencia(
        fotosLancadasConferenciaRef.current,
        qtdFotosAprovadas
      );
      if (!gate.ok) {
        setConferirErrors({
          itens: `Lance a foto ${gate.primeiraPendente + 1} de ${qtdFotosAprovadas} antes de concluir a entrega.`,
        });
        avancarParaFotoConferencia(gate.primeiraPendente);
        return;
      }
    } else if (liquidoConferenciaAtual <= 0 && !fotosLancadasConferenciaRef.current.has(fotoAtual)) {
      setConferirErrors({ itens: "Informe a quantidade de pelo menos um produto." });
      return;
    }

    lancandoRef.current = true;
    let notaAtualizada: NotaPedido | null = null;
    const notaId = selectedNota.id;
    clearConferenciaDraftMemoria(notaId);
    const chaveAtual = getChaveGrupoConferencia(selectedNota, data, coopId);
    const coopNomeAprovar = getCooperadoNomeResolvido(data, conferenciaCooperadoId, coopId);

    const itensConsolidados = multiFoto
      ? consolidarItensLancamentoPorFoto(
          lancamentosOrdenadosPorFoto(lancamentosFotoConferenciaRef.current, qtdFotosAprovadas),
          conferenciaDescontoPct
        )
      : itensConferenciaAtivos.map((i) => ({ ...i, valorBruto: 0 }));
    const calcConsolidado = calcularItensNota(itensConsolidados, conferenciaDescontoPct);
    const valorAprovado = multiFoto
      ? calcConsolidado.valorLiquido
      : calcularItensNota(
          itensConferenciaAtivos.map((i) => ({ ...i, valorBruto: 0 })),
          conferenciaDescontoPct
        ).valorLiquido;
    const divisaoPreview = resolverDivisaoConferencia(data, selectedNota);
    const msgBeneficiarios = divisaoPreview
      ? divisaoPreview.participantes.map((p) => p.cooperadoNome.split(" ")[0]).join(", ")
      : coopNomeAprovar.split(" ")[0];
    const valorPorCooperado =
      divisaoPreview && divisaoPreview.participantes.length > 0
        ? valorAprovado / divisaoPreview.participantes.length
        : valorAprovado;

    try {
    updateData((d) => {
      const now = new Date().toISOString();
      if (coopId && conferenciaInstId) setInstituicaoPadraoId(coopId, conferenciaInstId);
      const coopSel = cooperadosCoop.find((c) => c.id === conferenciaCooperadoId);
      const nomeCoop =
        coopSel?.nomeCompleto?.trim() ||
        selectedNota.cooperadoNomeSnapshot?.trim() ||
        getCooperadoNomeResolvido(d, conferenciaCooperadoId, coopId);
      const cooperadoIdCanonico = resolverCooperadoIdCanonico(
        d,
        conferenciaCooperadoId,
        coopId,
        nomeCoop
      );

      const base = multiFoto
        ? {
            ...selectedNota,
            cooperadoId: cooperadoIdCanonico,
            cooperadoNomeSnapshot: nomeCoop,
            instituicaoId: conferenciaInstId,
            localEntrega: conferenciaLocal,
            escolaAvulsaNome: conferenciaEscolaAvulsa.trim() || selectedNota.escolaAvulsaNome,
            assinaturaRecebedor: selectedNota.assinaturaRecebedor?.trim() || "Assinatura na nota",
            dataAssinatura: selectedNota.dataAssinatura || selectedNota.dataEntrega,
            itens: calcConsolidado.itens,
            valorBruto: calcConsolidado.valorBruto,
            percentualDescontoCooperativa: conferenciaDescontoPct,
            valorDesconto: calcConsolidado.valorDesconto,
            valorLiquido: calcConsolidado.valorLiquido,
            updatedAt: now,
          }
        : aplicarItensNaNota(
            {
              ...selectedNota,
              cooperadoId: cooperadoIdCanonico,
              cooperadoNomeSnapshot: nomeCoop,
              instituicaoId: conferenciaInstId,
              localEntrega: conferenciaLocal,
              escolaAvulsaNome: conferenciaEscolaAvulsa.trim() || selectedNota.escolaAvulsaNome,
              assinaturaRecebedor: selectedNota.assinaturaRecebedor?.trim() || "Assinatura na nota",
              dataAssinatura: selectedNota.dataAssinatura || selectedNota.dataEntrega,
            },
            itensConferenciaAtivos.map((i) => ({ ...i, valorBruto: 0 })),
            conferenciaDescontoPct
          );

      notaAtualizada = {
        ...base,
        ...(numeroNotaManual ? { numeroNota: numeroNotaManual } : {}),
        status: "conferida",
        conferidaPor: user.name,
        dataConferencia: now.split("T")[0],
        relancadaEm: undefined,
      };
      notaAtualizada = normalizarTotaisNotaDesdeItens(notaAtualizada);
      notaAtualizada = { ...notaAtualizada, divisaoEntrega: undefined };
      const divisao = isDivisaoEntregaHabilitada()
        ? resolverDivisaoConferencia(d, notaAtualizada)
        : undefined;
      if (divisao) {
        notaAtualizada = { ...notaAtualizada, divisaoEntrega: divisao };
      }
      // Fichas parciais não substituem os itens acabados de conferir.
      const notasPedido = d.notasPedido.map((n) => (n.id === selectedNota.id ? notaAtualizada! : n));

      if (multiFoto) {
        const baseData = { ...d, notasPedido };
        const next = finalizarFichasConferenciaMultiFoto(baseData, notaAtualizada!);
        return addAuditEntry(next, {
          entityType: "nota_pedido",
          entityId: selectedNota.id,
          action: "aprovar",
          userId: user.id,
          userName: user.name,
          changes: divisao
            ? `Entrega conferida (${qtdFotosAprovadas} fotos) · dividida entre ${divisao.participantes.length} cooperados`
            : qtdFotosAprovadas > 1
              ? `Entrega conferida (${qtdFotosAprovadas} fotos)`
              : "Entrega conferida",
        });
      }

      const jaNaFicha = d.fichaCorrida.some((f) => f.notaPedidoId === selectedNota.id);
      if (jaNaFicha && !divisao) {
        if (fichasValoresAlinhadosComNota(d.fichaCorrida, notaAtualizada)) {
          return addAuditEntry(
            { ...d, notasPedido },
            {
              entityType: "nota_pedido",
              entityId: selectedNota.id,
              action: "aprovar",
              userId: user.id,
              userName: user.name,
            }
          );
        }
        const rebuilt = rebuildFichasNota({ ...d, notasPedido }, notaAtualizada);
        return addAuditEntry(rebuilt, {
          entityType: "nota_pedido",
          entityId: selectedNota.id,
          action: "aprovar",
          userId: user.id,
          userName: user.name,
          changes: "Ficha realinhada com valores conferidos",
        });
      }

      if (divisao) {
        const rebuilt = rebuildFichasNota({ ...d, notasPedido }, notaAtualizada);
        return addAuditEntry(rebuilt, {
          entityType: "nota_pedido",
          entityId: selectedNota.id,
          action: "aprovar",
          userId: user.id,
          userName: user.name,
          changes: `Entrega conferida · dividida entre ${divisao.participantes.length} cooperados`,
        });
      }

      const rebuilt = rebuildFichasNota({ ...d, notasPedido }, notaAtualizada);
      return addAuditEntry(rebuilt, {
        entityType: "nota_pedido",
        entityId: selectedNota.id,
        action: "aprovar",
        userId: user.id,
        userName: user.name,
        changes: "Entrega conferida",
      });
    });
    } catch (error) {
      setConferirErrors({ itens: error instanceof Error ? error.message : "Não foi possível validar as somas da entrega." });
      return;
    }

    removerNotaDaFilaSticky(notaId);

    const notaPatchSnapshot = notaAtualizada;

    const notaAprovadaRef = selectedNota;
    const proxima = obterProximaNotaConferencia(chaveAtual, notaId);

    if (notaPatchSnapshot && coopId) {
      scheduleConferenciaAprovacaoNuvemSync({
        notaId,
        coopId,
        user,
        nota: notaPatchSnapshot,
        operacionalPush: { authoritative: true },
        onFailed: (error) => setSuccessMsg(error),
      });
    } else {
      requestAppSyncLight();
    }

    void (async () => {
      try {
        if (proxima) {
          const mesmoGrupo = filaConferenciaRef.current?.chave === chaveAtual;
          if (filaConferenciaRef.current && mesmoGrupo) {
            filaConferenciaRef.current.concluidas += 1;
            setFilaConferenciaPos(filaConferenciaRef.current.concluidas + 1);
          } else if (filaConferenciaRef.current) {
            setFilaConferenciaPos(1);
          }
          setLancadoMsg(
            divisaoPreview
              ? `Nota aprovada! ${formatCurrency(valorPorCooperado)} para cada (${msgBeneficiarios}). Abrindo a próxima entrega…`
              : `Nota aprovada! ${formatCurrency(valorAprovado)} na ficha de ${msgBeneficiarios}. Abrindo a próxima entrega…`
          );
          setTimeout(() => setLancadoMsg(""), 4000);
          await prepararConferenciaNota(proxima, { transicao: true });
        } else {
          await aguardarSequenciaLancamentoFotos(notaAprovadaRef, qtdFotosAprovadas, {
            rapido: qtdFotosAprovadas > 1,
          });
          fecharConferirModal();
          setLancadoMsg(
            divisaoPreview
              ? `Nota aprovada! ${formatCurrency(valorPorCooperado)} para cada (${msgBeneficiarios}). Fila concluída!`
              : `Nota aprovada! ${formatCurrency(valorAprovado)} na ficha de ${msgBeneficiarios}. Fila concluída!`
          );
          setTimeout(() => setLancadoMsg(""), 6000);
        }
      } catch {
        /* ignore — falha ao preparar próxima nota não reverte lançamento local */
      } finally {
        lancandoRef.current = false;
      }
    })();
  };

  const handleRejeitarNota = () => {
    if (lancandoRef.current || !user || !data || !selectedNota || !motivoRejeicao.trim()) return;

    const guardFinal = bloquearAcaoFinalConferencia({
      syncingForUi,
      pendingDeleteIds,
      notaId: selectedNota.id,
    });
    if (guardFinal.blocked) {
      setSuccessMsg(guardFinal.mensagem);
      return;
    }

    const now = new Date().toISOString();
    let notaAtualizada: NotaPedido | null = null;

    updateData((d) => {
      notaAtualizada = {
        ...selectedNota,
        status: "rejeitada",
        rejeitadaPor: user.name,
        dataRejeicao: now.split("T")[0],
        motivoRejeicao: motivoRejeicao.trim(),
        updatedAt: now,
      };
      return addAuditEntry(
        { ...d, notasPedido: d.notasPedido.map((n) => (n.id === selectedNota.id ? notaAtualizada! : n)) },
        { entityType: "nota_pedido", entityId: selectedNota.id, action: "editar", userId: user.id, userName: user.name }
      );
    });

    removerNotaDaFilaSticky(selectedNota.id);

    const notaId = selectedNota.id;
    clearConferenciaDraftMemoria(notaId);
    const dAtual = getData() ?? data;
    const chaveAtual = getChaveGrupoConferencia(selectedNota, dAtual, coopId);
    const proxima = obterProximaNotaConferencia(chaveAtual, notaId);

    setRejectModal(false);
    setMotivoRejeicao("");

    const notaPatchSnapshot = notaAtualizada;

    if (notaPatchSnapshot && coopId) {
      scheduleConferenciaRejeicaoNuvemSync({
        notaId,
        coopId,
        user,
        nota: notaPatchSnapshot,
        onFailed: (error) => setSuccessMsg(error),
      });
    } else {
      requestAppSyncLight();
    }

    lancandoRef.current = true;
    void (async () => {
      try {
        if (proxima) {
          const mesmoGrupo = filaConferenciaRef.current?.chave === chaveAtual;
          if (filaConferenciaRef.current && mesmoGrupo) {
            filaConferenciaRef.current.concluidas += 1;
            setFilaConferenciaPos(filaConferenciaRef.current.concluidas + 1);
          } else if (filaConferenciaRef.current) {
            setFilaConferenciaPos(1);
          }
          setLancadoMsg("Correção enviada ao cooperado. Abrindo a próxima entrega…");
          setTimeout(() => setLancadoMsg(""), 4000);
          await prepararConferenciaNota(proxima, { transicao: true });
        } else {
          fecharConferirModal();
          setLancadoMsg("Correção enviada ao cooperado. Fila concluída!");
          setTimeout(() => setLancadoMsg(""), 5000);
        }
      } catch {
        setSuccessMsg("Não foi possível abrir a próxima entrega. A correção já foi registrada aqui.");
        requestAppSyncLight();
      } finally {
        lancandoRef.current = false;
      }
    })();
  };

  const executarExclusaoEntregaResponsavel = async (alvo: NotaPedido) => {
    if (!isDiretoria || !user || !data || !coopId) return;
    const permanecerEmCorrecoes = vistaResponsavel === "correcoes";
    const check = podeExcluirEntregaNota(data, alvo.id, coopId);
    if (!check.ok) {
      setSuccessMsg(mensagemBloqueioExclusaoEntrega(check.reason));
      return;
    }

    let cnpj = getCooperativaCnpj(data, coopId);
    if (!cnpj) {
      cnpj = (await resolveCooperativaCnpj(data, coopId, user)) ?? undefined;
    }
    if (cnpj) {
      queueNotaDelete(cnpj, alvo.id);
    }

    updateData((d) => {
      const result = excluirEntregaNota(d, alvo.id, coopId);
      if (!result.ok) return d;
      return addAuditEntry(result.data, {
        entityType: "nota_pedido",
        entityId: alvo.id,
        action: "excluir",
        userId: user.id,
        userName: user.name,
        changes:
          alvo.status === "conferida"
            ? `Entrega ${alvo.numeroNota} excluída pelo responsável (removida da ficha)`
            : alvo.status === "rejeitada"
              ? `Entrega devolvida excluída pelo responsável · ${getCooperadoNomeResolvido(d, alvo.cooperadoId, coopId)}`
              : `Entrega pendente excluída pelo responsável · ${getCooperadoNomeResolvido(d, alvo.cooperadoId, coopId)}`,
      });
    });

    removerNotaDaFilaSticky(alvo.id);

    setViewModal(false);
    setConferirModal(false);
    setSelectedNota(null);
    setSuccessMsg(
      alvo.status === "conferida"
        ? `Entrega ${alvo.numeroNota} excluída e removida da ficha do cooperado.`
        : "Entrega excluída."
    );

    if (cnpj) {
      const notaId = alvo.id;
      void (async () => {
        const del = await deleteNotaPedidoFromCloud(cnpj, notaId);
        if (del.ok) {
          unqueueNotaDelete(cnpj, notaId);
        }
        await flushPendingNotaDeletes(cnpj);
        await pushOperacionalToCloud(cnpj, getData(), coopId, { authoritative: true });
        requestAppSyncLight();
      })();
    } else {
      requestAppSyncLight();
    }

    if (permanecerEmCorrecoes) {
      startVistaTransition(() => setVistaResponsavel("correcoes"));
    }
  };

  const executarRelancarEntregaResponsavel = async (alvo: NotaPedido) => {
    if (!isDiretoria || !user || !data || !coopId) return;

    let notaRelancada: NotaPedido | undefined;
    updateData((d) => {
      const result = relancarEntregaNota(d, alvo.id, coopId);
      if (!result.ok) return d;
      notaRelancada = result.nota;
      return addAuditEntry(result.data, {
        entityType: "nota_pedido",
        entityId: alvo.id,
        action: "editar",
        userId: user.id,
        userName: user.name,
        changes: `Entrega ${alvo.numeroNota} re-lançada para conferência · ${getCooperadoNomeResolvido(d, alvo.cooperadoId, coopId)}`,
      });
    });

    if (!notaRelancada) {
      setSuccessMsg("Não foi possível re-lançar esta entrega.");
      return;
    }

    touchNotaNaFilaSticky(notaRelancada);

    startVistaTransition(() => setVistaResponsavel("correcoes"));

    setSuccessMsg(
      `Entrega ${alvo.numeroNota} re-lançada para conferência. Você continua em Correções — pode apagar ou re-lançar outra entrega.`
    );

    const notaCloud = notaRelancada;
    void (async () => {
      let cnpj = getCooperativaCnpj(getData(), coopId);
      if (!cnpj) {
        cnpj = (await resolveCooperativaCnpj(getData(), coopId, user)) ?? undefined;
      }
      if (!cnpj) {
        requestAppSyncLight();
        return;
      }
      await patchNotaPedidoInCloud(cnpj, notaCloud);
      await pushOperacionalToCloud(cnpj, getData(), coopId, { authoritative: true });
      requestAppSyncLight();
    })();
  };

  const solicitarExclusaoNota = (nota: NotaPedido, comoResponsavel: boolean) => {
    if (comoResponsavel && data && coopId) {
      const check = podeExcluirEntregaNota(data, nota.id, coopId);
      if (!check.ok) {
        setSuccessMsg(mensagemBloqueioExclusaoEntrega(check.reason));
        return;
      }
    }
    setExcluirComoResponsavel(comoResponsavel);
    setExcluirNotaTarget(nota);
  };

  const handleExcluirPendente = async () => {
    if (!excluirNotaTarget || !user || !data || !coopId) return;

    if (excluirComoResponsavel) {
      setExcluindo(true);
      try {
        await executarExclusaoEntregaResponsavel(excluirNotaTarget);
      } finally {
        setExcluindo(false);
        setExcluirNotaTarget(null);
        setExcluirComoResponsavel(false);
      }
      return;
    }

    if (excluirNotaTarget.cooperadoId !== (cooperadoId ?? user.cooperadoId)) return;
    if (
      excluirNotaTarget.status !== "aguardando_conferencia" &&
      excluirNotaTarget.status !== "rejeitada"
    ) {
      return;
    }

    setExcluindo(true);
    const cnpj = await resolveCooperativaCnpj(data, coopId, user);
    if (cnpj) {
      queueNotaDelete(cnpj, excluirNotaTarget.id);
      const del = await deleteNotaPedidoFromCloud(cnpj, excluirNotaTarget.id);
      if (del.ok && (await confirmNotaDeletedFromCloud(cnpj, excluirNotaTarget.id))) {
        unqueueNotaDelete(cnpj, excluirNotaTarget.id);
      }
      await flushPendingNotaDeletes(cnpj);
    }

    const eraRejeitada = excluirNotaTarget.status === "rejeitada";

    updateData((d) =>
      addAuditEntry(
        { ...d, notasPedido: d.notasPedido.filter((n) => n.id !== excluirNotaTarget.id) },
        {
          entityType: "nota_pedido",
          entityId: excluirNotaTarget.id,
          action: "excluir",
          userId: user.id,
          userName: user.name,
          changes: eraRejeitada
            ? "Entrega devolvida para correção excluída pelo cooperado"
            : "Entrega pendente excluída pelo cooperado",
        }
      )
    );

    setExcluindo(false);
    setExcluirNotaTarget(null);
    setExcluirComoResponsavel(false);
    setViewModal(false);
    setSuccessMsg(
      eraRejeitada
        ? "Entrega excluída. Você pode enviar uma nova foto quando quiser."
        : "Entrega excluída. O responsável não verá mais esta foto."
    );
  };

  const enviarOutraFoto = () => {
    setAnexarSucesso(false);
    resetFotosSessaoUi();
    setFotoDuplicadaMsg("");
    setErroEnvio("");
    setFormErrors({});
    limparRascunhoAnexar();
  };

  const concluirSessaoEntregas = () => {
    const ids = ultimaNotaEnviadaIds;
    fecharAnexarModal(true);
    trocarAbaCooperado("entregas");
    const lastId = ids[ids.length - 1];
    if (lastId) {
      requestAnimationFrame(() => {
        document.getElementById(`nota-enviada-${lastId}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
      });
    }
  };

  const cooperadosConferenciaOptions = useMemo(() => {
    if (!data || !coopId) return cooperadosCoop;
    if (!conferenciaCooperadoId) return cooperadosCoop;
    if (cooperadosCoop.some((c) => c.id === conferenciaCooperadoId)) return cooperadosCoop;
    const nome =
      selectedNota?.cooperadoNomeSnapshot?.trim() ||
      getCooperadoNomeResolvido(data, conferenciaCooperadoId, coopId);
    return [
      ...cooperadosCoop,
      {
        id: conferenciaCooperadoId,
        cooperativaId: coopId,
        nomeCompleto: nome,
        cpfCnpj: "",
        telefone: "",
        endereco: "",
        comunidade: "",
        cafDap: "",
        chavePix: "",
        banco: "",
        agencia: "",
        conta: "",
        status: "ativo" as const,
        produtos: [],
        observacoes: "Identificado pelo envio da entrega.",
        createdAt: selectedNota?.createdAt ?? new Date().toISOString(),
        updatedAt: selectedNota?.updatedAt ?? new Date().toISOString(),
      },
    ].sort((a, b) => a.nomeCompleto.localeCompare(b.nomeCompleto, "pt-BR"));
  }, [cooperadosCoop, conferenciaCooperadoId, data, coopId, selectedNota]);

  const cooperadoConferenciaAutoIdentificado = useMemo(() => {
    if (!selectedNota || !data || !coopId || !conferenciaCooperadoId) return false;
    const canonico = resolverCooperadoIdCanonico(
      data,
      selectedNota.cooperadoId,
      coopId,
      selectedNota.cooperadoNomeSnapshot
    );
    return canonico === conferenciaCooperadoId && Boolean(selectedNota.cooperadoNomeSnapshot?.trim());
  }, [selectedNota, data, coopId, conferenciaCooperadoId]);

  if (!data) {
    if (!ready) {
      if (
        isCooperado &&
        (messenger || entregasPwaLeve || (user && cooperadoPwaInstantPaintReady(user)))
      ) {
        return <CooperadoTabRouteLoading />;
      }
      return null;
    }
    return (
      <div className="flex justify-center py-20">
        <div className="w-8 h-8 border-4 border-green-600 border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  const handleConferenciaDivisaoQtdChange = (raw: number) => {
    const qtd = Math.min(5, Math.max(0, Math.floor(raw)));
    setConferenciaDivisaoQtd(qtd);
    if (qtd <= 1) {
      setConferenciaDivisaoIds([]);
      return;
    }
    setConferenciaDivisaoIds((prev) => {
      const next: string[] = [];
      for (let i = 0; i < qtd; i++) {
        next.push(prev[i] ?? (i === 0 ? conferenciaCooperadoId : ""));
      }
      return next;
    });
    setConferirErrors((e) => ({ ...e, divisao: undefined, itens: undefined }));
  };

  const setConferenciaDivisaoCooperado = (idx: number, cooperadoId: string) => {
    setConferenciaDivisaoIds((prev) => {
      const next = [...prev];
      while (next.length <= idx) next.push("");
      next[idx] = cooperadoId;
      return next.slice(0, conferenciaDivisaoQtd);
    });
    setConferirErrors((e) => ({ ...e, divisao: undefined }));
  };

  return (
    <div className="relative pb-20 sm:pb-0">
      <PageHeader
        title={isCooperado ? "Entregas" : "Conferir entregas"}
        subtitle={
          isCooperado
            ? abaCooperado === "ficha"
              ? "Extrato financeiro mensal com valores recebidos e detalhamento de cada entrega"
              : cooperadoPodeEnviarFotos
                ? "Toque no botão verde para fotografar sua entrega — histórico por mês abaixo"
                : "Histórico das suas entregas por mês"
            : vistaResponsavel === "aberto"
              ? "Relatório de entregas já lançadas, com pagamento ainda em aberto por cooperado"
              : pendentesEstaveis.length > 0
              ? `${pendentesEstaveis.length} ${pendentesEstaveis.length === 1 ? "nota" : "notas"} aguardando conferência e lançamento`
              : "Nenhuma pendente — use Histórico para entregas já lançadas ou Lançar entrega (avulso)"
        }
        action={isCooperado && cooperadoPodeEnviarFotos ? (
          <div className="hidden sm:block">
            <Button size="lg" onClick={() => openAnexar(undefined, { abrirCamera: true })}>
              <Camera size={18} /> Tirar foto
            </Button>
          </div>
        ) : !isCooperado ? (
          <div className="flex flex-col sm:flex-row gap-2 shrink-0">
            {isDiretoria && (
              <Button
                size="lg"
                variant={vistaResponsavel === "correcoes" ? "primary" : "secondary"}
                onClick={abrirCorrecoesResponsavel}
              >
                <RefreshCw size={18} /> Correções
              </Button>
            )}
            {check("notas_pedido", "create") && (
              <Button size="lg" onClick={() => openLancarAvulso()}>
                <UserPlus size={18} /> Lançar entrega
              </Button>
            )}
          </div>
        ) : undefined}
      />

      {!isCooperado && (
        <nav
          className="mb-4 rounded-xl border border-gray-200 bg-white p-1.5 shadow-sm flex flex-wrap gap-1 sticky top-0 z-20"
          aria-label="Seções de entregas"
        >
          <button
            type="button"
            onClick={() => {
              trocarVistaResponsavel("fila");
              setStatusFilter("aguardando_conferencia");
              setAbaConferenciaKey("");
              setFiltroCooperadoId("");
            }}
            className={cn(
              "flex-1 min-w-[7rem] px-3 py-2.5 text-sm font-semibold rounded-lg transition-colors",
              vistaResponsavel === "fila" || vistaResponsavel === "cooperado"
                ? "bg-green-600 text-white shadow-sm"
                : "text-gray-600 hover:bg-gray-100"
            )}
          >
            Conferir
            {filaNavCount > 0 && (
              <span className="ml-1 text-xs opacity-90">({filaNavCount})</span>
            )}
          </button>
          <button
            type="button"
            onClick={abrirLancamentosAbertoResponsavel}
            onPointerEnter={prefetchStaffNotasLancamentosAbertoChunk}
            className={cn(
              "flex-1 min-w-[7rem] px-3 py-2.5 text-sm font-semibold rounded-lg transition-colors",
              vistaResponsavel === "aberto"
                ? "bg-green-600 text-white shadow-sm"
                : "text-gray-600 hover:bg-gray-100"
            )}
          >
            Em aberto
            {cooperadosComLancamentoAbertoCount > 0 && (
              <span className="ml-1 text-xs opacity-90">({cooperadosComLancamentoAbertoCount})</span>
            )}
          </button>
          {isDiretoria && (
            <button
              type="button"
              onClick={abrirCorrecoesResponsavel}
              onPointerEnter={prefetchStaffNotasCorrecoesChunk}
              className={cn(
                "flex-1 min-w-[7rem] px-3 py-2.5 text-sm font-semibold rounded-lg transition-colors",
                vistaResponsavel === "correcoes"
                  ? "bg-green-600 text-white shadow-sm"
                  : "text-gray-600 hover:bg-gray-100"
              )}
            >
              Correções
            </button>
          )}
          <button
            type="button"
            onClick={abrirHistoricoResponsavel}
            onPointerEnter={prefetchStaffNotasHistoricoChunk}
            className={cn(
              "flex-1 min-w-[7rem] px-3 py-2.5 text-sm font-semibold rounded-lg transition-colors",
              vistaResponsavel === "historico"
                ? "bg-green-600 text-white shadow-sm"
                : "text-gray-600 hover:bg-gray-100"
            )}
          >
            Histórico
          </button>
        </nav>
      )}

      {isCooperado && pwaPreparandoEnvio && (
        <AlertBanner variant="info" className="mb-4" title="Preparando envio">
          Atualizando suas entregas na nuvem antes de enviar as fotos…
        </AlertBanner>
      )}

      {successMsg && (
        <AlertBanner variant="success" title="Entrega enviada!" onDismiss={() => setSuccessMsg("")}>
          {successMsg}
        </AlertBanner>
      )}
      {lancadoMsg && (
        <AlertBanner variant="success" className="mt-4" onDismiss={() => setLancadoMsg("")}>{lancadoMsg}</AlertBanner>
      )}

      {isCooperado && cooperadoPodeEnviarFotos && rascunhoFotosCount > 0 && !anexarModal && abaCooperado !== "entregas" && (
        <AlertBanner variant="warning" className="mb-4" title="Entrega em andamento">
          Você tem {rascunhoFotosCount}{" "}
          {rascunhoFotosCount === 1 ? "foto" : "fotos"} de uma entrega não concluída
          {rascunhoUploadedCount < rascunhoFotosCount
            ? ` (${rascunhoUploadedCount}/${rascunhoFotosCount} na nuvem)`
            : " (todas na nuvem)"}
          . Toque em <span className="font-semibold">Continuar entrega</span> na aba Entregas ou abra Entregas abaixo.
          <div className="flex flex-wrap gap-2 mt-3">
            <Button size="sm" onClick={() => trocarAbaCooperado("entregas")}>
              Ir para Entregas
            </Button>
          </div>
        </AlertBanner>
      )}

      {isCooperado && cooperadoPodeEnviarFotos && rascunhoFotosCount > 0 && !anexarModal && abaCooperado === "entregas" && (
        <Card className="mb-4 border-amber-300 bg-amber-50/90">
          <div className="flex flex-col sm:flex-row sm:items-center gap-3 sm:justify-between">
            <div className="min-w-0">
              <p className="font-semibold text-amber-950">Continuar entrega</p>
              <p className="text-sm text-amber-900/90 mt-1">
                {rascunhoFotosCount === 1 ? "1 foto" : `${rascunhoFotosCount} fotos`} guardadas
                {rascunhoUploadedCount < rascunhoFotosCount
                  ? ` · ${rascunhoUploadedCount}/${rascunhoFotosCount} já na nuvem`
                  : " · todas na nuvem"}
                . Falta enviar ao responsável.
              </p>
            </div>
            <div className="flex flex-wrap gap-2 shrink-0">
              <Button size="sm" onClick={() => continuarRascunhoFotos(true)}>
                Continuar
              </Button>
              <Button
                size="sm"
                variant="secondary"
                onClick={() => setConfirmDescartarRascunho(true)}
              >
                Descartar
              </Button>
            </div>
          </div>
        </Card>
      )}

      {!isCooperado && instituicoes.length > 0 && (
        <Card className="mb-6 border-green-200 bg-green-50/40">
          <div className="flex flex-col sm:flex-row sm:items-center gap-3 sm:justify-between">
            <div className="flex items-start gap-3 min-w-0">
              <div className="w-10 h-10 rounded-xl bg-green-100 flex items-center justify-center shrink-0">
                <Building2 size={20} className="text-green-700" />
              </div>
              <div>
                <p className="text-sm font-medium text-gray-900">Instituição das entregas</p>
                <p className="text-xs text-gray-500 mt-0.5">
                  Escolha uma vez — ao conferir, os itens e preços do contrato carregam automaticamente.
                </p>
              </div>
            </div>
            <div className="sm:w-72 shrink-0">
              <Select
                value={instituicaoPadraoId}
                onChange={(e) => handleInstituicaoPadraoChange(e.target.value)}
              >
                <option value="">Selecione a instituição...</option>
                {instituicoes.map((i) => (
                  <option key={i.id} value={i.id}>{i.nome}</option>
                ))}
              </Select>
            </div>
          </div>
          {instituicaoPadraoNome && (
            <p className="text-sm text-green-800 mt-3 font-medium">
              Padrão atual: {instituicaoPadraoNome}
            </p>
          )}
        </Card>
      )}

      {!isCooperado && instituicoes.length === 0 && (
        <AlertBanner variant="warning" className="mb-6" title="Publique um contrato com itens e preços">
          Para conferir entregas, cadastre instituições, itens e preços em{" "}
          <Link href="/contratos" className="font-semibold underline">Contratos</Link>
          {" "}e publique para os cooperados.
        </AlertBanner>
      )}

      {isCooperado &&
        abaCooperado === "entregas" &&
        !catalogoContratosPronto &&
        contratosEntrega.length === 0 && (
        <AlertBanner variant="info" className="mb-6" title="Carregando contrato da cooperativa">
          Você já pode tirar e enviar a foto. O contrato entra sozinho quando a sincronização terminar.
        </AlertBanner>
      )}

      {!isCooperado && (
        <div className="mb-6 space-y-4">
          {mostrarCorrecoesResponsavel && coopId && (
            <CorrecoesEntregasPanel
              data={data}
              coopId={coopId}
              cooperados={cooperadosCoop}
              getEscolaLabel={(n) => getEscolaNotaLabel(n, data.instituicoes)}
              onApagar={executarExclusaoEntregaResponsavel}
              onRelancar={executarRelancarEntregaResponsavel}
            />
          )}

          {mostrarPainelLancamentosAberto && coopId && (
            <LancamentosEmAbertoPainel coopId={coopId} cooperadoId={filtroCooperadoId || undefined} />
          )}

          {!mostrarPainelLancamentosAberto &&
          !mostrarCorrecoesResponsavel &&
          mostrarFilaResponsavelConteudo &&
          pendentesEstaveis.length > 0 ? (
            <>
              <div className="rounded-2xl border border-amber-200 bg-amber-50 px-5 py-4">
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                  <div>
                    <p className="text-2xl font-bold text-amber-950 tabular-nums leading-tight">
                      {pendentesEstaveis.length}{" "}
                      {pendentesEstaveis.length === 1 ? "nota" : "notas"} a conferir e lançar
                    </p>
                    <p className="text-sm text-amber-900/80 mt-1">
                      {pendentesPorCooperado.length}{" "}
                      {pendentesPorCooperado.length === 1 ? "cooperado enviou" : "cooperados enviaram"}{" "}
                      foto
                      {totalFotosPendentes > pendentesEstaveis.length
                        ? ` · ${totalFotosPendentes} fotos`
                        : ""}
                      . Ao lançar, a nota sai da conferência; histórico fica na aba Histórico.
                    </p>
                  </div>
                  {vistaResponsavel !== "historico" ? (
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      className="shrink-0"
                      onClick={abrirHistoricoResponsavel}
                    >
                      Ver histórico
                    </Button>
                  ) : (
                    <Button
                      type="button"
                      size="sm"
                      className="shrink-0"
                      onClick={() => {
                        trocarVistaResponsavel("fila");
                        setStatusFilter("aguardando_conferencia");
                      }}
                    >
                      Voltar à fila
                    </Button>
                  )}
                </div>
              </div>

              {vistaConteudo === "fila" && (
                <div>
                  <h2 className="text-sm font-semibold text-gray-800 mb-2">
                    Cooperados com entrega pendente
                  </h2>
                  <p className="text-xs text-gray-500 mb-3">
                    Toque no nome para conferir as fotos. Só entram quem enviou entrega.
                  </p>
                  <ResponsavelFilaCooperadosList
                    grupos={pendentesPorCooperado}
                    onSelect={selecionarAbaConferencia}
                  />
                </div>
              )}

              {vistaConteudo === "cooperado" && grupoAbaAtiva && (
                <div className="max-w-4xl w-full">
                  <button
                    type="button"
                    onClick={voltarFilaResponsavel}
                    className="inline-flex items-center gap-1 text-sm font-medium text-gray-600 hover:text-gray-900 mb-2"
                  >
                    <ChevronRight size={15} className="rotate-180" />
                    Todos os cooperados
                  </button>
                  <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-1 mb-2">
                    <div>
                      <h2 className="text-base font-semibold text-gray-900">{grupoAbaAtiva.nome}</h2>
                      <p className="text-xs text-gray-600 mt-0.5">
                        {fotosAbaAtiva} {fotosAbaAtiva === 1 ? "foto" : "fotos"}
                        {pendentesAbaAtiva.length > 1
                          ? ` · ${pendentesAbaAtiva.length} notas`
                          : ""}{" "}
                        — toque para conferir e lançar
                      </p>
                    </div>
                  </div>
                  <div
                    className={cn(
                      "rounded-lg border border-amber-200 bg-white shadow-sm max-h-[min(65vh,28rem)] sm:max-h-[min(72vh,36rem)] overflow-y-auto overscroll-contain divide-y divide-amber-100/90",
                      cooperadoNotasPendentesListPerfClass(pendentesAbaAtiva.length)
                    )}
                  >
                    {pendentesAbaAtiva.map((n) => {
                      const qtdFotosCard = contarFotosEnviadasNota(n);
                      const fotoThumb = getFotoExibicaoNota(n);
                      const qtdItens = n.itens?.length ?? 0;
                      return (
                        <button
                          key={n.id}
                          type="button"
                          onPointerDown={aquecerUiConferencia}
                          onClick={() => void openConferir(n)}
                          className="relative w-full flex items-center gap-2 px-2 py-1.5 sm:px-2.5 sm:py-2 text-left hover:bg-amber-50/90 active:bg-amber-100/70 transition-colors"
                        >
                          {podeExcluirEntregaPorNotaId.get(n.id) && (
                              <Button
                                type="button"
                                variant="danger"
                                size="sm"
                                className="absolute top-1 left-1 z-10 h-6 w-6 p-0"
                                aria-label="Excluir entrega"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  solicitarExclusaoNota(n, true);
                                }}
                              >
                                <Trash2 size={12} />
                              </Button>
                            )}
                          <div
                            className={cn(
                              "shrink-0 w-10 h-10 sm:w-11 sm:h-11 rounded border border-amber-200/80 bg-gray-50 flex items-center justify-center overflow-hidden",
                              podeExcluirEntregaPorNotaId.get(n.id) && "ml-7 sm:ml-8"
                            )}
                          >
                            {fotoThumb ? (
                              <NotaFotoImg
                                src={fotoThumb}
                                alt=""
                                className={FOTO_ENTREGA_THUMB_IMG}
                              />
                            ) : qtdFotosCard > 0 ? (
                              <Camera size={18} className="text-amber-700/80" />
                            ) : (
                              <Camera size={18} className="text-amber-700/50" />
                            )}
                          </div>
                          <div className="flex-1 min-w-0 grid grid-cols-[minmax(0,1fr)_auto] gap-x-2 gap-y-0.5 items-center">
                            <div className="min-w-0 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 col-span-2 sm:col-span-1">
                              <span className="font-semibold text-xs sm:text-sm text-gray-900 truncate">
                                {n.numeroNota}
                              </span>
                              <span className="text-[11px] sm:text-xs text-gray-500 shrink-0">
                                {formatDate(n.dataEntrega)}
                              </span>
                              <span className="shrink-0 scale-[0.85] origin-left">
                                <NotaStatusBadge status={n.status} />
                              </span>
                              {qtdFotosCard > 1 && (
                                <span className="shrink-0 bg-amber-800/90 text-white text-[9px] font-bold px-1.5 py-px rounded-full">
                                  {qtdFotosCard} fotos
                                </span>
                              )}
                            </div>
                            <p className="text-xs sm:text-sm font-semibold text-green-700 tabular-nums text-right col-span-2 sm:col-span-1 sm:row-start-1 sm:col-start-2">
                              {formatCurrency(n.valorLiquido)}
                            </p>
                            <p className="col-span-2 text-[11px] sm:text-xs text-gray-600 truncate leading-tight">
                              {qtdItens} {qtdItens === 1 ? "item" : "itens"}
                              <span className="text-gray-400 mx-1">·</span>
                              {getEscolaNotaLabel(n, data.instituicoes)}
                              {!fotoThumb && qtdFotosCard > 0 && (
                                <span className="text-gray-400"> · toque para carregar foto</span>
                              )}
                            </p>
                          </div>
                          <ChevronRight size={16} className="shrink-0 text-gray-400 hidden sm:block" aria-hidden />
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </>
          ) : !mostrarCorrecoesResponsavel && !mostrarPainelLancamentosAberto ? (
            <div className="rounded-2xl border border-green-200 bg-green-50/60 px-5 py-6 text-center">
              <CheckCircle size={32} className="mx-auto text-green-600 mb-2" />
              <p className="text-base font-semibold text-green-900">Tudo em dia</p>
              <p className="text-sm text-green-800/80 mt-1 max-w-md mx-auto">
                Nenhuma nota a conferir. Quando um cooperado enviar fotos, o nome dele aparece aqui.
              </p>
            </div>
          ) : null}
        </div>
      )}

      {isCooperado && (
        <p className="text-sm text-gray-600 mb-4">
          {abaCooperado === "entregas" ? (
            <>
              Cada mês lista Entrega 1, 2, 3… Toque na entrega para abrir a foto. Valores consolidados ficam em{" "}
              <button type="button" onClick={() => trocarAbaCooperado("ficha")} className="text-green-700 font-semibold underline">
                Minha ficha
              </button>
              .
            </>
          ) : (
            <>
              Resumo financeiro por mês. Valores em aberto também em{" "}
              <Link href="/ficha-corrida" className="text-green-700 font-semibold">Financeiro</Link>.
            </>
          )}
        </p>
      )}

      {isCooperado && (
        <div className="flex gap-2 mb-6 border-b border-gray-200">
          <button
            type="button"
            onClick={() => trocarAbaCooperado("entregas")}
            className={cn(
              "px-4 py-2.5 text-sm font-medium border-b-2 -mb-px flex items-center gap-2",
              abaCooperado === "entregas"
                ? "border-green-600 text-green-700"
                : "border-transparent text-gray-500 hover:text-gray-700"
            )}
          >
            <Package size={16} /> Entregas
          </button>
          <button
            type="button"
            onClick={() => trocarAbaCooperado("ficha")}
            className={cn(
              "px-4 py-2.5 text-sm font-medium border-b-2 -mb-px flex items-center gap-2",
              abaCooperado === "ficha"
                ? "border-green-600 text-green-700"
                : "border-transparent text-gray-500 hover:text-gray-700"
            )}
          >
            <BookOpen size={16} /> Minha ficha
          </button>
        </div>
      )}

      {isCooperado && abaCooperado === "entregas" && (fotosOfflineFilaCount > 0 || publicacaoLocalPendente > 0) && (
        <AlertBanner variant="warning" title="Envio em andamento" className="mb-4">
          {fotosOfflineFilaCount > 0 && (
            <p>
              {fotosOfflineFilaCount === 1
                ? "1 foto aguardando conexão para subir à nuvem."
                : `${fotosOfflineFilaCount} fotos aguardando conexão para subir à nuvem.`}
              {" "}Assim que a internet voltar, o envio continua sozinho.
            </p>
          )}
          {publicacaoLocalPendente > 0 && (
            <p className={fotosOfflineFilaCount > 0 ? "mt-2" : undefined}>
              Entrega já publicada para a cooperativa — ajustando a lista neste aparelho
              {publicacaoLocalPendente > 1 ? ` (${publicacaoLocalPendente})` : ""}.
            </p>
          )}
        </AlertBanner>
      )}

      {isCooperado && cooperadoPodeEnviarFotos && abaCooperado === "entregas" && (
        <button
          type="button"
          onClick={() => openAnexar(undefined, { abrirCamera: true })}
          className="w-full mb-6 rounded-2xl bg-gradient-to-br from-green-600 to-green-700 text-white shadow-lg shadow-green-900/20 p-5 flex items-center gap-4 active:scale-[0.98] transition-transform"
          >
          <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-white/20">
            <Camera size={32} strokeWidth={2.25} />
          </span>
          <span className="flex-1 text-left min-w-0">
            <span className="block text-lg font-bold leading-tight">Tirar foto da entrega</span>
            <span className="block text-sm text-green-100 mt-1">
              Um toque abre a câmera — até {MAX_FOTOS_POR_SESSAO_ENTREGA} fotos por entrega
            </span>
          </span>
          <ChevronRight size={22} className="shrink-0 text-green-200" />
        </button>
      )}

      {(isCooperado || mostrarTabelaResponsavel || mostrarPainelLancamentosAberto) && (
      <FilterBar>
        {isCooperado && abaCooperado === "entregas" && (
          <FormField label="Filtrar entregas">
            <Select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="min-w-[200px]">
              <option value="">Histórico completo</option>
              <option value="pendentes">Pendentes</option>
              <option value="aguardando_conferencia">Em análise</option>
              <option value="rejeitada">Precisa corrigir</option>
              <option value="conferida">Aprovadas</option>
              <option value="pago">Pagas</option>
            </Select>
          </FormField>
        )}
        {!isCooperado && cooperadosCoop.length > 0 && (
          <FormField label="Cooperado">
            <Select
              value={filtroCooperadoId}
              onChange={(e) => {
                const id = e.target.value;
                setFiltroCooperadoId(id);
                if (!id) {
                  setAbaConferenciaKey("");
                  return;
                }
                if (vistaResponsavel === "cooperado") {
                  selecionarCooperadoConferencia(id);
                }
              }}
              className="min-w-[200px]"
            >
              <option value="">Todos</option>
              {cooperadosCoop.map((c) => (
                <option key={c.id} value={c.id}>{c.nomeCompleto}</option>
              ))}
            </Select>
          </FormField>
        )}
        {!isCooperado && !mostrarPainelLancamentosAberto && (
        <FormField label="Filtrar">
          <Select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
            <option value="">Todas</option>
            <option value="aguardando_conferencia">Em análise</option>
            <option value="rejeitada">Precisa corrigir</option>
            <option value="conferida">Aprovadas</option>
            <option value="pago">Pagas</option>
          </Select>
        </FormField>
        )}
        {!isCooperado && pendentesEstaveis.length > 0 && vistaResponsavel === "historico" && (
          <div className="flex items-end">
            <Button type="button" size="sm" onClick={() => {
              trocarVistaResponsavel("fila");
              setStatusFilter("aguardando_conferencia");
              setFiltroCooperadoId("");
            }}>
              Voltar à fila ({filaNavCount})
            </Button>
          </div>
        )}
      </FilterBar>
      )}

      {isCooperado ? (
        cnpjFechamento && (erroAnosFechados || !anosDaCooperativa) ? (
          <p role="status">{erroAnosFechados ? "Não foi possível consultar os anos finalizados. Atualize a tela para tentar de novo." : "Consultando anos finalizados…"}</p>
        ) : <>
          {abaCooperado === "ficha" ? (
            <CooperadoMinhaFichaTab
              cooperadoId={cooperadoId!}
              cooperativaId={coopId}
              nomeCooperado={nomeCooperadoExibicao}
              resumos={resumosFichaCooperado.filter((resumo) => mesAtivo(resumo.mesReferencia))}
              painelRotaAtiva={tabActive && abaCooperado === "ficha"}
              pagamentosRealizadosCache={
                entregasPwaLeve || messenger
                  ? pwaEntregasResumosSnap?.pagamentosRealizados.filter((resumo) => mesAtivo(resumo.mesReferencia))
                  : undefined
              }
              fotosFichaLiquidadaCache={
                entregasPwaLeve || messenger
                  ? pwaEntregasResumosSnap?.fotosFichaLiquidada?.filter((resumo) => mesAtivo(resumo.mesReferencia))
                  : undefined
              }
              getEscolaLabel={getEscolaLabelCooperado}
            />
          ) : (
            <>
              {statusFilter && resumosMensaisCooperado.length === 0 ? (
                <div className="text-center py-12 text-gray-500 bg-white rounded-2xl border">
                  <Camera size={40} className="mx-auto mb-3 text-gray-300" />
                  <p className="font-medium">
                    {statusFilter === "pendentes" ? "Nenhuma entrega pendente" : "Nenhuma entrega com este filtro"}
                  </p>
                  <p className="text-sm mt-1">
                    {statusFilter === "pendentes"
                      ? "Entregas aprovadas ou pagas ficam no histórico completo."
                      : "Toque em Histórico completo para ver todas as entregas."}
                  </p>
                </div>
              ) : (
                <CooperadoEntregasPorMes
                  resumos={resumosMensaisCooperado.filter((resumo) => mesAtivo(resumo.mesReferencia))}
                  nomeCooperado={nomeCooperadoExibicao}
                  ultimaNotaEnviadaIds={ultimaNotaEnviadaIds}
                  painelRotaAtiva={tabActive && abaCooperado === "entregas"}
                  permitirEnviarFotos={cooperadoPodeEnviarFotos}
                  onReenviar={(n) => openAnexar(n, { abrirCamera: true })}
                  onExcluir={(n) => solicitarExclusaoNota(n, false)}
                  getEscolaLabel={getEscolaLabelCooperado}
                />
              )}
            </>
          )}
        </>
      ) : mostrarTabelaResponsavel && coopId ? (
        <NotasPedidoHistoricoResponsavel
          coopId={coopId}
          filtroCooperadoId={filtroCooperadoId}
          abaConferenciaEfetiva={abaConferenciaEfetiva}
          statusFilter={statusFilter}
          canEdit={check("notas_pedido", "edit")}
          onView={openView}
          onConferir={(n) => {
            aquecerUiConferencia();
            void openConferir(n);
          }}
          onDelete={(n) => solicitarExclusaoNota(n, true)}
        />
      ) : null}

      {isCooperado && cooperadoPodeEnviarFotos && (
        <div className="fixed bottom-20 right-4 z-30 sm:hidden">
          <Button size="lg" className="shadow-lg rounded-full px-5" onClick={() => openAnexar(undefined, { abrirCamera: true })}>
            <Camera size={20} /> Tirar foto
          </Button>
        </div>
      )}

      <input
        ref={fotoInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => void handleFoto(e)}
        disabled={processandoFoto || enviando || limiteFotosSessaoAtingido}
      />

      {anexarModal && (
      <Modal
        open={anexarModal}
        onClose={() => fecharAnexarModal()}
        title={anexarSucesso ? "Entrega enviada!" : reenviarNotaId ? "Enviar de novo" : "Enviar fotos da entrega"}
        size="md"
        footer={
          cameraAnexar ? undefined : anexarSucesso ? (
            <div className="flex flex-col-reverse sm:flex-row justify-end gap-2">
              <Button type="button" variant="secondary" onClick={enviarOutraFoto}>
                Enviar outra entrega
              </Button>
              <Button type="button" size="lg" onClick={concluirSessaoEntregas}>
                <CheckCircle size={18} /> Ver entregas
              </Button>
            </div>
          ) : (
            <div className="flex flex-col gap-2 w-full">
              {fotosSessaoCount > 0 && fotosNaNuvemCount < fotosSessaoCount && !enviando && (
                <p className="text-xs font-medium text-gray-600 sm:text-right">
                  Fotos subindo em segundo plano ({fotosNaNuvemCount}/{fotosSessaoCount}) — já pode tocar{" "}
                  <span className="font-semibold">Enviar para o responsável</span>.
                </p>
              )}
              <div className="flex flex-col-reverse sm:flex-row justify-end gap-2">
                <Button
                  type="button"
                  variant="secondary"
                  className="w-full sm:w-auto"
                  disabled={enviando}
                  onClick={() => fecharAnexarModal()}
                >
                  Cancelar
                </Button>
                <Button
                  type="button"
                  size="lg"
                  className={cn(
                    "w-full sm:w-auto",
                    limiteFotosSessaoAtingido &&
                      fotosSessaoCount > 0 &&
                      fotosNaNuvemCount >= fotosSessaoCount &&
                      "ring-2 ring-amber-400 ring-offset-2 shadow-md"
                  )}
                  onClick={() => void handleAnexarEntrega()}
                  disabled={fotosSessaoCount === 0 || enviando || processandoFoto}
                >
                  <FileText size={18} />{" "}
                  {enviando
                    ? fotosNaNuvemCount < fotosSessaoCount
                      ? `Sincronizando fotos (${fotosNaNuvemCount}/${fotosSessaoCount})…`
                      : "Publicando para o responsável…"
                    : processandoFoto
                      ? "Preparando foto…"
                      : fotosSessaoCount > 0
                        ? `Enviar para o responsável${fotosSessaoCount > 1 ? ` (${fotosSessaoCount} fotos)` : ""}`
                        : "Tire uma foto primeiro"}
                </Button>
              </div>
            </div>
          )
        }
      >
        <div className="space-y-4">
          {cameraAnexar ? (
            <CameraEntrega
              onFoto={(file) => {
                setCameraAnexar(false);
                void processarFotoArquivo(file);
              }}
              onGaleria={() => {
                setCameraAnexar(false);
                fotoInputRef.current?.click();
              }}
              onFechar={() => setCameraAnexar(false)}
            />
          ) : anexarSucesso ? (
            <AlertBanner variant="success" title="Entrega registrada">
              {successMsg || "Sua foto foi enviada para a cooperativa. Ela aparece na lista como Em análise."}
            </AlertBanner>
          ) : (
            <>
          {erroEnvio && (
            <AlertBanner variant="error" onDismiss={() => setErroEnvio("")}>
              {erroEnvio}
            </AlertBanner>
          )}
          <p className="text-sm text-gray-600">
            {reenviarNotaId
              ? avisoMemoriaFotosAnexar
                ? "Tire a nova foto e envie ao responsável antes de outra — neste aparelho, uma por vez."
                : "Tire a nova foto — pode tirar a próxima na hora; o envio roda em segundo plano."
              : avisoMemoriaFotosAnexar
                ? "Tire a foto do pedido assinado. Neste aparelho, envie uma por vez ao responsável antes de fotografar outra."
                : `Tire as fotos do pedido (até ${MAX_FOTOS_POR_SESSAO_ENTREGA} por entrega). O envio para a nuvem é automático em segundo plano.`}
          </p>

          {avisoMemoriaFotosAnexar && (
            <AlertBanner variant="warning" title="Pouca memória no celular">
              {AVISO_COOPERADO_FOTOS_MEMORIA_INSUFICIENTE}
            </AlertBanner>
          )}

          {!reenviarNotaId && limiteFotosSessaoAtingido && (
            <AlertBanner variant="info" title="Limite desta entrega atingido">
              <p>Você já tirou o máximo de {MAX_FOTOS_POR_SESSAO_ENTREGA} fotos nesta entrega.</p>
              <ol className="mt-2 space-y-1.5 list-decimal list-inside">
                <li>
                  Toque em <span className="font-semibold">Enviar para o responsável</span> abaixo para concluir
                </li>
                <li>
                  Depois use <span className="font-semibold">Enviar outra entrega</span> para fotografar mais pedidos
                </li>
              </ol>
            </AlertBanner>
          )}

          {!reenviarNotaId && proximoDoLimiteFotos && (
            <AlertBanner variant="warning" title={`${fotosRestantesNaSessao(fotosSessaoCount)} foto(s) restante(s) nesta entrega`}>
              Após {MAX_FOTOS_POR_SESSAO_ENTREGA} fotos, envie ao responsável. As fotos já tiradas continuam subindo em segundo plano.
            </AlertBanner>
          )}

          {!reenviarNotaId && (
            <div className={cn(
              "rounded-xl border p-4",
              limiteFotosSessaoAtingido
                ? "border-amber-300 bg-amber-50/70"
                : "border-green-200 bg-green-50/60"
            )}>
              <div className="flex items-center justify-between gap-2 mb-2">
                <span className={cn(
                  "text-sm font-semibold flex items-center gap-2",
                  limiteFotosSessaoAtingido ? "text-amber-900" : "text-green-900"
                )}>
                  <ImagePlus size={18} />
                  {fotosSessaoCount === 0
                    ? "Nenhuma foto ainda"
                    : `${fotosSessaoCount} de ${MAX_FOTOS_POR_SESSAO_ENTREGA} ${fotosSessaoCount === 1 ? "foto" : "fotos"}`}
                </span>
                {fotosSessaoCount > 0 && (
                  <span className={cn(
                    "text-xs font-bold px-2 py-0.5 rounded-full",
                    limiteFotosSessaoAtingido
                      ? "bg-amber-200 text-amber-900"
                      : fotosNaNuvemCount >= fotosSessaoCount
                        ? "bg-green-200 text-green-800"
                        : "bg-amber-100 text-amber-900"
                  )}>
                    {limiteFotosSessaoAtingido
                      ? "Enviar agora"
                      : fotosNaNuvemCount >= fotosSessaoCount
                        ? "Pronta"
                        : `${fotosNaNuvemCount}/${fotosSessaoCount} na nuvem`}
                  </span>
                )}
              </div>
              <div className="flex items-center gap-3 mb-2">
                <div className="flex-1 h-2 bg-white/70 rounded-full overflow-hidden border border-black/5">
                  <div
                    className={cn(
                      "h-full rounded-full transition-all duration-300",
                      limiteFotosSessaoAtingido ? "bg-amber-500" : "bg-green-600"
                    )}
                    style={{
                      width: `${Math.min(100, (fotosSessaoCount / MAX_FOTOS_POR_SESSAO_ENTREGA) * 100)}%`,
                    }}
                  />
                </div>
                <span className="text-[11px] font-bold text-gray-600 tabular-nums shrink-0">
                  {fotosSessaoCount}/{MAX_FOTOS_POR_SESSAO_ENTREGA}
                </span>
              </div>
              <p className={cn(
                "text-xs",
                limiteFotosSessaoAtingido ? "text-amber-900" : "text-green-800"
              )}>
                {processandoFoto
                  ? pipelineStepLabel(fotoPipelineStep)
                  : limiteFotosSessaoAtingido
                    ? "Envie ao responsável para concluir. Depois inicie outra entrega para tirar mais fotos."
                    : fotosSessaoCount === 0
                      ? "Toque abaixo para tirar a primeira foto."
                      : fotosNaNuvemCount >= fotosSessaoCount
                        ? proximoDoLimiteFotos
                          ? `Pode tirar mais ${fotosRestantesNaSessao(fotosSessaoCount)} foto(s) ou enviar ao responsável.`
                          : "Todas sincronizadas. Tire mais fotos ou envie ao responsável."
                        : "Pode tirar a próxima foto — sincronização em segundo plano."}
              </p>
            </div>
          )}

          {fotoValidationWarning && (
            <AlertBanner variant="warning" onDismiss={() => setFotoValidationWarning("")}>
              {fotoValidationWarning}
            </AlertBanner>
          )}

          {fotoDuplicadaMsg && (
            <AlertBanner variant="error" onDismiss={() => setFotoDuplicadaMsg("")}>
              {fotoDuplicadaMsg}
            </AlertBanner>
          )}

          {!reenviarNotaId && fotosSessaoCount > 0 && (
            <div className={cn("flex flex-wrap items-center gap-2", fotosSessaoCount > 12 && "max-h-24 overflow-y-auto pr-1")}>
              {Array.from({ length: fotosSessaoCount }, (_, i) => {
                const n = i + 1;
                const naNuvem = fotosNaNuvemCount >= n;
                return (
                  <span
                    key={n}
                    className={cn(
                      "text-xs font-semibold px-2.5 py-1 rounded-full border",
                      naNuvem
                        ? "bg-green-100 border-green-400 text-green-800"
                        : "bg-amber-100 border-amber-400 text-amber-900"
                    )}
                  >
                    Foto {n}
                    {naNuvem ? " ✓" : " · sync…"}
                  </span>
                );
              })}
              {fotosNaNuvemCount >= fotosSessaoCount && (
                <span className="text-xs text-green-700">Pronta para enviar ao responsável</span>
              )}
            </div>
          )}

          {(fotoPipelineStep === "error" || erroEnvio) && lastFotoFileRef.current && !processandoFoto && (
            <div className="flex flex-wrap gap-2">
              <Button type="button" size="sm" variant="secondary" onClick={retentarUltimaFoto}>
                <RefreshCw size={14} className="mr-1" /> Tentar novamente
              </Button>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                onClick={abrirCameraAnexar}
              >
                <Camera size={14} className="mr-1" /> Tirar outra foto
              </Button>
            </div>
          )}

          {!reenviarNotaId && !enviando && !limiteFotosSessaoAtingido && (
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={processandoFoto}
                onClick={abrirCameraAnexar}
              >
                <Camera size={14} className="mr-1" />
                {fotosSessaoCount === 0 ? "Tirar foto" : "Tirar próxima foto"}
              </Button>
              {fotosSessaoCount > 0 && (
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={processandoFoto}
                  onClick={() => removerFotoSessao(fotosSessaoCount - 1)}
                >
                  <X size={14} className="mr-1" /> Remover última
                </Button>
              )}
            </div>
          )}

          <FormField
            label={
              reenviarNotaId
                ? "Nova foto"
                : processandoFoto
                  ? "Comprimindo foto…"
                  : fotosSessaoCount > 0
                    ? `Foto ${fotosSessaoCount + 1} desta entrega`
                    : "Foto da entrega"
            }
            required
            error={formErrors.foto}
            hint="Mostre o pedido inteiro com a assinatura de quem recebeu."
          >
            {fotoAtualPreview && processandoFoto ? (
              <div className="relative rounded-xl overflow-hidden border-2 border-amber-300 bg-black/5">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={fotoAtualPreview}
                  alt={`Foto ${fotosConfirmadasNaSessao + 1}`}
                  className="w-full max-h-72 object-contain mx-auto bg-gray-900/5 opacity-90"
                />
                <span className="absolute inset-0 flex items-center justify-center bg-black/30">
                  <span className="bg-amber-600 text-white text-sm font-semibold px-3 py-2 rounded-full">
                    {pipelineStepLabel(fotoPipelineStep)}
                  </span>
                </span>
              </div>
            ) : (
              <button
                type="button"
                onClick={abrirCameraAnexar}
                disabled={processandoFoto || enviando || limiteFotosSessaoAtingido}
                className={`w-full flex flex-col items-center gap-2 p-8 border-2 border-dashed rounded-2xl ${
                  limiteFotosSessaoAtingido
                    ? "border-amber-400 bg-amber-50/80 opacity-90"
                    : processandoFoto || enviando
                      ? "border-green-500 bg-green-50 opacity-60 pointer-events-none"
                      : "border-green-500 bg-green-50 cursor-pointer active:bg-green-100 active:border-green-600"
                }`}
              >
                <Camera
                  size={52}
                  className={limiteFotosSessaoAtingido ? "text-amber-700" : "text-green-700"}
                  strokeWidth={2.25}
                />
                <span className={cn(
                  "text-lg font-bold text-center",
                  limiteFotosSessaoAtingido ? "text-amber-900" : "text-green-900"
                )}>
                  {limiteFotosSessaoAtingido
                    ? "Limite de fotos atingido"
                    : processandoFoto
                      ? pipelineStepLabel(fotoPipelineStep)
                      : fotosSessaoCount === 0
                        ? "Tirar foto agora"
                        : "Tirar próxima foto"}
                </span>
                <span className={cn(
                  "text-sm text-center",
                  limiteFotosSessaoAtingido ? "text-amber-800" : "text-green-700"
                )}>
                  {limiteFotosSessaoAtingido
                    ? "Envie ao responsável abaixo. Depois inicie outra entrega."
                    : processandoFoto
                      ? "Só um instante…"
                      : fotosSessaoCount === 0
                        ? "Toque para abrir a câmera"
                        : `Mais ${fotosRestantesNaSessao(fotosSessaoCount)} foto(s) nesta entrega — envio em segundo plano`}
                </span>
              </button>
            )}
          </FormField>

          <FormField label="Contrato" required={!isCooperado} error={formErrors.contrato} hint={isCooperado ? "Selecionado automaticamente — altere só se precisar." : "A entrega será conferida e lançada neste contrato."}>
            {isCooperado && contratosEntrega.length === 0 ? (
              <div className="rounded-xl border border-green-300 bg-green-50 px-4 py-3 flex items-start gap-3">
                <FileSignature size={22} className="text-green-700 shrink-0 mt-0.5" />
                <div>
                  <p className="font-semibold text-green-900">Contrato da cooperativa</p>
                  <p className="text-xs text-green-700 mt-1">
                    {catalogoContratosPronto
                      ? "Selecionado automaticamente. Envie a foto — o responsável confirma na conferência."
                      : "Carregando o contrato. Você já pode tirar e enviar a foto."}
                  </p>
                </div>
              </div>
            ) : contratosEntrega.length === 0 ? (
              <AlertBanner variant="warning">
                Nenhum contrato disponível. Cadastre itens com preço em Contratos e Preços.
              </AlertBanner>
            ) : contratosEntrega.length <= 1 ? (
              <div className="rounded-xl border border-green-300 bg-green-50 px-4 py-3 flex items-start gap-3">
                <FileSignature size={22} className="text-green-700 shrink-0 mt-0.5" />
                <div>
                  <p className="font-semibold text-green-900">
                    {contratoSelecionado ? getContratoLabel(contratoSelecionado) : "Contrato da cooperativa"}
                  </p>
                  <p className="text-xs text-green-700 mt-1">
                    Contrato publicado pelo responsável — selecionado automaticamente.
                  </p>
                </div>
              </div>
            ) : (
              <Select
                value={contratoInstId}
                onChange={(e) => {
                  setContratoInstId(e.target.value);
                  if (coopId && e.target.value) setInstituicaoPadraoId(coopId, e.target.value);
                  setFormErrors((prev) => ({ ...prev, contrato: undefined }));
                }}
              >
                {contratosEntrega.map((c) => (
                  <option key={c.id} value={c.id}>{getContratoLabel(c)}</option>
                ))}
              </Select>
            )}
          </FormField>
          <div className="border border-gray-200 rounded-xl p-4 space-y-3">
            <label className="flex items-start gap-3 cursor-pointer">
              <input
                type="checkbox"
                checked={usarEscolaAvulsa}
                onChange={(e) => {
                  setUsarEscolaAvulsa(e.target.checked);
                  if (!e.target.checked) {
                    setEscolaAvulsaNome("");
                    setFormErrors((p) => ({ ...p, escolaAvulsa: undefined }));
                  }
                }}
                className="mt-1 rounded border-gray-300 text-green-600 focus:ring-green-500"
              />
              <span>
                <span className="block text-sm font-medium text-gray-900">Entrega em outra escola</span>
                <span className="block text-xs text-gray-500 mt-0.5">
                  Opcional — use se a escola não estiver no contrato ou quiser informar o nome.
                </span>
              </span>
            </label>
            {usarEscolaAvulsa && (
              <FormField label="Nome da escola" required error={formErrors.escolaAvulsa}>
                <Input
                  value={escolaAvulsaNome}
                  onChange={(e) => {
                    setEscolaAvulsaNome(e.target.value);
                    setFormErrors((p) => ({ ...p, escolaAvulsa: undefined }));
                  }}
                  placeholder="Ex: EMEF Prof. Maria Silva"
                />
              </FormField>
            )}
          </div>
            </>
          )}
        </div>
      </Modal>
      )}

      {avulsoModal && (
      <Modal
        open={avulsoModal}
        onClose={() => setAvulsoModal(false)}
        title="Lançar entrega avulsa"
        size="xl"
        footer={
          <div className="flex flex-col-reverse sm:flex-row justify-end gap-2">
            <Button variant="secondary" onClick={() => setAvulsoModal(false)}>Cancelar</Button>
            <Button size="lg" onClick={handleLancarAvulso}>
              <CheckCircle size={18} /> Registrar entrega
            </Button>
          </div>
        }
      >
        <div className="space-y-4">
          <p className="text-sm text-gray-600">
            Para cooperados que não usam o app. Lance produtos e valores direto, sem foto de nota.
          </p>

          <FormField label="Cooperado" required error={avulsoErrors.cooperado} hint="Entrega vai para a ficha deste cooperado">
            <Select
              value={avulsoCooperadoId}
              onChange={(e) => {
                setAvulsoCooperadoId(e.target.value);
                setAvulsoErrors((p) => ({ ...p, cooperado: undefined }));
              }}
            >
              {cooperadosCoop.map((c) => (
                <option key={c.id} value={c.id}>{c.nomeCompleto}{c.avulso ? " (avulso)" : ""}</option>
              ))}
              <option value={NOVO_AVULSO}>+ Cadastrar nome avulso...</option>
            </Select>
            {avulsoCooperadoId === NOVO_AVULSO && (
              <Input
                className="mt-2"
                value={avulsoNovoNome}
                onChange={(e) => {
                  setAvulsoNovoNome(e.target.value);
                  setAvulsoErrors((p) => ({ ...p, cooperado: undefined }));
                }}
                placeholder="Nome do cooperado avulso"
              />
            )}
          </FormField>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <FormField label="Instituição" required error={avulsoErrors.instituicao}>
              <Select
                value={avulsoInstId}
                onChange={(e) => {
                  setAvulsoInstId(e.target.value);
                  setAvulsoErrors((p) => ({ ...p, instituicao: undefined }));
                }}
              >
                <option value="">Selecione...</option>
                {instituicoes.map((i) => (
                  <option key={i.id} value={i.id}>{i.nome}</option>
                ))}
              </Select>
            </FormField>
            <FormField label="Data da entrega">
              <Input
                type="date"
                value={avulsoDataEntrega}
                onChange={(e) => setAvulsoDataEntrega(e.target.value)}
              />
            </FormField>
          </div>

          <FormField label="Quem assinou na escola?" required error={avulsoErrors.assinatura}>
            <Input
              value={avulsoAssinatura}
              onChange={(e) => {
                setAvulsoAssinatura(e.target.value);
                setAvulsoErrors((p) => ({ ...p, assinatura: undefined }));
              }}
              placeholder="Nome de quem recebeu"
            />
          </FormField>

          {avulsoItens.length === 0 ? (
            <AlertBanner variant="warning">
              Esta instituição ainda não tem produtos.{" "}
              <Link href="/contratos" className="font-semibold underline">Cadastrar em Contratos</Link>
            </AlertBanner>
          ) : (
            <>
              {avulsoErrors.itens && <p className="text-sm text-red-600">{avulsoErrors.itens}</p>}
              <p className="text-sm font-semibold text-gray-800">
                Quantidades entregues — preços do contrato
              </p>
              <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
                Toque nas caixas amarelas abaixo e informe a quantidade de cada item.
              </p>
              <div className="space-y-3 max-h-64 overflow-y-auto">
                {avulsoItens.map((item, idx) => (
                  <div
                    key={item.produtoInstituicaoId}
                    className={cn(
                      "flex items-center gap-3 p-3 rounded-xl border-2",
                      item.quantidade > 0
                        ? "bg-green-50/70 border-green-200"
                        : "bg-white border-amber-200"
                    )}
                  >
                    <div className="flex-1 min-w-0">
                      <p className="font-medium text-sm text-gray-900">{item.produtoNome}</p>
                      <p className="text-xs text-gray-500">{formatCurrency(item.precoUnitario)} / {labelUnidade(item.unidade)}</p>
                    </div>
                    <div className="shrink-0 text-center">
                      <p className="text-[10px] font-bold uppercase tracking-wide text-amber-700 mb-1">Quantidade</p>
                      <Input
                        type="number"
                        min={0}
                        step="0.01"
                        inputMode="decimal"
                        aria-label={`Quantidade de ${item.produtoNome}`}
                        placeholder="0"
                        className={qtyInputClassName(item.quantidade > 0, "w-28")}
                        value={item.quantidade === 0 ? "" : item.quantidade}
                        onChange={(e) => {
                          const raw = e.target.value;
                          if (raw === "" || raw === ".") {
                            updateAvulsoQty(idx, 0);
                            return;
                          }
                          const qty = parseFloat(raw);
                          if (!Number.isNaN(qty)) updateAvulsoQty(idx, qty);
                        }}
                      />
                      <p className="text-[10px] font-medium text-gray-600 mt-1">{labelUnidade(item.unidade)}</p>
                    </div>
                  </div>
                ))}
              </div>
              <p className="text-right text-lg font-bold text-green-700">Total: {formatCurrency(avulsoTotais.liquido)}</p>
            </>
          )}
        </div>
      </Modal>
      )}

      {conferirModal && (
      <Modal open={conferirModal} onClose={fecharConferirModal} title={
        filaConferenciaTotal > 1
          ? `Conferir entrega (${filaConferenciaPos} de ${filaConferenciaTotal})`
          : "Conferir entrega"
      } size="full"
        footer={selectedNota && isNotaNaFilaConferenciaResponsavel(selectedNota.status) && check("notas_pedido", "approve") ? (
          <div className="flex flex-col sm:flex-row gap-2 justify-between">
            <Button variant="danger" onClick={() => { setMotivoRejeicao(""); setRejectModal(true); }} disabled={conferenciaTransicao || Boolean(lancamentoSequencia) || syncingForUi}>
              <XCircle size={18} /> Pedir correção
            </Button>
            <Button size="lg" onClick={handleLancarNota} disabled={conferenciaTransicao || Boolean(lancamentoSequencia) || syncingForUi}>
              <CheckCircle size={18} />
              {(() => {
                if (lancamentoSequencia) {
                  return `Lançando foto ${lancamentoSequencia.displayIdx + 1} de ${lancamentoSequencia.total}…`;
                }
                if (conferenciaTransicao) return "Carregando próxima entrega…";
                if (!selectedNota) return "Aprovar e lançar na ficha";
                const qtdFotosBtn = contarFotosEnviadasNota(selectedNota);
                const multiFotoBtn = qtdFotosBtn > 1;
                const ultimaFotoBtn = conferenciaFotoIdx >= qtdFotosBtn - 1;
                if (multiFotoBtn && conferenciaFotoSomenteLeitura && !ultimaFotoBtn) {
                  return "Próxima foto";
                }
                if (multiFotoBtn && !ultimaFotoBtn) {
                  return `Lançar foto ${conferenciaFotoIdx + 1} de ${qtdFotosBtn} e continuar`;
                }
                if (multiFotoBtn && ultimaFotoBtn) {
                  const faltaLancarUltima =
                    !fotosLancadasUi.has(conferenciaFotoIdx) && !conferenciaFotoSomenteLeitura;
                  if (faltaLancarUltima) {
                    return `Lançar foto ${conferenciaFotoIdx + 1} de ${qtdFotosBtn} e concluir`;
                  }
                  return filaConferenciaTotal > 1
                    ? `Concluir entrega · próxima (${filaConferenciaPos}/${filaConferenciaTotal})`
                    : "Concluir entrega (última foto)";
                }
                if (filaConferenciaTotal > 1) {
                  return `Aprovar e próxima (${filaConferenciaPos}/${filaConferenciaTotal})`;
                }
                return "Aprovar e lançar na ficha";
              })()}
            </Button>
          </div>
        ) : undefined}
      >
        <div className="relative">
        {conferenciaTransicao && (
          <div className="absolute inset-0 z-20 flex items-center justify-center bg-white/80 backdrop-blur-sm">
            <p className="text-sm font-medium text-gray-700">Carregando próxima entrega…</p>
          </div>
        )}
        {conferenciaRetomadaFichaMsg && (
          <AlertBanner variant="info" className="mb-3" onDismiss={() => setConferenciaRetomadaFichaMsg("")}>
            {conferenciaRetomadaFichaMsg}
          </AlertBanner>
        )}
        {selectedNota && data && (
          <div className="flex flex-col lg:flex-row h-[calc(100dvh-8.5rem)] max-h-[calc(100dvh-8.5rem)] min-h-0 overflow-hidden">
            <NotasPedidoConferirFotoPainel
              selectedNota={selectedNota}
              data={data}
              coopId={coopId}
              lancamentoSequencia={lancamentoSequencia}
              conferenciaFotoIdx={conferenciaFotoIdx}
              conferenciaFotoCarregando={conferenciaFotoCarregando}
              conferenciaFotoAtualUrl={conferenciaFotoAtualUrl}
              conferenciaFotoErro={conferenciaFotoErro}
              conferenciaTransicao={conferenciaTransicao}
              fotosLancadasUi={fotosLancadasUi}
              onAmpliarFoto={() => setConferenciaFotoAmpliada(true)}
              onFotoImgError={(idx) => {
                if (lancamentoSequencia) return;
                if (idx !== conferenciaFotoIdx) return;
                const key = conferenciaFotoCacheKey(selectedNota.id, idx);
                const prevUrl = conferenciaFotoCacheRef.current.get(key);
                conferenciaFotoCacheRef.current.delete(key);
                if (prevUrl?.startsWith("blob:")) {
                  try {
                    URL.revokeObjectURL(prevUrl);
                  } catch {
                    /* ignore */
                  }
                } else if (conferenciaFotoAtualUrl) revokePreviewUrl(conferenciaFotoAtualUrl);
                const cnpjInv =
                  selectedNota.cooperativaCnpj ??
                  (data && coopId ? getCooperativaCnpj(data, coopId) : undefined) ??
                  conferenciaCnpjRef.current;
                if (cnpjInv) invalidateConferenciaFotoBlobIfLoaded(cnpjInv, selectedNota.id, idx);
                const loadGen = conferenciaFotoLoadGenRef.current;
                void loadConferenciaFoto(selectedNota, idx).then((url) => {
                  if (url) return;
                  if (loadGen !== conferenciaFotoLoadGenRef.current) return;
                  if (idx !== conferenciaFotoIdx) return;
                  setConferenciaFotoErro(
                    "A foto não pôde ser exibida neste aparelho. Toque em «Tentar de novo»."
                  );
                  setConferenciaFotoAtualUrl(null);
                });
              }}
              onRetryFotoAtual={(idx) =>
                void loadConferenciaFoto(selectedNota, idx).then((url) => {
                  if (!url && !conferenciaFotoErro) {
                    setConferenciaFotoErro("Não foi possível carregar a foto da nuvem.");
                  }
                })
              }
              onRecarregarFotos={() => void tentarRecarregarFotosConferencia()}
              onIrParaFoto={irParaFotoConferencia}
            />

            <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-4 lg:p-6 space-y-4 bg-gray-50">
              {filaConferenciaTotal > 1 && (
                <AlertBanner variant="info" title={`Fila: ${filaConferenciaPos} de ${filaConferenciaTotal} entregas`}>
                  Ao aprovar, a próxima entrega abre aqui mesmo — sem fechar a tela — até lançar todas.
                </AlertBanner>
              )}
              {(() => {
                const qtdFotosModal = getFotosExibicaoNota(selectedNota).length;
                if (qtdFotosModal <= 1) return null;
                const idxModal = Math.min(conferenciaFotoIdx, qtdFotosModal - 1);
                return (
                  <AlertBanner variant="info" title={`${qtdFotosModal} fotos nesta entrega · foto ${idxModal + 1} de ${qtdFotosModal}`}>
                    {conferenciaFotoSomenteLeitura
                      ? "Esta foto já foi lançada na ficha. Avance para a próxima ou volte para conferir."
                      : "Preencha as quantidades desta foto e toque em «Lançar foto e continuar». A próxima foto abre com quantidades zeradas."}
                  </AlertBanner>
                );
              })()}
              {lancadoMsg && (
                <AlertBanner variant="success" onDismiss={() => setLancadoMsg("")}>
                  {lancadoMsg}
                </AlertBanner>
              )}

              <div className="rounded-xl border-2 border-teal-300 bg-teal-50/80 p-4 shadow-sm">
                <FormField
                  label="Número da nota"
                  hint="Opcional · sequência por cooperado (ex.: 15). Repetido para o mesmo cooperado bloqueia o lançamento."
                  error={conferirErrors.numeroNota}
                >
                  <Input
                    value={conferenciaNumeroNotaManual}
                    onChange={(e) => {
                      setConferenciaNumeroNotaManual(e.target.value);
                      setConferirErrors((prev) => ({ ...prev, numeroNota: undefined }));
                    }}
                    placeholder="Ex.: 15 ou 015"
                    inputMode="numeric"
                    autoComplete="off"
                    className="text-lg font-semibold"
                  />
                </FormField>
              </div>

              {isDivisaoEntregaHabilitada() ? (
                <>
              <FormField
                label="Dividir entre quantos cooperados?"
                hint="0 = um cooperado só · 2 a 5 = valor igual para cada um (incluindo quem enviou)"
              >
                <Select
                  value={conferenciaDivisaoQtd}
                  onChange={(e) => handleConferenciaDivisaoQtdChange(parseInt(e.target.value, 10) || 0)}
                >
                  <option value={0}>0 — não dividir</option>
                  <option value={1}>1 — um cooperado</option>
                  <option value={2}>2 cooperados</option>
                  <option value={3}>3 cooperados</option>
                  <option value={4}>4 cooperados</option>
                  <option value={5}>5 cooperados</option>
                </Select>
              </FormField>

              {conferenciaDivisaoQtd <= 1 ? (
                <FormField label="Cooperado" required hint="Quem receberá o valor na ficha">
                  <Select value={conferenciaCooperadoId} onChange={(e) => setConferenciaCooperadoId(e.target.value)}>
                    <option value="">Selecione...</option>
                    {cooperadosConferenciaOptions.map((c) => (
                      <option key={c.id} value={c.id}>{c.nomeCompleto}{c.avulso ? " (avulso)" : ""}</option>
                    ))}
                  </Select>
                  {cooperadoConferenciaAutoIdentificado && (
                    <p className="text-xs text-green-700 mt-1">
                      Identificado automaticamente pelo envio: {selectedNota.cooperadoNomeSnapshot}
                    </p>
                  )}
                  {cooperadosConferenciaOptions.length === 0 && (
                    <p className="text-xs text-amber-700 mt-1">Carregando cooperados da nuvem…</p>
                  )}
                </FormField>
              ) : null}

              {conferenciaDivisaoQtd >= 2 ? (
                <div className="rounded-xl border border-blue-200 bg-blue-50/60 p-4 space-y-3">
                  <p className="text-sm font-medium text-blue-900 flex items-center gap-2">
                    <Users size={16} />
                    Valor dividido igualmente entre {conferenciaDivisaoQtd} cooperados
                  </p>
                  {Array.from({ length: conferenciaDivisaoQtd }, (_, idx) => (
                    <FormField key={idx} label={`Cooperado ${idx + 1}`} required>
                      <Select
                        value={conferenciaDivisaoIds[idx] ?? ""}
                        onChange={(e) => setConferenciaDivisaoCooperado(idx, e.target.value)}
                      >
                        <option value="">Selecione...</option>
                        {cooperadosConferenciaOptions.map((c) => (
                          <option key={c.id} value={c.id}>{c.nomeCompleto}{c.avulso ? " (avulso)" : ""}</option>
                        ))}
                      </Select>
                    </FormField>
                  ))}
                  {conferenciaTotaisUi.liquido > 0 && (
                    <p className="text-xs text-blue-800">
                      Cada cooperado receberá cerca de{" "}
                      <strong>{formatCurrency(conferenciaTotaisUi.liquido / conferenciaDivisaoQtd)}</strong> nesta
                      entrega.
                    </p>
                  )}
                  {conferirErrors.divisao && (
                    <p className="text-sm text-red-600">{conferirErrors.divisao}</p>
                  )}
                </div>
              ) : null}
                </>
              ) : (
                <FormField label="Cooperado" required hint="Quem receberá o valor na ficha">
                  <Select value={conferenciaCooperadoId} onChange={(e) => setConferenciaCooperadoId(e.target.value)}>
                    <option value="">Selecione...</option>
                    {cooperadosConferenciaOptions.map((c) => (
                      <option key={c.id} value={c.id}>{c.nomeCompleto}{c.avulso ? " (avulso)" : ""}</option>
                    ))}
                  </Select>
                  {cooperadoConferenciaAutoIdentificado && (
                    <p className="text-xs text-green-700 mt-1">
                      Identificado automaticamente pelo envio: {selectedNota.cooperadoNomeSnapshot}
                    </p>
                  )}
                  {cooperadosConferenciaOptions.length === 0 && (
                    <p className="text-xs text-amber-700 mt-1">Carregando cooperados da nuvem…</p>
                  )}
                </FormField>
              )}

              <div className="rounded-xl border border-green-200 bg-white p-4">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="text-xs text-gray-500 uppercase tracking-wide">Contrato / instituição</p>
                    {!alterarInstConferencia ? (
                      <p className="font-semibold text-gray-900 mt-1">{conferenciaInstNome || "—"}</p>
                    ) : (
                      <div className="mt-2">
                        <Select value={conferenciaInstId} onChange={(e) => handleConferenciaInstChange(e.target.value)}>
                          {instituicoes.map((i) => (
                            <option key={i.id} value={i.id}>{i.nome}</option>
                          ))}
                        </Select>
                      </div>
                    )}
                  </div>
                  {!alterarInstConferencia && instituicoes.length > 1 && (
                    <Button type="button" variant="secondary" size="sm" onClick={() => setAlterarInstConferencia(true)}>
                      <Pencil size={14} /> Trocar
                    </Button>
                  )}
                </div>
              </div>

              {(selectedNota.escolaAvulsaNome || !selectedNota.instituicaoId) && (
                <FormField label="Nome da escola (avulso)" hint="Quando a entrega não está no contrato cadastrado">
                  <Input
                    value={conferenciaEscolaAvulsa}
                    onChange={(e) => setConferenciaEscolaAvulsa(e.target.value)}
                    placeholder="Digite o nome da escola"
                  />
                </FormField>
              )}

              <FormField label="Desconto cooperativa (%)">
                <Input
                  type="number"
                  min={0}
                  max={100}
                  step="0.5"
                  value={conferenciaDescontoPct}
                  onChange={(e) => setConferenciaDescontoPct(parseFloat(e.target.value) || 0)}
                  className="max-w-[120px]"
                />
              </FormField>

              <NotasPedidoConferirItensTable
                key={`${selectedNota.id}:${conferenciaFotoIdx}:${conferenciaInstId}`}
                selectedNota={selectedNota}
                conferenciaInstNome={conferenciaInstNome}
                conferenciaFotoSomenteLeitura={conferenciaFotoSomenteLeitura}
                conferenciaFotoIdx={conferenciaFotoIdx}
                conferenciaDescontoPct={conferenciaDescontoPct}
                conferenciaItens={conferenciaItens}
                conferenciaDraftKey={`${selectedNota.id}:${conferenciaFotoIdx}:${conferenciaInstId}`}
                conferirErrorsItens={conferirErrors.itens}
                onDraftLiveChange={handleConferenciaDraftLive}
                onDraftCommit={handleConferenciaDraftCommit}
              />
            </div>
          </div>
        )}
        </div>
        {conferenciaFotoAmpliada && conferenciaFotoAtualUrl && selectedNota && (
          <ConferenciaFotoLightbox
            open={conferenciaFotoAmpliada}
            items={[
              {
                src: conferenciaFotoAtualUrl,
                alt: `Pedido ${Math.min(conferenciaFotoIdx, Math.max(0, contarFotosEnviadasNota(selectedNota) - 1)) + 1}`,
              },
            ]}
            index={0}
            onClose={() => setConferenciaFotoAmpliada(false)}
            onIndexChange={() => {}}
          />
        )}
      </Modal>
      )}

      <PromptDialog
        open={rejectModal}
        onClose={() => setRejectModal(false)}
        title="Pedir correção ao cooperado"
        label="O que precisa ser corrigido?"
        placeholder="Explique de forma simples..."
        confirmLabel="Enviar ao cooperado"
        suggestions={REJEICAO_SUGESTOES}
        value={motivoRejeicao}
        onChange={setMotivoRejeicao}
        onConfirm={handleRejeitarNota}
      />

      {viewModal && (
      <Modal open={viewModal} onClose={fecharViewModal} title="Detalhes da entrega" size="md">
        {selectedNota && (
          <div className="space-y-4">
            <NotaStatusBadge status={selectedNota.status} />
            {isCooperado && (
              <NotaStatusTimeline status={selectedNota.status} valorLiquido={selectedNota.valorLiquido} />
            )}
            {isCooperado && (selectedNota.status === "conferida" || selectedNota.status === "pago") ? (
              <div className="space-y-3">
                <p className="text-sm text-gray-600">
                  Entrega aprovada · {formatMesReferencia(selectedNota.mesReferencia)}
                </p>
                <p className="text-sm"><strong>Escola:</strong> {getEscolaNotaLabel(selectedNota, data.instituicoes)}</p>
                <p className="text-sm"><strong>Data:</strong> {formatDate(selectedNota.dataEntrega)}</p>
                {selectedNota.valorLiquido > 0 && (
                  <p className="text-2xl font-bold text-green-700">{formatCurrency(selectedNota.valorLiquido)}</p>
                )}
                {selectedNota.status === "pago" && (
                  <p className="text-sm text-emerald-700 font-medium inline-flex items-center gap-1">
                    <CheckCircle size={16} /> Pagamento confirmado
                  </p>
                )}
              </div>
            ) : (
              <>
            {selectedNota.lancamentoDireto && (
              <p className="text-sm text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
                Lançamento avulso pela cooperativa, sem foto de nota.
              </p>
            )}
            {!isCooperado && (
              <p className="text-sm"><strong>Cooperado:</strong> {getCooperadoNome(data.cooperados, selectedNota.cooperadoId)}</p>
            )}
            <p className="text-sm"><strong>Escola:</strong> {getEscolaNotaLabel(selectedNota, data.instituicoes)}</p>
            <p className="text-sm"><strong>Data:</strong> {formatDate(selectedNota.dataEntrega)}</p>
            {selectedNota.assinaturaRecebedor && (
              <p className="text-sm"><strong>Assinatura:</strong> {selectedNota.assinaturaRecebedor}</p>
            )}
            {!isCooperado && selectedNota.itens.length > 0 && (
              <ul className="text-sm space-y-1 border rounded-lg p-3 bg-gray-50">
                {selectedNota.itens.map((item) => (
                  <li key={item.produtoInstituicaoId} className="flex justify-between gap-2">
                    <span>{item.produtoNome} ({item.quantidade} {labelUnidade(item.unidade)})</span>
                    <span className="font-medium">{formatCurrency(item.valorBruto)}</span>
                  </li>
                ))}
              </ul>
            )}
            {!isCooperado && selectedNota.valorLiquido > 0 && (
              <p className="text-right font-bold text-green-700">{formatCurrency(selectedNota.valorLiquido)}</p>
            )}
              </>
            )}
            {selectedNota.motivoRejeicao && (
              <AlertBanner variant="error" title="Motivo da correção">{selectedNota.motivoRejeicao}</AlertBanner>
            )}
            {(viewFotosCarregando || viewFotoUrls.length > 0) && (
              <div
                className={cn(
                  "grid gap-2",
                  viewFotoUrls.length > 1 ? "grid-cols-1 sm:grid-cols-2" : "grid-cols-1"
                )}
              >
                {viewFotosCarregando && viewFotoUrls.length === 0 ? (
                  <p className="text-sm text-gray-500 py-8 text-center">Carregando fotos da nuvem…</p>
                ) : (
                  viewFotoUrls.map((foto, i) => (
                    <div
                      key={i}
                      className="w-full min-h-[12rem] max-h-96 rounded-xl border border-gray-200 bg-gray-100 flex items-center justify-center p-2"
                    >
                      <NotaFotoImg
                        src={foto}
                        alt={`Pedido ${i + 1}`}
                        className={FOTO_ENTREGA_VIEW_MODAL_IMG}
                      />
                    </div>
                  ))
                )}
              </div>
            )}
            {isCooperado && selectedNota.status === "rejeitada" && (
              <div className="flex flex-col gap-2">
                {cooperadoPodeEnviarFotos ? (
                  <Button className="w-full" onClick={() => { setViewModal(false); openAnexar(selectedNota, { abrirCamera: true }); }}>
                    <RefreshCw size={18} /> Enviar de novo
                  </Button>
                ) : null}
                <Button className="w-full" variant="danger" onClick={() => solicitarExclusaoNota(selectedNota, false)}>
                  <Trash2 size={18} /> Excluir entrega
                </Button>
              </div>
            )}
            {isCooperado && selectedNota.status === "aguardando_conferencia" && (
              <Button className="w-full" variant="danger" onClick={() => solicitarExclusaoNota(selectedNota, false)}>
                <Trash2 size={18} /> Excluir entrega pendente
              </Button>
            )}
            {!isCooperado &&
              check("notas_pedido", "edit") &&
              coopId &&
              podeExcluirEntregaNota(data, selectedNota.id, coopId).ok && (
                <Button
                  className="w-full"
                  variant="danger"
                  onClick={() => solicitarExclusaoNota(selectedNota, true)}
                >
                  <Trash2 size={18} /> Excluir entrega
                </Button>
              )}
          </div>
        )}
      </Modal>
      )}

      <ConfirmDialog
        open={confirmDescartarRascunho}
        onClose={() => {
          if (!descartandoRascunho) setConfirmDescartarRascunho(false);
        }}
        title="Descartar entrega em andamento?"
        message="As fotos desta sessão serão apagadas neste aparelho e o rascunho na nuvem será removido. Você precisará fotografar de novo."
        confirmLabel="Descartar"
        onConfirm={descartarRascunhoEntrega}
        variant="danger"
        loading={descartandoRascunho}
      />

      <ConfirmDialog
        open={Boolean(excluirNotaTarget)}
        onClose={() => {
          if (!excluindo) {
            setExcluirNotaTarget(null);
            setExcluirComoResponsavel(false);
          }
        }}
        title={
          excluirComoResponsavel
            ? excluirNotaTarget?.status === "conferida"
              ? "Excluir entrega lançada?"
              : excluirNotaTarget?.status === "rejeitada"
                ? "Excluir entrega devolvida?"
                : "Excluir entrega pendente?"
            : excluirNotaTarget?.status === "rejeitada"
              ? "Excluir entrega devolvida?"
              : "Excluir entrega pendente?"
        }
        message={
          excluirComoResponsavel
            ? excluirNotaTarget?.status === "conferida"
              ? "A entrega será removida do histórico e o valor sai da ficha do cooperado (e dos demais, se houve divisão). Não pode ser desfeito."
              : excluirNotaTarget?.status === "rejeitada"
                ? "A entrega some da lista do cooperado e do responsável. O cooperado poderá enviar uma nova foto depois."
                : "A foto sai da fila de conferência e também desaparece para o cooperado. Esta ação não pode ser desfeita."
            : excluirNotaTarget?.status === "rejeitada"
              ? "A entrega com pedido de correção será removida da sua lista e também some para o responsável. Você poderá enviar uma nova foto depois."
              : "A foto será removida da sua lista e também desaparece para o responsável. Esta ação não pode ser desfeita."
        }
        confirmLabel="Sim, excluir"
        variant="danger"
        loading={excluindo}
        onConfirm={() => void handleExcluirPendente()}
      />
    </div>
  );
}
