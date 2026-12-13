"use client";

import { useEffect, useMemo, useState } from "react";
import { usePermissions } from "@/hooks/usePermissions";
import { useStaffPanelAppData } from "@/hooks/useCooperadoPanelAppData";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { PageHeader } from "@/components/ui/Table";
import { identificarItensRascunho, listarEntregasEntrada, listarEntregasFaturaveis, montarRascunhoNfe, resumirEntradasPorCooperado, resumirItensRascunho } from "@/lib/faturamento/rascunhoNfe";
import { isResponsavelRole } from "@/permissions";
import { formatCurrency, getCurrentMesReferencia } from "@/utils/format";
import ConfiguracaoFiscal from "./ConfiguracaoFiscal";
import ModeloFiscalXml from "./ModeloFiscalXml";
import HistoricoFiscal from "./HistoricoFiscal";
import PerfilFiscalContraParte from "./PerfilFiscalContraParte";
import PerfilFiscalProduto from "./PerfilFiscalProduto";
import { divergenciasXmlAutorizado, itensComparaveisDoXml, lerModeloXmlNfe } from "@/lib/faturamento/modeloXmlNfe";
import { compararItensXml } from "@/lib/faturamento/compararItensXml";
import { secureApiFetch } from "@/lib/security/clientSession";
import { validarReferenciasFaturamento } from "@/lib/faturamento/referenciasFaturamento";
import { cnpjPilotoNfe, selecaoPilotoNfe, type OperacaoPiloto } from "@/lib/faturamento/pilotoNfe";

const domains = ["shell", "notas", "financeiro"] as const;
const inputClass = "mt-1 block w-full rounded-lg border border-gray-300 bg-white px-3 py-2";
type LinhaLote = ReturnType<typeof resumirEntradasPorCooperado>[number];
type ContadorFiscal = { id: string; name: string; email: string; autorizada: boolean };
type ResultadoConferencia = { escopo: string; ok: boolean; mensagem: string; pendencias?: string[];
  codigo?: string; liberada?: boolean; assinaturaPrevia?: string; dataConferida?: string; usarPerfisHomologacao?: boolean;
  documentoDestinatario?: string;
  rascunhoFiscal?: { previaIbsCbs?: { pendencias: string[]; totais: { ibsCentavos: number; cbsCentavos: number } | null } } };

