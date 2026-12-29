"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Plus, TrendingUp, TrendingDown, Wallet, Send, FileText, Search, Download, Users, BookOpen, FolderOpen, FolderPlus } from "lucide-react";
import { useAppDataSnapshotForDomains } from "@/hooks/useAppData";
import { useCooperadoTabPanelActive } from "@/hooks/useCooperadoTabPanelActive";
import type { AppDataNotifyDomain } from "@/lib/performance/appDataDomainNotify";
import { useAuth } from "@/modules/auth/AuthProvider";
import { canUser } from "@/permissions";
import { secureApiFetch } from "@/lib/security/clientSession";
import { preservarLancamentosManuaisLivroCaixa, type OperacionalLivroCaixaSlice } from "@/services/livroCaixaPagamentoGuard";
import { resolveGestaoCooperativaId } from "@/utils/cooperativa";
import { PageHeader, Modal } from "@/components/ui/Table";
import { Button } from "@/components/ui/Button";
import { Input, Select, Textarea, FormField } from "@/components/ui/Form";
import { Card } from "@/components/ui/Card";
import { updateData, updateDataSafe, addAuditEntry, getData, getDataOperationalTruth, generateId } from "@/services/dataStore";
import { flushStaffGestaoLastGoodNow } from "@/lib/staff/staffGestaoSnapshotGuard";
import { resolveCooperativaCnpj } from "@/services/notaPedidoCloudService";
import { pushLivroCaixaToCloud } from "@/services/cooperativaSyncCloudService";
import { posProcessarIntegridadePagamentosCooperativa } from "@/services/pagamentoIntegridadeService";
import { useReconciliarLivroCaixaGestao } from "@/hooks/useReconciliarLivroCaixaGestao";
import {
  ensureControleAnualLivroCaixa,
  reconciliarLivroCaixaContabilCooperativa,
  confirmarEncerramentoAnoLivroCaixaContador,
  criarLancamentoManual,
  atualizarLancamentoManual,
  excluirLancamentoLivroCaixa,
  findLancamentosPorSequencia,
  formatNumeroSequenciaExibicao,
  getControleAnualLivroCaixa,
  isLancamentoManualEditavel,
  isLancamentoSemSequenciaLegado,
  lancamentosLivroCaixa,
  mesesLivroCaixa,
  mesReferenciaInicialLivroCaixa,
  inicioPeriodoLivroCaixaComHistorico,
  parseNumeroSequenciaInput,
  podeExcluirLancamentoLivroCaixa,
  resumoLivroCaixa,
  solicitarEncerramentoAnoLivroCaixa,
} from "@/services/livroCaixaService";
import { APP_BUILD_VERSION } from "@/lib/appBuildVersion";
import { ORIGENS_LANCAMENTO_MANUAL } from "@/lib/livro-caixa/lancamentoManual";
import {
  gerarRelatorioLivroCaixaPlanilhaHtml,
  gerarVolumeLivroCaixaHtml,
  type LivroCaixaRelatorioPlanilhaOpts,
} from "@/utils/livroCaixaRelatorioHtml";
import {
  buildPlanilhaLinhas,
  saldoCorridoFinalPlanilha,
  LIVRO_CAIXA_LINHAS_POR_PAGINA,
  lancamentosLivroCaixaPeriodo,
  saldoLivroCaixaAntesData,
  saldoLivroCaixaAntesMes,
} from "@/services/livroCaixaPlanilha";
import { LivroCaixaPlanilhaTable } from "@/components/livro-caixa/LivroCaixaPlanilhaTable";
import { LivroCaixaResumoCooperadosTable } from "@/components/livro-caixa/LivroCaixaResumoCooperadosTable";
import {
  calcularResumoLiquidoLivroCaixa,
  calcularResumoOperacionalLivroCaixa,
  calcularResumoPorCooperadoLivroCaixaCompleto,
} from "@/services/livroCaixaResumoCooperado";
import type { LivroCaixaLancamento } from "@/types";
import {
  cadastrarOrigemLivroCaixa,
  filtrarLancamentosPorPasta,
  LIVRO_CAIXA_ORIGEM_LABELS,
  listarOrigensCadastroCooperativa,
  listarPastasLivroCaixa,
  nomePastaLivroCaixa,
  pastaKeyDeLancamento,
  rotuloOrigemLancamento,
  type LivroCaixaPastaKey,
} from "@/lib/livro-caixa/livroCaixaOrigemPastas";
import { imprimirDocumentoHtml } from "@/utils/relatorioHtml";
import {
  buildLivroCaixaPacoteContabil,
  nomeZipPacoteContabil,
} from "@/services/livroCaixaExportContabil";
import { downloadLivroCaixaPacoteContabilZip } from "@/utils/livroCaixaExportDownload";
import { dataIsoCooperativa, formatCurrency, formatDate, formatMesReferencia, getCurrentMesReferencia } from "@/utils/format";
import type { LivroCaixaOrigem, LivroCaixaTipo, Action, Resource } from "@/types";

const LIVRO_CAIXA_DATA_DOMAINS: AppDataNotifyDomain[] = ["financeiro", "operacional"];

