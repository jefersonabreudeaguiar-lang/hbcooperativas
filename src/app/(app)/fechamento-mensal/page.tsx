"use client";

import { useState, useMemo, useEffect } from "react";
import { useSearchParams } from "next/navigation";
import { CheckCircle, Lock, FileCheck, Download, Printer, FileText, ShieldCheck } from "lucide-react";
import Link from "next/link";
import { useAppData } from "@/hooks/useAppData";
import { usePermissions } from "@/hooks/usePermissions";
import { getUserCooperativaId, normalizeCnpj } from "@/utils/cooperativa";
import { PageHeader, DataTable } from "@/components/ui/Table";
import { Button } from "@/components/ui/Button";
import { Card, StatCard } from "@/components/ui/Card";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { updateData, addAuditEntry } from "@/services/dataStore";
import { secureApiFetch } from "@/lib/security/clientSession";
import { requestAppSync } from "@/services/syncRequest";
import { calcularFechamentoMensal, listMesesComLancamentos } from "@/services/bicLeituraCentralGestao";
import { calcularFechamentoMensalLive } from "@/services/bicLeituraCentralGestao";
import { capturarSnapshotFechamento, getSnapshotFechamentoMes } from "@/services/fechamentoSnapshotService";
import {
  baixarDocumento,
  gerarRelatorioFechamentoHtml,
  imprimirDocumentoHtml,
  nomeArquivoRelatorio,
} from "@/utils/relatorioHtml";
import { ModalEmitirRelatorio } from "@/components/relatorios/ModalEmitirRelatorio";
import type { EmissorRelatorio } from "@/types";
import { formatCurrency, formatDate, formatMesReferencia, getCurrentMesReferencia } from "@/utils/format";
import type { FechamentoMensal } from "@/types";
import { hrefRelatorio } from "@/utils/relatorioRoutes";

