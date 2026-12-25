"use client";

import { useEffect, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/Button";
import { secureApiFetch } from "@/lib/security/clientSession";
import { lerModeloXmlNfe } from "@/lib/faturamento/modeloXmlNfe";
import { validarPerfilContraParte, type PerfilContraParte } from "@/lib/faturamento/perfilContraParte";

const campos = [
  ["logradouro", "Logradouro", 60], ["numero", "Número", 60], ["bairro", "Bairro", 60],
  ["municipio", "Município", 60], ["uf", "UF", 2], ["cep", "CEP", 9],
] as const;
const vazio: Omit<PerfilContraParte, "indicadorIe"> & { indicadorIe: string } = {
  logradouro: "", numero: "", bairro: "", municipio: "", uf: "", cep: "", indicadorIe: "", inscricaoEstadual: "",
};
const classe = "mt-1 block w-full rounded border border-gray-300 px-3 py-2";

export default function PerfilFiscalContraParte({ tipo, id, documento, cnpj, podeEditar }: {
  tipo: "cooperado" | "instituicao"; id: string; documento: string; cnpj: string; podeEditar: boolean;
}) {
  const caminho = "/api/faturamento/perfil-contraparte?" + new URLSearchParams({ tipo, id });
  const [dados, setDados] = useState(vazio);
  const [carregado, setCarregado] = useState(false);
  const [salvando, setSalvando] = useState(false);
  const [status, setStatus] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    async function carregar() {
      try {
        const r = await secureApiFetch(caminho, { signal: controller.signal });
        const json = await r.json();
        if (controller.signal.aborted) return;
        const perfil = validarPerfilContraParte(json.perfil);
        if (perfil) setDados(perfil);
        setCarregado(r.ok);
        setStatus(r.ok ? perfil ? "Dados fiscais recuperados." : "Cadastro fiscal ainda não preenchido."
          : json.mensagem ?? "Não foi possível carregar o cadastro fiscal.");
      } catch {
        if (!controller.signal.aborted) setStatus("Não foi possível carregar o cadastro fiscal.");
      }
    }
    void carregar();
    return () => controller.abort();
  }, [caminho]);

  async function salvar(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!carregado || salvando || !podeEditar) return;
    const perfil = validarPerfilContraParte(dados);
    if (!perfil) {
      setStatus("Confira o endereço, o CEP e a inscrição estadual.");
      return;
    }
    setSalvando(true);
    try {
      const r = await secureApiFetch(caminho, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(perfil),
      });
      const json = await r.json();
      setStatus(r.ok ? "Dados fiscais salvos para os próximos faturamentos." : json.mensagem ?? "Não foi possível salvar.");
    } catch {
      setStatus("Conexão interrompida ao salvar os dados fiscais.");
    } finally {
      setSalvando(false);
    }
  }

  async function importar(arquivo: File) {
    try {
      if (arquivo.size > 5_000_000) throw Error("Selecione um XML de até 5 MB.");
      const xml = lerModeloXmlNfe(await arquivo.text(), cnpj);
      if (xml.documentoDestino !== documento || xml.operacao !== (tipo === "cooperado" ? "entrada" : "saida")) {
        throw Error("O XML precisa corresponder à pessoa ou instituição e à operação selecionada.");
      }
      if (!xml.perfilDestino) throw Error("O XML está sem os dados fiscais completos da outra parte.");
      setDados(xml.perfilDestino);
      setStatus("Dados preenchidos pelo XML. Confira antes de salvar.");
    } catch (erro) {
      setStatus(erro instanceof Error ? erro.message : "Não foi possível ler o XML.");
    }
  }

  return <form className="mt-3 space-y-3" onSubmit={salvar}>
    <p role="status" className="text-sm">{status || "Carregando os dados fiscais…"}</p>
    {carregado && <fieldset disabled={!podeEditar || salvando} className="space-y-3">
      {podeEditar && <label className="block text-sm">Preencher com um XML de NF-e anterior
        <input className={classe} type="file" accept=".xml,application/xml,text/xml" onChange={event => {
          const arquivo = event.target.files?.[0];
          event.target.value = "";
          if (arquivo) void importar(arquivo);
        }} />
      </label>}
      <div className="grid gap-3 sm:grid-cols-3">
        {campos.map(([campo, rotulo, limite]) => <label key={campo}>{rotulo}
          <input className={classe} value={dados[campo]} maxLength={limite} required onChange={event => {
            const valor = event.target.value;
            setDados(atual => ({ ...atual, [campo]: valor }));
          }} />
        </label>)}
        <label>Situação da inscrição estadual
          <select className={classe} value={dados.indicadorIe} required onChange={event => {
            const indicadorIe = event.target.value;
            setDados(atual => ({ ...atual, indicadorIe, inscricaoEstadual: indicadorIe === "2" ? "" : atual.inscricaoEstadual }));
          }}>
            <option value="">Selecione</option>
            <option value="1">Contribuinte do ICMS</option>
            <option value="2">Contribuinte isento</option>
            <option value="9">Não contribuinte</option>
          </select>
        </label>
        {dados.indicadorIe !== "2" && <label>Inscrição estadual
          <input className={classe} value={dados.inscricaoEstadual} required={dados.indicadorIe === "1"} maxLength={20}
            onChange={event => {
              const inscricaoEstadual = event.target.value;
              setDados(atual => ({ ...atual, inscricaoEstadual }));
            }} />
        </label>}
      </div>
      {podeEditar && <Button type="submit">{salvando ? "Salvando…" : "Salvar dados fiscais"}</Button>}
    </fieldset>}
  </form>;
}
