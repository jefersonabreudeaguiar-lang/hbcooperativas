import type { AppData } from "@/types";
import type { OperacionalSyncPayload } from "@/lib/supabase/cooperativaSyncStorage";
import { aplicarPreservacaoLivroCaixaPagamentosConfirmadosNoOperacional, preservarLancamentosManuaisLivroCaixa } from "@/services/livroCaixaPagamentoGuard";
import { mergeLivroCaixaControleAnualFromCloud } from "@/services/livroCaixaService";
import { mergeLivroCaixaOrigensCadastroFromCloud } from "@/lib/livro-caixa/livroCaixaOrigemPastas";
import { isLancamentoManualEditavel } from "@/lib/livro-caixa/lancamentoManual";

/** Mantém os outros domínios exatamente como foram consultados na nuvem. */
export function prepararLivroCaixaSync(cloud: OperacionalSyncPayload, local: Partial<Pick<AppData, "livroCaixa" | "livroCaixaControleAnual" | "livroCaixaExcluidos" | "livroCaixaOrigensCadastro">>, coopId: string): OperacionalSyncPayload {
  const controle = mergeLivroCaixaControleAnualFromCloud(
    local.livroCaixaControleAnual?.find((c) => c.cooperativaId === coopId),
    cloud.livroCaixaControleAnual?.find((c) => c.cooperativaId === coopId),
  );
  const payload: OperacionalSyncPayload = {
    ...cloud,
    updatedAt: new Date().toISOString(),
    fullReset: false,
    wipeNotas: false,
    livroCaixa: (local.livroCaixa ?? []).filter((l) => l.cooperativaId === coopId && isLancamentoManualEditavel(l)),
    livroCaixaExcluidos: [
      ...(local.livroCaixaExcluidos ?? []).filter((l) => l.cooperativaId === coopId),
    ],
    livroCaixaControleAnual: controle ? [controle] : cloud.livroCaixaControleAnual,
    livroCaixaOrigensCadastro: mergeLivroCaixaOrigensCadastroFromCloud(
      (local.livroCaixaOrigensCadastro ?? []).filter((o) => o.cooperativaId === coopId),
      cloud.livroCaixaOrigensCadastro ?? [],
    ),
  };
  const combinado = preservarLancamentosManuaisLivroCaixa(cloud, payload);
  const ids = new Set(combinado.livroCaixaExcluidos?.map((item) => item.id));
  combinado.livroCaixa = [
    ...(cloud.livroCaixa ?? []).filter((item) => !isLancamentoManualEditavel(item) && !ids.has(item.id)),
    ...(combinado.livroCaixa ?? []),
  ];
  return aplicarPreservacaoLivroCaixaPagamentosConfirmadosNoOperacional(cloud, combinado).payload;
}
