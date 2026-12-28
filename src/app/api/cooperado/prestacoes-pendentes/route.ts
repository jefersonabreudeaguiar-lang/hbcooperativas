import { NextResponse } from "next/server";
import { requireApiAuth, requireCooperativaAccess } from "@/lib/security/apiGuard";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { fetchOperacionalSync } from "@/lib/supabase/cooperativaSyncStorage";
import { fetchCooperadosFromStorage } from "@/lib/supabase/cooperadosStorage";
import { emptyInitialData } from "@/mock/data";
import { prestacaoExigeAtencaoCooperado, prestacoesAtivasCooperado } from "@/services/prestacaoContasService";
import { normalizeCnpj } from "@/utils/cooperativa";

export async function GET(request: Request) {
  const auth = await requireApiAuth(request);
  if (!auth.ok) return auth.response;
  const session = auth.session;
  if (!auth.enforced || session?.role !== "cooperado" || !session.cooperadoId) {
    return NextResponse.json({ error: "Sessão de cooperado obrigatória." }, { status: 403 });
  }
  const cnpj = normalizeCnpj(session.cooperativaCnpj ?? "");
  if (cnpj.length !== 14) return NextResponse.json({ error: "Cooperativa inválida." }, { status: 400 });
  const denied = requireCooperativaAccess(session, cnpj, true, request);
  if (denied) return denied;
  const db = getSupabaseAdmin();
  if (!db) return NextResponse.json({ error: "Nuvem indisponível." }, { status: 503 });
  try {
    const [op, cooperados, { data: cooperativa }] = await Promise.all([
      fetchOperacionalSync(db, cnpj),
      fetchCooperadosFromStorage(db, cnpj, { complete: true }),
      db.from("cooperativas").select("id").eq("cnpj", cnpj).maybeSingle(),
    ]);
    if (!op || !cooperativa?.id) throw new Error("Dados indisponíveis");
    const coopId = String(cooperativa.id);
    const prestacoes = prestacoesAtivasCooperado({
      ...emptyInitialData,
      cooperados: cooperados.map((c) => ({ ...c, cooperativaId: coopId })),
      prestacoesContas: op.prestacoesContas ?? [],
      prestacoesContasExcluidas: op.prestacoesContasExcluidas ?? [],
    }, session.cooperadoId, coopId).filter(prestacaoExigeAtencaoCooperado);

    return NextResponse.json({
      sessionUserId: session.sub,
      prestacoes: [...new Map(prestacoes.map((p) => [p.id, {
        ...p,
        notas: p.notas.map((nota) => ({
          ...nota,
          fotoDataUrl: undefined,
          fotoMiniatura: nota.fotoDataUrl || nota.fotoMiniatura ? "anexo" : undefined,
        })),
      }])).values()],
    }, { headers: { "Cache-Control": "private, no-store" } });
  } catch {
    return NextResponse.json({ error: "Não foi possível atualizar as prestações." }, { status: 503 });
  }
}
