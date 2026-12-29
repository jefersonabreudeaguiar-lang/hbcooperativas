import type { AppData, NotaPedido } from "@/types";

export function pertenceAno(ano: number, data?: string): boolean {
  return typeof data === "string" && data.startsWith(`${ano}-`);
}

export function pendenciasFechamentoAnual(
  ano: number,
  notas: readonly NotaPedido[],
  operacional: Partial<Pick<AppData, "fichaCorrida" | "pagamentosCooperado" | "valoresAvulsosReceber" | "prestacoesContas">>,
) {
  const ids = new Set(notas.filter((nota) => pertenceAno(ano, nota.dataEntrega || nota.mesReferencia)).map((nota) => nota.id));
  return {
    entregas: notas.filter((nota) => ids.has(nota.id) &&
      nota.status !== "pago" && nota.status !== "cancelado").length,
    fichas: (operacional.fichaCorrida ?? []).filter((ficha) =>
      (ids.has(ficha.notaPedidoId) || pertenceAno(ano, ficha.mesReferencia)) && ficha.status !== "pago").length,
    pagamentos: (operacional.pagamentosCooperado ?? []).filter((pagamento) =>
      pagamento.status !== "confirmado" && (
        pertenceAno(ano, pagamento.mesReferencia) ||
        pagamento.mesesReferencia?.some((mes) => pertenceAno(ano, mes)) ||
        pagamento.notaPedidoIds?.some((id) => ids.has(id))
      )).length,
    pagamentosEntreAnos: (operacional.pagamentosCooperado ?? []).filter((pagamento) => {
      const meses = [pagamento.mesReferencia, ...(pagamento.mesesReferencia ?? [])].filter(Boolean);
      return meses.some((mes) => pertenceAno(ano, mes)) && meses.some((mes) => !pertenceAno(ano, mes));
    }).length,
    ajustes: (operacional.valoresAvulsosReceber ?? []).filter((ajuste) =>
      pertenceAno(ano, ajuste.mesReferencia) && ajuste.status === "pendente").length,
    prestacoes: (operacional.prestacoesContas ?? []).filter((prestacao) =>
      pertenceAno(ano, prestacao.createdAt) && prestacao.status !== "conferida").length,
  };
}

export function projetarAnoAtivoCooperado(data: AppData, anosFechados: readonly number[]): AppData {
  if (!anosFechados.length) return data;
  const fechado = (data?: string) => anosFechados.some((ano) => pertenceAno(ano, data));
  const notasFechadas = new Set(data.notasPedido
    .filter((nota) => fechado(nota.dataEntrega || nota.mesReferencia) &&
      (nota.status === "pago" || nota.status === "cancelado"))
    .map((nota) => nota.id));
  return {
    ...data,
    notasPedido: data.notasPedido.filter((nota) => !notasFechadas.has(nota.id)),
    fichaCorrida: data.fichaCorrida.filter((ficha) => ficha.status !== "pago" ||
      !(notasFechadas.has(ficha.notaPedidoId) || fechado(ficha.mesReferencia))),
    pagamentosCooperado: data.pagamentosCooperado.filter((pagamento) => {
      const meses = [pagamento.mesReferencia, ...(pagamento.mesesReferencia ?? [])].filter(Boolean);
      return pagamento.status !== "confirmado" ||
        !(meses.length ? meses.every(fechado) : fechado(pagamento.pagoEm));
    }),
    arquivosMensais: data.arquivosMensais.filter((arquivo) => !fechado(arquivo.mesReferencia)),
    ajustesFichaMes: data.ajustesFichaMes?.filter((ajuste) => !fechado(ajuste.mesReferencia)),
    valoresAvulsosReceber: data.valoresAvulsosReceber?.filter((ajuste) =>
      ajuste.status === "pendente" || !fechado(ajuste.mesReferencia)),
    descontos: data.descontos.filter((desconto) => !fechado(desconto.data)),
    mensalidades: data.mensalidades.filter((mensalidade) =>
      mensalidade.status !== "paga" || !fechado(mensalidade.mesReferencia)),
  };
}
