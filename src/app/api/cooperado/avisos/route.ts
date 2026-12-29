import { NextResponse } from "next/server";
import { requireApiAuth, requireCooperativaAccess } from "@/lib/security/apiGuard";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { fetchCooperadoFromStorage } from "@/lib/supabase/cooperadosStorage";
import { fetchOperacionalSync } from "@/lib/supabase/cooperativaSyncStorage";
import { emptyInitialData } from "@/mock/data";
import { getComunicadosCooperado } from "@/services/comunicadoService";
import { normalizeCnpj } from "@/utils/cooperativa";

export async function GET(request: Request) {
  const auth = await requireApiAuth(request);
  if (!auth.ok) return auth.response;
  const session = auth.session;
  if (session?.role !== "cooperado" || !session.cooperadoId) {
    return NextResponse.json({ error: "Sessão de cooperado obrigatória." }, { status: 403 });
  }
  const cnpj = normalizeCnpj(session.cooperativaCnpj ?? "");
  if (cnpj.length !== 14) return NextResponse.json({ error: "Cooperativa inválida." }, { status: 400 });
  const denied = requireCooperativaAccess(session, cnpj, true, request);
  if (denied) return denied;
  const db = getSupabaseAdmin();
  if (!db) return NextResponse.json({ error: "Nuvem indisponível." }, { status: 503 });

  const [op, cooperativa] = await Promise.all([
    fetchOperacionalSync(db, cnpj),
    db.from("cooperativas").select("id").eq("cnpj", cnpj).maybeSingle(),
  ]);
  if (!op || !cooperativa.data?.id) {
    return NextResponse.json({ error: "Avisos indisponíveis." }, { status: 503 });
  }
  const coopId = String(cooperativa.data.id);
  const comunicados = (op.comunicados ?? []).filter((item) => item.cooperativaId === coopId);
  const membro = comunicados.some((item) => item.somenteDiretoria)
    ? await fetchCooperadoFromStorage(db, cnpj, session.cooperadoId)
    : null;
  const data = {
    ...emptyInitialData,
    cooperados: membro?.status === "ativo" ? [{ ...membro, cooperativaId: coopId }] : [],
    comunicados,
    comunicadosExcluidos: op.comunicadosExcluidos ?? [],
  };
  return NextResponse.json({
    sessionUserId: session.sub,
    avisos: getComunicadosCooperado(data, coopId, session.cooperadoId),
  }, { headers: { "Cache-Control": "private, no-store" } });
}
