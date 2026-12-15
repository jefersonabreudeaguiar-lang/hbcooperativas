/**
 * Aquece chunks das abas mobile do responsável no pointerdown — paridade com cooperado/WhatsApp.
 */
import { deferAfterPointerHandler } from "@/lib/performance/deferMainThreadWork";
import { isStaffBottomTabPath } from "@/lib/performance/staffBottomTabRoutes";

const warmed = new Set<string>();

function warmOnce(href: string, loader: () => Promise<unknown>): void {
  if (warmed.has(href)) return;
  warmed.add(href);
  void loader().catch(() => warmed.delete(href));
}

export function warmStaffTab(href: string): void {
  if (!isStaffBottomTabPath(href) && href !== "/financeiro" && href !== "/relatorios") return;
  switch (href) {
    case "/dashboard":
      warmOnce(href, () => import("@/app/(app)/dashboard/DashboardContent"));
      return;
    case "/notas-pedido":
      warmOnce(href, () => import("@/app/(app)/notas-pedido/staff/NotasPedidoStaffResponsavelApp"));
      return;
    case "/ficha-corrida":
      warmOnce(href, () => import("@/app/(app)/ficha-corrida/FichaCorridaContent"));
      return;
    case "/livro-caixa":
      warmOnce(href, () => import("@/app/(app)/livro-caixa/LivroCaixaContent"));
      return;
    case "/conta-coop":
      warmOnce(href, () => import("@/app/(app)/conta-coop/ContaCoopContent"));
      return;
    case "/cooperados":
      warmOnce(href, () => import("@/app/(app)/cooperados/CooperadosContent"));
      return;
    case "/comunicados":
      warmOnce(href, () => import("@/app/(app)/comunicados/ComunicadosContent"));
      return;
    case "/relatorios":
      warmOnce(href, () => import("@/app/(app)/relatorios/RelatoriosContent"));
      return;
    default:
      return;
  }
}

export function staffTabWarmOnPointerDown(href: string): void {
  if (typeof window === "undefined") return;
  deferAfterPointerHandler(() => warmStaffTab(href));
}

export function staffTabWarmOnTouchStart(href: string): void {
  staffTabWarmOnPointerDown(href);
}
