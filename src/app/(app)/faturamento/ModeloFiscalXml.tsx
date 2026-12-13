"use client";

import { useRef, useState, type ChangeEvent } from "react";
import { lerModeloXmlNfe } from "@/lib/faturamento/modeloXmlNfe";
import { formatCurrency } from "@/utils/format";

export default function ModeloFiscalXml({ cnpj }: { cnpj: string }) {
  const [modelo, setModelo] = useState<ReturnType<typeof lerModeloXmlNfe> | null>(null);
  const [erro, setErro] = useState("");
  const leitura = useRef(0);

  async function conferir(event: ChangeEvent<HTMLInputElement>) {
    const arquivo = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    const atual = ++leitura.current;
    setModelo(null);
    setErro("");
    if (!arquivo) return;
    if (!arquivo.name.toLowerCase().endsWith(".xml") || arquivo.size > 2 * 1024 * 1024) {
      setErro("Selecione um XML de NF-e de até 2 MB.");
      return;
    }
    try {
      const dados = lerModeloXmlNfe(await arquivo.text(), cnpj);
      if (atual === leitura.current) setModelo(dados);
    } catch (falha) {
      if (atual === leitura.current) setErro(falha instanceof Error ? falha.message : "Não foi possível ler o XML.");
    }
  }

  return <div className="mt-4 space-y-3 border-t border-gray-200 pt-4">
    <label className="block text-sm font-medium">Conferir XML de uma nota anterior
      <input className="mt-2 block max-w-full text-sm" type="file" accept=".xml,text/xml,application/xml" onChange={conferir} />
    </label>
    <p className="text-sm text-gray-600">A leitura fica neste navegador. Os códigos servem para revisão antes de configurar a emissão.</p>
    {erro && <p role="alert" className="text-sm text-red-700">{erro}</p>}
    {modelo && <div className="space-y-2">
      <p role="status" className="text-sm font-medium">NF-e {modelo.numero} · {modelo.operacao === "entrada" ? "Entrada" : "Saída"} · CRT {modelo.crt}</p>
      <p className="text-sm">{modelo.natureza}</p>
      {modelo.valorNota !== null && <p className="text-sm">Total do XML {formatCurrency(modelo.valorNota)}</p>}
      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead><tr>{["Produto", "NCM", "CFOP", "ICMS", "PIS", "COFINS", "CST IBS/CBS", "Classificação IBS/CBS"].map(label =>
            <th className="p-2" scope="col" key={label}>{label}</th>)}</tr></thead>
          <tbody>{modelo.itens.map((item, i) => <tr className="border-t border-gray-100" key={i}>
            {[item.produto, item.ncm, item.cfop, item.icms, item.pis, item.cofins, item.cstIbsCbs, item.classeIbsCbs].map((valor, coluna) =>
              <td className="p-2" key={coluna}>{valor || "—"}</td>)}
          </tr>)}</tbody>
        </table>
      </div>
    </div>}
  </div>;
}
