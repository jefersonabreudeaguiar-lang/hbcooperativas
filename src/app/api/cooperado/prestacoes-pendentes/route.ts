import { NextResponse } from "next/server";
import { requireApiAuth, requireCooperativaAccess } from "@/lib/security/apiGuard";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { fetchOperacionalSync, uploadOperacionalSync } from "@/lib/supabase/cooperativaSyncStorage";
import { fetchCooperadosFromStorage } from "@/lib/supabase/cooperadosStorage";
import { emptyInitialData } from "@/mock/data";
import { adicionarNotasPrestacao, prestacaoExigeAtencaoCooperado, prestacoesDoCooperado } from "@/services/prestacaoContasService";
import { normalizeCnpj } from "@/utils/cooperativa";

async function handle(request: Request) {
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
    let data = {
      ...emptyInitialData,
      cooperados: cooperados.map((c) => ({ ...c, cooperativaId: coopId })),
      prestacoesContas: op.prestacoesContas ?? [],
      prestacoesContasExcluidas: op.prestacoesContasExcluidas ?? [],
    };
    const listar = () => prestacoesDoCooperado(data, session.cooperadoId!, coopId);
    if (request.method === "POST") {
      const body = await request.json().catch(() => null);
      const prestacao = listar().find((p) => p.id === body?.prestacaoId);
      if (!prestacao) return NextResponse.json({ error: "Prestação indisponível." }, { status: 404 });
      const { id, fotoDataUrl } = body;
      if (typeof id !== "string" || !/^pcn_[\w-]{1,90}$/.test(id) ||
          typeof fotoDataUrl !== "string" || fotoDataUrl.length > 1_500_000 ||
          !/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/]+=*$/.test(fotoDataUrl)) {
        return NextResponse.json({ error: "Confira a foto da nota." }, { status: 400 });
      }
      if (prestacao.notasExcluidasIds?.includes(id)) {
        return NextResponse.json({ error: "Esta foto foi excluída. Selecione a foto novamente para reenviar." }, { status: 409 });
      }
      if (!prestacao.notas.some((nota) => nota.id === id)) {
        if (prestacao.status === "conferida" || op.fullReset) {
          return NextResponse.json({ error: "Esta prestação está fechada para novos envios." }, { status: 409 });
        }
        const next = adicionarNotasPrestacao(data, prestacao.id, [{
          id, fotoDataUrl, valorNota: 0,
          conferido: false, enviadoEm: new Date().toISOString(),
        }]);
        const saved = await uploadOperacionalSync(db, cnpj, {
          ...op, prestacoesContas: next.prestacoesContas, updatedAt: new Date().toISOString(),
        }, { existingOperacional: op });
        if (!saved.ok) throw new Error(saved.error);
        data = { ...data, prestacoesContas: next.prestacoesContas ?? [] };
      }
    }
    const todas = new URL(request.url).searchParams.get("view") === "todas";
    const prestacoes = listar().filter((p) => todas || prestacaoExigeAtencaoCooperado(p));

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

export const GET = handle;
export const POST = handle;
