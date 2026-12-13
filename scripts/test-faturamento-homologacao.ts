import assert from "node:assert/strict";
import type { FichaCorrida, NotaPedido } from "../src/types";
import { listarEntregasEntrada, listarEntregasFaturaveis, montarRascunhoNfe, resumirEntradasPorCooperado, resumirItensRascunho } from "../src/lib/faturamento/rascunhoNfe";
import { consultarCredencialNfe, consultarCredencialNfeHomologacao, criarFocusHomologacao, primeiroEnvioNfeHomologacao } from "../src/lib/faturamento/focusHomologacao";
import { consultarEmitenteFiscalFocus, criarEmitenteFiscalFocus, montarCadastroFiscalFocus, obterCredencialHomologacaoFocus, simularCadastroFiscalFocus } from "../src/lib/faturamento/cadastroFiscalFocus";
import { validarReferenciasFaturamento } from "../src/lib/faturamento/referenciasFaturamento";
import { itensComparaveisDoXml, lerDocumentoModeloNfe, lerModeloXmlNfe, lerNumeracaoDocumentoHistoricoNfe } from "../src/lib/faturamento/modeloXmlNfe";
import { validarPerfilContraParte } from "../src/lib/faturamento/perfilContraParte";
import { calcularIbsCbsIntegral, validarPerfilProdutoFiscal } from "../src/lib/faturamento/perfilProdutoFiscal";
import { compararItensXml } from "../src/lib/faturamento/compararItensXml";
import { montarPreviaIbsCbs } from "../src/lib/faturamento/previaIbsCbs";
import { montarItensNfe } from "../src/lib/faturamento/itensNfe";
import { montarCabecalhoNfe } from "../src/lib/faturamento/cabecalhoNfe";
import { montarDadosNfe } from "../src/lib/faturamento/dadosNfe";
import { lerNumeracaoNfeProducao, reservarNumeracaoNfe } from "../src/lib/faturamento/numeracaoNfe";
import { registrarEEnviarNfeNumerada } from "../src/lib/faturamento/envioNfeNumerada";
import { assinarPreviaNfe, emitirNfeProducao, identificarPrimeiraEmissao, previaNfeConfirmada, producaoFiscalLiberavel } from "../src/lib/faturamento/emissaoProducao";
import { criarFocusNfe } from "../src/lib/faturamento/focusHomologacao";
import { atualizarNumeracaoFiscalFocus, obterCredencialFocus } from "../src/lib/faturamento/cadastroFiscalFocus";
import { divergenciasXmlAutorizado } from "../src/lib/faturamento/modeloXmlNfe";
import { obterOuArquivarDocumento } from "../src/lib/faturamento/arquivoHomologacao";
import { conferirNotaExterna } from "../src/lib/faturamento/notaExterna";
import { documentoDestinatarioNfe, referenciaEnvioHomologacao, registrarEEnviarNfeHomologacao } from "../src/lib/faturamento/registroEnvioHomologacao";
import { aplicarPerfisNaNotaPiloto, montarNotaPiloto, montarNotaPilotoDasEntregas, selecaoPilotoNfe } from "../src/lib/faturamento/pilotoNfe";
import { POST as postarPiloto } from "../src/app/api/faturamento/piloto/route";
import { POST as postarConferencia } from "../src/app/api/faturamento/conferencia/route";

const nsNfe = "http://www.portalfiscal.inf.br/nfe";
function el(nome: string, conteudo: string | Element[], id?: string): Element {
  return {
    localName: nome, namespaceURI: nsNfe, children: Array.isArray(conteudo) ? conteudo : [],
    textContent: typeof conteudo === "string" ? conteudo : "",
    getAttribute: (atributo: string) => atributo === "Id" ? id ?? null : null,
  } as unknown as Element;
}
const cnpjXml = "62351750000165";
const chave = "152612" + cnpjXml + "550010000000741300000074";
assert.equal(documentoDestinatarioNfe({ cpf_destinatario: "123.456.789-09" }), "12345678909");
assert.equal(documentoDestinatarioNfe({ cnpj_destinatario: "99.999.999/0001-91" }), "99999999000191");
assert.equal(documentoDestinatarioNfe({ cpf_destinatario: "12345678909", cnpj_destinatario: "99999999000191" }), null);
const assinaturaFiscal = assinarPreviaNfe("homologacao:nota-original", "operador-1", "segredo-ficticio");
assert.equal(previaNfeConfirmada(assinaturaFiscal, "homologacao:nota-original", "operador-1", "segredo-ficticio"), true);
assert.equal(previaNfeConfirmada(assinaturaFiscal, "homologacao:nota-alterada", "operador-1", "segredo-ficticio"), false);
assert.equal(previaNfeConfirmada(assinaturaFiscal, "homologacao:nota-original", "operador-2", "segredo-ficticio"), false);
assert.equal(previaNfeConfirmada(assinaturaFiscal, "nota-original", "operador-1", "segredo-ficticio"), false);
async function testarAtualizacaoNumeracao() {
  let numeroFocus = 1;
  const chamadas: string[] = [];
  const transporte: typeof fetch = async (input, init) => {
    const url = new URL(String(input));
    if (init?.method !== "PUT") return Response.json([{ id: 123, cnpj: cnpjXml,
      serie_nfe_producao: "1", proximo_numero_nfe_producao: String(numeroFocus) }]);
    assert.equal(url.pathname, "/v2/empresas/123");
    assert.deepEqual(JSON.parse(String(init.body)), { serie_nfe_producao: "1", proximo_numero_nfe_producao: "82" });
    const simulacao = url.searchParams.get("dry_run") === "1";
    chamadas.push(simulacao ? "simulacao" : "gravacao");
    if (!simulacao) {
      numeroFocus = 82;
      throw Error("Resposta perdida depois da gravação");
    }
    return new Response(null, { status: 204 });
  };
  assert.equal(await atualizarNumeracaoFiscalFocus(cnpjXml, "ficticio", 1, 82, transporte), "confirmada");
  assert.equal(await atualizarNumeracaoFiscalFocus(cnpjXml, "ficticio", 1, 82, transporte), "confirmada");
  assert.equal(await atualizarNumeracaoFiscalFocus(cnpjXml, "ficticio", 1, 81, transporte), "divergente");
  assert.deepEqual(chamadas, ["simulacao", "gravacao"]);
}
function xmlModelo(tipo: string, chaveProtocolo = chave) {
  return el("nfeProc", [
    el("NFe", [el("infNFe", [
      el("ide", [el("tpNF", tipo), el("mod", "55"), el("nNF", "74")]),
      el("emit", [el("CNPJ", cnpjXml), el("CRT", "3")]),
      el("dest", [el("CPF", "12345678900")]),
      el("det", [
        el("prod", [el("xProd", "Abóbora"), el("NCM", "07099300"), el("CFOP", tipo === "0" ? "1131" : "5101")]),
        el("imposto", [el("ICMS", [el("ICMS40", [el("CST", "40")])]),
          el("PIS", [el("PISNT", [el("CST", "07")])]),
          el("COFINS", [el("COFINSNT", [el("CST", "08")])]),
          el("IBSCBS", [el("CST", "000"), el("cClassTrib", "000001")])]),
      ]),
      el("total", [el("ICMSTot", [el("vNF", "15198.93"), el("vProd", "15198.80")])]),
    ], "NFe" + chave)]),
    el("protNFe", [el("infProt", [el("chNFe", chaveProtocolo), el("cStat", "100"), el("tpAmb", "1")])]),
  ]);
}
const modeloEntrada = lerDocumentoModeloNfe(xmlModelo("0"), cnpjXml);
assert.deepEqual(lerNumeracaoDocumentoHistoricoNfe(xmlModelo("0"), cnpjXml), { serie: 1, inicio: 74, fim: 74 });
function cancelamentoHistorico(ambiente: string) {
  return el("procEventoNFe", [el("retEvento", [el("infEvento", [el("tpAmb", ambiente),
    el("chNFe", chave), el("cStat", "135"), el("tpEvento", "110111")])])]);
}
assert.deepEqual(lerNumeracaoDocumentoHistoricoNfe(cancelamentoHistorico("1"), cnpjXml), { serie: 1, inicio: 74, fim: 74 });
assert.throws(() => lerNumeracaoDocumentoHistoricoNfe(cancelamentoHistorico("2"), cnpjXml), /produção/);
assert.throws(() => lerNumeracaoDocumentoHistoricoNfe(xmlModelo("0"), "11111111000100"), /CNPJ/);
const inutilizacao = el("procInutNFe", [el("retInutNFe", [el("infInut", [el("cStat", "102"),
  el("tpAmb", "1"), el("mod", "55"), el("CNPJ", cnpjXml), el("serie", "1"), el("nNFIni", "82"), el("nNFFin", "85")])])]);
