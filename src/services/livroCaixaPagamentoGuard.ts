import type { LivroCaixaControleAnual, LivroCaixaExcluidoRef, LivroCaixaLancamento, PagamentoCooperadoRegistro } from "@/types";
import { pagamentoIdFromOrigemId, isLancamentoManualEditavel } from "@/services/livroCaixaService";

export type OperacionalLivroCaixaSlice = {
  pagamentosCooperado?: PagamentoCooperadoRegistro[];
  livroCaixa?: LivroCaixaLancamento[];
  livroCaixaExcluidos?: LivroCaixaExcluidoRef[];
  livroCaixaControleAnual?: LivroCaixaControleAnual[];
};

export function aplicarSequenciasConfirmadasLivroCaixa(
  lancamentos: LivroCaixaLancamento[],
  confirmados: readonly LivroCaixaLancamento[],
): LivroCaixaLancamento[] {
  const porId = new Map(confirmados.filter((linha) => linha.anoSequencia && linha.numeroSequencia)
    .map((linha) => [linha.id, linha]));
  return lancamentos.map((linha) => {
    const confirmado = porId.get(linha.id);
    if (!confirmado || (linha.anoSequencia === confirmado.anoSequencia &&
        linha.numeroSequencia === confirmado.numeroSequencia)) return linha;
    return { ...linha, anoSequencia: confirmado.anoSequencia, numeroSequencia: confirmado.numeroSequencia };
  });
}

export function preservarLancamentosManuaisLivroCaixa<T extends OperacionalLivroCaixaSlice>(
  existente: OperacionalLivroCaixaSlice,
  recebido: T
): T {
  const exclusoes = new Map<string, LivroCaixaExcluidoRef>();
  for (const item of [...(existente.livroCaixaExcluidos ?? []), ...(recebido.livroCaixaExcluidos ?? [])]) {
    const anterior = exclusoes.get(item.id);
    if (!anterior || item.excluidoEm > anterior.excluidoEm) exclusoes.set(item.id, item);
  }

  const lancamentos = new Map((recebido.livroCaixa ?? []).map((item) => [item.id, item]));
  for (const item of existente.livroCaixa ?? []) {
    if (!isLancamentoManualEditavel(item)) continue;
    const recebido = lancamentos.get(item.id);
    if (!recebido || (Date.parse(item.updatedAt || item.createdAt) || 0) >=
        (Date.parse(recebido.updatedAt || recebido.createdAt) || 0)) lancamentos.set(item.id, item);
  }
  return {
    ...recebido,
    livroCaixa: aplicarSequenciasConfirmadasLivroCaixa(
      [...lancamentos.values()].filter((item) => !exclusoes.has(item.id)),
      existente.livroCaixa ?? [],
    ),
    livroCaixaExcluidos: [...exclusoes.values()],
  };
}

/** Ajusta somente novas linhas manuais cuja sequência já foi usada na nuvem. */
export function resolverSequenciasManuaisConcorrentes<T extends OperacionalLivroCaixaSlice>(
  existente: OperacionalLivroCaixaSlice,
  recebido: T
): T {
  const idsPersistidos = new Set(existente.livroCaixa?.map((linha) => linha.id));
  const usados = new Map<string, Set<number>>();
  const maximos = new Map<string, number>();
  const chave = (linha: LivroCaixaLancamento) => linha.cooperativaId + ":" + linha.anoSequencia;
  const reservar = (linha: LivroCaixaLancamento, numero: number) => {
    const grupo = chave(linha);
    const numeros = usados.get(grupo) ?? new Set<number>();
    numeros.add(numero);
    usados.set(grupo, numeros);
    maximos.set(grupo, Math.max(maximos.get(grupo) ?? 0, numero));
  };
  const novosManuais = (linha: LivroCaixaLancamento) =>
    !idsPersistidos.has(linha.id) && isLancamentoManualEditavel(linha);
  for (const linha of [...(existente.livroCaixa ?? []), ...(recebido.livroCaixa ?? []).filter((l) => !novosManuais(l))]) {
    if (linha.anoSequencia && linha.numeroSequencia) reservar(linha, linha.numeroSequencia);
  }
  const linhas = recebido.livroCaixa?.map((linha) => {
    const numero = linha.numeroSequencia;
    if (!novosManuais(linha) || !linha.anoSequencia || !numero) return linha;
    const grupo = chave(linha);
    const novo = usados.get(grupo)?.has(numero) ? (maximos.get(grupo) ?? 0) + 1 : numero;
    reservar(linha, novo);
    return novo === numero ? linha : { ...linha, numeroSequencia: novo };
  });
  return {
    ...recebido,
    livroCaixa: linhas,
    livroCaixaControleAnual: recebido.livroCaixaControleAnual?.map((controle) => {
      const proximo = (maximos.get(controle.cooperativaId + ":" + controle.anoLivro) ?? 0) + 1;
      return proximo > controle.proximoSequencia ? { ...controle, proximoSequencia: proximo } : controle;
    }),
  };
}

