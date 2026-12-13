import { validarPerfilContraParte } from "./perfilContraParte";
import { compararItensXml } from "./compararItensXml";

const namespaceNfe = "http://www.portalfiscal.inf.br/nfe";

function filhos(no: Element, nome: string) {
  return Array.from(no.children).filter(el => el.namespaceURI === namespaceNfe && el.localName === nome);
}

export function itensComparaveisDoXml(modelo: ReturnType<typeof lerDocumentoModeloNfe>) {
  return modelo.itens.map(item => {
    if (!item.unidade || item.quantidade === null || item.precoUnitario === null || item.valorBruto === null) {
      throw Error("O XML precisa conter unidade, quantidade, preço e total em todos os itens.");
    }
    return { produto: item.produto, unidade: item.unidade, quantidade: item.quantidade,
      precoUnitario: item.precoUnitario, centavos: Math.round(item.valorBruto * 100) };
  });
}

export function divergenciasXmlAutorizado(
  xml: ReturnType<typeof lerDocumentoModeloNfe>,
  esperado: { ambiente: "1" | "2"; operacao: "entrada" | "saida"; documento: string; totalCentavos: number;
    itens: Parameters<typeof compararItensXml>[0]; tributos?: { ibsCentavos: number; cbsCentavos: number } | null },
) {
  const divergencias: string[] = [];
  if (xml.ambiente !== esperado.ambiente) divergencias.push("ambiente");
  if (xml.operacao !== esperado.operacao) divergencias.push("operação");
  if (xml.documentoDestino !== esperado.documento) divergencias.push("destinatário");
  if (xml.valorProdutos === null || xml.valorNota === null ||
      Math.round(xml.valorProdutos * 100) !== esperado.totalCentavos ||
      Math.round(xml.valorNota * 100) !== esperado.totalCentavos) divergencias.push("totais");
  if (compararItensXml(esperado.itens, itensComparaveisDoXml(xml)).length) divergencias.push("itens");
  if (esperado.tributos) {
    if (xml.valorIbs === null || Math.round(xml.valorIbs * 100) !== esperado.tributos.ibsCentavos) divergencias.push("IBS");
    if (xml.valorCbs === null || Math.round(xml.valorCbs * 100) !== esperado.tributos.cbsCentavos) divergencias.push("CBS");
  }
  return divergencias;
}

function filho(no: Element, nome: string) {
  return filhos(no, nome)[0];
}

function texto(no: Element, nome: string) {
  return filho(no, nome)?.textContent?.trim() ?? "";
}

function decimal(valor: string, casas: number) {
  if (!/^\d+(\.\d+)?$/.test(valor) || (valor.split(".")[1]?.length ?? 0) > casas) return null;
  const numero = Number(valor);
  return Number.isFinite(numero) ? numero : null;
}

/** Leitura local de um XML de referência. Não verifica assinatura ou situação na SEFAZ. */
export function lerModeloXmlNfe(xml: string, cnpj: string) {
  return lerDocumentoModeloNfe(raizFiscal(xml), cnpj);
}

function raizFiscal(xml: string) {
  if (/<!DOCTYPE|<!ENTITY/i.test(xml)) throw new Error("Use o XML original da NF-e, sem declarações externas.");
  return new DOMParser().parseFromString(xml, "application/xml").documentElement;
}

/** Identifica números ocupados em protocolos importados. A leitura é local. */
export function lerNumeracaoHistoricoNfe(xml: string, cnpj: string) {
  return lerNumeracaoDocumentoHistoricoNfe(raizFiscal(xml), cnpj);
}

export function lerNumeracaoDocumentoHistoricoNfe(raiz: Element, cnpj: string) {
  const documento = cnpj.replace(/\D/g, "");
  if (raiz.namespaceURI !== namespaceNfe || !/^\d{14}$/.test(documento)) throw Error("XML fiscal inválido.");
  if (raiz.localName === "procInutNFe") {
    const resposta = filho(raiz, "retInutNFe");
    const info = resposta && filho(resposta, "infInut");
    if (!info || texto(info, "cStat") !== "102" || texto(info, "tpAmb") !== "1" ||
        texto(info, "mod") !== "55" || texto(info, "CNPJ") !== documento) {
      throw Error("A inutilização deve ser homologada em produção para este CNPJ e modelo 55.");
    }
    const serie = texto(info, "serie");
    const inicio = texto(info, "nNFIni");
    const fim = texto(info, "nNFFin");
    if (!/^\d{1,3}$/.test(serie) || !/^\d{1,9}$/.test(inicio) || !/^\d{1,9}$/.test(fim) ||
        Number(inicio) < 1 || Number(fim) < Number(inicio)) throw Error("Faixa de inutilização inválida.");
    return { serie: Number(serie), inicio: Number(inicio), fim: Number(fim) };
  }

  const nota = raiz.localName === "nfeProc";
  const resposta = filho(raiz, nota ? "protNFe" : "retEvento");
  const info = resposta && filho(resposta, nota ? "infProt" : "infEvento");
  const chave = info ? texto(info, "chNFe") : "";
  const status = info ? texto(info, "cStat") : "";
  const evento = !nota && raiz.localName === "procEventoNFe" && info &&
    texto(info, "tpEvento") === "110111" && ["135", "155"].includes(status);
  const infNfe = nota ? filho(raiz, "NFe") : undefined;
  const dadosNota = infNfe && filho(infNfe, "infNFe");
  const autorizada = nota && ["100", "150"].includes(status) && dadosNota?.getAttribute("Id") === `NFe${chave}`;
  if (!info || (!autorizada && !evento) || texto(info, "tpAmb") !== "1" ||
      !/^\d{44}$/.test(chave) || chave.slice(6, 20) !== documento || chave.slice(20, 22) !== "55") {
    throw Error("Use NF-e autorizada ou cancelamento aceito em produção para este CNPJ e modelo 55.");
  }
  const numero = Number(chave.slice(25, 34));
  if (numero < 1) throw Error("Número da NF-e inválido.");
  return { serie: Number(chave.slice(22, 25)), inicio: numero, fim: numero };
}