assert.deepEqual(lerNumeracaoDocumentoHistoricoNfe(inutilizacao, cnpjXml), { serie: 1, inicio: 82, fim: 85 });
assert.equal(modeloEntrada.operacao, "entrada");
assert.equal(modeloEntrada.itens[0].cfop, "1131");
assert.equal(modeloEntrada.itens[0].classeIbsCbs, "000001");
assert.equal(modeloEntrada.itens[0].pis, "07");
assert.equal(modeloEntrada.itens[0].cofins, "08");
assert.equal(modeloEntrada.valorNota, 15198.93);
assert.equal(modeloEntrada.valorProdutos, 15198.80);
assert.equal(modeloEntrada.documentoDestino, "12345678900");
const aboboraXml = { produto: "Abóbora", unidade: "KG", quantidade: 5, precoUnitario: 2, centavos: 1000 };
assert.deepEqual(compararItensXml([{ ...aboboraXml, produto: "ABOBORA", unidade: "kg" }], [aboboraXml]), []);
assert.equal(compararItensXml([{ ...aboboraXml, quantidade: 2, precoUnitario: 5 }], [aboboraXml]).length, 2);
assert.equal(compararItensXml([{ ...aboboraXml, quantidade: 4 }], [aboboraXml])[0].hb.quantidade, 4);
assert.equal(lerDocumentoModeloNfe(xmlModelo("1"), cnpjXml).operacao, "saida");
assert.throws(() => lerDocumentoModeloNfe(xmlModelo("0"), "11111111000100"), /outro emitente/);
assert.throws(() => lerDocumentoModeloNfe(xmlModelo("0", "0".repeat(44)), cnpjXml), /protocolo/);
assert.throws(() => lerModeloXmlNfe("<!DOCTYPE nfeProc>", cnpjXml), /declarações externas/);
const perfilFiscal = { logradouro: "Rua de Teste", numero: "1", bairro: "Centro", municipio: "Belém",
  uf: "pa", cep: "66000-001", indicadorIe: "9", inscricaoEstadual: "" };
assert.equal(validarPerfilContraParte(perfilFiscal)?.uf, "PA");
assert.equal(validarPerfilContraParte(perfilFiscal)?.cep, "66000001");
assert.equal(validarPerfilContraParte({ ...perfilFiscal, indicadorIe: "1" }), null);
assert.equal(validarPerfilContraParte({ ...perfilFiscal, indicadorIe: "2", inscricaoEstadual: "12345" }), null);
const contraparte = { ...validarPerfilContraParte(perfilFiscal)!, documento: "12345678900", nome: "Cooperado" };
const modeloCabecalho = { natureza: "Entrada de Cooperado Fixacao de Preco", crt: "3",
  localDestino: "1", finalidade: "1", consumidorFinal: "1", presenca: "0" };
const cabecalho = montarCabecalhoNfe(cnpjXml, "entrada", { uf: "PA", crt: "3" }, contraparte, modeloCabecalho);
assert.equal(cabecalho.local_destino, 1);
assert.equal(cabecalho.cpf_destinatario, contraparte.documento);
assert.throws(() => montarCabecalhoNfe(cnpjXml, "entrada", { uf: "AM", crt: "3" }, contraparte, modeloCabecalho), /UFs/);
assert.throws(() => montarCabecalhoNfe(cnpjXml, "entrada", { uf: "PA", crt: "1" }, contraparte, modeloCabecalho), /regime/);
const baseChave = chave.slice(0, -1);
const chaveValida = baseChave + ((11 - [...baseChave].reverse().reduce((soma, digito, indice) =>
  soma + Number(digito) * (2 + indice % 8), 0) % 11) % 10);