export default function FaturamentoHomologacao({ cadastroHabilitado, producao = false, servicoDisponivel, arquivoDisponivel }: {
  cadastroHabilitado: boolean; producao?: boolean; servicoDisponivel: boolean; arquivoDisponivel: boolean;
}) {
  const { user, coopId, check } = usePermissions();
  const data = useStaffPanelAppData(true, domains);
  const [tipo, setTipo] = useState<"entrada" | "saida">("saida");
  const entrada = tipo === "entrada";
  const [instituicaoId, setInstituicaoId] = useState("");
  const [cooperadoId, setCooperadoId] = useState("");
  const [mes, setMes] = useState(getCurrentMesReferencia);
  const [selecionadas, setSelecionadas] = useState<string[]>([]);
  const [historicoAberto, setHistoricoAberto] = useState(false);
  const [comparacao, setComparacao] = useState<{ escopo: string; mensagem?: string; numero?: string; centavos?: number;
    cadastroPendente?: boolean; itens?: Parameters<typeof compararItensXml>[1];
    modelo?: ReturnType<typeof lerModeloXmlNfe> } | null>(null);
  const [conferenciaNuvem, setConferenciaNuvem] = useState<{ escopo: string; ok: boolean; mensagem: string } | null>(null);
  const [preparoFiscal, setPreparoFiscal] = useState<ResultadoConferencia | null>(null);
  const [condicoesFiscais, setCondicoesFiscais] = useState({ escopo: "", semFrete: false, pagamento: "" });
  const [conferindoNuvem, setConferindoNuvem] = useState(false);
  const [confirmacaoOficial, setConfirmacaoOficial] = useState("");
  const [lote, setLote] = useState<{ chave: string; linhas?: LinhaLote[]; erro?: string } | null>(null);
  const [carregandoLote, setCarregandoLote] = useState(false);
  const [envioLote, setEnvioLote] = useState<{ chave: string; resultados: Record<string, { mensagem: string; autorizada: boolean }> } | null>(null);
  const [enviandoLote, setEnviandoLote] = useState(false);
  const [envioEntregas, setEnvioEntregas] = useState<{ escopo: string; ok: boolean; mensagem: string } | null>(null);
  const [xmlAutorizado, setXmlAutorizado] = useState<{ escopo: string; ok: boolean; mensagem: string } | null>(null);
  const [confirmarPiloto, setConfirmarPiloto] = useState<OperacaoPiloto | null>(null);
  const [pilotoOcupado, setPilotoOcupado] = useState(false);
  const [retornoPiloto, setRetornoPiloto] = useState<Partial<Record<OperacaoPiloto, string>>>({});
  const [contrato, setContrato] = useState("");
  const [solicitacao, setSolicitacao] = useState("");
  const [empenho, setEmpenho] = useState("");
  const [statusReferencias, setStatusReferencias] = useState<{ chave: string; texto: string } | null>(null);
  const [salvandoReferencias, setSalvandoReferencias] = useState(false);
  const [acessoFiscal, setAcessoFiscal] = useState<{ chave: string; podeEmitir: boolean; contadores?: ContadorFiscal[] } | null>(null);
  const [mensagemAcesso, setMensagemAcesso] = useState("");
  const [salvandoAcesso, setSalvandoAcesso] = useState(false);
  const contador = user?.role === "contador";
  const permitido = Boolean(user && (contador || isResponsavelRole(user.role)) && user.role !== "tesoureiro" && check("relatorios", "view"));
  const chaveAcesso = JSON.stringify([user?.id, coopId]);
  useEffect(() => {
    if (!permitido || !coopId) return;
    const controller = new AbortController();
    async function consultarAcesso() {
      try {
        const resposta = await secureApiFetch("/api/faturamento/acesso", { signal: controller.signal });
        const dados = await resposta.json();
        if (controller.signal.aborted) return;
        if (!resposta.ok) throw Error(dados.mensagem ?? "Não foi possível consultar as autorizações.");
        setAcessoFiscal({ chave: chaveAcesso, podeEmitir: dados.podeEmitir === true,
          contadores: Array.isArray(dados.contadores) ? dados.contadores : undefined });
      } catch (erro) {
        if (!controller.signal.aborted) setMensagemAcesso(erro instanceof Error ? erro.message : "Autorizações indisponíveis.");
      }
    }
    void consultarAcesso();
    return () => controller.abort();
  }, [permitido, coopId, chaveAcesso]);
  const instituicoes = data?.instituicoes.filter((item) => item.cooperativaId === coopId) ?? [];
  const cooperados = data?.cooperados.filter((item) => item.cooperativaId === coopId) ?? [];
  const produtosFiscais = useMemo(() => data?.produtosInstituicao.filter(item => item.cooperativaId === coopId &&
    (entrada || !instituicaoId || item.instituicaoId === instituicaoId)) ?? [], [data, coopId, entrada, instituicaoId]);
  const destino = instituicoes.find((item) => item.id === instituicaoId);
  const cnpjDestino = destino?.cnpj.replace(/\D/g, "") ?? "";
  const chaveReferencias = JSON.stringify([coopId, instituicaoId, cnpjDestino]);
  const caminhoReferencias = "/api/faturamento/referencias?" + new URLSearchParams({ destinatario: cnpjDestino, contratoId: instituicaoId });
  useEffect(() => {
    if (!permitido || contador || entrada || !coopId || cnpjDestino.length !== 14) return;
    const controller = new AbortController();
    async function carregar() {
      try {
        const resposta = await secureApiFetch(caminhoReferencias, { signal: controller.signal });
        const json = await resposta.json();
        if (controller.signal.aborted) return;
        const fixas = validarReferenciasFaturamento(json.referencias);
        if (resposta.ok && fixas) {
          setContrato(fixas.contrato);
          setEmpenho(fixas.empenho);
        }
        setStatusReferencias({
          chave: chaveReferencias, texto: resposta.ok
            ? fixas ? "Contrato e empenho recuperados para este destinatário." : "Nenhuma referência salva para este destinatário."
            : "Não foi possível recuperar as referências. Confira com o contrato.",
        });
      } catch {
        if (!controller.signal.aborted) setStatusReferencias({
          chave: chaveReferencias, texto: "Não foi possível recuperar as referências. Confira com o contrato.",
        });
      }
    }
    void carregar();
    return () => controller.abort();
  }, [permitido, contador, entrada, coopId, instituicaoId, cnpjDestino, chaveReferencias, caminhoReferencias]);
  const fornecedor = cooperados.find((item) => item.id === cooperadoId);
  const entregas = useMemo(() => {
    if (!permitido || !data || !coopId) return [];
    if (entrada) return cooperadoId
      ? listarEntregasEntrada(data.notasPedido, data.fichaCorrida, coopId, cooperadoId, mes)
        .filter(nota => !instituicaoId || nota.instituicaoId === instituicaoId)
      : [];
    return instituicaoId ? listarEntregasFaturaveis(data.notasPedido, coopId, instituicaoId, mes) : [];
  }, [permitido, data, coopId, entrada, cooperadoId, instituicaoId, mes]);
  const revisao = useMemo(() => {
    try {
      const ids = new Set(selecionadas);
      const rascunho = montarRascunhoNfe(entregas.filter(entrega => ids.has(entrega.id)));
      return { rascunho, resumo: resumirItensRascunho(rascunho.itens) };
    } catch (error) {
      return { erro: error instanceof Error ? error.message : "Revise as entregas selecionadas." };
    }
  }, [entregas, selecionadas]);
  const entradasLocais = useMemo(() => entrada && user?.role === "responsavel" && data && coopId
    ? resumirEntradasPorCooperado(data.notasPedido, data.fichaCorrida, coopId, mes, instituicaoId || undefined) : [],
  [entrada, user?.role, data, coopId, mes, instituicaoId]);

  if (!user || !data) return <p role="status">Carregando a base da cooperativa…</p>;
  if (!permitido || !coopId) return <p role="alert">Acesso reservado ao responsável e ao contador da cooperativa.</p>;
  const emissor = data.cooperativas.find((item) => item.id === coopId);
  const podeEnviarPiloto = user.role === "responsavel" && user.responsavelPrincipal === true;
  const acessoAtual = acessoFiscal?.chave === chaveAcesso ? acessoFiscal : null;
  const podeEmitir = servicoDisponivel && (podeEnviarPiloto || (contador && acessoAtual?.podeEmitir === true));
  const podeVerPiloto = servicoDisponivel && !producao && emissor?.cnpj.replace(/\D/g, "") === cnpjPilotoNfe && (podeEnviarPiloto || contador);
  const documento = (entrada ? fornecedor?.cpfCnpj : destino?.cnpj)?.replace(/\D/g, "") ?? "";
  const podeExportar = revisao.rascunho?.entregaIds.length &&
    emissor?.cnpj.replace(/\D/g, "").length === 14 && (documento.length === 14 || (entrada && documento.length === 11));
  const textoReferencias = statusReferencias?.chave === chaveReferencias ? statusReferencias.texto : "";
  const carregandoReferencias = cnpjDestino.length === 14 && !textoReferencias;
  const pessoaId = entrada ? cooperadoId : instituicaoId;
  const escopoXml = JSON.stringify([coopId, tipo, pessoaId, contrato, instituicaoId, documento, mes]);
  const xml = comparacao?.escopo === escopoXml ? comparacao : null;
  const diferenca = xml?.centavos !== undefined && revisao.rascunho
    ? revisao.rascunho.totalCentavos - xml.centavos : undefined;
  const divergenciasXml = xml?.itens && revisao.rascunho ? compararItensXml(revisao.rascunho.itens, xml.itens) : null;
  const escopoNuvem = JSON.stringify([coopId, tipo, mes, pessoaId, documento, instituicaoId, revisao.rascunho]);
  const retornoNuvem = conferenciaNuvem?.escopo === escopoNuvem ? conferenciaNuvem : null;
  const chaveCondicoes = JSON.stringify([escopoNuvem, xml?.modelo?.chave]);
  const condicoes = condicoesFiscais.escopo === chaveCondicoes ? condicoesFiscais
    : { escopo: chaveCondicoes, semFrete: false, pagamento: "" };
  const escopoFiscal = JSON.stringify([chaveCondicoes, condicoes.semFrete, condicoes.pagamento]);
  const retornoFiscal = preparoFiscal?.escopo === escopoFiscal ? preparoFiscal : null;
  const retornoEnvio = envioEntregas?.escopo === escopoNuvem ? envioEntregas : null;
  const retornoXmlAutorizado = xmlAutorizado?.escopo === escopoNuvem ? xmlAutorizado : null;
  const podeTransmitirSelecao = podeEmitir && podeVerPiloto && Boolean(retornoNuvem?.ok) &&
    selecaoPilotoNfe(tipo, mes, pessoaId, revisao.rascunho?.entregaIds ?? []);
  const chaveLote = JSON.stringify([coopId, mes, instituicaoId, entradasLocais]);
  const loteAtual = lote?.chave === chaveLote ? lote : null;
  const nomes = new Map(cooperados.map(cooperado => [cooperado.id, cooperado.nomeCompleto]));
  const locais = new Map(entradasLocais.map(linha => [linha.cooperadoId, linha]));
  const nuvem = new Map(loteAtual?.linhas?.map(linha => [linha.cooperadoId, linha]));
  const comparativo = loteAtual?.linhas && [...new Set([...locais.keys(), ...nuvem.keys()])].map(id => {
    const local = locais.get(id);
    const confirmado = nuvem.get(id);
    const coincide = local?.totalCentavos != null && confirmado?.totalCentavos != null &&
      local.totalCentavos === confirmado.totalCentavos &&
      JSON.stringify(local.entregaIds) === JSON.stringify(confirmado.entregaIds) &&
      JSON.stringify(local.itensConferidos) === JSON.stringify(confirmado.itensConferidos);
    return { id, nome: nomes.get(id) ?? confirmado?.nome ?? local?.nome ?? "Cooperado sem cadastro sincronizado",
      local, confirmado, coincide };
  }).sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
  const aptosLote = podeEnviarPiloto && podeVerPiloto ? (comparativo ?? []).flatMap(linha => {
    const confirmado = linha.confirmado;
    return linha.coincide && confirmado?.totalCentavos != null &&
      selecaoPilotoNfe("entrada", mes, linha.id, confirmado.entregaIds) ? [confirmado] : [];
  }) : [];
  const resultadosLote = envioLote?.chave === chaveLote ? envioLote.resultados : null;

  async function executarLote(consultar: boolean) {
    if (!aptosLote.length || enviandoLote) return;
    setEnviandoLote(true);
    try {
      for (const linha of aptosLote) {
        if (resultadosLote?.[linha.cooperadoId]?.autorizada) continue;
        let resultado;
        try {
          const selecao = { operacao: "entrada", mes, pessoaId: linha.cooperadoId, entregaIds: linha.entregaIds,
            contratoId: instituicaoId || undefined, totalCentavos: linha.totalCentavos, itensConferidos: linha.itensConferidos };
          const enviar = (acao: object) => secureApiFetch("/api/faturamento/conferencia", {
            method: "POST", headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ ...selecao, ...acao }),
          });
          let resposta = await enviar(consultar ? { consultar } : { prepararEnvioHomologacao: true });
          if (!consultar && resposta.ok) {
            const { assinaturaPrevia, dataConferida } = await resposta.json();
            resposta = await enviar({ assinaturaPrevia, dataConferida, transmitir: true });
          }
          const dados = await resposta.json();
          resultado = { mensagem: dados.mensagem ?? dados.error ?? "Resultado indisponível.",
            autorizada: resposta.ok && dados.situacao === "autorizada" };
        } catch {
          resultado = { mensagem: "Conexão interrompida. Consulte a NF-e pelo mesmo lote.", autorizada: false };
        }
        setEnvioLote(anterior => ({ chave: chaveLote, resultados: {
          ...(anterior?.chave === chaveLote ? anterior.resultados : {}), [linha.cooperadoId]: resultado,
        } }));
      }
    } finally {
      setEnviandoLote(false);
    }
  }

  async function conferirLote() {
    setCarregandoLote(true);
    setLote(null);
    try {
      const resposta = await secureApiFetch("/api/faturamento/conferencia", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ operacao: "entrada", mes, lote: true, contratoId: instituicaoId || undefined }),
      });
      const json = await resposta.json();
      setLote(resposta.ok && Array.isArray(json.cooperados)
        ? { chave: chaveLote, linhas: json.cooperados }
        : { chave: chaveLote, erro: json.mensagem ?? json.error ?? "A conferência em lote está indisponível." });
    } catch {
      setLote({ chave: chaveLote, erro: "Conexão interrompida. Tente conferir o lote novamente." });
    } finally {
      setCarregandoLote(false);
    }
  }

  async function conferirNaNuvem(transmitir = false, prepararFiscal = false, obterXml = false, vincularExterna = false, prepararEnvioHomologacao = false) {
    const rascunho = revisao.rascunho;
    if (!rascunho?.entregaIds.length || conferindoNuvem || (transmitir && !podeTransmitirSelecao)) return;
    const usarPerfis = retornoFiscal?.usarPerfisHomologacao ?? Boolean(retornoFiscal?.rascunhoFiscal);
    const exibir = obterXml ? setXmlAutorizado : transmitir ? setEnvioEntregas : prepararFiscal || prepararEnvioHomologacao ? setPreparoFiscal : setConferenciaNuvem;
    if (!transmitir || obterXml) exibir(null);
    setConferindoNuvem(true);
    try {
      const resposta = await secureApiFetch("/api/faturamento/conferencia", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          operacao: tipo, mes, pessoaId, contratoId: instituicaoId || undefined,
          entregaIds: rascunho.entregaIds, totalCentavos: rascunho.totalCentavos,
          prepararFiscal, itensConferidos: prepararFiscal ? identificarItensRascunho(rascunho) : undefined,
          modeloCabecalho: prepararFiscal && !vincularExterna ? xml?.modelo : undefined,
          condicoes: prepararFiscal && !vincularExterna
            ? { frete: condicoes.semFrete ? "9" : "", pagamento: condicoes.pagamento } : undefined,
          notaExterna: vincularExterna && xml?.modelo ? {
            chave: xml.modelo.chave, ambiente: xml.modelo.ambiente, operacao: xml.modelo.operacao,
            documento: xml.modelo.documentoDestino, centavos: xml.centavos, itens: xml.itens,
          } : undefined,
          usarPerfis: (transmitir || prepararEnvioHomologacao) && usarPerfis,
          prepararEnvioHomologacao,
          assinaturaPrevia: transmitir ? retornoFiscal?.assinaturaPrevia : undefined,
          dataConferida: transmitir ? retornoFiscal?.dataConferida : undefined,
          obterXml, transmitir: transmitir && !retornoEnvio && !obterXml,
          consultar: obterXml || (transmitir && Boolean(retornoEnvio)),
        }),
      });
      const dados = await resposta.json();
      if (obterXml && resposta.ok && typeof dados.xml === "string" && emissor) {
        let xml;
        let divergencias;
        try {
          xml = lerModeloXmlNfe(dados.xml, emissor.cnpj);
          const documentoEsperado = dados.documentoDestinatario ?? retornoFiscal?.documentoDestinatario;
          if (typeof documentoEsperado !== "string" || !/^(\d{11}|\d{14})$/.test(documentoEsperado)) {
            throw Error("XML recuperado. O envio antigo não tem destinatário gravado. Prepare a prévia de homologação para comparar.");
          }
          divergencias = divergenciasXmlAutorizado(xml, { ambiente: "2", operacao: tipo, documento: documentoEsperado,
            totalCentavos: rascunho.totalCentavos, itens: rascunho.itens,
            tributos: retornoFiscal?.rascunhoFiscal?.previaIbsCbs?.totais });
        } catch (erro) {
          exibir({ escopo: escopoNuvem, ok: false,
            mensagem: erro instanceof Error ? erro.message : "O XML autorizado está incompleto." });
          return;
        }
        const corresponde = divergencias.length === 0;
        const tributos = xml.valorIbs !== null && xml.valorCbs !== null
          ? " IBS " + formatCurrency(xml.valorIbs) + " e CBS " + formatCurrency(xml.valorCbs) + "." : "";
        const conferidoCom = dados.documentoDestinatario ? "" : " Destinatário comparado com a prévia atual de homologação.";
        exibir({ escopo: escopoNuvem, ok: corresponde, mensagem: corresponde
          ? "XML autorizado conferido. NF-e " + xml.numero + " · " + formatCurrency(xml.valorProdutos!) + "." + tributos + conferidoCom
          : "O XML autorizado diverge dos dados conferidos. Revise " + divergencias.join(", ") + "." });
        return;
      }
      const totalNuvem = typeof dados.totalNuvemCentavos === "number"
        ? " Total na nuvem " + formatCurrency(dados.totalNuvemCentavos / 100) + "." : "";
      const resultado: ResultadoConferencia = {
        escopo: prepararFiscal || prepararEnvioHomologacao ? escopoFiscal : escopoNuvem, ok: resposta.ok,
        mensagem: (dados.mensagem ?? dados.error ?? "A conferência não retornou um resultado.") + totalNuvem,
        pendencias: Array.isArray(dados.pendencias) ? dados.pendencias : undefined,
        codigo: typeof dados.codigo === "string" ? dados.codigo : undefined,
        liberada: dados.liberada === true,
        assinaturaPrevia: typeof dados.assinaturaPrevia === "string" ? dados.assinaturaPrevia : undefined,
        dataConferida: dados.dataConferida ?? dados.rascunhoFiscal?.dadosNfe?.data_emissao,
        documentoDestinatario: typeof dados.documentoDestinatario === "string" ? dados.documentoDestinatario : undefined,
        usarPerfisHomologacao: prepararEnvioHomologacao ? usarPerfis : undefined,
        rascunhoFiscal: resposta.ok ? dados.rascunhoFiscal : undefined,
      };
      exibir(resultado);
    } catch {
      exibir({ escopo: prepararFiscal || prepararEnvioHomologacao ? escopoFiscal : escopoNuvem, ok: false, mensagem: "Conexão interrompida. Confira novamente a mesma seleção." });
    } finally {
      setConferindoNuvem(false);
    }
  }

  async function transmitirOficial() {
    const rascunho = revisao.rascunho;
    if (!producao || !podeEmitir || !rascunho || !retornoFiscal?.liberada || conferindoNuvem ||
        !retornoFiscal.assinaturaPrevia || confirmacaoOficial !== retornoFiscal.assinaturaPrevia || !xml?.modelo) return;
    setConferindoNuvem(true);
    try {
      const resposta = await secureApiFetch("/api/faturamento/conferencia", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ operacao: tipo, mes, pessoaId, contratoId: instituicaoId || undefined,
          entregaIds: rascunho.entregaIds, totalCentavos: rascunho.totalCentavos,
          itensConferidos: identificarItensRascunho(rascunho), modeloCabecalho: xml.modelo,
          condicoes: { frete: condicoes.semFrete ? "9" : "", pagamento: condicoes.pagamento },
          transmitir: true, confirmarProducao: true, assinaturaPrevia: retornoFiscal.assinaturaPrevia,
          dataConferida: retornoFiscal.dataConferida }),
      });
      const json = await resposta.json();
      setEnvioEntregas({ escopo: escopoNuvem, ok: json.situacao === "autorizada", mensagem: json.mensagem });
    } catch {
      setEnvioEntregas({ escopo: escopoNuvem, ok: false,
        mensagem: "Resultado incerto. Consulte novamente a mesma seleção." });
    } finally {
      setConferindoNuvem(false);
    }
  }

  async function atualizarAcesso(conta: ContadorFiscal) {
    if (!podeEnviarPiloto || salvandoAcesso) return;
    setSalvandoAcesso(true);
    setMensagemAcesso("");
    try {
      const resposta = await secureApiFetch("/api/faturamento/acesso", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ contadorId: conta.id, autorizada: !conta.autorizada }),
      });
      const dados = await resposta.json();
      if (!resposta.ok) throw Error(dados.mensagem ?? "Não foi possível alterar a autorização.");
      setAcessoFiscal(atual => atual?.chave === chaveAcesso ? { ...atual,
        contadores: atual.contadores?.map(item => item.id === conta.id ? { ...item, autorizada: dados.autorizada === true } : item),
      } : atual);
      setMensagemAcesso(dados.autorizada ? "Permissão de emissão concedida." : "Permissão de emissão revogada.");
    } catch (erro) {
      setMensagemAcesso(erro instanceof Error ? erro.message : "Não foi possível alterar a autorização.");
    } finally {
      setSalvandoAcesso(false);
    }
  }

  async function executarPiloto(operacao: OperacaoPiloto, enviar: boolean) {
    if (pilotoOcupado || (enviar && confirmarPiloto !== operacao)) return;
    setConfirmarPiloto(null);
    setPilotoOcupado(true);
    try {
      const resposta = await secureApiFetch("/api/faturamento/piloto?operacao=" + operacao, {
        method: enviar ? "POST" : "GET",
      });
      const json = await resposta.json();
      setRetornoPiloto(atual => ({ ...atual, [operacao]: json.mensagem ?? "Confira sua sessão e tente consultar novamente." }));
    } catch {
      setRetornoPiloto(atual => ({ ...atual, [operacao]: "Conexão interrompida. Consulte o resultado antes de tentar novamente." }));
    } finally {
      setPilotoOcupado(false);
    }
  }

  async function compararXml(arquivo: File) {
    try {
      if (!emissor || arquivo.size > 5_000_000) throw new Error("Selecione um XML de até 5 MB.");
      const modelo = lerModeloXmlNfe(await arquivo.text(), emissor.cnpj);
      if (modelo.operacao !== tipo || (documento && modelo.documentoDestino !== documento)) {
        throw new Error("O XML deve corresponder à operação e à pessoa ou instituição selecionada.");
      }
      const centavos = modelo.valorProdutos === null ? NaN : Math.round(modelo.valorProdutos * 100);
      if (!Number.isSafeInteger(centavos)) throw new Error("O XML precisa conter o total dos produtos.");
      const itens = itensComparaveisDoXml(modelo);
      setComparacao({ escopo: escopoXml, numero: modelo.numero, centavos, itens, modelo, cadastroPendente: !documento });
    } catch (error) {
      setComparacao({ escopo: escopoXml, mensagem: error instanceof Error ? error.message : "Não foi possível ler o XML." });
    }
  }

  async function salvarReferencias() {
    if (contador || entrada || cnpjDestino.length !== 14 || salvandoReferencias) return;
    setSalvandoReferencias(true);
    try {
      const resposta = await secureApiFetch(caminhoReferencias, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ contrato, empenho }),
      });
      setStatusReferencias({ chave: chaveReferencias, texto: resposta.ok
        ? "Referências salvas para os próximos rascunhos."
        : "Não foi possível salvar. Tente novamente." });
    } catch {
      setStatusReferencias({ chave: chaveReferencias, texto: "Erro de conexão ao salvar as referências." });
    } finally {
      setSalvandoReferencias(false);
    }
  }

  function exportar(fiscal?: object) {
    if (!podeExportar || !emissor || !revisao.rascunho) return;
    const payload = {
      ambiente: "homologacao", tipo: "rascunho_sem_validade_fiscal",
      operacao: tipo,
      emissor: { cnpj: emissor.cnpj, nome: emissor.nome },
      ...(entrada ? { fornecedor: { cpfCnpj: documento, nome: fornecedor?.nomeCompleto } } : {
        destinatario: { cnpj: documento, nome: destino?.nome },
        contrato: contrato.trim(), solicitacao: solicitacao.trim(), empenho: empenho.trim(),
      }),
      mes,
      ...revisao.rascunho,
    };
    const url = URL.createObjectURL(new Blob([JSON.stringify({ ...payload, ...fiscal }, null, 2)], { type: "application/json" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "rascunho-nfe-" + tipo + "-" + mes + ".json";
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return <div className="mx-auto max-w-5xl space-y-5">
    <PageHeader title="NFe Coop" subtitle={emissor?.nome ?? "Cooperativa"} />
    {contador && <p className="text-sm">{acessoAtual?.podeEmitir
      ? "Conferência fiscal com permissão para emitir NF-e."
      : "Conferência fiscal. A emissão depende de autorização do responsável principal."}</p>}
    {podeEnviarPiloto && <details className="rounded-lg border border-gray-200 bg-white p-4">
      <summary className="cursor-pointer font-semibold">Autorizações de emissão dos contadores</summary>
      {acessoAtual?.contadores?.length === 0 && <p className="mt-2 text-sm">Nenhum contador ativo nesta cooperativa.</p>}
      {acessoAtual?.contadores?.map(conta => <div key={conta.id} className="mt-3 flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm">{conta.name} · {conta.email} · {conta.autorizada ? "Pode emitir" : "Conferência"}</p>
        <Button variant="secondary" disabled={salvandoAcesso} onClick={() => void atualizarAcesso(conta)}>
          {conta.autorizada ? "Revogar emissão" : "Autorizar emissão"}
        </Button>
      </div>)}
      {mensagemAcesso && <p role="status" className="mt-2 text-sm">{mensagemAcesso}</p>}
    </details>}
    {arquivoDisponivel && <details className="rounded-lg border border-gray-200 bg-white p-4"
      onToggle={event => setHistoricoAberto(event.currentTarget.open)}>
      <summary className="cursor-pointer font-semibold">Histórico de notas emitidas</summary>
      {historicoAberto && <HistoricoFiscal key={coopId} />}
    </details>}
    <p role="status" className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
      {!servicoDisponivel ? "A emissão está bloqueada. Você pode consultar as entregas e preparar a conferência."
        : producao ? "Produção. A transmissão oficial exige confirmação de uma conta autorizada."
        : "Homologação local. Os rascunhos servem para conferência e não têm validade fiscal."}
    </p>
    <Card className="space-y-4 p-4">
      <div className="flex flex-wrap gap-2" role="group" aria-label="Tipo de operação">
        <Button type="button" variant={entrada ? "primary" : "secondary"} aria-pressed={entrada} onClick={() => {
          setTipo("entrada");
          setSelecionadas([]);
        }}>Entrada por cooperado</Button>
        <Button type="button" variant={entrada ? "secondary" : "primary"} aria-pressed={!entrada} onClick={() => {
          setTipo("saida");
          setSelecionadas([]);
        }}>Saída por instituição</Button>
      </div>
      <h2 className="text-lg font-semibold">{entrada ? "Entregas na ficha do cooperado" : "Entregas por destinatário"}</h2>
      <div className="grid gap-4 sm:grid-cols-2">
        {entrada ? <label>Cooperado
          <select className={inputClass} value={cooperadoId} onChange={(event) => {
            setCooperadoId(event.target.value);
            setSelecionadas([]);
          }}>
            <option value="">Selecione o cooperado</option>
            {cooperados.map((item) => <option key={item.id} value={item.id}>{item.nomeCompleto}</option>)}
          </select>
        </label> : null}
        <label>{entrada ? "Contrato das entregas" : "Contrato / instituição"}
          <select className={inputClass} value={instituicaoId} onChange={(event) => {
            setInstituicaoId(event.target.value);
            setSelecionadas([]);
            setContrato("");
            setSolicitacao("");
            setEmpenho("");
            setStatusReferencias(null);
          }}>
            <option value="">{entrada ? "Todos os contratos" : "Selecione o contrato"}</option>
            {instituicoes.map((item) => <option key={item.id} value={item.id}>{item.nome}</option>)}
          </select>
        </label>
        <label>Competência
          <input className={inputClass} type="month" value={mes} onChange={(event) => {
            setMes(event.target.value);
            setSelecionadas([]);
            setSolicitacao("");
          }} />
        </label>
      </div>
      {!entrada && destino && <p className="text-sm text-gray-600">CNPJ do destinatário {destino.cnpj || "pendente de cadastro"}</p>}
      {entrada && fornecedor && <p className="text-sm text-gray-600">A entrada usa a parcela registrada na ficha do cooperado.</p>}
      {entregas.length > 1 && <Button type="button" variant="secondary" onClick={() =>
        setSelecionadas(selecionadas.length === entregas.length ? [] : entregas.map(item => item.id))}>
        {selecionadas.length === entregas.length ? "Limpar seleção" : "Selecionar entregas do período"}
      </Button>}
      {(entrada ? cooperadoId : instituicaoId) && (entregas.length ? <ul className="max-h-96 divide-y overflow-auto">
        {entregas.map((item) => <li key={item.id} className="py-2">
          <label className="flex items-center justify-between gap-3">
            <span className="flex items-center gap-2">
              {<input type="checkbox" checked={selecionadas.includes(item.id)} onChange={(event) => {
                const marcado = event.target.checked;
                setSelecionadas((atuais) => marcado ? [...atuais, item.id] : atuais.filter((id) => id !== item.id));
              }} />}
              Entrega {item.numeroNota} · {item.dataEntrega.slice(0, 10)}
            </span>
            <span>{formatCurrency(item.valorBruto)}</span>
          </label>
        </li>)}
      </ul> : <p>Nenhuma entrega disponível para essa seleção e competência.</p>)}
    </Card>
    {user.role === "responsavel" && emissor && pessoaId && (documento.length === 14 || (entrada && documento.length === 11)) &&
      <details className="rounded-lg border border-gray-200 bg-white p-4">
        <summary className="cursor-pointer font-semibold">Dados fiscais {entrada ? "do cooperado" : "da instituição"}</summary>
        <PerfilFiscalContraParte key={JSON.stringify([coopId, tipo, pessoaId, documento])}
          tipo={entrada ? "cooperado" : "instituicao"} id={pessoaId} documento={documento} cnpj={emissor.cnpj}
          podeEditar={user.responsavelPrincipal === true} />
      </details>}
    {user.role === "responsavel" && <details className="rounded-lg border border-gray-200 bg-white p-4">
      <summary className="cursor-pointer font-semibold">Perfis fiscais dos produtos · {entrada ? "Entrada" : "Saída"}</summary>
      <PerfilFiscalProduto key={coopId} produtos={produtosFiscais} operacao={tipo} podeEditar={user.responsavelPrincipal === true} />
    </details>}
    {servicoDisponivel && !producao && entrada && user.role === "responsavel" && <Card className="space-y-3 p-4">
      <h2 className="text-lg font-semibold">Conferência em lote por cooperado</h2>
      <Button onClick={conferirLote} disabled={carregandoLote || enviandoLote || !mes}>
        {carregandoLote ? "Conferindo cooperados…" : "Conferir todos os cooperados do mês"}
      </Button>
      {loteAtual?.erro && <p role="alert">{loteAtual.erro}</p>}
      {comparativo?.length === 0 && <p role="status">Nenhuma ficha disponível para esta competência.</p>}
      {!!comparativo?.length && <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead><tr><th scope="col">Cooperado</th><th scope="col">Bruto das entregas</th>
            <th scope="col">Confirmado na nuvem</th><th scope="col">Diferença</th><th scope="col">Conferência</th><th scope="col">NF-e</th></tr></thead>
          <tbody>{comparativo.map(({ id, nome, local, confirmado, coincide }) => <tr key={id} className="border-t">
            <th className="py-2 pr-3 font-medium" scope="row">{nome}</th>
            <td>{local?.totalCentavos != null ? formatCurrency(local.totalCentavos / 100) : "Indisponível"}</td>
            <td>{confirmado?.totalCentavos != null ? formatCurrency(confirmado.totalCentavos / 100) : "Indisponível"}</td>
            <td>{local?.totalCentavos != null && confirmado?.totalCentavos != null
              ? formatCurrency((confirmado.totalCentavos - local.totalCentavos) / 100) : "—"}</td>
            <td>{coincide ? "Conferido" : confirmado?.erro ?? local?.erro ?? "Revisar entregas"}</td>
            <td><span role="status">{resultadosLote?.[id]?.mensagem ??
              (aptosLote.some(linha => linha.cooperadoId === id) ? "Disponível para teste" : "Envio indisponível")}</span></td>
          </tr>)}</tbody>
        </table>
      </div>}
      {aptosLote.length > 0 && <div className="space-y-2">
        <p className="text-sm text-gray-600">{aptosLote.length} de {comparativo?.length} cooperados disponíveis para envio no piloto de homologação.</p>
        <div className="flex flex-wrap gap-2">
          <Button disabled={enviandoLote || aptosLote.every(linha => resultadosLote?.[linha.cooperadoId]?.autorizada)}
            onClick={() => executarLote(false)}>Transmitir lote de teste</Button>
          <Button variant="secondary" disabled={enviandoLote} onClick={() => executarLote(true)}>Consultar lote de teste</Button>
        </div>
      </div>}
    </Card>}
    {<Card className="space-y-4 p-4">
      <h2 className="text-lg font-semibold">Conferência do rascunho</h2>
      {!entrada && destino && <>
        <div className="grid gap-4 sm:grid-cols-3">
          <label>Contrato<input className={inputClass} maxLength={80} disabled={carregandoReferencias} value={contrato} onChange={(e) => setContrato(e.target.value)} /></label>
          <label>Empenho<input className={inputClass} maxLength={80} disabled={carregandoReferencias} value={empenho} onChange={(e) => setEmpenho(e.target.value)} /></label>
          <label>Solicitação deste faturamento<input className={inputClass} value={solicitacao} onChange={(e) => setSolicitacao(e.target.value)} /></label>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Button type="button" variant="secondary" onClick={salvarReferencias}
            disabled={cnpjDestino.length !== 14 || salvandoReferencias || carregandoReferencias}>
            {salvandoReferencias ? "Salvando…" : "Salvar contrato e empenho para reutilizar"}
          </Button>
          <p role="status" className="text-sm text-gray-600">{carregandoReferencias ? "Buscando referências…" : textoReferencias}</p>
        </div>
      </>}
      {revisao.erro && <p role="alert" className="text-red-700">{revisao.erro}</p>}
      {revisao.rascunho && <p>{revisao.rascunho.entregaIds.length} entregas selecionadas · <strong>{formatCurrency(revisao.rascunho.totalCentavos / 100)}</strong></p>}
      {!!revisao.resumo?.length && <>
        <h3 className="font-semibold">Resumo por produto</h3>
        <p className="text-sm text-gray-600">Quantidades e preços vêm das entregas registradas no HB.</p>
        <ul className="max-h-72 divide-y overflow-auto text-sm">
          {revisao.resumo.map((item, index) => <li key={index} className="flex flex-wrap justify-between gap-2 py-2">
            <span>{item.produto} · {item.quantidade.toLocaleString("pt-BR", { maximumFractionDigits: 10 })} {item.unidade}</span>
            <span>{item.precoUnitario.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 10 })} por {item.unidade}</span>
            <strong>{formatCurrency(item.centavos / 100)}</strong>
          </li>)}
        </ul>
      </>}
      {revisao.rascunho && revisao.rascunho.itens.length > 0 && <details className="text-sm">
        <summary className="cursor-pointer font-medium">Conferir itens e valores por entrega</summary>
        <ul className="mt-2 max-h-72 divide-y overflow-auto">
          {revisao.rascunho.itens.map((item, index) => <li key={`${item.entregaId}:${index}`} className="flex justify-between gap-4 py-2">
            <span>{item.produto} · {item.quantidade.toLocaleString("pt-BR")} {item.unidade}</span>
            <span>{formatCurrency(item.centavos / 100)}</span>
          </li>)}
        </ul>
      </details>}
      {!!revisao.rascunho?.entregaIds.length && <details className="text-sm">
        <summary className="cursor-pointer font-medium">Comparar com uma NF-e existente</summary>
        <label className="mt-3 block">XML de referência
          <input className={inputClass} type="file" accept=".xml,application/xml,text/xml" onChange={event => {
            const arquivo = event.target.files?.[0];
            event.target.value = "";
            if (arquivo) void compararXml(arquivo);
          }} />
        </label>
        {xml?.mensagem && <p role="alert" className="mt-2 text-red-700">{xml.mensagem}</p>}
        {xml?.cadastroPendente && <p className="mt-2 text-amber-800">CPF ou CNPJ ausente no HB. Confira o cadastro para confirmar o destinatário.</p>}
        {xml?.centavos !== undefined && diferenca !== undefined && <p role="status" className="mt-2">
          Produtos da NF-e {xml.numero} · {formatCurrency(xml.centavos / 100)}.
          {diferenca === 0 ? " O total bruto selecionado coincide." :
            " As entregas selecionadas somam " + formatCurrency(Math.abs(diferenca) / 100) +
            (diferenca > 0 ? " a mais." : " a menos.")}
        </p>}
        {divergenciasXml && (divergenciasXml.length ? <div className="mt-3 space-y-2">
          <p>{divergenciasXml.length} linhas para revisar. O comparativo agrupa por descrição, unidade e preço unitário.</p>
          <ul className="max-h-72 divide-y overflow-auto">
            {divergenciasXml.map(item => <li key={JSON.stringify([item.produto, item.unidade, item.precoUnitario])} className="py-2">
              <strong>{item.produto}</strong> · {item.precoUnitario.toLocaleString("pt-BR", {
                style: "currency", currency: "BRL", maximumFractionDigits: 10,
              })} por {item.unidade}
              <p>HB {item.hb.quantidade.toLocaleString("pt-BR", { maximumFractionDigits: 4 })} {item.unidade} · {formatCurrency(item.hb.centavos / 100)}</p>
              <p>XML {item.xml.quantidade.toLocaleString("pt-BR", { maximumFractionDigits: 4 })} {item.unidade} · {formatCurrency(item.xml.centavos / 100)}</p>
            </li>)}
          </ul>
        </div> : <p className="mt-2">As linhas comparadas coincidem em quantidade, unidade, preço e valor.</p>)}
      </details>}
      {servicoDisponivel && xml?.modelo && <fieldset className="flex flex-wrap items-end gap-4">
        <legend className="text-sm font-medium">Condições da operação</legend>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={condicoes.semFrete}
            onChange={event => setCondicoesFiscais({ ...condicoes, semFrete: event.target.checked })} />
          Sem ocorrência de transporte
        </label>
        <label className="text-sm">Forma de pagamento
          <select className={inputClass} value={condicoes.pagamento}
            onChange={event => setCondicoesFiscais({ ...condicoes, pagamento: event.target.value })}>
            <option value="">Selecione</option>
            <option value="18">Transferência bancária ou carteira digital</option>
            <option value="90">Sem pagamento</option>
          </select>
        </label>
      </fieldset>}
      <div className="flex flex-wrap gap-2">
        {servicoDisponivel && <Button disabled={!podeExportar || conferindoNuvem} onClick={() => conferirNaNuvem()}>
          {conferindoNuvem ? "Conferindo na nuvem…" : "Conferir na nuvem"}
        </Button>}
        {servicoDisponivel && <Button variant="secondary" disabled={!podeExportar || conferindoNuvem}
          onClick={() => conferirNaNuvem(false, true)}>Preparar com dados fiscais</Button>}
        {!producao && podeEnviarPiloto && podeExportar && xml?.modelo?.ambiente === "1" &&
          diferenca === 0 && divergenciasXml?.length === 0 && <Button variant="secondary"
          disabled={conferindoNuvem} onClick={() => conferirNaNuvem(false, true, false, true)}>
          Vincular entregas à NF-e externa
        </Button>}
        <Button variant="secondary" disabled={!podeExportar || (!entrada && carregandoReferencias)} onClick={() => exportar(retornoFiscal?.rascunhoFiscal)}>
          Baixar rascunho para conferência
        </Button>
      </div>
      {retornoNuvem && <p role={retornoNuvem.ok ? "status" : "alert"} className={retornoNuvem.ok ? "text-green-800" : "text-red-700"}>
        {retornoNuvem.mensagem}
      </p>}
      {retornoFiscal && <div role={retornoFiscal.ok ? "status" : "alert"} className="text-sm">
        <p>{retornoFiscal.mensagem}</p>
        {!!retornoFiscal.pendencias?.length && <ul className="ml-5 list-disc">
          {retornoFiscal.pendencias.map((pendencia, index) => <li key={index}>{pendencia}</li>)}
        </ul>}
        {retornoFiscal.rascunhoFiscal?.previaIbsCbs?.totais && <p>
          Prévia de IBS/CBS sobre os valores dos produtos · IBS {formatCurrency(retornoFiscal.rascunhoFiscal.previaIbsCbs.totais.ibsCentavos / 100)}
          {" · CBS "}{formatCurrency(retornoFiscal.rascunhoFiscal.previaIbsCbs.totais.cbsCentavos / 100)}
        </p>}
        {!!retornoFiscal.rascunhoFiscal?.previaIbsCbs?.pendencias.length && <ul className="ml-5 list-disc">
          {retornoFiscal.rascunhoFiscal.previaIbsCbs.pendencias.map(pendencia => <li key={pendencia}>{pendencia}</li>)}
        </ul>}
      </div>}
      {producao && retornoFiscal?.codigo && <p className="text-sm break-all">
        Código de conferência <code>{retornoFiscal.codigo}</code>
      </p>}
      {producao && podeEmitir && retornoFiscal?.liberada && <div className="space-y-2">
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={confirmacaoOficial === retornoFiscal.assinaturaPrevia}
            onChange={event => setConfirmacaoOficial(event.target.checked ? retornoFiscal.assinaturaPrevia ?? "" : "")} />
          Confirmei os dados e autorizo a transmissão oficial à SEFAZ.
        </label>
        <Button disabled={conferindoNuvem || confirmacaoOficial !== retornoFiscal.assinaturaPrevia} onClick={() => void transmitirOficial()}>
          {retornoEnvio ? "Consultar resultado oficial" : "Transmitir NF-e oficial"}
        </Button>
        {retornoEnvio && <p role={retornoEnvio.ok ? "status" : "alert"}>{retornoEnvio.mensagem}</p>}
      </div>}
      {podeTransmitirSelecao && <div className="space-y-2">
        <p className="text-sm text-gray-600">A nota usa os valores das entregas simuladas selecionadas e o destinatário de homologação.</p>
        {!retornoEnvio && !retornoFiscal?.assinaturaPrevia && <Button disabled={conferindoNuvem}
          onClick={() => conferirNaNuvem(false, false, false, false, true)}>Preparar prévia de homologação</Button>}
        {retornoFiscal?.documentoDestinatario && <p className="text-sm">Documento do destinatário da prévia {retornoFiscal.documentoDestinatario}</p>}
        {!retornoEnvio && retornoFiscal?.assinaturaPrevia && <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={confirmacaoOficial === retornoFiscal.assinaturaPrevia}
            onChange={event => setConfirmacaoOficial(event.target.checked ? retornoFiscal.assinaturaPrevia ?? "" : "")} />
          Conferi os dados e autorizo o envio em homologação.
        </label>}
        <Button disabled={conferindoNuvem || (!retornoEnvio && (!retornoFiscal?.assinaturaPrevia ||
          confirmacaoOficial !== retornoFiscal.assinaturaPrevia))} onClick={() => conferirNaNuvem(true)}>
          {retornoEnvio ? "Consultar NF-e das entregas" : "Transmitir NF-e das entregas em homologação"}
        </Button>
        {retornoEnvio && <p role={retornoEnvio.ok ? "status" : "alert"}>{retornoEnvio.mensagem}</p>}
        {(retornoEnvio?.ok || retornoFiscal?.assinaturaPrevia) && <Button variant="secondary" disabled={conferindoNuvem} onClick={() => conferirNaNuvem(true, false, true)}>
          Conferir XML autorizado
        </Button>}
        {retornoXmlAutorizado && <p role={retornoXmlAutorizado.ok ? "status" : "alert"}>{retornoXmlAutorizado.mensagem}</p>}
      </div>}
    </Card>}
    {podeVerPiloto && <Card className="space-y-4 p-4">
      <h2 className="text-lg font-semibold">Transmissão de teste</h2>
      <p className="text-sm text-gray-600">Cada operação usa uma nota simulada de R$ 100,00, sem vínculo com as entregas e sem valor fiscal.</p>
      <div className="grid gap-4 sm:grid-cols-2">
        {(["entrada", "saida"] as const).map(operacao => <div key={operacao} className="space-y-2 rounded-lg border p-3">
          <h3 className="font-medium">{operacao === "entrada" ? "Entrada" : "Saída"}</h3>
          <div className="flex flex-wrap gap-2">
            {podeEnviarPiloto && (confirmarPiloto === operacao
              ? <Button disabled={pilotoOcupado} onClick={() => executarPiloto(operacao, true)}>Confirmar envio de teste</Button>
              : <Button disabled={pilotoOcupado} onClick={() => setConfirmarPiloto(operacao)}>Preparar envio</Button>)}
            <Button variant="secondary" disabled={pilotoOcupado} onClick={() => executarPiloto(operacao, false)}>Consultar resultado</Button>
          </div>
          <p role="status" className="text-sm">{retornoPiloto[operacao]}</p>
        </div>)}
      </div>
    </Card>}
    {emissor && user.role === "responsavel" && user.responsavelPrincipal === true &&
      <details className="rounded-lg border border-gray-200 bg-white p-4">
        <summary className="cursor-pointer font-semibold">Configuração do emitente e certificado</summary>
        <div className="mt-3"><ConfiguracaoFiscal key={emissor.cnpj} cnpj={emissor.cnpj} habilitada={cadastroHabilitado} producao={producao} />
          <ModeloFiscalXml key={emissor.cnpj} cnpj={emissor.cnpj} />
        </div>
      </details>}
  </div>;
}