export function lerDocumentoModeloNfe(raiz: Element, cnpj: string) {
  if (raiz.localName !== "nfeProc" || raiz.namespaceURI !== namespaceNfe) {
    throw new Error("Selecione o XML da NF-e com o protocolo de autorização.");
  }
  const nfe = filho(raiz, "NFe");
  const protocolo = filho(raiz, "protNFe");
  const info = nfe && filho(nfe, "infNFe");
  const dadosProtocolo = protocolo && filho(protocolo, "infProt");
  const ide = info && filho(info, "ide");
  const emit = info && filho(info, "emit");
  const chave = info?.getAttribute("Id")?.replace(/^NFe/, "") ?? "";
  if (!info || !ide || !emit || !dadosProtocolo || !/^\d{44}$/.test(chave) ||
      texto(dadosProtocolo, "chNFe") !== chave || !["100", "150"].includes(texto(dadosProtocolo, "cStat"))) {
    throw new Error("O XML não contém um protocolo de autorização correspondente à nota.");
  }
  const cnpjEmitente = cnpj.replace(/\D/g, "");
  if (texto(emit, "CNPJ") !== cnpjEmitente || chave.slice(6, 20) !== cnpjEmitente) {
    throw new Error("O XML pertence a outro emitente.");
  }
  const tipo = texto(ide, "tpNF");
  if (texto(ide, "mod") !== "55" || !["0", "1"].includes(tipo)) {
    throw new Error("Use um XML de NF-e modelo 55 de entrada ou saída.");
  }
  const itens = filhos(info, "det").map((det) => {
    const prod = filho(det, "prod");
    const imposto = filho(det, "imposto");
    if (!prod || !imposto) throw new Error("O XML contém um item incompleto.");
    const icms = filho(imposto, "ICMS")?.children[0];
    const pis = filho(imposto, "PIS")?.children[0];
    const cofins = filho(imposto, "COFINS")?.children[0];
    const rtc = filho(imposto, "IBSCBS");
    return {
      produto: texto(prod, "xProd"), ncm: texto(prod, "NCM"), cfop: texto(prod, "CFOP"),
      unidade: texto(prod, "uCom"), quantidade: decimal(texto(prod, "qCom"), 4),
      precoUnitario: decimal(texto(prod, "vUnCom"), 10), valorBruto: decimal(texto(prod, "vProd"), 2),
      icms: icms ? texto(icms, "CST") || texto(icms, "CSOSN") : "",
      pis: pis ? texto(pis, "CST") : "",
      cofins: cofins ? texto(cofins, "CST") : "",
      cstIbsCbs: rtc ? texto(rtc, "CST") : "",
      classeIbsCbs: rtc ? texto(rtc, "cClassTrib") : "",
    };
  });
  if (!itens.length || itens.some(item => !item.produto || !/^\d{8}$/.test(item.ncm) || !/^\d{4}$/.test(item.cfop))) {
    throw new Error("O XML está sem produtos ou tem códigos fiscais incompletos.");
  }
  const totais = filho(info, "total");
  const icmsTotal = totais && filho(totais, "ICMSTot");
  const valorNota = icmsTotal && texto(icmsTotal, "vNF");
  const valorProdutos = icmsTotal && texto(icmsTotal, "vProd");
  const dest = filho(info, "dest");
  const ibsCbsTotal = totais && filho(totais, "IBSCBSTot");
  const ibsTotal = ibsCbsTotal && filho(ibsCbsTotal, "gIBS");
  const cbsTotal = ibsCbsTotal && filho(ibsCbsTotal, "gCBS");
  function valorDecimal(valor: string | undefined) {
    return valor && /^\d+\.\d{2}$/.test(valor) ? Number(valor) : null;
  }
  const endereco = dest && filho(dest, "enderDest");
  return {
    numero: texto(ide, "nNF"), chave, natureza: texto(ide, "natOp"), crt: texto(emit, "CRT"),
    finalidade: texto(ide, "finNFe"), consumidorFinal: texto(ide, "indFinal"),
    presenca: texto(ide, "indPres"), localDestino: texto(ide, "idDest"),
    valorNota: valorDecimal(valorNota),
    valorProdutos: valorDecimal(valorProdutos),
    ambiente: texto(ide, "tpAmb"),
    valorIbs: valorDecimal(ibsTotal && texto(ibsTotal, "vIBS")),
    valorCbs: valorDecimal(cbsTotal && texto(cbsTotal, "vCBS")),
    documentoDestino: dest ? texto(dest, "CNPJ") || texto(dest, "CPF") : "",
    perfilDestino: endereco && dest ? validarPerfilContraParte({
      logradouro: texto(endereco, "xLgr"), numero: texto(endereco, "nro"), bairro: texto(endereco, "xBairro"),
      municipio: texto(endereco, "xMun"), uf: texto(endereco, "UF"), cep: texto(endereco, "CEP"),
      indicadorIe: texto(dest, "indIEDest"), inscricaoEstadual: texto(dest, "IE"),
    }) : null,
    operacao: tipo === "0" ? "entrada" as const : "saida" as const,
    itens,
  };
}
