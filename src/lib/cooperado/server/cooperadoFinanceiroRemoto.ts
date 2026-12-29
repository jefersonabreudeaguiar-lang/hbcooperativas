import { listarAnosFechados } from "@/lib/cooperado/server/anosFechados";
import { projetarAnoAtivoCooperado } from "@/services/fechamentoAnual";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { emptyInitialData } from "@/mock/data";
import { fetchCooperadosFromStorage } from "@/lib/supabase/cooperadosStorage";
import { fetchOperacionalSync } from "@/lib/supabase/cooperativaSyncStorage";
import { fetchNotasFromTable, fetchNotaFromStorage, mergeNotasSources } from "@/lib/supabase/notasStorage";
import type { NotaPedido } from "@/types";
import { listCooperadoContaCoopDescontosAbateValorReceber } from "@/lib/supabase/contaCoopStorage";
import { cooperativaFromCloudRow } from "@/utils/cooperativaCadastro";
import { resolverCooperadoIdCanonico } from "@/services/cooperadoCloudService";
import { agregarItensFichaMes, persistDescontosContaCoopNoArquivo, reconciliarFichaFromNotasConferidas } from "@/services/notaPedidoService";
import { leituraFinanceiraParidadeCooperado } from "@/lib/cooperado/cooperadoFinanceiroParidadeUniversal";
import { cooperadoFinanceiroScopedData } from "@/lib/cooperado/cooperadoFinanceiroScopedData";
import type { CooperadoFinanceiroRemoto } from "@/lib/cooperado/cooperadoFinanceiroRemotoTypes";
import type { AppData } from "@/types";
import { inicioCardMotorFromParidadeFinanceiro } from "@/lib/cooperado/cooperadoInicioCardParidadeMotor";
import { buildCooperadoHistoricoPagamentos } from "@/lib/cooperado/cooperadoPagamentosHistorico";
import { hbCreditCreditoBaseReais } from "@/lib/hb-credit/hbCreditCreditoBaseCalculo";

type CloudViews = {
  finance: CooperadoFinanceiroRemoto;
  creditoBaseCents: number;
  coopNome: string;
  card: ReturnType<typeof inicioCardMotorFromParidadeFinanceiro>;
};
const inflight = new Map<string, Promise<CloudViews>>();

async function readCloudData(cnpj: string) {
  const sb = getSupabaseAdmin();
  if (!sb) throw new Error("Nuvem indisponível");
  const [{ data: rows, error }, cooperados, op, table, anosFechados] = await Promise.all([
    sb.from("cooperativas").select("*").eq("cnpj", cnpj).limit(1),
    fetchCooperadosFromStorage(sb, cnpj, { complete: true }),
    fetchOperacionalSync(sb, cnpj),
    fetchNotasFromTable(sb, cnpj, undefined, true),
    listarAnosFechados(sb, cnpj),
  ]);
  if (error || !rows?.length || !op) throw new Error("Dados financeiros indisponíveis");
  const coop = cooperativaFromCloudRow(rows[0] as Record<string, unknown>);
  const data: AppData = {
    ...emptyInitialData,
    cooperativas: [coop], cooperados: cooperados.map((c) => ({ ...c, cooperativaId: coop.id })),
    notasPedido: table.notas.map((n) => ({ ...n, cooperativaId: n.cooperativaId ?? coop.id })),
    fichaCorrida: op.fichaCorrida ?? [], pagamentosCooperado: op.pagamentosCooperado ?? [],
    arquivosMensais: op.arquivosMensais ?? [], ajustesFichaMes: op.ajustesFichaMes ?? [],
    valoresAvulsosReceber: op.valoresAvulsosReceber ?? [], descontos: op.descontos ?? [],
    mensalidades: op.mensalidades ?? [], config: { ...emptyInitialData.config, ...op.config },
    notasPedidoExcluidas: op.notasPedidoExcluidas ?? [],
  };
  return { sb, coop, data, anosFechados };
}

const cloudDataInFlight = new Map<string, Promise<Awaited<ReturnType<typeof readCloudData>>>>();

