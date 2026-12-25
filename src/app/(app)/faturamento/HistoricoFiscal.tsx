"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/Button";
import { secureApiFetch } from "@/lib/security/clientSession";
import { formatCurrency, getCurrentMesReferencia } from "@/utils/format";

type Nota = {
  referencia: string; numero: string; situacao: "autorizado" | "cancelado"; operacao: "entrada" | "saida";
  emitidaEm: string; valorTotal: number | null; temPdf: boolean; temXml: boolean;
  nomeContraparte: string | null;
};
const rota = "/api/faturamento/historico";
const dataBr = new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeZone: "America/Fortaleza" });

export default function HistoricoFiscal() {
  const [mes, setMes] = useState(getCurrentMesReferencia);
  const [revisao, setRevisao] = useState(0);
  const [lista, setLista] = useState<{ mes: string; revisao: number; notas?: Nota[]; erro?: string } | null>(null);
  const [visualizacao, setVisualizacao] = useState<{ url: string; titulo: string } | null>(null);
  const [arquivoOcupado, setArquivoOcupado] = useState(false);
  const [erroArquivo, setErroArquivo] = useState("");
  const [statusArquivo, setStatusArquivo] = useState("");
  const atual = lista?.mes === mes && lista.revisao === revisao ? lista : null;
  const urlVisualizacao = visualizacao?.url;

  useEffect(() => {
    if (!mes) return;
    const controller = new AbortController();
    async function carregar() {
      try {
        const resposta = await secureApiFetch(rota + "?" + new URLSearchParams({ mes }), { signal: controller.signal });
        const resultado = await resposta.json();
        if (!controller.signal.aborted) setLista(resposta.ok && Array.isArray(resultado.notas)
          ? { mes, revisao, notas: resultado.notas }
          : { mes, revisao, erro: resultado.mensagem ?? resultado.error ?? "Não foi possível consultar as notas." });
      } catch {
        if (!controller.signal.aborted) setLista({ mes, revisao, erro: "Conexão interrompida ao consultar as notas." });
      }
    }
    void carregar();
    return () => controller.abort();
  }, [mes, revisao]);

  useEffect(() => () => { if (urlVisualizacao) URL.revokeObjectURL(urlVisualizacao); }, [urlVisualizacao]);

  async function abrirArquivo(nota: Nota, formato: "xml" | "pdf", visualizar: boolean) {
    setArquivoOcupado(true);
    setErroArquivo("");
    setStatusArquivo("");
    try {
      const resposta = await secureApiFetch(rota + "?" + new URLSearchParams({ referencia: nota.referencia, formato }));
      if (!resposta.ok) {
        const json = await resposta.json().catch(() => null);
        setErroArquivo(json?.mensagem ?? "Documento indisponível.");
        return;
      }
      const url = URL.createObjectURL(await resposta.blob());
      const titulo = "NF-e " + (nota.numero || nota.referencia);
      if (visualizar) {
        setVisualizacao({ url, titulo });
      } else {
        const link = document.createElement("a");
        link.href = url;
        link.download = titulo.replaceAll(" ", "-") + "." + formato;
        link.click();
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
        setStatusArquivo((formato === "pdf" ? "DANFE" : "XML") + " da " + titulo + " enviado ao navegador para download.");
      }
    } catch {
      setErroArquivo("Conexão interrompida ao carregar o documento.");
    } finally {
      setArquivoOcupado(false);
    }
  }

  return <div className="mt-4 space-y-4">
    <div className="flex flex-wrap items-end gap-3">
      <label>Mês de emissão
        <input className="mt-1 block rounded border border-gray-300 px-3 py-2" type="month" value={mes} onChange={event => {
          setMes(event.target.value);
          setVisualizacao(null);
          setErroArquivo("");
          setStatusArquivo("");
        }} />
      </label>
      <Button variant="secondary" disabled={!mes || (!atual && !!mes)} onClick={() => setRevisao(valor => valor + 1)}>Atualizar lista</Button>
    </div>
    {mes && !atual && <p role="status">Buscando notas emitidas…</p>}
    {atual?.erro && <p role="alert">{atual.erro}</p>}
    {erroArquivo && <p role="alert">{erroArquivo}</p>}
    {statusArquivo && <p role="status">{statusArquivo}</p>}
    {visualizacao && <div className="space-y-2 rounded border p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-semibold">DANFE · {visualizacao.titulo}</h3>
        <Button variant="secondary" onClick={() => setVisualizacao(null)}>Fechar visualização</Button>
      </div>
      <iframe title={"DANFE " + visualizacao.titulo} src={visualizacao.url} className="h-[70vh] w-full rounded border" />
    </div>}
    {atual?.notas && (["entrada", "saida"] as const).map(operacao => {
      const notas = atual.notas?.filter(nota => nota.operacao === operacao) ?? [];
      return <section key={operacao} className="space-y-2">
        <h3 className="font-semibold">{operacao === "entrada" ? "Notas de entrada" : "Notas de saída"}</h3>
        {notas.length === 0 ? <p className="text-sm text-gray-600">Nenhuma nota neste mês.</p>
          : <ul className="divide-y">{notas.map(nota => <li key={nota.referencia} className="flex flex-wrap items-center justify-between gap-3 py-3">
            <div><p className="font-medium">{nota.nomeContraparte ??
              (operacao === "entrada" ? "Cooperado sem identificação" : "Instituição sem identificação")}</p>
              <p className="text-sm text-gray-600">
                NF-e {nota.numero || "sem número retornado"} · {dataBr.format(new Date(nota.emitidaEm))} · {nota.situacao === "cancelado" ? "Cancelada" : "Autorizada"}
                {nota.valorTotal !== null && " · " + formatCurrency(nota.valorTotal)}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button variant="secondary" disabled={!nota.temPdf || arquivoOcupado} onClick={() => abrirArquivo(nota, "pdf", true)}>Visualizar DANFE</Button>
              <Button variant="secondary" disabled={!nota.temPdf || arquivoOcupado} onClick={() => abrirArquivo(nota, "pdf", false)}>Baixar DANFE</Button>
              <Button variant="secondary" disabled={!nota.temXml || arquivoOcupado} onClick={() => abrirArquivo(nota, "xml", false)}>Baixar XML</Button>
            </div>
          </li>)}</ul>}
      </section>;
    })}
  </div>;
}
