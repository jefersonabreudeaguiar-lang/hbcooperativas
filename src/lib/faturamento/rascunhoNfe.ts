import type { FichaCorrida, NotaPedido } from "@/types";

export function listarEntregasFaturaveis(
  notas: readonly NotaPedido[],
  cooperativaId: string,
  instituicaoId: string,
  mes: string,
) {
  return notas.filter((nota) =>
    nota.cooperativaId === cooperativaId &&
    nota.instituicaoId === instituicaoId &&
    nota.mesReferencia === mes &&
    (nota.status === "conferida" || nota.status === "pago"));
}

export function montarRascunhoNfe(notas: readonly NotaPedido[]) {
  const ids = new Set<string>();
  const itens = [];
  let totalCentavos = 0;
  for (const nota of notas) {
    if (ids.has(nota.id)) throw new Error("Há uma entrega duplicada na seleção.");
    ids.add(nota.id);
    if (!nota.itens.length) throw new Error("Há uma entrega sem produtos na seleção.");
    let brutoCentavos = 0;
    for (const item of nota.itens) {
      const centavos = Math.round(item.quantidade * item.precoUnitario * 100);
      if (!item.produtoNome.trim() || !item.unidade.trim() || item.quantidade <= 0 ||
          item.precoUnitario <= 0 || !Number.isSafeInteger(centavos) || centavos <= 0 ||
          centavos !== Math.round(item.valorBruto * 100)) {
        throw new Error("Revise a quantidade, o preço e o total dos itens da entrega " + nota.numeroNota + ".");
      }
      brutoCentavos += centavos;
      itens.push({
        entregaId: nota.id,
        produtoId: item.produtoInstituicaoId,
        produto: item.produtoNome,
        unidade: item.unidade,
        quantidade: item.quantidade,
        precoUnitario: item.precoUnitario,
        centavos,
      });
    }
    if (brutoCentavos !== Math.round(nota.valorBruto * 100)) {
      throw new Error("A soma dos itens diverge do bruto da entrega " + nota.numeroNota + ".");
    }
    totalCentavos += brutoCentavos;
  }
  if (!Number.isSafeInteger(totalCentavos)) throw new Error("O total excede o limite do rascunho.");
  return { entregaIds: [...ids], itens, totalCentavos };
}

export function resumirItensRascunho(itens: ReturnType<typeof montarRascunhoNfe>["itens"]) {
  const grupos = new Map<string, { produtoId: string; produto: string; unidade: string; quantidade: number; precoUnitario: number; centavos: number }>();
  for (const { produtoId, produto, unidade, quantidade, precoUnitario, centavos } of itens) {
    const chave = JSON.stringify([produtoId, produto, unidade, precoUnitario]);
    const grupo = grupos.get(chave);
    if (grupo) {
      grupo.quantidade += quantidade;
      grupo.centavos += centavos;
    } else {
      grupos.set(chave, { produtoId, produto, unidade, quantidade, precoUnitario, centavos });
    }
  }
  return [...grupos.values()].sort((a, b) => a.produto.localeCompare(b.produto, "pt-BR"));
}

export function listarEntregasEntrada(
  notas: readonly NotaPedido[],
  fichas: readonly FichaCorrida[],
  cooperativaId: string,
  cooperadoId: string,
  mes: string,
) {
  const referentes = new Map<string, Map<string, FichaCorrida>>();
  for (const ficha of fichas) {
    if (ficha.cooperativaId !== cooperativaId || ficha.cooperadoId !== cooperadoId ||
        ficha.mesReferencia !== mes) continue;
    const grupo = referentes.get(ficha.notaPedidoId) ?? new Map<string, FichaCorrida>();
    grupo.set(ficha.id, ficha);
    referentes.set(ficha.notaPedidoId, grupo);
  }
  return notas.flatMap((nota) => {
    const grupo = referentes.get(nota.id);
    if (!grupo || nota.cooperativaId !== cooperativaId || nota.mesReferencia !== mes ||
        (nota.status !== "conferida" && nota.status !== "pago")) return [];
    const partes = [...grupo.values()];
    const valorBruto = partes.reduce((total, ficha) => total + Math.round(ficha.valorBruto * 100), 0) / 100;
    const itens = partes.flatMap(ficha => ficha.itens ?? []);
    // Um valor acima do documento de origem indica ficha repetida ou desalinhada.
    const completa = partes.every(ficha => ficha.itens?.length) &&
      Math.round(valorBruto * 100) <= Math.round(nota.valorBruto * 100);
    return [{ ...nota, cooperadoId, valorBruto, itens: completa ? itens : [] }];
  });
}

export function resumirEntradasPorCooperado(
  notas: readonly NotaPedido[],
  fichas: readonly FichaCorrida[],
  cooperativaId: string,
  mes: string,
  contratoId?: string,
) {
  const idsDoContrato = contratoId ? new Set(notas.filter(nota => nota.cooperativaId === cooperativaId &&
    nota.instituicaoId === contratoId).map(nota => nota.id)) : null;
  const notasPorId = new Map(notas.filter(nota => nota.cooperativaId === cooperativaId &&
    nota.mesReferencia === mes && (nota.status === "conferida" || nota.status === "pago")).map(nota => [nota.id, nota]));
  const grupos = new Map<string, FichaCorrida[]>();
  for (const ficha of fichas) {
    if (ficha.cooperativaId !== cooperativaId || ficha.mesReferencia !== mes ||
        (idsDoContrato && !idsDoContrato.has(ficha.notaPedidoId))) continue;
    const grupo = grupos.get(ficha.cooperadoId);
    if (grupo) grupo.push(ficha);
    else grupos.set(ficha.cooperadoId, [ficha]);
  }
  return [...grupos].map(([cooperadoId, fichasCooperado]) => {
    const entregaIds = [...new Set(fichasCooperado.map(ficha => ficha.notaPedidoId))].sort();
    const fontes = entregaIds.flatMap(id => {
      const nota = notasPorId.get(id);
      return nota ? [nota] : [];
    });
    const dados = { cooperadoId, entregaIds, nome: fichasCooperado.find(ficha => ficha.cooperadoNomeSnapshot)?.cooperadoNomeSnapshot };
    if (fontes.length !== entregaIds.length) return { ...dados, totalCentavos: null, erro: "Há entregas da ficha sem confirmação." };
    try {
      const rascunho = montarRascunhoNfe(listarEntregasEntrada(fontes, fichasCooperado, cooperativaId, cooperadoId, mes));
      const itensConferidos = identificarItensRascunho(rascunho);
      return { ...dados, totalCentavos: rascunho.totalCentavos, itensConferidos, erro: null };
    } catch (erro) {
      return { ...dados, totalCentavos: null, erro: erro instanceof Error ? erro.message : "Revise os itens da ficha." };
    }
  });
}

export function identificarItensRascunho(rascunho: ReturnType<typeof montarRascunhoNfe>) {
  return rascunho.itens.map(item => JSON.stringify(item)).sort();
}
