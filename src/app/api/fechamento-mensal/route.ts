import { NextResponse } from "next/server";
import { guardCooperativaApi } from "@/lib/security/apiGuard";
import { sessionToPermissionSubject } from "@/lib/security/serverPermissions";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { fetchFechamentoMensalSync, uploadFechamentoMensalSync } from "@/lib/supabase/cooperativaSyncStorage";
import { canUser } from "@/permissions";
import type { FechamentoMensal } from "@/types";
import { normalizeCnpj } from "@/utils/cooperativa";

const totals = ["totalVendas", "totalPagamentos", "totalMensalidades", "totalCotas", "totalDescontos", "saldoCooperativa"] as const;
const failure = (error: string, status: number) => NextResponse.json({ error }, { status });

async function handle(request: Request) {
  const query = new URL(request.url).searchParams;
  const cnpj = normalizeCnpj(query.get("cnpj") ?? "");
  const mes = query.get("mes") ?? "";
  if (cnpj.length !== 14 || !/^\d{4}-(0[1-9]|1[0-2])$/.test(mes)) {
    return failure("CNPJ ou mês inválido.", 400);
  }
  const write = request.method === "POST";
  const command = write ? await request.json().catch(() => null) : null;
  if (write && command?.action !== "edit" && command?.action !== "approve") {
    return failure("Operação de fechamento inválida.", 400);
  }
  const guard = await guardCooperativaApi(request, cnpj, { write, checkSaas: write });
  if (!guard.ok) return guard.response;
  const session = guard.session;
  if (!session) return failure("Autenticação necessária.", 401);
  if (!canUser(sessionToPermissionSubject(session), "fechamento", write ? command.action : "view")) {
    return failure("Operação de fechamento sem permissão.", 403);
  }
  const db = getSupabaseAdmin();
  if (!db) return failure("Nuvem indisponível.", 503);
  try {
    const approved = await fetchFechamentoMensalSync(db, cnpj, mes, "aprovacao");
    const review = approved ? null : await fetchFechamentoMensalSync(db, cnpj, mes, "revisao");
    const result = (fechamento: FechamentoMensal | null) =>
      NextResponse.json({ fechamento }, { headers: { "Cache-Control": "private, no-store" } });
    if (!write) return result(approved ?? review);
    if (approved) return command.action === "approve" ? result(approved) : failure("Este mês já foi aprovado.", 409);
    const now = new Date().toISOString();
    if (command.action === "approve") {
      if (!review || command.revisao !== review.updatedAt) {
        return failure("Atualize a página e confira a revisão disponível.", 409);
      }
      const next: FechamentoMensal = {
        ...review, status: "aprovado", bloqueado: true, aprovadoPor: session.name,
        dataAprovacao: now.slice(0, 10), updatedAt: now,
      };
      const saved = await uploadFechamentoMensalSync(db, cnpj, next);
      if (saved.ok) return result(next);
      const concurrentApproval = await fetchFechamentoMensalSync(db, cnpj, mes, "aprovacao");
      return concurrentApproval ? result(concurrentApproval) : failure("Não foi possível salvar a aprovação.", 503);
    }
    if (!totals.every((key) => Number.isFinite(command.totais?.[key]))) {
      return failure("Os totais do fechamento são inválidos.", 400);
    }
    const next: FechamentoMensal = {
      id: review?.id ?? crypto.randomUUID(), mesReferencia: mes, status: "revisado", bloqueado: false,
      totalVendas: command.totais.totalVendas, totalPagamentos: command.totais.totalPagamentos,
      totalMensalidades: command.totais.totalMensalidades, totalCotas: command.totais.totalCotas,
      totalDescontos: command.totais.totalDescontos, saldoCooperativa: command.totais.saldoCooperativa,
      revisadoPor: session.name, dataRevisao: now.slice(0, 10), createdAt: review?.createdAt ?? now, updatedAt: now,
    };
    const saved = await uploadFechamentoMensalSync(db, cnpj, next);
    if (!saved.ok) return failure("Não foi possível salvar a revisão.", 503);
    return result((await fetchFechamentoMensalSync(db, cnpj, mes, "aprovacao")) ?? next);
  } catch {
    return failure("Não foi possível acessar o fechamento na nuvem.", 503);
  }
}

export const GET = handle;
export const POST = handle;