const externa = { chave: chaveValida, ambiente: "1", operacao: "entrada", documento: contraparte.documento,
  centavos: aboboraXml.centavos, itens: [aboboraXml] };
assert.equal(conferirNotaExterna(externa, cnpjXml, "entrada", contraparte.documento, [aboboraXml], 1000), chaveValida);
assert.equal(conferirNotaExterna({ ...externa, ambiente: "2" }, cnpjXml, "entrada", contraparte.documento, [aboboraXml], 1000), null);
assert.equal(conferirNotaExterna(externa, cnpjXml, "entrada", contraparte.documento,
  [{ ...aboboraXml, unidade: "UN" }], 1000), null);
const perfilProduto = { ncm: "07099300", cfop: "1131", origem: "0", icms: "40", pis: "07",
  cofins: "07", cstIbsCbs: "000", classeIbsCbs: "000001" };
assert.deepEqual(validarPerfilProdutoFiscal({ ...perfilProduto, precoUnitario: 99 }, "entrada"), perfilProduto);
assert.equal(validarPerfilProdutoFiscal(perfilProduto, "saida"), null);
assert.equal(validarPerfilProdutoFiscal({ ...perfilProduto, classeIbsCbs: "200001" }, "entrada"), null);
const perfilComAliquotas = { ...perfilProduto, anoAliquotas: "2026", aliquotaIbsUf: "0.1",
  aliquotaIbsMunicipal: "0", aliquotaCbs: "0.9" };
assert.deepEqual(validarPerfilProdutoFiscal({ ...perfilComAliquotas, aliquotaCbs: "0,9" }, "entrada"), perfilComAliquotas);
assert.equal(validarPerfilProdutoFiscal({ ...perfilComAliquotas, aliquotaIbsMunicipal: "" }, "entrada"), null);
assert.equal(calcularIbsCbsIntegral(9880, perfilComAliquotas, "2026").cbs_valor, 0.89);
assert.equal(calcularIbsCbsIntegral(500, perfilComAliquotas, "2026").ibs_uf_valor, 0.01);
assert.throws(() => calcularIbsCbsIntegral(9880, perfilComAliquotas, "2027"), /vigentes/);
const itensEntrada74 = [
  ["Abóbora", "KG", 139, 5.71, 79369], ["Alface", "UN", 571, 5.94, 339174],
  ["Batata doce", "KG", 89, 7.93, 70577], ["Coentro e cebolinha", "MC", 238, 5.66, 134708],
  ["Laranja", "KG", 537, 8.45, 453765], ["Melancia", "UN", 88, 32, 281600],
  ["Pepino", "KG", 63, 8.16, 51408], ["Couve", "MC", 178, 6.14, 109292],
] as const;
const rascunhoEntrada74 = { totalCentavos: 1519893, entregaIds: ["referencia-historica"],
  itens: itensEntrada74.map(([produto, unidade, quantidade, precoUnitario, centavos]) =>
    ({ entregaId: "referencia-historica", produtoId: produto, produto, unidade, quantidade, precoUnitario, centavos })) };
const perfisEntrada74 = new Map(itensEntrada74.map(([produto]) => [produto as string, perfilComAliquotas]));
assert.deepEqual(montarPreviaIbsCbs(rascunhoEntrada74, perfisEntrada74, "2026").totais, { ibsCentavos: 1520, cbsCentavos: 13679 });
assert.equal(montarPreviaIbsCbs(rascunhoEntrada74, perfisEntrada74, "2027").totais, null);
const itensNfeEntrada = montarItensNfe(montarPreviaIbsCbs(rascunhoEntrada74, perfisEntrada74, "2026"), "entrada", 1, 1519893);
assert.equal(itensNfeEntrada.length, itensEntrada74.length);
assert.equal(itensNfeEntrada.reduce((soma, item) => soma + Math.round(item.valor_bruto * 100), 0), 1519893);
assert.throws(() => montarItensNfe(montarPreviaIbsCbs(rascunhoEntrada74, perfisEntrada74, "2026"), "saida", 1, 1519893));

assert.deepEqual(validarReferenciasFaturamento({
  contrato: " 49/2026 ", empenho: "1461/2026", solicitacao: "910/2026",
}), { contrato: "49/2026", empenho: "1461/2026" });
assert.deepEqual(validarReferenciasFaturamento({ contrato: "", empenho: "" }), { contrato: "", empenho: "" });
assert.equal(validarReferenciasFaturamento({ contrato: "x".repeat(81), empenho: "" }), null);
assert.equal(validarReferenciasFaturamento({ contrato: "49/2026", empenho: "a\nb" }), null);

const entrega = {
  id: "entrega-1", numeroNota: "1", cooperativaId: "coop-a", instituicaoId: "fme",
  mesReferencia: "2026-11", status: "conferida", valorBruto: 17.13,
  itens: [{ produtoInstituicaoId: "abobora", produtoNome: "Abóbora", unidade: "KG",
    quantidade: 3, precoUnitario: 5.71, valorBruto: 17.13 }],
} as NotaPedido;
const resultado = listarEntregasFaturaveis([
  entrega,
  { ...entrega, cooperativaId: "coop-b" },
  { ...entrega, instituicaoId: "outro" },
  { ...entrega, mesReferencia: "2026-12" },
  { ...entrega, status: "rejeitada" },
  { ...entrega, id: "entrega-2", status: "pago" },
], "coop-a", "fme", "2026-11");
assert.deepEqual(resultado.map(n => n.id), ["entrega-1", "entrega-2"]);
assert.equal(montarRascunhoNfe(resultado).totalCentavos, 3426);
const linhas = montarRascunhoNfe(resultado).itens;
assert.deepEqual(resumirItensRascunho(linhas), [
  { produtoId: "abobora", produto: "Abóbora", unidade: "KG", quantidade: 6, precoUnitario: 5.71, centavos: 3426 },
]);
assert.equal(resumirItensRascunho([linhas[0], { ...linhas[1], precoUnitario: 6 }]).length, 2);
const ficha = {
  id: "ficha-1", cooperativaId: "coop-a", cooperadoId: "a", mesReferencia: "2026-11",
  notaPedidoId: entrega.id, valorBruto: 5.71,
  itens: [{ ...entrega.itens[0], quantidade: 1, valorBruto: 5.71 }],
} as FichaCorrida;
const entrada = listarEntregasEntrada([entrega], [
  ficha, ficha, { ...ficha, id: "ficha-2", cooperadoId: "b" },
  { ...ficha, id: "ficha-3", cooperativaId: "coop-b" },
], "coop-a", "a", "2026-11");
assert.equal(montarRascunhoNfe(entrada).totalCentavos, 571);
const lote = resumirEntradasPorCooperado([entrega], [
  ficha,
  { ...ficha, id: "ficha-b", cooperadoId: "b", notaPedidoId: "excluida" },
  { ...ficha, cooperativaId: "coop-b" },
], "coop-a", "2026-11");
assert.equal(lote.length, 2);
assert.equal(lote[0].totalCentavos, 571);
assert.equal(lote[1].totalCentavos, null);
assert.match(lote[1].erro ?? "", /sem confirmação/);
const outroContrato = { ...entrega, id: "outra-entrega", instituicaoId: "outro", valorBruto: 18,
  itens: [{ ...entrega.itens[0], precoUnitario: 6, valorBruto: 18 }] };
