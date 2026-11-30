import { NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { normalizeCnpj } from "@/utils/cooperativa";
import {
  clientIp,
  ensureAuthInfrastructure,
  tokenResponseForUser,
} from "@/lib/security/authRoutes";
import { isProvisionNewUserRole } from "@/lib/security/authPolicy";
import {
  findAppUserByEmail,
  logSecurityEvent,
  upsertAppUserWithRoleRepair,
  verifyAppUserPassword,
} from "@/lib/supabase/usersAuth";
import { isStaffRole } from "@/lib/security/staffAccessPolicy";
import { evaluatePublicStaffRegistration } from "@/lib/security/staffProvisioningPolicy";
import type { UserRole } from "@/types";

const VALID_ROLES: UserRole[] = ["admin", "tesoureiro", "responsavel", "cooperado", "parceiro", "contador"];

/** Sincroniza usuário local existente para a nuvem na primeira sessão segura. */
export async function POST(request: Request) {
  const blocked = ensureAuthInfrastructure(request);
  if (blocked) return blocked;

  const body = await request.json().catch(() => null);
  const email = String(body?.email ?? "").trim().toLowerCase();
  const password = String(body?.password ?? "");
  const id = String(body?.id ?? "").trim();
  const name = String(body?.name ?? "").trim();
  const role = String(body?.role ?? "") as UserRole;
  const requestCnpj = body?.cooperativaCnpj ? normalizeCnpj(String(body.cooperativaCnpj)) : "";

  if (!email || !password || !id || !name || !VALID_ROLES.includes(role)) {
    return NextResponse.json({ error: "Dados inválidos." }, { status: 400 });
  }

  const supabase = getSupabaseAdmin()!;
  const existing = await findAppUserByEmail(supabase, email);

  if (existing) {
    const verified = await verifyAppUserPassword(supabase, email, password);
    if (verified) return tokenResponseForUser(verified);
    return NextResponse.json({ error: "Credenciais inválidas." }, { status: 401 });
  }

  if (isStaffRole(role)) {
    const staffDecision = await evaluatePublicStaffRegistration(
      supabase,
      role,
      requestCnpj.length === 14 ? requestCnpj : undefined
    );
    if (!staffDecision.allowed) {
      return NextResponse.json({ error: staffDecision.error, code: staffDecision.code }, { status: 403 });
    }
    const user = await upsertAppUserWithRoleRepair(supabase, {
      createOnly: true,
      id,
      email,
      password,
      name,
      role,
      cooperativaId: body?.cooperativaId ? String(body.cooperativaId) : undefined,
      cooperadoId: body?.cooperadoId ? String(body.cooperadoId) : undefined,
      cooperativaCnpj: requestCnpj.length === 14 ? requestCnpj : undefined,
      funcao: staffDecision.asPrincipal ? "Responsável principal" : "Responsável",
      responsavelPrincipal: staffDecision.asPrincipal,
      modoAcesso: "total",
    });
    if (!user) {
      return NextResponse.json({ error: "Tabela de usuários não configurada." }, { status: 503 });
    }
    await logSecurityEvent(supabase, {
      action: "auth.provision",
      userId: user.id,
      userEmail: user.email,
      cooperativaCnpj: user.cooperativa_cnpj ?? undefined,
      ip: clientIp(request),
    });
    return tokenResponseForUser(user);
  }

  if (!isProvisionNewUserRole(role)) {
    return NextResponse.json({ error: "Perfil não permitido na sincronização." }, { status: 403 });
  }

  const user = await upsertAppUserWithRoleRepair(supabase, {
    createOnly: true,
    id,
    email,
    password,
    name,
    role,
    cooperativaId: body?.cooperativaId ? String(body.cooperativaId) : undefined,
    cooperadoId: body?.cooperadoId ? String(body.cooperadoId) : undefined,
    cooperativaCnpj: requestCnpj.length === 14 ? requestCnpj : undefined,
  });

  if (!user) {
    return NextResponse.json({ error: "Tabela de usuários não configurada." }, { status: 503 });
  }

  await logSecurityEvent(supabase, {
    action: "auth.provision",
    userId: user.id,
    userEmail: user.email,
    cooperativaCnpj: user.cooperativa_cnpj ?? undefined,
    ip: clientIp(request),
  });

  return tokenResponseForUser(user);
}
