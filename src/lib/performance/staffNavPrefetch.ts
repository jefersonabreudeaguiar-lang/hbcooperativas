import type { CooperadoNavPrefetchRouter } from "@/lib/performance/cooperadoNavPrefetch";
import { isStaffMobileViewportActive } from "@/lib/performance/staffMobileViewport";
import { staffGestaoPerfilPrefetchNavDelayMs } from "@/lib/staff/staffGestaoPerfilDesktop";
import { warmStaffTab } from "@/lib/performance/staffTabPointerWarmup";

/** Rotas do dia do responsável — Início, Conferir, Pagar, Livro. */
export const STAFF_NAV_PREFETCH_PRIORITY: readonly string[] = [
  "/dashboard",
  "/notas-pedido",
  "/ficha-corrida",
  "/livro-caixa",
  "/cooperados",
];

export const STAFF_MOBILE_PREFETCH_HREFS: readonly string[] = [
  "/dashboard",
  "/notas-pedido",
  "/ficha-corrida",
  "/livro-caixa",
  "/cooperados",
  "/financeiro",
  "/relatorios",
  "/conta-coop",
  "/prestacao-contas",
];

const prefetchedByRouter = new WeakMap<CooperadoNavPrefetchRouter, Map<string, number>>();
const STAFF_PREFETCH_RETRY_MS = 30_000;

/** Compartilha o prefetch iniciado pelo menu e pelo aquecimento em segundo plano. */
export function prefetchStaffRoute(router: CooperadoNavPrefetchRouter, href: string): boolean {
  const now = Date.now();
  const recent = prefetchedByRouter.get(router) ?? new Map<string, number>();
  const previous = recent.get(href);
  if (previous !== undefined && now - previous < STAFF_PREFETCH_RETRY_MS) return false;
  try {
    router.prefetch(href);
    recent.set(href, now);
    prefetchedByRouter.set(router, recent);
    return true;
  } catch {
    // Uma falha de prefetch nunca deve impedir o clique normal.
    return false;
  }
}

/** PC: um prefetch leve das rotas do dia — sem dynamic import de abas inteiras. */
export function scheduleStaffNavPrefetchDesktop(router: CooperadoNavPrefetchRouter): () => void {
  let index = 0;
  let timer: number;
  const tick = () => {
    if (document.visibilityState === "visible") {
      const href = STAFF_NAV_PREFETCH_PRIORITY[index++];
      if (!href) return;
      if (href !== window.location.pathname) prefetchStaffRoute(router, href);
    }
    if (index < STAFF_NAV_PREFETCH_PRIORITY.length) timer = window.setTimeout(tick, 2_000);
  };
  timer = window.setTimeout(tick, staffGestaoPerfilPrefetchNavDelayMs() || 12_000);
  return () => window.clearTimeout(timer);
}

const mobileSchedules = new WeakMap<CooperadoNavPrefetchRouter, { users: number; stop: () => void }>();
const mobilePriority = ["/notas-pedido", "/ficha-corrida", "/dashboard", "/livro-caixa", "/cooperados"] as const;

/** Um único aquecimento gradual; nunca importa seis telas pesadas simultaneamente. */
export function scheduleStaffNavPrefetchEarly(router: CooperadoNavPrefetchRouter): () => void {
  if (typeof window === "undefined" || !isStaffMobileViewportActive()) return () => {};
  const existing = mobileSchedules.get(router);
  if (existing) {
    existing.users++;
    return () => { if (--existing.users === 0) { existing.stop(); mobileSchedules.delete(router); } };
  }
  let cancelled = false;
  let index = 0;
  let timer: number;
  const tick = () => {
    if (cancelled) return;
    if (document.visibilityState === "visible") {
      const href = mobilePriority[index++];
      if (!href) return;
      if (href !== window.location.pathname) {
        prefetchStaffRoute(router, href);
        warmStaffTab(href);
      }
    }
    if (index < mobilePriority.length) timer = window.setTimeout(tick, 1_250);
  };
  timer = window.setTimeout(tick, 800);
  const entry = { users: 1, stop: () => { cancelled = true; window.clearTimeout(timer); } };
  mobileSchedules.set(router, entry);
  return () => { if (--entry.users === 0) { entry.stop(); mobileSchedules.delete(router); } };
}