export default function FechamentoMensalPage() {
  const data = useAppData();
  const { check, user } = usePermissions();
  const searchParams = useSearchParams();
  const coopId = user && data ? getUserCooperativaId(user, data) : undefined;
  const cnpj = normalizeCnpj(data?.cooperativas.find((coop) => coop.id === coopId)?.cnpj ?? "");
  const [selectedMes, setSelectedMes] = useState(getCurrentMesReferencia());
  const [modalEmissao, setModalEmissao] = useState<"pdf" | "print" | null>(null);

  useEffect(() => {
    const q = searchParams.get("mes");
    if (q) setSelectedMes(q);
  }, [searchParams]);

  const fechamentoUrl = cnpj.length === 14
    ? `/api/fechamento-mensal?cnpj=${cnpj}&mes=${selectedMes}`
    : "";
  const [loadedUrl, setLoadedUrl] = useState("");
  const [saving, setSaving] = useState(false);
  const [syncError, setSyncError] = useState("");
  const [cloudRecord, setCloudRecord] = useState<FechamentoMensal | null>(null);

  useEffect(() => {
    if (!fechamentoUrl) return;
    let cancelled = false;
    setSyncError("");
    void (async () => {
      try {
        const response = await secureApiFetch(fechamentoUrl, { cache: "no-store" });
        if (!response.ok) throw new Error();
        const { fechamento } = await response.json() as { fechamento: FechamentoMensal | null };
        if (cancelled) return;
        if (fechamento) {
          updateData((current) => ({
            ...current,
            fechamentos: [...current.fechamentos.filter((item) => item.mesReferencia !== fechamento.mesReferencia), fechamento],
          }));
        }
        setCloudRecord(fechamento);
        setLoadedUrl(fechamentoUrl);
      } catch {
        if (!cancelled) setSyncError("Não foi possível carregar o fechamento. Atualize a página para tentar novamente.");
      }
    })();
    return () => { cancelled = true; };
  }, [fechamentoUrl]);

  const meses = useMemo(() => {
    if (!data) return [getCurrentMesReferencia()];
    return listMesesComLancamentos(data);
  }, [data]);

  if (!data || !user) return null;

  const fechamento = data.fechamentos.find((f) => f.mesReferencia === selectedMes);
  const snapshot = coopId ? getSnapshotFechamentoMes(data, coopId, selectedMes) : undefined;
  const calculoLive = calcularFechamentoMensalLive(selectedMes, data);
  const calculo = calcularFechamentoMensal(selectedMes, data);
  const isBloqueado = fechamento?.bloqueado ?? false;

  const emitirDocumento = (emissor: EmissorRelatorio) => {
    const html = gerarRelatorioFechamentoHtml(data, selectedMes, fechamento, emissor);
    if (modalEmissao === "print") {
      imprimirDocumentoHtml(html);
    } else {
      void baixarDocumento(html, nomeArquivoRelatorio("fechamento", selectedMes));
    }
    setModalEmissao(null);
  };

  const exportarDocumento = () => {
    if (!check("fechamento", "export")) return;
    setModalEmissao("pdf");
  };

  const imprimir = () => {
    if (!check("fechamento", "export")) return;
    setModalEmissao("print");
  };

  const saveFechamento = async (action: "edit" | "approve") => {
    if (saving || loadedUrl !== fechamentoUrl || !fechamentoUrl) return;
    const revisao = cloudRecord?.updatedAt;
    setSyncError("");
    setSaving(true);
    try {
      const response = await secureApiFetch(fechamentoUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(action === "approve" ? { action, revisao } : {
          action,
          totais: {
            totalVendas: calculo.totalVendas ?? 0,
            totalPagamentos: calculo.totalPagamentos ?? 0,
            totalMensalidades: calculo.totalMensalidades ?? 0,
            totalCotas: calculo.totalCotas ?? 0,
            totalDescontos: calculo.totalDescontos ?? 0,
            saldoCooperativa: calculo.saldoCooperativa ?? 0,
          },
        }),
      });
      const result = await response.json();
      if (!response.ok || !result.fechamento) {
        setSyncError(result.error ?? "Não foi possível salvar o fechamento.");
        return;
      }
      const record: FechamentoMensal = result.fechamento;
      const approved = record.status === "aprovado";
      updateData((current) => {
        let next = {
          ...current,
          fechamentos: [...current.fechamentos.filter((item) => item.mesReferencia !== record.mesReferencia), record],
        };
        if (approved && action === "approve") {
          next.financeiro = next.financeiro.map((item) => item.mesReferencia === record.mesReferencia
            ? { ...item, status: "aprovado" } : item);
          if (coopId) next = capturarSnapshotFechamento(next, coopId, record.mesReferencia, user);
        }
        return addAuditEntry(next, {
          entityType: "fechamento", entityId: record.id,
          action: approved ? "aprovar" : "editar",
          userId: user.id, userName: user.name,
          changes: approved ? undefined : "Revisado com dados dos lançamentos",
        });
      });
      setCloudRecord(record);
      if (approved) requestAppSync();
    } catch {
      setSyncError("Não foi possível confirmar a gravação. Atualize a página e confira o status.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div>
      <PageHeader
        title="Fechamento Mensal"
        subtitle="Totais calculados automaticamente a partir das entregas e pagamentos do mês"
        action={
          check("fechamento", "export") ? (
            <div className="flex flex-wrap gap-2">
              <Button variant="secondary" size="sm" onClick={exportarDocumento}>
                <Download size={16} /> PDF
              </Button>
              <Button size="sm" onClick={imprimir}>
                <Printer size={16} /> Imprimir
              </Button>
            </div>
          ) : undefined
        }
      />

      <div className="flex gap-2 mb-6 flex-wrap">
        {meses.map((m) => (
          <Button
            key={m}
            variant={selectedMes === m ? "primary" : "secondary"}
            size="sm"
            onClick={() => setSelectedMes(m)}
          >
            {formatMesReferencia(m)}
          </Button>
        ))}
      </div>

      {isBloqueado && (
        <div className="flex items-center gap-2 p-4 mb-6 bg-red-50 border border-red-200 rounded-xl text-red-700">
          <Lock size={20} />
          <span className="text-sm font-medium">Este mês está bloqueado para edição.</span>
        </div>
      )}

      <p className="text-sm text-gray-600 mb-4 flex flex-wrap items-center gap-x-4 gap-y-2">
        <span className="flex items-center gap-2">
          <FileText size={16} className="text-green-700" />
          {calculoLive.qtdEntregas} entrega(s) · {calculoLive.qtdCooperadosPagos} pagamento(s) confirmado(s) ·{" "}
          {calculoLive.qtdCooperadosAPagar} cooperado(s) a pagar
        </span>
        <Link href={hrefRelatorio("fechamento_mensal", { mes: selectedMes })} className="text-green-700 font-medium text-sm">
          Ver em Relatórios →
        </Link>
      </p>

      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4 mb-6">
        <StatCard title="Total Vendas" value={formatCurrency(calculo.totalVendas ?? 0)} />
        <StatCard title="Total Pagamentos" value={formatCurrency(calculo.totalPagamentos ?? 0)} variant="success" />
        <StatCard title="Mensalidades" value={formatCurrency(calculo.totalMensalidades ?? 0)} />
        <StatCard title="Cotas" value={formatCurrency(calculo.totalCotas ?? 0)} />
        <StatCard title="Descontos" value={formatCurrency(calculo.totalDescontos ?? 0)} variant="warning" />
        <StatCard title="Saldo Cooperativa" value={formatCurrency(calculo.saldoCooperativa ?? 0)} variant="gold" />
      </div>

      <Card title={`Cooperados · ${formatMesReferencia(selectedMes)}`} className="mb-6">
        <DataTable
          data={calculoLive.linhasCooperado}
          keyField="cooperadoId"
          columns={[
            { key: "nome", label: "Cooperado", render: (l) => l.cooperadoNome },
            { key: "entregas", label: "Entregas" },
            { key: "bruto", label: "Bruto", render: (l) => formatCurrency(l.valorBruto) },
            { key: "pagar", label: "A pagar", render: (l) => formatCurrency(l.aPagar) },
            { key: "pago", label: "Pago", render: (l) => formatCurrency(l.pago) },
            {
              key: "status",
              label: "Situação",
              render: (l) => (
                <StatusBadge
                  status={
                    l.statusPagamento === "pago"
                      ? "pago"
                      : l.statusPagamento === "pendente"
                        ? "pendente"
                        : l.statusPagamento === "aguardando_assinatura"
                          ? "aguardando_conferencia"
                          : "inativo"
                  }
                />
              ),
            },
          ]}
          emptyMessage="Nenhum lançamento neste mês."
        />
      </Card>

      <Card title="Status do Fechamento" className="mb-6">
        {syncError && <p role="alert" className="mb-3 text-sm text-red-700">{syncError}</p>}
        <div className="flex items-center justify-between flex-wrap gap-4">
          <div className="flex items-center gap-3 flex-wrap">
            <StatusBadge status={fechamento?.status ?? "rascunho"} />
            {fechamento?.revisadoPor && (
              <span className="text-sm text-gray-500">Revisado por: {fechamento.revisadoPor}</span>
            )}
            {fechamento?.aprovadoPor && (
              <span className="text-sm text-gray-500">Aprovado por: {fechamento.aprovadoPor}</span>
            )}
            {snapshot && (
              <span className="text-sm text-green-700 flex items-center gap-1">
                <ShieldCheck size={14} /> Snapshot {snapshot.contentHash}
              </span>
            )}
          </div>
          <div className="flex gap-2 flex-wrap">
            {check("fechamento", "edit") && !isBloqueado && (
              <Button onClick={() => void saveFechamento("edit")} disabled={saving || loadedUrl !== fechamentoUrl} variant="secondary">
                <FileCheck size={18} /> Revisar e salvar
              </Button>
            )}
            {check("fechamento", "approve") && loadedUrl === fechamentoUrl && cloudRecord?.status === "revisado" && !isBloqueado && (
              <Button onClick={() => void saveFechamento("approve")} disabled={saving} variant="gold">
                <CheckCircle size={18} /> Aprovar Fechamento
              </Button>
            )}
          </div>
        </div>
      </Card>

      <Card title="Histórico de Auditoria">
        <DataTable
          data={data.auditLog.filter((a) => a.entityType === "fechamento").slice(0, 10)}
          keyField="id"
          columns={[
            { key: "timestamp", label: "Data", render: (a) => formatDate(a.timestamp) },
            { key: "userName", label: "Usuário" },
            {
              key: "action",
              label: "Ação",
              render: (a) => (
                <StatusBadge status={a.action === "aprovar" ? "aprovado" : "revisado"} />
              ),
            },
            { key: "changes", label: "Detalhes", render: (a) => a.changes ?? a.justification ?? "—" },
          ]}
          emptyMessage="Nenhum registro de auditoria."
        />
      </Card>

      <ModalEmitirRelatorio
        open={modalEmissao !== null}
        onClose={() => setModalEmissao(null)}
        onConfirm={emitirDocumento}
        user={user}
        titulo={modalEmissao === "print" ? "Imprimir fechamento" : "Emitir PDF do fechamento"}
      />
    </div>
  );
}