export default function LivroCaixaPage() {
  const data = useAppDataSnapshotForDomains(LIVRO_CAIXA_DATA_DOMAINS);
  const { user, accountUser } = useAuth();
  const permUser = accountUser ?? user;
  const router = useRouter();
  const coopId = resolveGestaoCooperativaId(accountUser ?? user, data);
  const tabActive = useCooperadoTabPanelActive("/livro-caixa");
  const [caixaConfirmado, setCaixaConfirmado] = useState<{
    coopId: string;
    dados: OperacionalLivroCaixaSlice;
  }>();
  const [revisaoCaixa, setRevisaoCaixa] = useState(0);
  const dataCaixaLastroRef = useRef<ReturnType<typeof reconciliarLivroCaixaContabilCooperativa> | null>(
    null
  );

  const check = (resource: Resource, action: Action) => {
    if (!permUser) return false;
    return canUser(permUser, resource, action);
  };
  const [mes, setMes] = useState(getCurrentMesReferencia());
  const [modalOpen, setModalOpen] = useState(false);
  const [tipo, setTipo] = useState<LivroCaixaTipo>("credito");
  const [valor, setValor] = useState("");
  const [historico, setHistorico] = useState("");
  const [dataLanc, setDataLanc] = useState(() => dataIsoCooperativa());
  const [origem, setOrigem] = useState<string>("credito_avulso");
  const [cadastroOrigemOpen, setCadastroOrigemOpen] = useState(false);
  const [novaOrigemNome, setNovaOrigemNome] = useState("");
  const [publicando, setPublicando] = useState(false);
  const publicandoRef = useRef(false);
  const publicacaoPendenteRef = useRef<{ alteracaoLocal?: string } | null>(null);
  const novoLancamentoId = useRef<string | null>(null);
  const [feedbackCaixa, setFeedbackCaixa] = useState("");
  const [editing, setEditing] = useState<LivroCaixaLancamento | null>(null);
  const [exclusao, setExclusao] = useState<LivroCaixaLancamento | null>(null);
  const [buscaSequencia, setBuscaSequencia] = useState("");
  const lancamentoParaExibir = useRef<string | null>(null);
  const [destaqueSeqId, setDestaqueSeqId] = useState<string | null>(null);
  const hojeIso = dataIsoCooperativa();
  const inicioMesIso = `${hojeIso.slice(0, 8)}01`;
  const [modoVisualizacao, setModoVisualizacao] = useState<"mes" | "periodo">("periodo");
  const [paginaPlanilha, setPaginaPlanilha] = useState(1);
  const [filtroDeManual, setFiltroDe] = useState<string | null>(null);
  const [filtroAteManual, setFiltroAte] = useState<string | null>(null);
  const [saldoBancoTexto, setSaldoBancoTexto] = useState("");
  const [relatorioModo, setRelatorioModo] = useState<LivroCaixaRelatorioPlanilhaOpts["modo"]>("periodo");
  const [dataRelatorio, setDataRelatorio] = useState(hojeIso);
  const [relatorioDe, setRelatorioDe] = useState(inicioMesIso);
  const [relatorioAte, setRelatorioAte] = useState(hojeIso);
  const [incluirFichaRelatorio, setIncluirFichaRelatorio] = useState(false);
  const [incluirSobrasRelatorio, setIncluirSobrasRelatorio] = useState(false);
  const [incluirAbertosRelatorio, setIncluirAbertosRelatorio] = useState(false);
  const [exportandoContabil, setExportandoContabil] = useState(false);
  const [somenteMesAbertoRelatorio, setSomenteMesAbertoRelatorio] = useState(false);
  const [encBackupOk, setEncBackupOk] = useState(false);
  const [encRelatoriosOk, setEncRelatoriosOk] = useState(false);
  const [abaLivro, setAbaLivro] = useState<"livro" | "resumo-cooperado" | LivroCaixaPastaKey>("livro");

  const resetForm = () => {
    setTipo("credito");
    setValor("");
    setHistorico("");
    setDataLanc(dataIsoCooperativa());
    setOrigem("credito_avulso");
    setEditing(null);
  };

  const resolverOrigemForm = (): { origem: LivroCaixaOrigem; origemCadastroId?: string } => {
    if (origem.startsWith("cad:")) {
      return { origem: "origem_cadastrada", origemCadastroId: origem.slice(4) };
    }
    return { origem: origem as LivroCaixaOrigem };
  };

  const openNovo = () => {
    resetForm();
    setFeedbackCaixa("");
    novoLancamentoId.current = generateId("lc");
    setModalOpen(true);
  };

  const openEditar = (l: LivroCaixaLancamento) => {
    setFeedbackCaixa("");
    setEditing(l);
    setTipo(l.tipo);
    setValor(String(l.valor));
    setHistorico(l.historico);
    setDataLanc(l.data);
    setOrigem(l.origemCadastroId ? `cad:${l.origemCadastroId}` : l.origem);
    setModalOpen(true);
  };

  useEffect(() => {
    if (permUser && !check("livro_caixa", "view")) router.replace("/dashboard");
  }, [permUser, router]);

  useReconciliarLivroCaixaGestao(coopId, Boolean(coopId && tabActive));

  useEffect(() => {
    if (!tabActive || !coopId || !permUser || !canUser(permUser, "livro_caixa", "view")) return;
    const controller = new AbortController();
    void (async () => {
      const cnpj = await resolveCooperativaCnpj(getDataOperationalTruth(), coopId, permUser);
      if (!cnpj || controller.signal.aborted) return;
      const response = await secureApiFetch(
        "/api/cooperativa-sync?section=livro-caixa&cnpj=" + encodeURIComponent(cnpj),
        { signal: controller.signal, cache: "no-store" },
      );
      if (!response.ok) return;
      const dados: OperacionalLivroCaixaSlice = await response.json();
      if (!controller.signal.aborted) setCaixaConfirmado({ coopId, dados });
    })().catch(() => {});
    return () => controller.abort();
  }, [coopId, permUser, revisaoCaixa, tabActive]);

  const dataCaixa = useMemo(() => {
    if (!data || !coopId) return null;
    if (!tabActive && dataCaixaLastroRef.current) return dataCaixaLastroRef.current;
    const base = caixaConfirmado?.coopId === coopId
      ? preservarLancamentosManuaisLivroCaixa(caixaConfirmado.dados, data)
      : data;
    const next = reconciliarLivroCaixaContabilCooperativa(
      posProcessarIntegridadePagamentosCooperativa(base, { reconciliarLivroCaixa: false }),
      coopId
    );
    dataCaixaLastroRef.current = next;
    return next;
  }, [data, coopId, tabActive, caixaConfirmado]);

  const fimPeriodoPadrao = useMemo(() => {
    if (!dataCaixa || !coopId) return hojeIso;
    return lancamentosLivroCaixa(dataCaixa, coopId).reduce(
      (fim, lancamento) => lancamento.data > fim ? lancamento.data : fim,
      hojeIso
    );
  }, [dataCaixa, coopId, hojeIso]);
  const filtroAte = filtroAteManual ?? fimPeriodoPadrao;
  const inicioPeriodoPadrao = useMemo(
    () => dataCaixa && coopId ? inicioPeriodoLivroCaixaComHistorico(dataCaixa, coopId) : null,
    [dataCaixa, coopId]
  );
  const filtroDe = filtroDeManual ?? inicioPeriodoPadrao ?? inicioMesIso;

  useEffect(() => {
    setPaginaPlanilha(1);
  }, [mes, modoVisualizacao, filtroDe, filtroAte, abaLivro]);

  const meses = useMemo(
    () => (dataCaixa && coopId ? mesesLivroCaixa(dataCaixa, coopId) : [getCurrentMesReferencia()]),
    [dataCaixa, coopId]
  );
  const resumoMes = useMemo(
    () =>
      dataCaixa && coopId
        ? resumoLivroCaixa(dataCaixa, coopId, mes)
        : { saldo: 0, saldoCaixaEfetivo: 0, totalCreditos: 0, totalDebitos: 0, totalCreditosRetencao: 0, lancamentos: [] },
    [dataCaixa, coopId, mes]
  );
  const lancamentosVisao = useMemo(() => {
    if (!dataCaixa || !coopId) return [];
    if (modoVisualizacao === "periodo") {
      return lancamentosLivroCaixaPeriodo(dataCaixa, coopId, filtroDe, filtroAte);
    }
    return resumoMes.lancamentos;
  }, [dataCaixa, coopId, modoVisualizacao, filtroDe, filtroAte, resumoMes.lancamentos]);

  const resumoOperacional = useMemo(
    () => calcularResumoOperacionalLivroCaixa(lancamentosVisao),
    [lancamentosVisao]
  );
  const inicioCaixa = modoVisualizacao === "mes" ? `${mes}-01` : filtroDe;
  const fimCaixa = modoVisualizacao === "mes" ? `${mes}-31` : filtroAte;
  const resumoLiquido = useMemo(() => {
    if (!dataCaixa || !coopId) return calcularResumoLiquidoLivroCaixa([], [], inicioCaixa, fimCaixa);
    return calcularResumoLiquidoLivroCaixa(
      dataCaixa.pagamentosCooperado, lancamentosLivroCaixa(dataCaixa, coopId), inicioCaixa, fimCaixa
    );
  }, [dataCaixa, coopId, inicioCaixa, fimCaixa]);
  const saldoBancoNormalizado = saldoBancoTexto.trim();
  const saldoBanco = /^-?(?:\d+(?:[.,]\d{1,2})?|\d{1,3}(?:\.\d{3})+,\d{1,2})$/.test(saldoBancoNormalizado)
    ? Number(saldoBancoNormalizado.includes(",") ? saldoBancoNormalizado.replace(/\./g, "").replace(",", ".") : saldoBancoNormalizado)
    : NaN;
  const temSaldoBanco = Number.isSafeInteger(Math.round(saldoBanco * 100));
  const diferencaBanco = (Math.round(resumoLiquido.saldo * 100) - Math.round(saldoBanco * 100)) / 100;

  const resumoPorCooperado = useMemo(() => {
    if (!dataCaixa || !coopId) return [];
    return calcularResumoPorCooperadoLivroCaixaCompleto(dataCaixa, lancamentosVisao, coopId);
  }, [dataCaixa, coopId, lancamentosVisao]);

  const saldoInicialMes = useMemo(
    () => (dataCaixa && coopId ? saldoLivroCaixaAntesMes(dataCaixa, coopId, mes) : 0),
    [dataCaixa, coopId, mes]
  );

  const saldoInicialVisao = useMemo(() => {
    if (!dataCaixa || !coopId) return 0;
    if (modoVisualizacao === "periodo") return saldoLivroCaixaAntesData(dataCaixa, coopId, filtroDe);
    return saldoInicialMes;
  }, [dataCaixa, coopId, modoVisualizacao, filtroDe, saldoInicialMes]);

  const planilhaLinhas = useMemo(
    () => buildPlanilhaLinhas(lancamentosVisao, saldoInicialVisao),
    [lancamentosVisao, saldoInicialVisao]
  );

  const pastasOrigem = useMemo(
    () => (dataCaixa && coopId ? listarPastasLivroCaixa(dataCaixa, coopId, lancamentosVisao) : []),
    [dataCaixa, coopId, lancamentosVisao]
  );
  const pastaAtiva = abaLivro !== "livro" && abaLivro !== "resumo-cooperado" ? abaLivro : null;
  const pastaAceitaLancamentoManual = pastaAtiva?.startsWith("cad:") ||
    ORIGENS_LANCAMENTO_MANUAL.some((origem) => pastaAtiva === `sys:${origem}`);
  const origensCadastro = useMemo(
    () => (dataCaixa && coopId ? listarOrigensCadastroCooperativa(dataCaixa, coopId) : []),
    [dataCaixa, coopId]
  );
  const lancamentosPasta = useMemo(
    () => filtrarLancamentosPorPasta(lancamentosVisao, pastaAtiva),
    [lancamentosVisao, pastaAtiva]
  );
  const planilhaPasta = useMemo(
    () => buildPlanilhaLinhas(lancamentosPasta, 0),
    [lancamentosPasta]
  );

  useEffect(() => {
    const id = lancamentoParaExibir.current;
    if (!id) return;
    const index = planilhaPasta.findIndex(({ lancamento }) => lancamento.id === id);
    if (index < 0) return;
    lancamentoParaExibir.current = null;
    setPaginaPlanilha(Math.floor(index / LIVRO_CAIXA_LINHAS_POR_PAGINA) + 1);
  }, [planilhaPasta]);

  const saldoFinalMes = useMemo(() => {
    if (planilhaLinhas.length) return saldoCorridoFinalPlanilha(planilhaLinhas, saldoInicialVisao);
    return modoVisualizacao === "periodo" ? saldoInicialVisao : saldoInicialMes;
  }, [planilhaLinhas, saldoInicialMes, saldoInicialVisao, modoVisualizacao]);

  const controleAnual = useMemo(
    () => (dataCaixa && coopId ? getControleAnualLivroCaixa(dataCaixa, coopId) : undefined),
    [dataCaixa, coopId]
  );

  useEffect(() => {
    if (!dataCaixa || !coopId) return;
    if (resumoMes.lancamentos.length > 0) return;
    const preferido = mesReferenciaInicialLivroCaixa(dataCaixa, coopId);
    if (preferido !== mes) setMes(preferido);
  }, [dataCaixa, coopId, mes, resumoMes.lancamentos.length]);

  if (!permUser) return null;
  if (!data || !coopId) {
    return (
      <div className="max-w-6xl space-y-6">
        <PageHeader title="Livro caixa" subtitle="Abrindo o livro da cooperativa…" />
      </div>
    );
  }

  const coopNome = data.cooperativas.find((c) => c.id === coopId)?.nome ?? "Cooperativa";
  const isContador = permUser.role === "contador";
  const podeEncerrarResponsavel =
    permUser.role === "admin" || permUser.role === "tesoureiro" || permUser.role === "responsavel";

  const canEdit = check("livro_caixa", "create");
  const canEditLancamento = check("livro_caixa", "edit");
  const canDeleteLancamento = check("livro_caixa", "delete");

  const salvarLancamento = () => {
    if (editing ? !canEditLancamento : !canEdit) return;
    const texto = valor.trim();
    const formatoValido = /^\d+(?:[.,]\d{1,2})?$/.test(texto) || /^\d{1,3}(?:\.\d{3})+,\d{1,2}$/.test(texto);
    const v = Number(texto.includes(",") ? texto.replace(/\./g, "").replace(",", ".") : texto);
    if (!formatoValido || !Number.isSafeInteger(Math.round(v * 100)) || v <= 0 || !historico.trim() || !dataLanc) {
      setFeedbackCaixa("Informe um valor válido, a data e o histórico.");
      return;
    }

    const id = editing?.id ?? novoLancamentoId.current;
    if (!id) return;
    let alterado = false;
    const saved = updateDataSafe((d) => {
      if (editing) {
        const orig = resolverOrigemForm();
        const next = atualizarLancamentoManual(d, coopId, editing.id, {
          tipo,
          valor: v,
          historico,
          data: dataLanc,
          origem: orig.origem,
          origemCadastroId: orig.origemCadastroId,
        });
        if (next === d) return d;
        alterado = true;
        return addAuditEntry(next, {
          entityType: "financeiro",
          entityId: editing.id,
          action: "editar",
          userId: permUser.id,
          userName: permUser.name,
          changes: `Livro caixa · ${tipo} ${formatCurrency(v)} · ${historico.trim().slice(0, 80)}`,
        });
      } else {
        const orig = resolverOrigemForm();
        const next = criarLancamentoManual(d, coopId, tipo, v, historico, {
          id,
          data: dataLanc,
          origem: orig.origem,
          origemCadastroId: orig.origemCadastroId,
          responsavel: permUser.name,
        });
        if (next === d) return d;
        alterado = true;
        return addAuditEntry(next, {
          entityType: "financeiro",
          entityId: id,
          action: "criar",
          userId: permUser.id,
          userName: permUser.name,
          changes: `Livro caixa · ${tipo} ${formatCurrency(v)}`,
        });
      }
    });
    const salvo = saved.ok && alterado ? saved.data.livroCaixa?.find((l) => l.id === id) : undefined;
    if (!salvo) {
      setFeedbackCaixa(saved.ok ? "Este lançamento já foi registrado ou não está disponível para edição." : saved.error);
      return;
    }

    novoLancamentoId.current = null;
    lancamentoParaExibir.current = salvo.id;
    setDestaqueSeqId(salvo.id);
    setAbaLivro(pastaKeyDeLancamento(salvo));
    if (modoVisualizacao === "mes") {
      setMes(salvo.mesReferencia);
    } else {
      if (salvo.data < filtroDe) setFiltroDe(salvo.data);
      if (salvo.data > filtroAte) setFiltroAte(salvo.data);
    }
    setModalOpen(false);
    resetForm();
    flushStaffGestaoLastGoodNow(getDataOperationalTruth());
    void publicar({ alteracaoLocal: "Lançamento salvo neste aparelho." });
  };

  const salvarNovaOrigem = () => {
    const nome = novaOrigemNome.trim();
    if (!nome || !canEdit || publicandoRef.current) return;
    const existente = origensCadastro.find((o) => o.nome.toLowerCase() === nome.toLowerCase());
    if (existente) {
      setOrigem(`cad:${existente.id}`);
      setAbaLivro(`cad:${existente.id}`);
      setNovaOrigemNome("");
      setCadastroOrigemOpen(false);
      return;
    }
    const id = generateId("lc-orig");
    updateData((d) => {
      const next = cadastrarOrigemLivroCaixa(d, { id, cooperativaId: coopId, nome });
      if (next === d) return d;
      return addAuditEntry(next, {
        entityType: "financeiro",
        entityId: id,
        action: "criar",
        userId: permUser.id,
        userName: permUser.name,
        changes: `Livro caixa · origem cadastrada · ${nome}`,
      });
    });
    setOrigem(`cad:${id}`);
    setAbaLivro(`cad:${id}`);
    setNovaOrigemNome("");
    setCadastroOrigemOpen(false);
    flushStaffGestaoLastGoodNow(getDataOperationalTruth());
    void publicar({ alteracaoLocal: "Origem cadastrada neste aparelho." });
  };

  const excluirLancamento = (l: LivroCaixaLancamento) => {
    if (!canDeleteLancamento || !podeExcluirLancamentoLivroCaixa(l)) return;
    setFeedbackCaixa("");
    setExclusao(l);
  };

  const confirmarExclusao = () => {
    const l = exclusao;
    if (!l || !canDeleteLancamento || !podeExcluirLancamentoLivroCaixa(l)) return;
    if (publicandoRef.current) {
      setFeedbackCaixa("Aguarde a sincronização terminar e tente excluir novamente.");
      return;
    }
    let excluido = false;
    const saved = updateDataSafe((d) => {
      const next = excluirLancamentoLivroCaixa(d, coopId, l.id, l);
      if (next === d) return d;
      excluido = true;
      return addAuditEntry(next, {
        entityType: "financeiro",
        entityId: l.id,
        action: "excluir",
        userId: permUser.id,
        userName: permUser.name,
        changes: `Livro caixa removido · ${l.historico.slice(0, 80)}`,
      });
    });
    if (!saved.ok || !excluido) {
      setFeedbackCaixa(saved.ok ? "O lançamento não está mais disponível para exclusão." : saved.error);
      return;
    }
    setExclusao(null);
    flushStaffGestaoLastGoodNow(getDataOperationalTruth());
    void publicar({ alteracaoLocal: "Lançamento excluído neste aparelho." });
  };

  const irParaSequencia = () => {
    const n = parseNumeroSequenciaInput(buscaSequencia);
    if (n == null) {
      alert("Informe um número de sequência válido (ex.: 1, 01 ou 10).");
      return;
    }
    const linhas = findLancamentosPorSequencia(data, coopId, n, controleAnual?.anoLivro);
    if (linhas.length === 0) {
      alert(`Nenhum lançamento com sequência ${n} no ano ${controleAnual?.anoLivro ?? "—"}.`);
      return;
    }
    const principal =
      linhas.find((l) => isLancamentoManualEditavel(l)) ??
      linhas.find((l) => l.origem === "pagamento_cooperado") ??
      linhas[0];
    if (principal.mesReferencia !== mes) setMes(principal.mesReferencia);
    const de =
      modoVisualizacao === "periodo" && principal.data >= filtroDe ? filtroDe : principal.data;
    const ate =
      modoVisualizacao === "periodo" && principal.data <= filtroAte ? filtroAte : principal.data;
    const deAjustado = principal.data < de ? principal.data : de;
    const ateAjustado = principal.data > ate ? principal.data : ate;
    if (modoVisualizacao !== "periodo" || deAjustado !== filtroDe || ateAjustado !== filtroAte) {
      setModoVisualizacao("periodo");
      setFiltroDe(deAjustado);
      setFiltroAte(ateAjustado);
    }
    const base = dataCaixa ?? getData();
    const visao = lancamentosLivroCaixaPeriodo(base, coopId, deAjustado, ateAjustado);
    const linhasCalc = buildPlanilhaLinhas(visao, saldoLivroCaixaAntesData(base, coopId, deAjustado));
    const idx = linhasCalc.findIndex((row) => row.lancamento.id === principal.id);
    if (idx >= 0) {
      setPaginaPlanilha(Math.floor(idx / LIVRO_CAIXA_LINHAS_POR_PAGINA) + 1);
    }
    setDestaqueSeqId(principal.id);
    if (isLancamentoManualEditavel(principal) && canEditLancamento) {
      openEditar(principal);
    } else {
      alert(
        `Sequência ${formatNumeroSequenciaExibicao(n)} · ${linhas.length} linha(s). Lançamento automático — somente leitura.`
      );
    }
  };

  const relatorioOptsAtual = (): LivroCaixaRelatorioPlanilhaOpts => {
    const base: LivroCaixaRelatorioPlanilhaOpts =
      relatorioModo === "dia"
        ? {
            modo: "dia",
            dataIso: dataRelatorio,
            incluirExtratoFicha: incluirFichaRelatorio,
            incluirSobrasPerdas: incluirSobrasRelatorio,
            mesSobrasPerdas: mes,
            incluirValoresEmAberto: incluirAbertosRelatorio,
          }
        : relatorioModo === "periodo"
          ? {
              modo: "periodo",
              dataDe: relatorioDe,
              dataAte: relatorioAte,
              incluirSobrasPerdas: incluirSobrasRelatorio,
              mesSobrasPerdas: mes,
              incluirValoresEmAberto: incluirAbertosRelatorio,
            }
          : {
              modo: "mes",
              mesReferencia: mes,
              somenteMesEmAberto: somenteMesAbertoRelatorio,
              incluirSobrasPerdas: incluirSobrasRelatorio,
              mesSobrasPerdas: mes,
              incluirValoresEmAberto: incluirAbertosRelatorio,
            };
    return pastaAtiva ? { ...base, pastaOrigem: pastaAtiva } : base;
  };

  const imprimirRelatorio = () => {
    if (!dataCaixa) return;
    const opts = pastaAtiva ? {
      ...relatorioOptsAtual(),
      modo: modoVisualizacao,
      mesReferencia: mes,
      dataDe: filtroDe,
      dataAte: filtroAte,
      somenteMesEmAberto: false,
    } : relatorioOptsAtual();
    const html = gerarRelatorioLivroCaixaPlanilhaHtml(dataCaixa, coopId, coopNome, opts);
    imprimirDocumentoHtml(html);
  };

  const imprimirVolumeCompleto = () => {
    if (!dataCaixa || !coopId) return;
    const janela = window.open("", "_blank");
    if (!janela) {
      setFeedbackCaixa("Permita a abertura de uma nova janela para imprimir o volume completo.");
      return;
    }
    janela.document.write(gerarVolumeLivroCaixaHtml(dataCaixa, coopId, coopNome));
    janela.document.close();
  };

  const exportarPacoteContabil = async () => {
    if (!dataCaixa || !coopId) return;
    setExportandoContabil(true);
    try {
      const opts = relatorioOptsAtual();
      const cnpj =
        data.cooperativas.find((c) => c.id === coopId)?.cnpj?.trim() ||
        (await resolveCooperativaCnpj(dataCaixa, coopId, permUser)) ||
        "";
      const pacote = buildLivroCaixaPacoteContabil(dataCaixa, coopId, coopNome, cnpj, opts);
      const slug = pacote.periodoLabel.replace(/[^\dA-Za-z]+/g, "_").slice(0, 48);
      await downloadLivroCaixaPacoteContabilZip(pacote, nomeZipPacoteContabil(cnpj, slug));
    } catch (e) {
      console.error(e);
      alert("Não foi possível gerar o pacote contábil. Tente novamente.");
    } finally {
      setExportandoContabil(false);
    }
  };

  const solicitarEncerramento = () => {
    if (!podeEncerrarResponsavel || !controleAnual) return;
    if (!encBackupOk || !encRelatoriosOk) {
      alert("Marque backup e relatórios impressos antes de solicitar o encerramento.");
      return;
    }
    if (
      !confirm(
        `Solicitar encerramento do livro caixa ${controleAnual.anoLivro}? O contador precisará confirmar no app para reiniciar a sequência em ${controleAnual.anoLivro + 1}.`
      )
    ) {
      return;
    }
    updateData((d) => {
      const next = solicitarEncerramentoAnoLivroCaixa(d, coopId, permUser, {
        anoEncerrado: controleAnual.anoLivro,
        backupConfirmado: encBackupOk,
        relatoriosImpressosConfirmados: encRelatoriosOk,
      });
      if (next === d) return d;
      return addAuditEntry(next, {
        entityType: "financeiro",
        entityId: coopId,
        action: "editar",
        userId: permUser.id,
        userName: permUser.name,
        changes: `Livro caixa · encerramento ${controleAnual.anoLivro} solicitado (aguarda contador)`,
      });
    });
  };

  const confirmarEncerramentoContador = () => {
    if (!isContador || !controleAnual?.encerramentoPendente) return;
    const p = controleAnual.encerramentoPendente;
    if (
      !confirm(
        `Confirmar encerramento do ano ${p.anoEncerrado}? Próximo livro: ano ${p.novoAnoLivro}, sequência reinicia em 1.`
      )
    ) {
      return;
    }
    updateData((d) => {
      const next = confirmarEncerramentoAnoLivroCaixaContador(d, coopId, permUser);
      if (next === d) return d;
      return addAuditEntry(next, {
        entityType: "financeiro",
        entityId: coopId,
        action: "aprovar",
        userId: permUser.id,
        userName: permUser.name,
        changes: `Livro caixa · ano ${p.anoEncerrado} encerrado · contador confirmou`,
      });
    });
  };

  const publicar = async (opts: { alteracaoLocal?: string } = {}) => {
    publicacaoPendenteRef.current = opts;
    setFeedbackCaixa(opts.alteracaoLocal ? `${opts.alteracaoLocal} Sincronizando…` : "Sincronizando Livro Caixa…");
    if (publicandoRef.current) return;
    publicandoRef.current = true;
    setPublicando(true);
    try {
      while (publicacaoPendenteRef.current) {
        const pendente = publicacaoPendenteRef.current;
        publicacaoPendenteRef.current = null;
        try {
          const cnpj = await resolveCooperativaCnpj(getDataOperationalTruth(), coopId, permUser);
          if (!cnpj) throw new Error("Não foi possível identificar a cooperativa.");
          await pushLivroCaixaToCloud(cnpj, coopId);
          setRevisaoCaixa((revisao) => revisao + 1);
          if (!publicacaoPendenteRef.current) setFeedbackCaixa("Livro Caixa sincronizado.");
        } catch (error) {
          if (publicacaoPendenteRef.current) continue;
          const detalhe = error instanceof Error ? error.message : "Falha de conexão.";
          setFeedbackCaixa(`${pendente.alteracaoLocal ? pendente.alteracaoLocal + " " : ""}A nuvem não confirmou a atualização. Use Sincronizar. ${detalhe}`);
        }
      }
    } finally {
      publicandoRef.current = false;
      setPublicando(false);
    }
  };

  return (
    <div className="max-w-6xl space-y-6">
      <PageHeader
        title="Livro caixa"
        subtitle={
          controleAnual
            ? `Ano-livro ${controleAnual.anoLivro} · próximo nº ${controleAnual.proximoSequencia} · v${APP_BUILD_VERSION}`
            : `Movimentos automáticos e avulsos · v${APP_BUILD_VERSION}`
        }
        action={
          canEdit && (
            <div className="flex gap-2">
              <Button variant="secondary" onClick={() => void publicar()} disabled={publicando}>
                <Send size={16} /> {publicando ? "Enviando…" : "Sincronizar"}
              </Button>
              <Button onClick={openNovo}>
                <Plus size={16} /> Lançamento
              </Button>
            </div>
          )
        }
      />
      {feedbackCaixa && !modalOpen && <p role="status" className="rounded-lg border bg-white px-4 py-3 text-sm">{feedbackCaixa}</p>}

      <Card title="Período da visão">
        <div className="flex flex-col sm:flex-row sm:items-end gap-4">
          <FormField label="Exibir totais e cooperados">
            <Select
              value={modoVisualizacao}
              onChange={(e) => setModoVisualizacao(e.target.value as "mes" | "periodo")}
              className="max-w-xs"
            >
              <option value="mes">Mês de referência</option>
              <option value="periodo">Data início e fim</option>
            </Select>
          </FormField>
          {modoVisualizacao === "mes" ? (
            <FormField label="Mês">
              <Select value={mes} onChange={(e) => setMes(e.target.value)} className="max-w-xs">
                {meses.map((m) => (
                  <option key={m} value={m}>{formatMesReferencia(m)}</option>
                ))}
              </Select>
            </FormField>
          ) : (
            <div className="grid grid-cols-2 gap-3 flex-1 max-w-md">
              <FormField label="Início">
                <Input type="date" value={filtroDe} onChange={(e) => setFiltroDe(e.target.value || null)} />
              </FormField>
              <FormField label="Fim">
                <Input type="date" value={filtroAte} onChange={(e) => setFiltroAte(e.target.value || null)} />
              </FormField>
            </div>
          )}
          <Button type="button" variant="secondary" onClick={() => {
            setModoVisualizacao("periodo");
            setFiltroDe(null);
            setFiltroAte(null);
            setAbaLivro("livro");
          }}>
            Ver todo o histórico
          </Button>
        </div>
        <p className="text-xs text-gray-500 mt-3">
          O resumo de caixa usa a data do movimento e o valor líquido dos pagamentos. Brutos e retenções aparecem no detalhamento contábil.
        </p>
      </Card>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="rounded-2xl border border-green-200 bg-green-50/90 p-5 shadow-sm">
          <TrendingUp size={22} className="text-green-700 mb-2" />
          <p className="text-sm text-green-800 font-medium">Entradas de caixa no período</p>
          <p className="text-3xl font-bold text-green-900 mt-1">{formatCurrency(resumoLiquido.totalCreditos)}</p>
        </div>
        <div className="rounded-2xl border border-red-200 bg-red-50/90 p-5 shadow-sm">
          <TrendingDown size={22} className="text-red-700 mb-2" />
          <p className="text-sm text-red-800 font-medium">Saídas de caixa no período</p>
          <p className="text-3xl font-bold text-red-900 mt-1">{formatCurrency(resumoLiquido.totalDebitos)}</p>
        </div>
        <div className="rounded-2xl bg-gradient-to-br from-slate-700 to-slate-900 text-white p-5 shadow-lg">
          <Wallet size={24} className="opacity-90 mb-2" />
          <p className="text-slate-200 text-sm">Saldo líquido do Livro Caixa</p>
          <p className="text-3xl font-bold mt-1">{formatCurrency(resumoLiquido.saldo)}</p>
          <p className="text-xs text-slate-300 mt-2">
            Saldo acumulado até o fim do período, incluindo o saldo anterior.
          </p>
        </div>
      </div>

      <Card title="Comparar com o Sicredi">
        <FormField label="Saldo do extrato no fim do período (R$)">
          <Input inputMode="decimal" value={saldoBancoTexto} onChange={(e) => setSaldoBancoTexto(e.target.value)} placeholder="0,00" className="max-w-xs" />
        </FormField>
        {temSaldoBanco && (
          <p className="mt-2 text-sm" role="status">
            {diferencaBanco === 0
              ? "O saldo líquido confere com o saldo informado."
              : `Diferença a conciliar: ${formatCurrency(Math.abs(diferencaBanco))} ${diferencaBanco > 0 ? "acima" : "abaixo"} do saldo informado.`}
          </p>
        )}
        {resumoLiquido.pagamentosSemLiquido > 0 && (
          <p className="mt-2 text-sm text-amber-800">
            Há {resumoLiquido.pagamentosSemLiquido} pagamento(s) sem valor líquido vinculado. O resumo usa o débito registrado para esses movimentos.
          </p>
        )}
      </Card>

      <details className="rounded-lg border bg-white px-4 py-3 text-sm">
        <summary className="cursor-pointer font-semibold">Detalhamento contábil do período</summary>
        <div className="mt-2 space-y-1">
          <p>Créditos contábeis {formatCurrency(resumoOperacional.totalCreditos)}</p>
          <p>Débitos contábeis {formatCurrency(resumoOperacional.totalDebitos)}</p>
          <p>Saldo contábil acumulado {formatCurrency(saldoFinalMes)}</p>
          {modoVisualizacao === "periodo" && (
            <p>Diferença entre o saldo contábil e o líquido {formatCurrency(saldoFinalMes - resumoLiquido.saldo)}</p>
          )}
        </div>
      </details>

      <div className="flex flex-wrap gap-2 border-b border-gray-200" role="tablist" aria-label="Seções do livro caixa">
        <button
          type="button"
          role="tab"
          aria-selected={abaLivro === "livro"}
          onClick={() => setAbaLivro("livro")}
          className={`px-4 py-2.5 text-sm font-medium border-b-2 -mb-px flex items-center gap-2 ${
            abaLivro === "livro"
              ? "border-green-600 text-green-700"
              : "border-transparent text-gray-500 hover:text-gray-700"
          }`}
        >
          <BookOpen size={16} /> Livro
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={abaLivro === "resumo-cooperado"}
          onClick={() => setAbaLivro("resumo-cooperado")}
          className={`px-4 py-2.5 text-sm font-medium border-b-2 -mb-px flex items-center gap-2 ${
            abaLivro === "resumo-cooperado"
              ? "border-green-600 text-green-700"
              : "border-transparent text-gray-500 hover:text-gray-700"
          }`}
        >
          <Users size={16} /> Resumo por cooperado
        </button>
        {pastasOrigem.map((pasta) => (
          <button
            key={pasta.key}
            type="button"
            role="tab"
            aria-selected={abaLivro === pasta.key}
            onClick={() => setAbaLivro(pasta.key)}
            className={`px-4 py-2.5 text-sm font-medium border-b-2 -mb-px flex items-center gap-2 ${
              abaLivro === pasta.key
                ? "border-green-600 text-green-700"
                : "border-transparent text-gray-500 hover:text-gray-700"
            }`}
          >
            <FolderOpen size={16} /> {pasta.nome}
            <span className="text-xs tabular-nums text-gray-400">{pasta.quantidade}</span>
          </button>
        ))}
      </div>

      {abaLivro === "resumo-cooperado" && (
        <Card title="Resumo por cooperado">
          <p className="text-xs text-gray-500 mb-4">
            Bruto, taxa, mensalidade, outros descontos e o PIX líquido no período escolhido acima.
          </p>
          <LivroCaixaResumoCooperadosTable linhas={resumoPorCooperado} />
        </Card>
      )}

      {pastaAtiva && dataCaixa && (
        <Card
          title={`Pasta · ${nomePastaLivroCaixa(dataCaixa, coopId, pastaAtiva)}`}
        >
          <p className="text-sm text-gray-600 mb-4">
            Estes lançamentos também estão no livro completo. A pasta junta só a origem escolhida no
            lançamento.
          </p>
          <div className="flex flex-wrap gap-2 mb-4">
            <Button type="button" variant="secondary" onClick={imprimirRelatorio}>
              <FileText size={16} /> Imprimir esta pasta
            </Button>
            {canEdit && pastaAceitaLancamentoManual && (
              <Button
                type="button"
                onClick={() => {
                  if (!pastaAtiva) return;
                  openNovo();
                  if (pastaAtiva === "sys:debito_avulso") setTipo("debito");
                  if (pastaAtiva.startsWith("cad:")) setOrigem(pastaAtiva);
                  else {
                    const origemPasta = pastaAtiva.slice(4);
                    setOrigem(origemPasta);
                    if (origemPasta === "debito_avulso") setTipo("debito");
                  }
                  setModalOpen(true);
                }}
              >
                <Plus size={16} /> Lançar nesta origem
              </Button>
            )}
          </div>
          <LivroCaixaPlanilhaTable
            linhas={planilhaPasta}
            saldoInicial={0}
            destaqueId={destaqueSeqId}
            onEditar={openEditar}
            onExcluir={excluirLancamento}
            canEdit={canEditLancamento}
            canDelete={canDeleteLancamento}
            rotuloOrigem={(l) => rotuloOrigemLancamento(l, origensCadastro)}
            emptyMessage="Nenhum lançamento nesta origem no período. Lance com esta origem ou amplie as datas."
            pagina={paginaPlanilha}
            onPaginaChange={setPaginaPlanilha}
          />
        </Card>
      )}

      {abaLivro === "livro" && (
      <>
      {canEdit && (
        <Card title="Cadastrar origem do lançamento">
          <p className="text-sm text-gray-600 mb-3">
            Cada origem vira uma pasta. Ao lançar, o valor entra no livro e na pasta da origem
            escolhida.
          </p>
          {cadastroOrigemOpen ? (
            <div className="flex flex-col sm:flex-row sm:items-end gap-3">
              <div className="flex-1">
                <FormField label="Nome da origem">
                  <Input
                    value={novaOrigemNome}
                    onChange={(e) => setNovaOrigemNome(e.target.value)}
                    placeholder="Ex.: Combustível, PNAE escola X, Repasse extra"
                  />
                </FormField>
              </div>
              <div className="flex gap-2">
                <Button type="button" onClick={salvarNovaOrigem} disabled={!novaOrigemNome.trim()}>
                  <FolderPlus size={16} /> Salvar origem
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => {
                    setCadastroOrigemOpen(false);
                    setNovaOrigemNome("");
                  }}
                >
                  Cancelar
                </Button>
              </div>
            </div>
          ) : (
            <Button type="button" variant="secondary" onClick={() => setCadastroOrigemOpen(true)}>
              <FolderPlus size={16} /> Nova origem
            </Button>
          )}
          {origensCadastro.length > 0 && (
            <p className="text-xs text-gray-500 mt-3">
              Origens cadastradas: {origensCadastro.map((o) => o.nome).join(" · ")}
            </p>
          )}
        </Card>
      )}
      <Card title="Conferência rápida">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="space-y-3">
            <FormField label="Ir para sequência" hint="Aceita 1, 01, 010… Avulsos abrem para editar; automáticos só leitura.">
              <div className="flex gap-2">
                <Input
                  value={buscaSequencia}
                  onChange={(e) => setBuscaSequencia(e.target.value)}
                  placeholder="Nº"
                  className="max-w-[120px]"
                />
                <Button type="button" variant="secondary" onClick={irParaSequencia}>
                  <Search size={16} /> Localizar
                </Button>
              </div>
            </FormField>
          </div>
          <div className="space-y-3">
            <FormField label="Emissão do relatório (PDF / ZIP)">
              <Select
                value={relatorioModo}
                onChange={(e) => setRelatorioModo(e.target.value as LivroCaixaRelatorioPlanilhaOpts["modo"])}
              >
                <option value="periodo">Intervalo — data início e fim</option>
                <option value="mes">Planilha do mês selecionado</option>
                <option value="dia">Um dia</option>
              </Select>
            </FormField>
            {relatorioModo === "periodo" && (
              <Button
                type="button"
                variant="secondary"
                className="text-xs"
                onClick={() => {
                  setRelatorioDe(filtroDe);
                  setRelatorioAte(filtroAte);
                }}
              >
                Usar mesmo período da visão acima
              </Button>
            )}
            {relatorioModo === "dia" && (
              <FormField label="Data">
                <Input type="date" value={dataRelatorio} onChange={(e) => setDataRelatorio(e.target.value)} />
              </FormField>
            )}
            {relatorioModo === "periodo" && (
              <div className="grid grid-cols-2 gap-2">
                <FormField label="De">
                  <Input type="date" value={relatorioDe} onChange={(e) => setRelatorioDe(e.target.value)} />
                </FormField>
                <FormField label="Até">
                  <Input type="date" value={relatorioAte} onChange={(e) => setRelatorioAte(e.target.value)} />
                </FormField>
              </div>
            )}
            {relatorioModo === "mes" && (
              <label className="flex items-center gap-2 text-sm text-gray-700">
                <input
                  type="checkbox"
                  checked={somenteMesAbertoRelatorio}
                  onChange={(e) => setSomenteMesAbertoRelatorio(e.target.checked)}
                />
                Filtrar só lançamentos do mês em aberto (operacional)
              </label>
            )}
            {relatorioModo === "dia" && (
              <label className="flex items-center gap-2 text-sm text-gray-700">
                <input
                  type="checkbox"
                  checked={incluirFichaRelatorio}
                  onChange={(e) => setIncluirFichaRelatorio(e.target.checked)}
                />
                Incluir extrato da ficha (pagamentos do dia)
              </label>
            )}
            <label className="flex items-center gap-2 text-sm text-gray-700">
              <input
                type="checkbox"
                checked={incluirSobrasRelatorio}
                onChange={(e) => setIncluirSobrasRelatorio(e.target.checked)}
              />
              Incluir sobras e perdas do mês
            </label>
            <label className="flex items-center gap-2 text-sm text-gray-700">
              <input
                type="checkbox"
                checked={incluirAbertosRelatorio}
                onChange={(e) => setIncluirAbertosRelatorio(e.target.checked)}
              />
              Incluir valores em aberto (a pagar cooperados, todos os meses)
            </label>
            <div className="flex flex-wrap gap-2">
              <Button type="button" onClick={imprimirVolumeCompleto}>
                <FileText size={16} /> Imprimir volume completo
              </Button>
              <Button type="button" variant="secondary" onClick={imprimirRelatorio}>
                <FileText size={16} /> Gerar PDF / imprimir
              </Button>
              <Button
                type="button"
                variant="secondary"
                disabled={exportandoContabil}
                onClick={() => void exportarPacoteContabil()}
              >
                <Download size={16} />
                {exportandoContabil ? "Gerando ZIP…" : "Exportar pacote contábil (ZIP)"}
              </Button>
            </div>
            <p className="text-xs text-gray-500">
              O ZIP contém 7 planilhas CSV (CAPA, livro caixa, eventos de pagamento, retenções/HB, conciliação,
              pendências e mapeamento de contas) para o contador.
            </p>
          </div>
        </div>
      </Card>

      {(podeEncerrarResponsavel || isContador) && controleAnual && (
        <Card title={`Encerramento anual · ${controleAnual.anoLivro}`}>
          {controleAnual.encerramentoPendente ? (
            <div className="space-y-3 text-sm">
              <p>
                Encerramento solicitado por <strong>{controleAnual.encerramentoPendente.responsavelNome}</strong> em{" "}
                {formatDate(controleAnual.encerramentoPendente.responsavelConfirmadoEm.split("T")[0])}. Aguardando
                confirmação do contador.
              </p>
              {isContador && (
                <Button onClick={confirmarEncerramentoContador}>Confirmar encerramento (contador)</Button>
              )}
            </div>
          ) : podeEncerrarResponsavel ? (
            <div className="space-y-3 text-sm">
              <p>Após backup e impressão dos relatórios, solicite o encerramento. O contador confirma no app para reiniciar a sequência.</p>
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={encBackupOk} onChange={(e) => setEncBackupOk(e.target.checked)} />
                Backup realizado
              </label>
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={encRelatoriosOk} onChange={(e) => setEncRelatoriosOk(e.target.checked)} />
                Relatórios necessários impressos/exportados
              </label>
              <Button variant="secondary" onClick={solicitarEncerramento}>
                Solicitar encerramento do ano
              </Button>
            </div>
          ) : (
            <p className="text-sm text-gray-500">Nenhum encerramento pendente.</p>
          )}
        </Card>
      )}

      <Card
        title={
          modoVisualizacao === "periodo"
            ? `Livro caixa · ${formatDate(filtroDe)} a ${formatDate(filtroAte)}`
            : `Livro caixa · ${formatMesReferencia(mes)}`
        }
      >
        <p className="text-xs text-gray-500 mb-4 max-w-3xl">
          Ano-livro {controleAnual?.anoLivro ?? "—"} · sequência por evento. Cada PIX confirmado na ficha corrida gera
          débito (pagamento) e créditos de taxa/mensalidade/descontos na mesma sequência. Use Anterior/Próxima quando houver
          muitas linhas.
        </p>
        <LivroCaixaPlanilhaTable
          linhas={planilhaLinhas}
          saldoInicial={saldoInicialVisao}
          destaqueId={destaqueSeqId}
          onEditar={openEditar}
          onExcluir={excluirLancamento}
          canEdit={canEditLancamento}
          canDelete={canDeleteLancamento}
          rotuloOrigem={(l) => rotuloOrigemLancamento(l, origensCadastro)}
          emptyMessage="Nenhum lançamento neste período. Amplie o intervalo de datas ou confira se o PIX está confirmado na ficha."
          pagina={paginaPlanilha}
          onPaginaChange={setPaginaPlanilha}
        />
      </Card>
      </>
      )}

      <Modal open={!!exclusao} onClose={() => setExclusao(null)} title="Excluir lançamento">
        {exclusao && (
          <div className="space-y-4">
            <p className="text-sm text-gray-700">{exclusao.historico}</p>
            <p className="text-lg font-bold">{formatCurrency(exclusao.valor)}</p>
            <p className="text-sm text-gray-600">Confirme a exclusão deste lançamento do livro e da pasta correspondente.</p>
            {publicando && <p role="status" className="text-sm text-amber-700">Aguardando a sincronização atual terminar.</p>}
            {feedbackCaixa && <p role="status" className="text-sm text-gray-700">{feedbackCaixa}</p>}
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setExclusao(null)}>Cancelar</Button>
              <Button variant="danger" disabled={publicando} onClick={confirmarExclusao}>Excluir lançamento</Button>
            </div>
          </div>
        )}
      </Modal>

      <Modal
        open={modalOpen}
        onClose={() => {
          setModalOpen(false);
          resetForm();
        }}
        title={editing ? `Editar lançamento · nº ${formatNumeroSequenciaExibicao(editing.numeroSequencia)}` : "Novo lançamento"}
        size="md"
      >
        {feedbackCaixa && <p role="status" className="mb-4 text-sm text-red-700">{feedbackCaixa}</p>}
        <div className="space-y-4">
          <FormField label="Tipo">
            <Select
              value={tipo}
              onChange={(e) => {
                const t = e.target.value as LivroCaixaTipo;
                setTipo(t);
                if (origem.startsWith("cad:") || origem === "prestacao_contas" || origem === "outro") return;
                setOrigem(t === "credito" ? "credito_avulso" : "debito_avulso");
              }}
            >
              <option value="credito">Crédito (entrada)</option>
              <option value="debito">Débito (saída)</option>
            </Select>
          </FormField>
          <FormField label="Origem" hint="O lançamento vai para o livro e para a pasta desta origem.">
            <Select value={origem} onChange={(e) => setOrigem(e.target.value)}>
              {origensCadastro.length > 0 && (
                <optgroup label="Origens cadastradas">
                  {origensCadastro.map((o) => (
                    <option key={o.id} value={`cad:${o.id}`}>
                      {o.nome}
                    </option>
                  ))}
                </optgroup>
              )}
              <optgroup label={tipo === "credito" ? "Entradas" : "Saídas"}>
                {tipo === "credito" ? (
                  <>
                    <option value="credito_avulso">{LIVRO_CAIXA_ORIGEM_LABELS.credito_avulso}</option>
                    <option value="pnae">{LIVRO_CAIXA_ORIGEM_LABELS.pnae}</option>
                    <option value="prestacao_contas">{LIVRO_CAIXA_ORIGEM_LABELS.prestacao_contas}</option>
                    <option value="outro">{LIVRO_CAIXA_ORIGEM_LABELS.outro}</option>
                  </>
                ) : (
                  <>
                    <option value="debito_avulso">{LIVRO_CAIXA_ORIGEM_LABELS.debito_avulso}</option>
                    <option value="prestacao_contas">{LIVRO_CAIXA_ORIGEM_LABELS.prestacao_contas}</option>
                    <option value="outro">{LIVRO_CAIXA_ORIGEM_LABELS.outro}</option>
                  </>
                )}
              </optgroup>
            </Select>
          </FormField>
          <div className="grid grid-cols-2 gap-3">
            <FormField label="Valor (R$)" required>
              <Input type="number" step="0.01" min={0} value={valor} onChange={(e) => setValor(e.target.value)} />
            </FormField>
            <FormField label="Data">
              <Input type="date" value={dataLanc} onChange={(e) => setDataLanc(e.target.value)} />
            </FormField>
          </div>
          <FormField label="Histórico" required>
            <Textarea value={historico} onChange={(e) => setHistorico(e.target.value)} rows={3} placeholder="Ex: Repasse PNAE contrato escola X" />
          </FormField>
        </div>
        <div className="flex justify-end gap-2 mt-6">
          <Button
            variant="secondary"
            onClick={() => {
              setModalOpen(false);
              resetForm();
            }}
          >
            Cancelar
          </Button>
          <Button onClick={salvarLancamento}>{editing ? "Salvar alterações" : "Salvar"}</Button>
        </div>
      </Modal>
    </div>
  );
}
