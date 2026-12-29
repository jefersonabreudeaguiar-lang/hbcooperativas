"use client";

import { useEffect, useState } from "react";
import { usePermissions } from "@/hooks/usePermissions";
import { secureApiFetch } from "@/lib/security/clientSession";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { PageHeader } from "@/components/ui/Table";
import { resumoExtratoAnual, type ExtratoAnualCooperado } from "@/services/extratoAnualCooperado";
import { dataIsoCooperativa, formatCurrency } from "@/utils/format";

export default function FechamentoAnualPage() {
  const { user, isCooperado, check } = usePermissions();
  const cnpj = user?.cooperativaCnpj ?? "";
  const ultimoAno = Number(dataIsoCooperativa().slice(0, 4)) - 1;
  const [ano, setAno] = useState(String(ultimoAno));
  const [anos, setAnos] = useState<number[] | null>(null);
  const [extrato, setExtrato] = useState<ExtratoAnualCooperado | null>(null);
  const [confirmar, setConfirmar] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [status, setStatus] = useState("");
  const [erro, setErro] = useState("");
  const podeFechar = !!user && ["admin", "responsavel"].includes(user.role) && check("relatorios", "export");
  const anoValido = /^20\d{2}$/.test(ano) && Number(ano) <= ultimoAno;
  const endpoint = `/api/extratos-anuais?view=fechados&cnpj=${encodeURIComponent(cnpj)}`;

  useEffect(() => {
    if ((!isCooperado && !podeFechar) || !cnpj) return;
    const controller = new AbortController();
    void secureApiFetch(endpoint, { signal: controller.signal, cache: "no-store" }).then(async (res) => {
      if (!res.ok) throw new Error("Não foi possível consultar os anos finalizados.");
      const payload = await res.json();
      if (!controller.signal.aborted) setAnos(payload.anos);
    }).catch((error: Error) => {
      if (!controller.signal.aborted) setErro(error.message);
    });
    return () => controller.abort();
  }, [isCooperado, podeFechar, cnpj, endpoint]);

  async function abrir(anoSelecionado: number) {
    setOcupado(true);
    setErro("");
    setStatus("");
    setExtrato(null);
    try {
      const res = await secureApiFetch(`${endpoint}&ano=${anoSelecionado}`, { cache: "no-store" });
      const payload = await res.json();
      if (!res.ok) throw new Error(payload.error);
      setExtrato(payload.extrato);
      if (!payload.extrato) setStatus("Nenhum lançamento seu consta no arquivo deste ano.");
    } catch (error) {
      setErro(error instanceof Error ? error.message : "Não foi possível abrir o relatório.");
    } finally {
      setOcupado(false);
    }
  }

  async function fechar() {
    if (!podeFechar || !anoValido || !cnpj || ocupado) return;
    setOcupado(true);
    setStatus("");
    setErro("");
    try {
      const res = await secureApiFetch("/api/extratos-anuais", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ cnpj, ano: Number(ano), encerrar: true }),
      });
      const payload = await res.json();
      if (!res.ok) throw new Error(payload.error);
      setStatus(`Arquivo de ${payload.ano} salvo. ${payload.publicados} relatórios foram disponibilizados.`);
      setAnos((anteriores) => [...new Set([payload.ano, ...(anteriores ?? [])])].sort((a, b) => b - a));
      setConfirmar(false);
    } catch (error) {
      setConfirmar(false);
      setErro(error instanceof Error ? error.message : "Não foi possível salvar o fechamento.");
    } finally {
      setOcupado(false);
    }
  }

  async function baixarBackup(anoSelecionado: number) {
    setOcupado(true);
    setErro("");
    try {
      const res = await secureApiFetch(`${endpoint}&ano=${anoSelecionado}`, { cache: "no-store" });
      if (!res.ok) throw new Error("Não foi possível baixar o arquivo deste ano.");
      const url = URL.createObjectURL(await res.blob());
      const link = document.createElement("a");
      link.href = url;
      link.download = `fechamento-${anoSelecionado}.json`;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
      setStatus(`Arquivo fechamento-${anoSelecionado}.json enviado à pasta de downloads do navegador.`);
    } catch (error) {
      setErro(error instanceof Error ? error.message : "Falha ao baixar o arquivo.");
    } finally {
      setOcupado(false);
    }
  }

  if (!user) return null;
  const resumo = extrato ? resumoExtratoAnual(extrato) : null;
  return (
    <div className="space-y-4">
      <PageHeader title={isCooperado ? "Anos finalizados" : "Fechamento"} />
      {podeFechar && (
        <Card title="Arquivo anual">
          <p className="mb-4 text-sm text-gray-600">Confira as pendências e arquive o ano. Os cooperados podem consultar seus relatórios por ano.</p>
          <div className="flex flex-wrap items-end gap-3">
            <label className="grid gap-1 text-sm font-medium">
              Ano
              <input className="rounded-lg border border-gray-300 px-3 py-2" type="number" min={2000} max={ultimoAno} value={ano} onChange={(event) => setAno(event.target.value)} />
            </label>
            <Button type="button" disabled={!cnpj || !anoValido || ocupado} onClick={() => setConfirmar(true)}>Fechar ano</Button>
          </div>
        </Card>
      )}
      {isCooperado && (
        <Card title="Consultar um ano">
          {!anos && !erro && <p role="status">Carregando anos finalizados…</p>}
          {anos?.length === 0 && <p>Nenhum ano finalizado disponível.</p>}
          <div className="flex flex-wrap gap-2">
            {anos?.map((item) => <Button type="button" key={item} disabled={ocupado} variant="secondary" onClick={() => void abrir(item)}>{item}</Button>)}
          </div>
        </Card>
      )}
      {podeFechar && Boolean(anos?.length) && (
        <Card title="Arquivos de anos fechados">
          <div className="flex flex-wrap gap-2">
            {anos?.map((item) => <Button type="button" key={item} disabled={ocupado} variant="secondary" onClick={() => void baixarBackup(item)}>Baixar arquivo de {item}</Button>)}
          </div>
        </Card>
      )}
      {extrato && resumo && (
        <Card title={`Resumo de ${extrato.ano}`}>
          <dl className="mb-4 grid gap-3 sm:grid-cols-3">
            <div><dt>Entregas registradas</dt><dd>{extrato.entregas.length}</dd></div>
            <div><dt>Valor bruto</dt><dd>{formatCurrency(resumo.bruto)}</dd></div>
            <div><dt>Total recebido</dt><dd>{formatCurrency(extrato.financeiro?.recebido ?? 0)}</dd></div>
          </dl>
          <ul className="divide-y">
            {resumo.itens.map((item) => (
              <li key={JSON.stringify([item.nome, item.unidade])} className="flex justify-between gap-3 py-2">
                <span>{item.nome}</span><span>{item.quantidade} {item.unidade}</span>
              </li>
            ))}
          </ul>
          <Button type="button" variant="secondary" onClick={async () => {
            const { gerarExtratoAnualPdf } = await import("@/utils/extratoAnualPdf");
            gerarExtratoAnualPdf(extrato, "Cooperativa").save(`extrato-anual-${extrato.ano}.pdf`);
          }}>Baixar relatório em PDF</Button>
        </Card>
      )}
      {status && <p role="status">{status}</p>}
      {erro && <p role="alert" className="text-red-700">{erro}</p>}
      <ConfirmDialog
        open={confirmar}
        onClose={() => { if (!ocupado) setConfirmar(false); }}
        onConfirm={fechar}
        title={`Fechar ${ano}?`}
        message="O arquivo anual ficará disponível para consulta. Confirme somente depois de concluir a conferência das entregas e dos pagamentos."
        confirmLabel="Confirmar fechamento"
        loading={ocupado}
      />
    </div>
  );
}
