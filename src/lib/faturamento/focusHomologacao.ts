const referenciaValida = /^[a-zA-Z0-9_-]{1,80}$/;

/** Adaptador de servidor. O chamador fornece o token da cooperativa após validar a sessão. */
export function criarFocusHomologacao(token: string, transporte: typeof fetch = fetch) {
  return criarFocusNfe("homologacao", token, transporte);
}

export function criarFocusNfe(ambiente: "homologacao" | "producao", token: string, transporte: typeof fetch = fetch) {
  if (!token.trim()) throw new Error("Token fiscal ausente.");
  const endpoint = ambiente === "producao" ? "https://api.focusnfe.com.br/v2/nfe" : "https://homologacao.focusnfe.com.br/v2/nfe";
  const authorization = "Basic " + Buffer.from(token + ":").toString("base64");

  async function requisitar(url: string, payload?: Record<string, unknown>) {
    const resposta = await transporte(url, {
      method: payload ? "POST" : "GET",
      headers: { Authorization: authorization, "Content-Type": "application/json" },
      body: payload ? JSON.stringify(payload) : undefined,
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.timeout(20_000),
    });
    const dados: unknown = await resposta.json();
    return { statusHttp: resposta.status, dados };
  }

  function validar(ref: string) {
    if (!referenciaValida.test(ref)) throw new Error("Referência fiscal inválida.");
  }

  async function obterArquivo(caminho: string, extensao: "xml" | "pdf") {
    const url = new URL(caminho, endpoint);
    if (url.origin !== new URL(endpoint).origin || !/^\/arquivos(?:_development)?\//.test(url.pathname) ||
        !url.pathname.toLowerCase().endsWith("." + extensao) || url.username || url.password) {
      throw Error("Caminho do arquivo fiscal inválido.");
    }
    const resposta = await transporte(url, { headers: { Authorization: authorization }, redirect: "error",
      cache: "no-store", signal: AbortSignal.timeout(15_000) });
    if (!resposta.ok || Number(resposta.headers.get("content-length")) > 5_000_000) throw Error("Arquivo indisponível.");
    const bytes = await resposta.arrayBuffer();
    if (bytes.byteLength > 5_000_000) throw Error("Arquivo excede o limite.");
    return bytes;
  }

  return {
    transmitir(ref: string, payload: Record<string, unknown>) {
      validar(ref);
      return requisitar(endpoint + "?" + new URLSearchParams({ ref }), payload);
    },
    consultar(ref: string) {
      validar(ref);
      return requisitar(endpoint + "/" + encodeURIComponent(ref));
    },
    async obterXml(caminho: string) {
      return new TextDecoder().decode(await obterArquivo(caminho, "xml"));
    },
    obterXmlOriginal(caminho: string) {
      return obterArquivo(caminho, "xml");
    },
    async obterDanfe(caminho: string) {
      const pdf = await obterArquivo(caminho, "pdf");
      if (new TextDecoder().decode(pdf.slice(0, 5)) !== "%PDF-") throw Error("A Focus não retornou um PDF.");
      return pdf;
    },
  };
}

function referenciaNaoEncontrada(resposta: { statusHttp: number; dados: unknown }) {
  return resposta.statusHttp === 404 &&
    typeof resposta.dados === "object" && resposta.dados !== null &&
    "codigo" in resposta.dados && resposta.dados.codigo === "nao_encontrado";
}

/** Uma consulta para uma referência inédita verifica o token sem enviar documento. */
export async function consultarCredencialNfeHomologacao(
  token: string,
  referencia: string,
  transporte: typeof fetch = fetch,
) {
  return consultarCredencialNfe("homologacao", token, referencia, transporte);
}

export async function consultarCredencialNfe(
  ambiente: "homologacao" | "producao",
  token: string,
  referencia: string,
  transporte: typeof fetch = fetch,
) {
  return referenciaNaoEncontrada(await criarFocusNfe(ambiente, token, transporte).consultar(referencia));
}

/**
 * Somente o chamador que reservou o primeiro envio da referência no HB pode
 * transmitir. Chamadores posteriores usam consultar com a mesma referência.
 */
export async function primeiroEnvioNfeHomologacao(
  cnpj: string,
  tipo: "entrada" | "saida",
  referencia: string,
  payload: Record<string, unknown>,
  token: string,
  transporte: typeof fetch = fetch,
) {
  if (!/^\d{14}$/.test(cnpj) || payload.cnpj_emitente !== cnpj || payload.cpf_emitente ||
      payload.tipo_documento !== (tipo === "entrada" ? 0 : 1)) {
    throw new Error("Os dados da nota não correspondem ao emitente ou ao tipo de operação.");
  }
  const focus = criarFocusHomologacao(token, transporte);
  const consultar = async () => {
    const nota = await focus.consultar(referencia);
    if (nota.statusHttp === 200) {
      const dados = nota.dados as { cnpj_emitente?: unknown; ref?: unknown } | null;
      if (dados?.cnpj_emitente !== cnpj || dados.ref !== referencia) {
        throw new Error("A Focus retornou uma nota fora do escopo.");
      }
    }
    return nota;
  };
  const anterior = await consultar();
  if (anterior.statusHttp === 200) return { estado: "consultado" as const, resposta: anterior };
  if (!referenciaNaoEncontrada(anterior)) return { estado: "consulta_falhou" as const, resposta: anterior };
  try {
    const resposta = await focus.transmitir(referencia, payload);
    if (resposta.statusHttp < 500 && resposta.statusHttp !== 409) {
      return { estado: "enviado" as const, resposta };
    }
  } catch {
    // Um timeout pode ocorrer depois de a Focus receber o documento.
  }
  const depois = await consultar().catch(() => null);
  if (depois?.statusHttp === 200) return { estado: "consultado" as const, resposta: depois };
  return { estado: "envio_incerto" as const, resposta: null };
}