async function read(cnpj: string, cooperadoId: string): Promise<CloudViews> {
  let cloud = cloudDataInFlight.get(cnpj);
  if (!cloud) {
    cloud = readCloudData(cnpj).finally(() => cloudDataInFlight.delete(cnpj));
    cloudDataInFlight.set(cnpj, cloud);
  }
  const { sb, coop, data: snapshot, anosFechados } = await cloud;
  let data = snapshot;
  const canon = resolverCooperadoIdCanonico(data, cooperadoId, coop.id);
  const aliases = data.cooperados.filter((c) => resolverCooperadoIdCanonico(data, c.id, coop.id) === canon).map((c) => c.id);
  data = cooperadoFinanceiroScopedData(data, canon, coop.id);
  // Busca somente as notas deste cooperado; não baixa centenas de arquivos/fotos da cooperativa.
  const ids = [...new Set([...data.fichaCorrida.map((f) => f.notaPedidoId), ...data.notasPedido.map((n) => n.id)])];
  const storage: NotaPedido[] = [];
  for (let at = 0; at < ids.length; at += 8) {
    const batch = await Promise.all(ids.slice(at, at + 8).map((id) => fetchNotaFromStorage(sb, cnpj, id)));
    for (const nota of batch) if (nota) storage.push(nota);
  }
  data = { ...data, notasPedido: mergeNotasSources(data.notasPedido, storage).map((n) => ({ ...n, cooperativaId: n.cooperativaId ?? coop.id })) };
  if (data.fichaCorrida.some((f) => f.status === "pendente" && !data.notasPedido.some((n) => n.id === f.notaPedidoId))) {
    throw new Error("Notas da ficha ainda indisponíveis");
  }
  // Reconstrói somente em memória as fichas ausentes de notas já conferidas na nuvem.
  data = cooperadoFinanceiroScopedData(reconciliarFichaFromNotasConferidas(data), canon, coop.id);
  data = projetarAnoAtivoCooperado(data, anosFechados);
  const meses = [...new Set([
    ...data.fichaCorrida.map((f) => f.mesReferencia),
    ...(data.valoresAvulsosReceber ?? []).filter((v) => v.status === "pendente").map((v) => v.mesReferencia),
  ])].filter(Boolean).sort();
  if (meses.length) {
    const linhas = await listCooperadoContaCoopDescontosAbateValorReceber(sb, cnpj, [...new Set([cooperadoId, canon, ...aliases])], meses[0]);
    // Somente projeção em memória: não grava arquivos nem transações na nuvem.
    for (const mes of meses) data = persistDescontosContaCoopNoArquivo(data, canon, mes, coop.id, linhas);
  }
  const paridade = leituraFinanceiraParidadeCooperado(data, canon, coop.id);
  return {
    creditoBaseCents: Math.round(hbCreditCreditoBaseReais(data, canon, coop.id) * 100),
    finance: { cooperadoId: canon, cooperativaId: coop.id, fetchedAt: new Date().toISOString(), anosFechados, paridade,
      historicoPagamentos: buildCooperadoHistoricoPagamentos(data, canon, coop.id),
      entregasPorMes: meses.slice().reverse().map((mes) => ({
        mes,
        ...agregarItensFichaMes(data, canon, mes, coop.id),
      })).filter(({ itens }) => itens.length > 0) },
    coopNome: coop.nome,
    card: inicioCardMotorFromParidadeFinanceiro(data, canon, coop.id, paridade),
  };
}

export function fetchCooperadoFinanceiroCloudViews(cnpj: string, cooperadoId: string, bypassCache = false): Promise<CloudViews> {
  if (bypassCache) return read(cnpj, cooperadoId);
  const key = `${cnpj}:${cooperadoId}`;
  const pending = inflight.get(key);
  if (pending) return pending;
  const promise = read(cnpj, cooperadoId).finally(() => inflight.delete(key));
  inflight.set(key, promise);
  return promise;
}

export async function fetchCooperadoFinanceiroRemoto(cnpj: string, cooperadoId: string): Promise<CooperadoFinanceiroRemoto> {
  return (await fetchCooperadoFinanceiroCloudViews(cnpj, cooperadoId)).finance;
}