const fichaOutroContrato = { ...ficha, id: "outra-ficha", notaPedidoId: outroContrato.id, valorBruto: 18, itens: outroContrato.itens };
assert.equal(resumirEntradasPorCooperado([entrega, outroContrato], [ficha, fichaOutroContrato], "coop-a", "2026-11", "fme")[0].totalCentavos, 571);
assert.equal(resumirEntradasPorCooperado([entrega, outroContrato], [ficha, fichaOutroContrato], "coop-a", "2026-11", "outro")[0].totalCentavos, 1800);
assert.throws(() => montarRascunhoNfe(listarEntregasEntrada([entrega], [
  { ...ficha, itens: undefined },
], "coop-a", "a", "2026-11")), /sem produtos/);
assert.equal(montarRascunhoNfe([]).totalCentavos, 0);
assert.throws(() => montarRascunhoNfe([entrega, entrega]), /duplicada/);
assert.throws(() => montarRascunhoNfe([{ ...entrega, itens: [] }]), /sem produtos/);
assert.throws(() => montarRascunhoNfe([{ ...entrega, valorBruto: 17.14 }]), /diverge/);
for (const quantidade of [0, -1, NaN, Infinity]) {
  assert.throws(() => montarRascunhoNfe([{
    ...entrega, itens: [{ ...entrega.itens[0], quantidade }],
  }]), /Revise/);
}
assert.throws(() => montarRascunhoNfe([{
  ...entrega, itens: [{ ...entrega.itens[0], valorBruto: 17.14 }],
}]), /Revise/);
async function testarIntegrador() {
  const leitorXml = criarFocusHomologacao("token-simulado", async (url, init) => {
    assert.equal(new URL(String(url)).hostname, "homologacao.focusnfe.com.br");
    assert.equal(init?.redirect, "error");
    return new Response("<nfeProc/>");
  });
  assert.equal(await leitorXml.obterXml("/arquivos_development/teste.xml"), "<nfeProc/>");
  await assert.rejects(() => leitorXml.obterXml("https://api.focusnfe.com.br/arquivos/teste.xml"), /inválido/);
  await assert.rejects(() => leitorXml.obterXml("/v2/nfe/teste.xml"), /inválido/);
  const pedidoExterno = new Request("http://localhost:3095/api/faturamento/piloto", {
    method: "POST", headers: { origin: "https://example.org" },
  });
  process.env.HB_FISCAL_HOMOLOGACAO = "1";
  delete process.env.VERCEL_ENV;
  assert.equal((await postarPiloto(pedidoExterno)).status, 403);
  process.env.VERCEL_ENV = "production";
  assert.equal((await postarPiloto(pedidoExterno)).status, 404);
  const chamadas: Array<{ url: string; init?: RequestInit }> = [];
  const focus = criarFocusHomologacao("token-de-teste", async (url, init) => {
    chamadas.push({ url: String(url), init });
    const retorno = init?.method === "POST"
      ? { status: "processando_autorizacao" }
      : { status: "erro_autorizacao", mensagem: "Rejeição simulada" };
    return Response.json(retorno, { status: init?.method === "POST" ? 202 : 200 });
  });
  assert.equal((await focus.transmitir("entrega-1", { teste: true })).statusHttp, 202);
  assert.deepEqual((await focus.consultar("entrega-1")).dados, {
    status: "erro_autorizacao", mensagem: "Rejeição simulada",
  });
  assert.throws(() => focus.consultar("../producao"), /inválida/);
  assert.throws(() => criarFocusHomologacao(""), /ausente/);
  assert.equal(chamadas.length, 2);
  assert.ok(chamadas.every(({ url, init }) =>
    new URL(url).hostname === "homologacao.focusnfe.com.br" && init?.redirect === "error"));
  assert.equal(chamadas[0].init?.body, '{"teste":true}');
  const form = new FormData();
  for (const [key, value] of Object.entries({
    cnpj: "11111111000100", nome: "Outro emitente", inscricao_estadual: "750546875",
    cep: "68138-000", uf: "pa", regime_tributario: "3", logradouro: "Rua de teste",
    numero: "SN", municipio: "Placas", bairro: "Centro", senha_certificado: " senha de teste ",
  })) form.set(key, value);
  form.set("certificado", new Blob(["simulado"]), "teste.pfx");
  const cadastro = montarCadastroFiscalFocus(form, "62351750000165", "CoopeagriPla");
  assert.ok(cadastro);
  assert.equal(cadastro.dados.cnpj, "62351750000165");
  assert.equal(cadastro.dados.nome, "CoopeagriPla");
  assert.equal(cadastro.senha, " senha de teste ");
  const simulado = await simularCadastroFiscalFocus(cadastro, "master-de-teste", async (input, init) => {
    const url = new URL(String(input));
    assert.equal(url.hostname, "api.focusnfe.com.br");
    assert.equal(url.pathname, "/v2/empresas");
    assert.equal(url.searchParams.get("dry_run"), "1");
    assert.equal(init?.redirect, "error");
    const payload = JSON.parse(String(init?.body));
    assert.equal(payload.certificado_especifico, true);
    assert.equal(payload.cnpj, "62351750000165");
    assert.equal(Buffer.from(payload.arquivo_certificado_base64, "base64").toString(), "simulado");
    return Response.json({ token: "valor que não deve retornar ao navegador" }, { status: 200 });
  });
  assert.equal(simulado, 200);
  assert.equal(await criarEmitenteFiscalFocus(cadastro, "master-de-teste", async (input, init) => {
    assert.equal(String(input), "https://api.focusnfe.com.br/v2/empresas");
    const payload = JSON.parse(String(init?.body));
    assert.equal(payload.cnpj, "62351750000165");
    assert.equal(payload.enviar_email_homologacao, false);
    assert.equal(payload.enviar_email_destinatario, false);
    return new Response(null, { status: 201 });
  }), 201);
  const conectado = await consultarEmitenteFiscalFocus("62351750000165", "master-de-teste", async (input, init) => {
    const url = new URL(String(input));
    assert.equal(url.origin, "https://api.focusnfe.com.br");
    assert.equal(url.pathname, "/v2/empresas");
    assert.equal(url.searchParams.get("cnpj"), "62351750000165");
    assert.equal(init?.method, undefined);
    assert.equal(init?.body, undefined);
    return Response.json([{ cnpj: "62.351.750/0001-65", token: "não deve retornar ao navegador" }]);
  });
  assert.deepEqual(conectado, { status: 200, cadastrado: true });
  assert.deepEqual(await consultarEmitenteFiscalFocus("62351750000165", "master-de-teste",
    async () => Response.json([{ cnpj: "11111111000100" }])), { status: 200, cadastrado: false });
  const cnpj = "62351750000165";
  const piloto = "80f5917a-1f53-478d-ad20-d0bd0025c";
  const segundaEntrega = piloto + "012";
  assert.equal(selecaoPilotoNfe("entrada", "2026-12", piloto + "004", [segundaEntrega]), true);
  assert.equal(selecaoPilotoNfe("entrada", "2026-12", piloto + "001", [segundaEntrega]), false);
  assert.equal(selecaoPilotoNfe("saida", "2026-12", piloto + "002", [segundaEntrega]), false);
  const segundaNota = montarNotaPilotoDasEntregas(cnpj, "entrada", montarRascunhoNfe([{
    ...entrega, id: segundaEntrega, valorBruto: 49.4,
    itens: [{ ...entrega.itens[0], produtoInstituicaoId: piloto + "003", quantidade: 4, precoUnitario: 12.35, valorBruto: 49.4 }],
  }]));
  assert.equal(segundaNota.cpf_destinatario, "11144477735");
  assert.equal(segundaNota.valor_total, 49.4);
  assert.equal(segundaNota.items[0].cbs_valor, 0.44);
  const contraparte = validarPerfilContraParte(perfilFiscal);
  assert.ok(contraparte);
  const notaComPerfis = aplicarPerfisNaNotaPiloto({ ...segundaNota, data_emissao: "2026-12-10T12:00:00Z" },
    { ...contraparte, documento: "11144477735" }, perfilComAliquotas);
  assert.equal(notaComPerfis.valor_total, 49.4);
  assert.equal(notaComPerfis.cep_destinatario, "66000001");
  assert.equal(notaComPerfis.items[0].cfop, "1131");
  assert.equal(notaComPerfis.items[0].cbs_valor, 0.44);
  assert.throws(() => aplicarPerfisNaNotaPiloto(segundaNota, { ...contraparte, documento: "11144477735" },
    { ...perfilProduto, icms: "00" }), /regras de cálculo/);
  for (const [operacao, tipo] of [["entrada", 0], ["saida", 1]] as const) {
    const nota = montarNotaPiloto(cnpj, operacao);
    assert.equal(nota.cnpj_emitente, cnpj);
    assert.equal(nota.tipo_documento, tipo);
    assert.equal(nota.items.reduce((soma, item) => soma + item.valor_bruto, 0), nota.valor_total);
    assert.equal("email_destinatario" in nota, false);
  }
  assert.throws(() => montarNotaPiloto("11111111000100", "entrada"), /fora do piloto/);
  const identidade = { cnpj, operacao: "entrada" as const, cooperadoId: "cooperado-a", entregaIds: ["a", "b"] };
  const ref = referenciaEnvioHomologacao(identidade);
  assert.equal(referenciaEnvioHomologacao({ ...identidade, entregaIds: ["b", "a"] }), ref);
  assert.notEqual(referenciaEnvioHomologacao({ ...identidade, cooperadoId: "cooperado-b" }), ref);
  assert.notEqual(referenciaEnvioHomologacao({ ...identidade, cnpj: "11111111000100" }), ref);
  const storage = { rpc: async (nome: string, args: { p_referencia: string }) => {
    assert.equal(nome, "hb_fiscal_reservar_entregas");
    assert.equal(args.p_referencia, ref);
    return { data: true };
  }, storage: { from: () => ({ upload: async (path: string, _: string, options: { upsert: boolean }) => {
    assert.equal(path, `${cnpj}/faturamento-homologacao/envios/${ref}.json`);
    assert.equal(options.upsert, false);
    return { error: { statusCode: "409" } };
  } }) } } as unknown as Parameters<typeof registrarEEnviarNfeHomologacao>[0];
  assert.equal((await registrarEEnviarNfeHomologacao(storage, identidade, {
    cnpj_emitente: cnpj, tipo_documento: 0,
  }, "teste")).estado, "consultar_referencia");
  const colisao = { rpc: async () => ({ data: false }) } as unknown as typeof storage;
  assert.equal((await registrarEEnviarNfeHomologacao(colisao, identidade, {
    cnpj_emitente: cnpj, tipo_documento: 0,
  }, "teste")).estado, "entrega_em_outro_lote");
  const acesso = await obterCredencialHomologacaoFocus(cnpj, "master", async () => Response.json([
    { cnpj: "11111111000100", token_homologacao: "outra-cooperativa" },
    { cnpj, token_homologacao: "teste", token_producao: "nunca-utilizado" },
  ]));
  assert.equal(acesso.credencial, "teste");
  const ausente = () => Response.json({ codigo: "nao_encontrado" }, { status: 404 });
  assert.equal(await consultarCredencialNfeHomologacao("teste", "ref", async () => ausente()), true);
  assert.equal(await consultarCredencialNfeHomologacao("teste", "ref",
    async () => Response.json({}, { status: 401 })), false);
  assert.equal(await consultarCredencialNfe("producao", "token-ficticio", "consulta-ficticia", async (input, init) => {
    assert.equal(String(input), "https://api.focusnfe.com.br/v2/nfe/consulta-ficticia");
    assert.equal(init?.method, "GET");
    assert.equal(init?.body, undefined);
    return ausente();
  }), true);
  const payload = { cnpj_emitente: cnpj, tipo_documento: 0 };
  const passos: string[] = [];
  const envio = await primeiroEnvioNfeHomologacao(cnpj, "entrada", "ref", payload, "teste", async (_, init) => {
    passos.push(init?.method ?? "");
    if (init?.method === "POST") throw new Error("timeout");
    return passos.length === 1 ? ausente()
      : Response.json({ cnpj_emitente: cnpj, ref: "ref", status: "processando_autorizacao" });
  });
  assert.deepEqual(passos, ["GET", "POST", "GET"]);
  assert.equal(envio.estado, "consultado");
  assert.equal((await primeiroEnvioNfeHomologacao(cnpj, "entrada", "ref", payload, "teste",
    async (_, init) => {
      assert.equal(init?.method, "GET");
      return Response.json({ cnpj_emitente: cnpj, ref: "ref", status: "autorizado" });
    })).estado, "consultado");
  await assert.rejects(() => primeiroEnvioNfeHomologacao(cnpj, "saida", "ref", payload, "teste"), /emitente ou ao tipo/);
  form.set("certificado", new Blob(["simulado"]), "teste.txt");
  assert.equal(montarCadastroFiscalFocus(form, "62351750000165", "CoopeagriPla"), null);
  console.log("OK — rascunho fiscal, cadastro por CNPJ e integração com respostas simuladas");
}
async function testarOperacoesFicticias() {
  const emitente = "00000000000000";
  const selecaoOficial = { cnpj: emitente, operacao: "saida" as const, entregaIds: ["b", "a"] };
  const corpoOficial = { valor_total: 62.5, data_emissao: "2027-01-01T13:00:00Z" };
  const aprovacao = identificarPrimeiraEmissao(selecaoOficial, corpoOficial);
  assert.equal(identificarPrimeiraEmissao({ ...selecaoOficial, entregaIds: ["a", "b"] }, corpoOficial), aprovacao);
  assert.notEqual(identificarPrimeiraEmissao({ ...selecaoOficial, cnpj: "00000000000001" }, corpoOficial), aprovacao);
  assert.notEqual(identificarPrimeiraEmissao(selecaoOficial, { ...corpoOficial, valor_total: 62.51 }), aprovacao);
  assert.equal(producaoFiscalLiberavel(new Date("2027-01-01T02:59:59Z"), "1"), false);
  assert.equal(producaoFiscalLiberavel(new Date("2027-01-01T03:00:00Z"), "1"), true);
  assert.equal(producaoFiscalLiberavel(new Date("2027-01-01T03:00:00Z"), undefined), false);
  await assert.rejects(() => emitirNfeProducao({} as Parameters<typeof emitirNfeProducao>[0],
    { role: "responsavel", responsavelPrincipal: true, cooperativaCnpj: emitente },
    { cnpj: emitente, operacao: "saida", entregaIds: ["ficticia"] }, {}), /emissão oficial está bloqueada/);
  const credencialProducao = await obterCredencialFocus(emitente, "master-ficticio", "producao", async input => {
    assert.equal(new URL(String(input)).searchParams.get("cnpj"), emitente);
    return Response.json([
      { cnpj: "00000000000001", token_producao: "outra-empresa" },
      { cnpj: emitente, token_homologacao: "homolog", token_producao: "oficial-ficticio",
        serie_nfe_producao: "2", proximo_numero_nfe_producao: "120" },
    ]);
  });
  const focusOficial = criarFocusNfe("producao", credencialProducao.credencial!, async (input, init) => {
    assert.equal(new URL(String(input)).origin, "https://api.focusnfe.com.br");
    assert.equal(new Headers(init?.headers).get("Authorization"), "Basic " + Buffer.from("oficial-ficticio:").toString("base64"));
    return Response.json({ status: "processando_autorizacao" }, { status: 202 });
  });
  assert.equal((await focusOficial.transmitir("hb-prd-ficticia", { serie: 2, numero: 120 })).statusHttp, 202);
  const empresa = await obterCredencialHomologacaoFocus(emitente, "master-ficticio", async () => Response.json([
    { cnpj: "00000000000001", serie_nfe_producao: "3", proximo_numero_nfe_producao: "999" },
    { cnpj: emitente, serie_nfe_producao: "002", proximo_numero_nfe_producao: "120", token_producao: "nunca-retornar" },
  ]));
  assert.deepEqual(empresa.numeracaoProducao, { serie: 2, numero: 120 });
  assert.equal(JSON.stringify(empresa).includes("nunca-retornar"), false);
  assert.equal(lerNumeracaoNfeProducao({ serie_nfe_producao: "2", proximo_numero_nfe_producao: "0" }), null);
  const banco = { rpc: async (nome: string, argumentos: Record<string, unknown>) => {
    assert.equal(nome, "hb_fiscal_reservar_numeracao");
    assert.equal(argumentos.p_cnpj, emitente);
    assert.equal(argumentos.p_ambiente, "simulacao");
    assert.deepEqual(argumentos.p_entrega_ids, ["a", "b"]);
    return { data: { estado: "reservada", serie: argumentos.p_serie, numero: argumentos.p_numero } };
  } } as unknown as Parameters<typeof reservarNumeracaoNfe>[0];
  const reserva = await reservarNumeracaoNfe(banco, "simulacao", {
    cnpj: emitente, operacao: "saida", entregaIds: ["b", "a"],
  }, empresa.numeracaoProducao!, "a".repeat(64));
  assert.match(reserva.referencia, /^hb-sim-[a-f0-9]{64}$/);
  assert.deepEqual(reserva.numeracao, { serie: 2, numero: 120 });
  const rascunho = { entregaIds: ["entrega-ficticia-a", "entrega-ficticia-b"], totalCentavos: 6250, itens: [
    { entregaId: "entrega-ficticia-a", produtoId: "A", produto: "Abóbora", unidade: "KG", quantidade: 2, precoUnitario: 10, centavos: 2000 },
    { entregaId: "entrega-ficticia-b", produtoId: "A", produto: "Abóbora", unidade: "KG", quantidade: 2, precoUnitario: 12.5, centavos: 2500 },
    { entregaId: "entrega-ficticia-b", produtoId: "B", produto: "Couve", unidade: "UN", quantidade: 5, precoUnitario: 3.5, centavos: 1750 },
  ] };
  const perfil = validarPerfilContraParte(perfilFiscal)!;
  for (const operacao of ["entrada", "saida"] as const) {
    const entrada = operacao === "entrada";
    const condicoes = { frete: "9", pagamento: entrada ? "90" : "18" };
    const dados = { ...perfil, documento: entrada ? "00000000000" : "00000000000001", nome: "Contraparte fictícia" };
    const modelo = { ...modeloCabecalho, natureza: entrada ? "Entrada fictícia" : "Saída fictícia" };
    const regra = { ...perfilComAliquotas, cfop: entrada ? "1131" : "5101" };
    const perfis = new Map([["A", regra], ["B", { ...regra, ncm: "07049000", pis: "08", cofins: "08" }]]);
    const preparar = (ano: string, condicoesOperacao: unknown) =>
      montarDadosNfe(emitente, operacao, { uf: "PA", crt: "3" }, dados, modelo, rascunho, perfis, ano, condicoesOperacao);
    const payload = preparar("2026", condicoes);
    assert.equal(payload.tipo_documento, entrada ? 0 : 1);
    assert.equal(payload.valor_produtos, 62.5);
    assert.equal(payload.valor_total, 62.5);
    assert.equal(payload.modalidade_frete, 9);
    assert.deepEqual(payload.formas_pagamento, [{ forma_pagamento: condicoes.pagamento, valor_pagamento: entrada ? 0 : 62.5 }]);
    assert.throws(() => preparar("2026", { ...condicoes, frete: "0" }), /frete/);
    assert.throws(() => preparar("2026", { ...condicoes, pagamento: "" }), /pagamento/);
    assert.deepEqual(payload.items.map(item => item.valor_unitario_comercial), [10, 12.5, 3.5]);
    assert.deepEqual(payload.items.map(item => item.pis_situacao_tributaria), ["07", "07", "08"]);
    assert.throws(() => preparar("2027", condicoes), /cálculos fiscais/);

    const modeloSimulado = { ...modeloEntrada, operacao, ambiente: "2", documentoDestino: dados.documento,
      valorNota: 62.5, valorProdutos: 62.5, valorIbs: 0.07, valorCbs: 0.57, itens: payload.items.map(item => ({
      ...modeloEntrada.itens[0], produto: item.descricao, unidade: item.unidade_comercial,
      quantidade: item.quantidade_comercial, precoUnitario: item.valor_unitario_comercial, valorBruto: item.valor_bruto,
    })) };
    const linhasXml = itensComparaveisDoXml(modeloSimulado);
    const esperado = { ambiente: "2" as const, operacao, documento: dados.documento, totalCentavos: 6250,
      itens: rascunho.itens, tributos: { ibsCentavos: 7, cbsCentavos: 57 } };
    assert.deepEqual(divergenciasXmlAutorizado(modeloSimulado, esperado), []);
    assert.deepEqual(divergenciasXmlAutorizado(modeloSimulado, { ...esperado, documento: "99999999000191" }), ["destinatário"]);
    assert.deepEqual(divergenciasXmlAutorizado({ ...modeloSimulado, valorIbs: 0.06, valorCbs: null }, esperado), ["IBS", "CBS"]);
    assert.deepEqual(compararItensXml(rascunho.itens, linhasXml), []);
    const divergentes = linhasXml.map(item => item.produto === "Couve" ? { ...item, unidade: "KG" } : item);
    assert.equal(divergentes.reduce((total, item) => total + item.centavos, 0), rascunho.totalCentavos);
    assert.equal(compararItensXml(rascunho.itens, divergentes).length, 2);

    let postagens = 0;
    let corpoEnviado: unknown;
    let autorizada = false;
    const ref = "ficticia-" + operacao;
    const transporte: typeof fetch = async (input, init) => {
      const url = new URL(String(input));
      assert.equal(url.origin, "https://homologacao.focusnfe.com.br");
      if (init?.method === "POST") {
        postagens++;
        corpoEnviado = JSON.parse(String(init.body));
        autorizada = true;
        throw Error("Resposta perdida após aceitação simulada");
      }
      if (url.pathname.endsWith(".xml")) return new Response("<nfeProc>XML fictício</nfeProc>");
      return autorizada
        ? Response.json({ cnpj_emitente: emitente, ref, status: "autorizado", caminho_xml_nota_fiscal: "/arquivos_development/ficticia.xml" })
        : Response.json({ codigo: "nao_encontrado" }, { status: 404 });
    };
    const primeira = await primeiroEnvioNfeHomologacao(emitente, operacao, ref, payload, "token-ficticio", transporte);
    const repetida = await primeiroEnvioNfeHomologacao(emitente, operacao, ref, payload, "token-ficticio", transporte);
    assert.equal(primeira.estado, "consultado");
    assert.equal(repetida.estado, "consultado");
    assert.equal(postagens, 1);
    assert.deepEqual(corpoEnviado, JSON.parse(JSON.stringify(payload)));
    const focus = criarFocusHomologacao("token-ficticio", transporte);
    assert.equal(await focus.obterXml("/arquivos_development/ficticia.xml"), "<nfeProc>XML fictício</nfeProc>");

    let numeroPostagens = 0;
    let houveEmissao = false;
    let respostaIncorreta = false;
    const registros = new Map<string, unknown>();
    const bancoNumeracao = {
      rpc: async (_nome: string, args: Record<string, unknown>) => {
        assert.equal(args.p_ambiente, "simulacao");
        const referencia = String(args.p_referencia);
        const anterior = registros.get(referencia);
        if (anterior) return { data: anterior === args.p_hash_conteudo
          ? { estado: "consultar", serie: 2, numero: 120 } : { estado: "conflito" } };
        if (registros.size) return { data: { estado: "conflito" } };
        registros.set(referencia, args.p_hash_conteudo);
        return { data: { estado: "reservada", serie: 2, numero: 120 } };
      },
    } as unknown as Parameters<typeof registrarEEnviarNfeNumerada>[0];
    const provedor = {
      consultar: async (referencia: string) => houveEmissao
        ? { statusHttp: 200, dados: { status: "autorizado", cnpj_emitente: emitente, ref: referencia,
          serie: "002", numero: respostaIncorreta ? "121" : "120" } }
        : { statusHttp: 404, dados: { codigo: "nao_encontrado" } },
      transmitir: async (referencia: string, corpo: Record<string, unknown>) => {
        assert.ok(registros.has(referencia));
        assert.equal(corpo.serie, 2);
        assert.equal(corpo.numero, 120);
        numeroPostagens++;
        houveEmissao = true;
        throw Error("Envio aceito e resposta perdida na simulação");
      },
    };
    const selecao = { cnpj: emitente, operacao, cooperadoId: entrada ? "ficticio-a" : undefined, entregaIds: rascunho.entregaIds };
    const lotes = await Promise.all([1, 2].map(() =>
      registrarEEnviarNfeNumerada(bancoNumeracao, selecao, { serie: 2, numero: 120 }, payload, provedor)));
    assert.equal(numeroPostagens, 1);
    assert.ok(lotes.some(lote => lote.estado === "consultado"));
    const repetidaNumerada = await registrarEEnviarNfeNumerada(bancoNumeracao,
      { ...selecao, entregaIds: [...selecao.entregaIds].reverse() }, { serie: 2, numero: 121 },
      Object.fromEntries(Object.entries(payload).reverse()), provedor);
    assert.equal(repetidaNumerada.estado, "consultado");
    assert.deepEqual(repetidaNumerada.numeracao, { serie: 2, numero: 120 });
    assert.equal((await registrarEEnviarNfeNumerada(bancoNumeracao, selecao, { serie: 2, numero: 121 },
      { ...payload, valor_total: 99 }, provedor)).estado, "conflito");
    assert.equal((await registrarEEnviarNfeNumerada(bancoNumeracao, { ...selecao, entregaIds: ["lote-sobreposto"] },
      { serie: 2, numero: 121 }, payload, provedor)).estado, "conflito");
    respostaIncorreta = true;
    await assert.rejects(() => registrarEEnviarNfeNumerada(bancoNumeracao, selecao,
      { serie: 2, numero: 121 }, payload, provedor), /número reservados/);
    assert.equal(numeroPostagens, 1);
  }

  const ambienteAnterior = process.env.VERCEL_ENV;
  const homologAnterior = process.env.HB_FISCAL_HOMOLOGACAO;
  try {
    process.env.VERCEL_ENV = "production";
    process.env.HB_FISCAL_HOMOLOGACAO = "1";
    const req = new Request("https://hb.example/api/faturamento/conferencia", { method: "POST" });
    assert.equal((await postarConferencia(req)).status, 404);
    assert.equal((await postarPiloto(req)).status, 404);
  } finally {
    if (ambienteAnterior === undefined) delete process.env.VERCEL_ENV;
    else process.env.VERCEL_ENV = ambienteAnterior;
    if (homologAnterior === undefined) delete process.env.HB_FISCAL_HOMOLOGACAO;
    else process.env.HB_FISCAL_HOMOLOGACAO = homologAnterior;
  }
  const arquivos = new Map<string, Blob>();
  const storage = { storage: { from: (bucket: string) => {
    assert.equal(bucket, "hb-cooperativa-sync");
    return {
      download: async (path: string) => ({ data: arquivos.get(path), error: { statusCode: "404" } }),
      upload: async (path: string, bytes: ArrayBuffer, options: { upsert: boolean; contentType: string }) => {
        assert.equal(options.upsert, false);
        if (arquivos.has(path)) return { error: { statusCode: "409" } };
        arquivos.set(path, new Blob([bytes], { type: options.contentType }));
        return { error: null };
      },
    };
  } } } as unknown as Parameters<typeof obterOuArquivarDocumento>[0];
  const refArquivo = "hb-hom-" + "a".repeat(64);
  const baixarXml = () => new Blob(["<nfeProc/>"]).arrayBuffer();
  const copias = await Promise.all([1, 2].map(() => obterOuArquivarDocumento(storage, emitente, refArquivo, "xml", baixarXml)));
  assert.deepEqual(await Promise.all(copias.map(copia => copia?.text())), ["<nfeProc/>", "<nfeProc/>"]);
  assert.equal(arquivos.size, 1);
  assert.equal(await obterOuArquivarDocumento(storage, "00000000000001", refArquivo, "xml"), null);
  const pdf = await obterOuArquivarDocumento(storage, emitente, refArquivo, "pdf", () => new Blob(["%PDF-ficticio"]).arrayBuffer());
  assert.equal(pdf?.type, "application/pdf");
  assert.equal(arquivos.size, 2);
  const oficial = "hb-prd-" + "a".repeat(64);
  assert.equal((await obterOuArquivarDocumento(storage, emitente, oficial, "xml", baixarXml, "producao"))?.type, "application/xml");
  assert.equal(await obterOuArquivarDocumento(storage, "00000000000001", oficial, "xml", undefined, "producao"), null);
  await assert.rejects(() => obterOuArquivarDocumento(storage, emitente, oficial, "xml"), /referência fiscal inválida/i);
  console.log("OK — operações fictícias, preços, conferência de itens, arquivos privados e bloqueio em produção");
}

testarAtualizacaoNumeracao().then(testarIntegrador).then(testarOperacoesFicticias)
  .catch(error => { console.error(error); process.exitCode = 1; });
