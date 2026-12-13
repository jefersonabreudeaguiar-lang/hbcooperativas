"use client";

import { useState, type ChangeEvent, type FormEvent } from "react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { secureApiFetch } from "@/lib/security/clientSession";
import { lerNumeracaoHistoricoNfe } from "@/lib/faturamento/modeloXmlNfe";

const campo = "mt-1 block w-full rounded-lg border border-gray-300 bg-white px-3 py-2";

export default function ConfiguracaoFiscal({ cnpj, habilitada, producao }: { cnpj: string; habilitada: boolean; producao: boolean }) {
  const [ocupado, setOcupado] = useState(false);
  const [retorno, setRetorno] = useState("");
  const [conexao, setConexao] = useState("");
  const [verificando, setVerificando] = useState(false);
  const [historico, setHistorico] = useState<{ series: [number, number][]; erros: string[]; total: number } | null>(null);
  const [importando, setImportando] = useState(false);

  async function importarHistorico(event: ChangeEvent<HTMLInputElement>) {
    const arquivos = Array.from(event.currentTarget.files ?? []);
    event.currentTarget.value = "";
    if (!arquivos.length) return;
    if (arquivos.length > 500) {
      setHistorico({ series: [], erros: ["Selecione até 500 arquivos XML nesta conferência."], total: 0 });
      return;
    }
    setImportando(true);
    const series = new Map<number, number>();
    const erros: string[] = [];
    for (const arquivo of arquivos) {
      try {
        if (arquivo.size > 2 * 1024 * 1024) throw Error("O XML excede 2 MB.");
        const { serie, fim } = lerNumeracaoHistoricoNfe(await arquivo.text(), cnpj);
        series.set(serie, Math.max(fim, series.get(serie) ?? 0));
      } catch (erro) {
        erros.push(`${arquivo.name}. ${erro instanceof Error ? erro.message : "Falha de leitura."}`);
      }
    }
    setHistorico({ series: [...series].sort(([a], [b]) => a - b), erros, total: arquivos.length - erros.length });
    setImportando(false);
  }

  async function consultarFocus(acao: "verificar-conexao" | "consultar-numeracao-producao") {
    if (verificando || (!habilitada && !producao)) return;
    setVerificando(true);
    setConexao("");
    try {
      const resposta = await secureApiFetch("/api/faturamento/cadastro-fiscal?acao=" + acao, { method: "POST" });
      const json = await resposta.json().catch(() => null);
      setConexao(json?.mensagem ?? "Entre novamente com a conta do responsável principal.");
    } catch {
      setConexao("Não foi possível conectar ao servidor fiscal.");
    } finally {
      setVerificando(false);
    }
  }

  async function validar(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (ocupado || !habilitada) return;
    const formulario = event.currentTarget;
    const acao = (event.nativeEvent as SubmitEvent).submitter?.getAttribute("value");
    const dados = new FormData(formulario);
    const senha = formulario.elements.namedItem("senha_certificado") as HTMLInputElement | null;
    if (senha) senha.value = "";
    setOcupado(true);
    setRetorno("");
    try {
      const query = acao === "cadastrar-emitente" ? "?acao=cadastrar-emitente" : "";
      const response = await secureApiFetch("/api/faturamento/cadastro-fiscal" + query, { method: "POST", body: dados });
      const json = await response.json().catch(() => null);
      setRetorno(json?.mensagem ?? "Sua sessão não pôde validar o certificado. Entre novamente e tente de novo.");
      if (response.ok) {
        const certificado = formulario.elements.namedItem("certificado") as HTMLInputElement | null;
        if (certificado) certificado.value = "";
      }
    } catch {
      setRetorno("Falha de conexão ao validar o certificado. Tente novamente.");
    } finally {
      setOcupado(false);
    }
  }

  async function aprovarNumeracao(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (ocupado) return;
    const dados = new FormData(event.currentTarget);
    setOcupado(true);
    setConexao("");
    try {
      const resposta = await secureApiFetch("/api/faturamento/cadastro-fiscal?acao=configurar-numeracao-producao", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ serie: Number(dados.get("serie")), numero: Number(dados.get("numero")),
          confirmar: dados.get("historico_conferido") === "on" }),
      });
      const json = await resposta.json().catch(() => null);
      setConexao(json?.mensagem ?? "A configuração não foi confirmada. Consulte a série e o número.");
    } catch {
      setConexao("A resposta foi interrompida. Consulte a série e o número antes de tentar novamente.");
    } finally {
      setOcupado(false);
    }
  }

  return <Card className="space-y-3 p-4">
    <h2 className="text-lg font-semibold">Configuração fiscal</h2>
    <p className="text-sm">CNPJ do emitente <strong>{cnpj}</strong></p>
    <div className="space-y-2">
      <label className="text-sm font-medium">Histórico do emissor anterior
        <input className={campo} type="file" accept=".xml,application/xml,text/xml" multiple
          disabled={importando} onChange={importarHistorico} />
      </label>
      <p className="text-sm text-gray-600">Selecione os XMLs de notas autorizadas, cancelamentos e inutilizações.
        A leitura é feita no aparelho. Confira o histórico completo antes de aprovar a numeração.</p>
      {importando && <p role="status">Lendo o histórico fiscal…</p>}
      {historico && !importando && <div aria-live="polite" className="space-y-2 text-sm">
        <p>{historico.total} XML(s) aceito(s).</p>
        {historico.series.length > 0 && <ul className="list-disc pl-5">
          {historico.series.map(([serie, numero]) => <li key={serie}>
            Série {serie} · último número encontrado {numero} · {numero < 999999999
              ? `candidato a próximo número ${numero + 1}` : "faixa esgotada"}.
          </li>)}
        </ul>}
        {historico.erros.length > 0 && <details>
          <summary>{historico.erros.length} XML(s) não aceito(s)</summary>
          <ul className="list-disc pl-5">{historico.erros.map((erro, indice) => <li key={indice}>{erro}</li>)}</ul>
        </details>}
      </div>}
    </div>
    {(habilitada || producao) && <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        {habilitada && !producao && <Button type="button" variant="secondary" disabled={verificando} onClick={() => consultarFocus("verificar-conexao")}>
          Testar conexão com a Focus
        </Button>}
        <Button type="button" variant="secondary" disabled={verificando} onClick={() => consultarFocus("consultar-numeracao-producao")}>
          Consultar série e numeração de produção
        </Button>
      </div>
      {verificando && <p role="status" className="text-sm">Consultando a Focus…</p>}
      {conexao && <p role="status" className="text-sm">{conexao}</p>}
    </div>}
    {producao && <form onSubmit={aprovarNumeracao} className="space-y-3 border-t pt-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <label>Série de produção<input className={campo} type="number" min="0" max="999" name="serie" required /></label>
        <label>Próximo número<input className={campo} type="number" min="1" max="999999999" name="numero" required /></label>
      </div>
      <label className="flex items-start gap-2 text-sm">
        <input className="mt-1" name="historico_conferido" type="checkbox" required />
        Conferi as notas autorizadas, cancelamentos e inutilizações e confirmei que o próximo número está disponível.
      </label>
      <Button type="submit" disabled={ocupado || verificando}>{ocupado ? "Conferindo gravação…" : "Registrar numeração inicial"}</Button>
    </form>}
    {habilitada && !producao ? <form className="space-y-4" onSubmit={validar}>
      <div className="grid gap-3 sm:grid-cols-2">
        <label>Inscrição estadual<input className={campo} name="inscricao_estadual" inputMode="numeric" required /></label>
        <label>Regime tributário<select className={campo} name="regime_tributario" defaultValue="" required>
          <option value="" disabled>Selecione o regime</option><option value="1">Simples Nacional</option>
          <option value="2">Simples Nacional com excesso de sublimite</option><option value="3">Regime normal</option>
        </select></label>
        <label>Logradouro<input className={campo} name="logradouro" maxLength={160} required /></label>
        <label>Número<input className={campo} name="numero" maxLength={60} required /></label>
        <label>Bairro<input className={campo} name="bairro" maxLength={160} required /></label>
        <label>Município<input className={campo} name="municipio" maxLength={160} required /></label>
        <label>UF<input className={campo} name="uf" maxLength={2} required /></label>
        <label>CEP<input className={campo} name="cep" inputMode="numeric" maxLength={9} required /></label>
        <label>Certificado A1<input className={campo} name="certificado" type="file" accept=".pfx,.p12" required /></label>
        <label>Senha do certificado<input className={campo} name="senha_certificado" type="password" autoComplete="off" maxLength={256} required /></label>
      </div>
      <label className="flex items-start gap-2 text-sm">
        <input className="mt-1" type="checkbox" name="autorizar_focus" required />
        Autorizo o envio do A1 e da senha à Focus NFe. Ao cadastrar o emitente, autorizo que a Focus armazene o certificado.
      </label>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" variant="secondary" disabled={ocupado}>{ocupado ? "Processando…" : "Validar cadastro e certificado"}</Button>
        <Button type="submit" value="cadastrar-emitente" disabled={ocupado}>Cadastrar emitente na Focus</Button>
      </div>
      {retorno && <p role="status" className="text-sm">{retorno}</p>}
    </form> : !producao && <p role="status" className="text-sm">A validação fica disponível após configurar a credencial da Focus no servidor de teste.</p>}
  </Card>;
}
