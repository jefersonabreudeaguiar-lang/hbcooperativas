import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { reservarNumeracaoNfe } from "./numeracaoNfe";

type RespostaFiscal = { statusHttp: number; dados: unknown };
type ProvedorFiscal = {
  consultar(referencia: string): Promise<RespostaFiscal>;
  transmitir(referencia: string, payload: Record<string, unknown>): Promise<RespostaFiscal>;
};

function ordenarCampos(_chave: string, valor: unknown) {
  if (!valor || typeof valor !== "object" || Array.isArray(valor)) return valor;
  return Object.fromEntries(Object.entries(valor).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0));
}

export async function registrarEEnviarNfeNumerada(
  supabase: SupabaseClient,
  selecao: Parameters<typeof reservarNumeracaoNfe>[2],
  numeracao: Parameters<typeof reservarNumeracaoNfe>[3],
  dadosFiscais: Record<string, unknown>,
  provedor: ProvedorFiscal,
  ambiente: "simulacao" | "producao" = "simulacao",
) {
  if (dadosFiscais.cnpj_emitente !== selecao.cnpj || dadosFiscais.cpf_emitente ||
      dadosFiscais.tipo_documento !== (selecao.operacao === "entrada" ? 0 : 1) ||
      "serie" in dadosFiscais || "numero" in dadosFiscais) {
    throw Error("O emitente, a operação ou a numeração do documento diverge da seleção.");
  }

  const conteudo = JSON.stringify(dadosFiscais, ordenarCampos);
  const hash = createHash("sha256").update(conteudo).digest("hex");
  const reserva = await reservarNumeracaoNfe(supabase, ambiente, selecao, numeracao, hash);
  if (reserva.estado !== "reservada" && reserva.estado !== "consultar") {
    return { ...reserva, resposta: null };
  }
  if (!reserva.numeracao) throw Error("Reserva sem série e número confirmados.");
  const confirmada = reserva.numeracao;

  function conferirResposta(resposta: RespostaFiscal) {
    const dados = resposta.dados as { status?: string; cnpj_emitente?: string; ref?: string;
      serie?: number | string; numero?: number | string } | null;
    if ((resposta.statusHttp === 200 || dados?.status === "autorizado") &&
        (dados?.cnpj_emitente !== selecao.cnpj || dados.ref !== reserva.referencia ||
          (dados.status === "autorizado" && (String(dados.serie).padStart(3, "0") !== String(confirmada.serie).padStart(3, "0") ||
            Number(dados.numero) !== confirmada.numero)))) {
      throw Error("A autorização não corresponde ao CNPJ, referência, série e número reservados.");
    }
    return resposta;
  }

  async function consultar() {
    const resposta = await provedor.consultar(reserva.referencia).catch(() => null);
    return resposta ? conferirResposta(resposta) : null;
  }
  const anterior = await consultar();
  const ausente = anterior?.statusHttp === 404 &&
    (anterior.dados as { codigo?: unknown } | null)?.codigo === "nao_encontrado";
  if (reserva.estado === "consultar" || !ausente) {
    return { ...reserva, estado: anterior?.statusHttp === 200 ? "consultado" : "consulta_pendente",
      resposta: anterior };
  }

  const resposta = await provedor.transmitir(reserva.referencia, { ...JSON.parse(conteudo), ...confirmada }).catch(() => null);
  if (resposta && resposta.statusHttp < 500 && resposta.statusHttp !== 409) {
    return { ...reserva, estado: "enviado", resposta: conferirResposta(resposta) };
  }
  const conciliada = await consultar();
  return { ...reserva, estado: conciliada?.statusHttp === 200 ? "consultado" : "envio_incerto", resposta: conciliada };
}
