import { NextResponse } from "next/server";
import { montarRelatorioEmAbertoConferir } from "@/components/notas/montarRelatorioEmAbertoConferir";
import { guardCooperativaApi } from "@/lib/security/apiGuard";
import { canSessionPerform } from "@/lib/security/serverPermissions";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { fetchCooperadosFromStorage } from "@/lib/supabase/cooperadosStorage";
import { fetchOperacionalSync } from "@/lib/supabase/cooperativaSyncStorage";
import { fetchNotasFromStorage, fetchNotasFromTable, mergeNotasSources } from "@/lib/supabase/notasStorage";
import { emptyInitialData } from "@/mock/data";
import { normalizeCnpj } from "@/utils/cooperativa";
import { cooperativaFromCloudRow } from "@/utils/cooperativaCadastro";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const cnpj = normalizeCnpj(params.get("cnpj") ?? "");
  if (cnpj.length !== 14) return NextResponse.json({ error: "Cooperativa inválida." }, { status: 400 });
  const guard = await guardCooperativaApi(request, cnpj, { requireManagement: true });
  if (!guard.ok) return guard.response;
  if (!guard.session || !canSessionPerform(guard.session, "notas_pedido", "view")) {
    return NextResponse.json({ error: "Sem acesso à conferência." }, { status: 403 });
  }

  const sb = getSupabaseAdmin();
  try {
    if (!sb) throw new Error("Banco indisponível");
    const [cooperativa, operacional, cooperados, tabela, arquivos] = await Promise.all([
      sb.from("cooperativas").select("*").eq("cnpj", cnpj).single(),
      fetchOperacionalSync(sb, cnpj),
      fetchCooperadosFromStorage(sb, cnpj, { complete: true }),
      fetchNotasFromTable(sb, cnpj, undefined, true),
      fetchNotasFromStorage(sb, cnpj, true),
    ]);
    if (cooperativa.error || !operacional || tabela.tableMissing) throw new Error("Base incompleta");
    const coop = cooperativaFromCloudRow(cooperativa.data);
    const excluidas = new Set(operacional.notasPedidoExcluidas?.map((nota) => nota.id));
    const dados = {
      ...emptyInitialData,
      ...operacional,
      config: { ...emptyInitialData.config, ...operacional.config },
      cooperativas: [coop],
      cooperados: cooperados.map((cooperado) => ({ ...cooperado, cooperativaId: coop.id })),
      notasPedido: mergeNotasSources(tabela.notas, arquivos).filter((nota) => !excluidas.has(nota.id)),
    };
    const { porCooperado, ...relatorio } = montarRelatorioEmAbertoConferir(dados, coop.id, params.get("cooperadoId") || undefined);
    return NextResponse.json({ ...relatorio, cooperadosCount: porCooperado.length }, {
      headers: { "Cache-Control": "private, no-store" },
    });
  } catch {
    return NextResponse.json({ error: "Não foi possível confirmar os valores na nuvem. Tente novamente." }, { status: 503 });
  }
}
