"use client";

import { useEffect, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/Button";
import { secureApiFetch } from "@/lib/security/clientSession";
import { camposAliquotas, camposPerfilProduto, validarPerfilProdutoFiscal, type PerfilProdutoFiscal } from "@/lib/faturamento/perfilProdutoFiscal";
import type { ProdutoInstituicao } from "@/types";

const classe = "mt-1 block w-full rounded border border-gray-300 px-3 py-2";

function Formulario({ id, operacao, podeEditar }: { id: string; operacao: "entrada" | "saida"; podeEditar: boolean }) {
  const url = "/api/faturamento/perfil-produto?" + new URLSearchParams({ id, operacao });
  const [perfil, setPerfil] = useState<PerfilProdutoFiscal | null>(null);
  const [carregado, setCarregado] = useState(false);
  const [salvando, setSalvando] = useState(false);
  const [mensagem, setMensagem] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    async function carregar() {
      try {
        const resposta = await secureApiFetch(url, { signal: controller.signal });
        const dados = await resposta.json();
        if (controller.signal.aborted) return;
        const configurado = validarPerfilProdutoFiscal(dados.perfil, operacao);
        setPerfil(configurado);
        setCarregado(resposta.ok);
        setMensagem(resposta.ok ? configurado ? "Perfil fiscal recuperado." : "Produto sem perfil para esta operação."
          : dados.mensagem ?? "Não foi possível carregar o perfil.");
      } catch {
        if (!controller.signal.aborted) setMensagem("Não foi possível carregar o perfil.");
      }
    }
    void carregar();
    return () => controller.abort();
  }, [operacao, url]);

  async function salvar(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!podeEditar || salvando || !carregado) return;
    const novo = validarPerfilProdutoFiscal(Object.fromEntries(new FormData(event.currentTarget)), operacao);
    if (!novo) {
      setMensagem("Confira os códigos fiscais e preencha o ano e as três alíquotas se for usar o cálculo de IBS/CBS.");
      return;
    }
    setSalvando(true);
    try {
      const resposta = await secureApiFetch(url, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(novo),
      });
      const dados = await resposta.json();
      setMensagem(resposta.ok ? "Perfil fiscal salvo para esta operação." : dados.mensagem ?? "Não foi possível salvar o perfil.");
    } catch {
      setMensagem("Conexão interrompida ao salvar o perfil.");
    } finally {
      setSalvando(false);
    }
  }

  return <form className="mt-3 space-y-3" onSubmit={salvar}>
    <p role="status" className="text-sm">{mensagem || "Carregando o perfil fiscal…"}</p>
    {carregado && <fieldset disabled={!podeEditar || salvando} className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-3">
        {camposPerfilProduto.map(([campo, rotulo, limite]) => <label key={campo}>{rotulo}
          <input className={classe} name={campo} inputMode="numeric" maxLength={limite} defaultValue={perfil?.[campo]} required />
        </label>)}
      </div>
      <p className="text-sm">Para calcular IBS/CBS, informe o ano de vigência e as três alíquotas do perfil fiscal.</p>
      <div className="grid gap-3 sm:grid-cols-4">
        {camposAliquotas.map(([campo, rotulo, limite]) => <label key={campo}>{rotulo}
          <input className={classe} name={campo} inputMode={campo === "anoAliquotas" ? "numeric" : "decimal"}
            maxLength={limite} defaultValue={perfil?.[campo]} />
        </label>)}
      </div>
      {podeEditar && <Button type="submit">{salvando ? "Salvando…" : "Salvar perfil do produto"}</Button>}
    </fieldset>}
  </form>;
}

export default function PerfilFiscalProduto({ produtos, operacao, podeEditar }: {
  produtos: readonly ProdutoInstituicao[]; operacao: "entrada" | "saida"; podeEditar: boolean;
}) {
  const [produtoId, setProdutoId] = useState("");
  const id = produtos.find(produto => produto.id === produtoId)?.id ?? "";
  return <div className="mt-3">
    <label>Produto
      <select className={classe} value={id} onChange={event => setProdutoId(event.target.value)}>
        <option value="">{produtos.length ? "Selecione o produto" : "Nenhum produto no catálogo"}</option>
        {produtos.map(produto => <option key={produto.id} value={produto.id}>{produto.nome} · {produto.unidade}</option>)}
      </select>
    </label>
    {id && <Formulario key={JSON.stringify([id, operacao])} id={id} operacao={operacao} podeEditar={podeEditar} />}
  </div>;
}
