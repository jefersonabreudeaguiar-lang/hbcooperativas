import type { AppData, FichaCorrida, NotaPedido } from "@/types";
import { idEstavelFichaCorrida, rebuildFichasNota } from "@/services/notaPedidoService";

const centavos = (valor: number) => Math.round(valor * 100);

function itensDaFicha(ficha: FichaCorrida): string {
  return JSON.stringify((ficha.itens ?? []).map((i) => [
    i.produtoInstituicaoId, i.produtoNome, i.unidade, i.quantidade, centavos(i.valorBruto),
  ]).sort());
}

/**
 * Recupera o saldo bruto da nota para fins de conciliação. O defeito antigo deixava
 * o identificador da primeira foto na última parte e descartava as intermediárias.
 * A parcela recomposta fica no relatório; os lançamentos e recibos continuam originais.
 */
export function recomporBrutoDeFichaHistorica(
  data: AppData,
  nota: NotaPedido,
  fichas: readonly FichaCorrida[],
): number {
  if (nota.mesReferencia >= "2026-11" || fichas.length !== 1 ||
      (nota.divisaoEntrega?.participantes.length ?? 0) > 1) return 0;
  const [ficha] = fichas;
  const totalFotos = nota.fotosEnviadasCount ?? 0;
  if (
    !Number.isInteger(totalFotos) || totalFotos < 2 || totalFotos > 60 ||
    ficha.status !== "pago" || ficha.cooperadoId !== nota.cooperadoId ||
    ficha.id !== idEstavelFichaCorrida(nota.id, ficha.cooperadoId, { fotoIndex: 0 }) ||
    !ficha.descricao.endsWith(`(foto ${totalFotos}/${totalFotos})`) ||
    !ficha.itens?.length || !nota.itens?.length
  ) return 0;

  const confirmado = data.pagamentosCooperado.some((p) =>
    p.status === "confirmado" && p.cooperativaId === ficha.cooperativaId &&
    p.cooperadoId === ficha.cooperadoId && p.notaPedidoIds?.includes(nota.id)
  );
  const brutoNota = centavos(nota.valorBruto);
  const brutoFicha = centavos(ficha.valorBruto);
  const brutoItens = nota.itens.reduce((s, i) => s + centavos(i.valorBruto), 0);
  if (!confirmado || brutoNota !== brutoItens || brutoFicha <= 0 || brutoFicha >= brutoNota ||
      brutoNota !== centavos(nota.valorDesconto) + centavos(nota.valorLiquido)) return 0;

  const obtidas = rebuildFichasNota({
    ...data,
    notasPedido: [nota],
    fichaCorrida: [ficha],
    arquivosMensais: [],
    pagamentosCooperado: [],
  }, nota).fichaCorrida;
  const ultima = obtidas.find((f) => f.descricao.endsWith(`(foto ${totalFotos}/${totalFotos})`));
  if (!ultima || centavos(ultima.valorBruto) !== brutoFicha ||
      centavos(ultima.valorLiquido) !== centavos(ficha.valorLiquido) ||
      centavos(ultima.descontos) !== centavos(ficha.descontos) ||
      itensDaFicha(ultima) !== itensDaFicha(ficha)) return 0;

  return brutoNota - brutoFicha;
}
