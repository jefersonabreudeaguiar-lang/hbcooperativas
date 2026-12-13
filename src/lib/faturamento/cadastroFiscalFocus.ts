import { lerNumeracaoNfeProducao } from "./numeracaoNfe";

const endpoint = "https://api.focusnfe.com.br/v2/empresas";
const ufs = new Set("AC AL AP AM BA CE DF ES GO MA MT MS MG PA PB PR PE PI RJ RN RS RO RR SC SP SE TO".split(" "));
export const limiteCertificadoA1 = 1024 * 1024;

export async function obterCredencialHomologacaoFocus(cnpj: string, token: string, transporte: typeof fetch = fetch) {
  return obterCredencialFocus(cnpj, token, "homologacao", transporte);
}

export async function obterCredencialFocus(cnpj: string, token: string, ambiente: "homologacao" | "producao",
  transporte: typeof fetch = fetch) {
  if (!/^\d{14}$/.test(cnpj)) throw new Error("CNPJ inválido.");
  const url = new URL(endpoint);
  url.searchParams.set("cnpj", cnpj);
  const resposta = await transporte(url, {
    headers: { Authorization: "Basic " + Buffer.from(token + ":").toString("base64"), Accept: "application/json" },
    redirect: "error",
    cache: "no-store",
    signal: AbortSignal.timeout(12_000),
  });
  if (resposta.status !== 200) {
    await resposta.body?.cancel();
    return { status: resposta.status, cadastrado: false, credencial: null };
  }
  const empresas: unknown = await resposta.json();
  if (!Array.isArray(empresas)) throw new Error("Resposta inesperada da Focus.");
  const vinculados = empresas.filter(empresa =>
    typeof empresa?.cnpj === "string" && empresa.cnpj.replace(/\D/g, "") === cnpj
  );
  if (vinculados.length > 1) throw new Error("Mais de um emitente corresponde ao CNPJ.");
  const credencial = ambiente === "producao" ? vinculados[0]?.token_producao : vinculados[0]?.token_homologacao;
  const uf = vinculados[0]?.uf;
  const regime = vinculados[0]?.regime_tributario;
  return {
    status: resposta.status,
    cadastrado: vinculados.length === 1,
    empresaId: /^\d{1,20}$/.test(String(vinculados[0]?.id ?? "")) ? String(vinculados[0].id) : null,
    credencial: typeof credencial === "string" && credencial.trim() ? credencial.trim() : null,
    perfilEmitente: typeof uf === "string" && ufs.has(uf) && ["1", "2", "3", "4"].includes(String(regime))
      ? { uf, crt: String(regime) } : null,
    numeracaoProducao: lerNumeracaoNfeProducao(vinculados[0]),
  };
}

export async function atualizarNumeracaoFiscalFocus(
  cnpj: string, token: string, serie: number, numero: number, transporte: typeof fetch = fetch,
) {
  const consultar = () => obterCredencialFocus(cnpj, token, "producao", transporte);
  const atual = await consultar();
  if (!atual.empresaId || atual.numeracaoProducao?.serie !== serie || atual.numeracaoProducao.numero > numero) {
    return "divergente";
  }
  if (atual.numeracaoProducao.numero === numero) return "confirmada";

  const url = new URL(`${endpoint}/${atual.empresaId}`);
  const enviar = (destino: URL) => transporte(destino, {
    method: "PUT", redirect: "error", cache: "no-store", signal: AbortSignal.timeout(12_000),
    headers: { Authorization: "Basic " + Buffer.from(token + ":").toString("base64"),
      Accept: "application/json", "Content-Type": "application/json" },
    body: JSON.stringify({ serie_nfe_producao: String(serie), proximo_numero_nfe_producao: String(numero) }),
  });
  const simulacao = new URL(url);
  simulacao.searchParams.set("dry_run", "1");
  const validacao = await enviar(simulacao);
  await validacao.body?.cancel();
  if (!validacao.ok) return "recusada";

  // Uma resposta perdida pode ter gravado a configuração. Releia antes de decidir.
  await enviar(url).then(resposta => resposta.body?.cancel()).catch(() => undefined);
  const confirmacao = await consultar();
  return confirmacao.empresaId === atual.empresaId && confirmacao.numeracaoProducao?.serie === serie &&
    confirmacao.numeracaoProducao.numero === numero ? "confirmada" : "pendente";
}