export type PreservarLivroCaixaPixResult<T extends OperacionalLivroCaixaSlice> = {
  payload: T;
  restauradas: string[];
};

function idsPagamentosConfirmados(
  ...listas: Array<PagamentoCooperadoRegistro[] | undefined>
): Set<string> {
  const ids = new Set<string>();
  for (const lista of listas) {
    for (const p of lista ?? []) {
      if (p.status === "confirmado" && p.id) ids.add(p.id);
    }
  }
  return ids;
}

export function linhaLivroCaixaDePixConfirmado(
  linha: LivroCaixaLancamento,
  confirmadoIds: Set<string>
): boolean {
  const pgId = pagamentoIdFromOrigemId(linha.origemId);
  return Boolean(pgId && confirmadoIds.has(pgId));
}

/**
 * Upload/pull não pode apagar débito/retenção de PIX confirmado.
 * Pagamento já é preservado no blob; o livro caixa não era — um aparelho
 * atrasado republicava operacional sem as linhas e o pago sumia do caixa.
 */
export function preservarLivroCaixaDePagamentosConfirmados<T extends OperacionalLivroCaixaSlice>(
  existing: T | null | undefined,
  incoming: T
): PreservarLivroCaixaPixResult<T> {
  if (!existing?.livroCaixa?.length) {
    return { payload: incoming, restauradas: [] };
  }

  const excluidos = new Set(
    (incoming.livroCaixaExcluidos ?? existing.livroCaixaExcluidos ?? []).map((e) => e.id)
  );
  const confirmados = idsPagamentosConfirmados(
    existing.pagamentosCooperado,
    incoming.pagamentosCooperado
  );
  if (confirmados.size === 0) {
    return { payload: incoming, restauradas: [] };
  }

  const incomingById = new Map((incoming.livroCaixa ?? []).map((l) => [l.id, l]));
  const incomingOrigem = new Set(
    (incoming.livroCaixa ?? []).map((l) => l.origemId).filter((id): id is string => Boolean(id))
  );
  const restauradas: string[] = [];
  const extra: LivroCaixaLancamento[] = [];

  for (const linha of existing.livroCaixa) {
    if (excluidos.has(linha.id)) continue;
    if (!linhaLivroCaixaDePixConfirmado(linha, confirmados)) continue;
    if (incomingById.has(linha.id)) continue;
    if (linha.origemId && incomingOrigem.has(linha.origemId)) continue;
    extra.push(linha);
    restauradas.push(linha.id);
  }

  if (extra.length === 0) {
    return { payload: incoming, restauradas };
  }
  return {
    payload: { ...incoming, livroCaixa: [...(incoming.livroCaixa ?? []), ...extra] },
    restauradas,
  };
}

export function aplicarPreservacaoLivroCaixaPagamentosConfirmadosNoOperacional<
  T extends OperacionalLivroCaixaSlice,
>(existing: T | null | undefined, incoming: T): PreservarLivroCaixaPixResult<T> {
  const protectedPayments = preservarLivroCaixaDePagamentosConfirmados(existing, incoming);
  const linhas = new Map((protectedPayments.payload.livroCaixa ?? []).map((l) => [l.id, l]));
  const excluidos = [...(existing?.livroCaixaExcluidos ?? []), ...(incoming.livroCaixaExcluidos ?? [])];
  const excluidosUnicos = [...new Map(excluidos.map((e) => [`${e.cooperativaId ?? ""}:${e.id}`, e])).values()];
  let removeuExcluido = false;
  for (const [id, linha] of linhas) {
    if (isLancamentoManualEditavel(linha) && excluidosUnicos.some((e) => e.id === id && (!e.cooperativaId || e.cooperativaId === linha.cooperativaId))) {
      linhas.delete(id);
      removeuExcluido = true;
    }
  }
  const restauradas = [...protectedPayments.restauradas];
  for (const linha of existing?.livroCaixa ?? []) {
    if (!isLancamentoManualEditavel(linha)) continue;
    if (excluidos.some((e) => e.id === linha.id && (!e.cooperativaId || e.cooperativaId === linha.cooperativaId))) continue;
    const recebida = linhas.get(linha.id);
    if (recebida && recebida.cooperativaId !== linha.cooperativaId) continue;
    if (recebida && (recebida.updatedAt || recebida.createdAt) >= (linha.updatedAt || linha.createdAt)) continue;
    linhas.set(linha.id, linha);
    restauradas.push(linha.id);
  }
  if (!removeuExcluido && restauradas.length === protectedPayments.restauradas.length && excluidosUnicos.length === (incoming.livroCaixaExcluidos ?? []).length) return protectedPayments;
  return { payload: { ...protectedPayments.payload, livroCaixa: [...linhas.values()], livroCaixaExcluidos: excluidosUnicos }, restauradas };
}