export async function consultarEmitenteFiscalFocus(cnpj: string, token: string, transporte: typeof fetch = fetch) {
  const { status, cadastrado } = await obterCredencialHomologacaoFocus(cnpj, token, transporte);
  return { status, cadastrado };
}

export function montarCadastroFiscalFocus(form: FormData, cnpj: string, nome: string) {
  const campo = (key: string) => {
    const value = form.get(key);
    return typeof value === "string" ? value.trim() : "";
  };
  const inscricao = campo("inscricao_estadual").replace(/\D/g, "");
  const cep = campo("cep").replace(/\D/g, "");
  const uf = campo("uf").toUpperCase();
  const regime = campo("regime_tributario");
  const obrigatorios = ["logradouro", "numero", "municipio", "bairro"] as const;
  const endereco = Object.fromEntries(obrigatorios.map(key => [key, campo(key)]));
  if (!/^\d{14}$/.test(cnpj) || !nome.trim() || !/^\d{2,14}$/.test(inscricao) ||
      !/^\d{8}$/.test(cep) || !ufs.has(uf) || !["1", "2", "3"].includes(regime) ||
      obrigatorios.some(key => !endereco[key] || endereco[key].length > (key === "numero" ? 60 : 160))) {
    return null;
  }
  const certificado = form.get("certificado");
  const senha = form.get("senha_certificado");
  if (!certificado || typeof certificado === "string" || !/\.(pfx|p12)$/i.test(certificado.name) ||
      certificado.size === 0 || certificado.size > limiteCertificadoA1 ||
      typeof senha !== "string" || !senha.length || senha.length > 256) return null;
  return { dados: { cnpj, nome, ...endereco, inscricao_estadual: Number(inscricao),
    cep: Number(cep), uf, regime_tributario: Number(regime) }, certificado, senha };
}

export async function simularCadastroFiscalFocus(
  cadastro: NonNullable<ReturnType<typeof montarCadastroFiscalFocus>>,
  token: string,
  transporte: typeof fetch = fetch,
) {
  return enviarCadastroFiscalFocus(cadastro, token, true, transporte);
}

export async function criarEmitenteFiscalFocus(
  cadastro: NonNullable<ReturnType<typeof montarCadastroFiscalFocus>>,
  token: string,
  transporte: typeof fetch = fetch,
) {
  return enviarCadastroFiscalFocus(cadastro, token, false, transporte);
}

async function enviarCadastroFiscalFocus(
  cadastro: NonNullable<ReturnType<typeof montarCadastroFiscalFocus>>,
  token: string,
  simular: boolean,
  transporte: typeof fetch,
) {
  const resposta = await transporte(simular ? endpoint + "?dry_run=1" : endpoint, {
    method: "POST",
    headers: {
      Authorization: "Basic " + Buffer.from(token + ":").toString("base64"),
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      ...cadastro.dados,
      habilita_nfe: true,
      enviar_email_homologacao: false,
      enviar_email_destinatario: false,
      certificado_especifico: true,
      arquivo_certificado_base64: Buffer.from(await cadastro.certificado.arrayBuffer()).toString("base64"),
      senha_certificado: cadastro.senha,
    }),
    redirect: "error",
    cache: "no-store",
    signal: AbortSignal.timeout(25_000),
  });
  // A resposta do provedor pode conter dados fiscais ou credenciais.
  await resposta.body?.cancel();
  return resposta.status;
}
