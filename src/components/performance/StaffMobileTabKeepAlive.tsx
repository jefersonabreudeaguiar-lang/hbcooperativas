"use client";

import { Activity, memo, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import dynamic from "next/dynamic";
import { markStaffTabPathChange } from "@/lib/staff/staffTabSwitchQuiescence";
import { CooperadoTabPanelProvider } from "@/lib/performance/cooperadoTabPanelContext";
import { PageSkeleton } from "@/components/ui/PageSkeleton";
import { useStaffMobileViewport } from "@/lib/performance/staffMobileViewport";
import { useStaffEffectiveTabPath } from "@/hooks/useStaffEffectiveTabPath";
import { isStaffMobileTabKeepAliveEnabled, trimStaffTabCacheOrder } from "@/lib/performance/staffMobileTabKeepAlive";

const loading = () => <div data-staff-panel-loading><PageSkeleton compact /></div>;
// Componentes de folha: guardar children do App Router preservava só o invólucro,
// que muda de conteúdo com a rota e não mantém o estado da tela anterior.
const panels = {
  "/dashboard": dynamic(() => import("@/app/(app)/dashboard/DashboardContent"), { loading }),
  "/notas-pedido": dynamic(() => import("@/app/(app)/notas-pedido/staff/NotasPedidoStaffResponsavelApp"), { loading }),
  "/ficha-corrida": dynamic(() => import("@/app/(app)/ficha-corrida/FichaCorridaContent"), { loading }),
  "/livro-caixa": dynamic(() => import("@/app/(app)/livro-caixa/LivroCaixaContent"), { loading }),
  "/cooperados": dynamic(() => import("@/app/(app)/cooperados/CooperadosContent"), { loading }),
  "/conta-coop": dynamic(() => import("@/app/(app)/conta-coop/ContaCoopContent"), { loading }),
};
type PanelHref = keyof typeof panels;
const isPanel = (path: string): path is PanelHref => Object.hasOwn(panels, path);
export const isStaffRetainedPanel = isPanel;
const desktopPanels = new Set<string>(["/dashboard", "/ficha-corrida", "/livro-caixa"]);

const RetainedPanel = memo(function RetainedPanel({ href, active }: { href: PanelHref; active: boolean }) {
  const instance = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const Panel = panels[href];
  useLayoutEffect(() => {
    const panel = panelRef.current;
    if (!active || !panel) return;
    const nav = document.documentElement.dataset;
    const started = nav.staffTabRequested === href ? Number(nav.staffTabRequestedAt) : NaN;
    if (!Number.isFinite(started)) return;
    const markReady = () => {
      if (!panel.querySelector("h1") || panel.querySelector("[data-staff-panel-loading]")) return;
      const elapsed = String(Math.round(performance.now() - started));
      panel.dataset.staffTabReadyMs ??= elapsed;
      if (href === "/notas-pedido") {
        if (!panel.querySelector("[data-staff-queue-ready]")) return;
        panel.dataset.staffQueueReadyMs = elapsed;
      }
      observer.disconnect();
    };
    const observer = new MutationObserver(markReady);
    delete panel.dataset.staffTabReadyMs;
    delete panel.dataset.staffQueueReadyMs;
    observer.observe(panel, { childList: true, subtree: true });
    markReady();
    return () => observer.disconnect();
  }, [active, href]);
  return <Activity mode={active ? "visible" : "hidden"} name={href}>
    <div ref={panelRef} data-staff-tab-panel={href} data-staff-tab-panel-active={active ? "1" : "0"} data-staff-tab-instance={instance}>
      <Panel />
    </div>
  </Activity>;
});

/** Abas visitadas mantêm estado; Activity pausa efeitos e assinaturas quando ocultas. */
export function StaffMobileTabKeepAlive({ pathname, children }: { pathname: string; children: ReactNode }) {
  const enabled = isStaffMobileTabKeepAliveEnabled();
  const mobile = useStaffMobileViewport();
  const effectivePath = useStaffEffectiveTabPath(pathname);
  const [mobileVisited, setMobileVisited] = useState<string[]>([]);
  const [desktopVisited, setDesktopVisited] = useState<string[]>([]);
  const visited = mobile ? mobileVisited : desktopVisited;
  const setVisited = mobile ? setMobileVisited : setDesktopVisited;
  const panelPath = mobile && isPanel(pathname) ? effectivePath : pathname;
  const activeKey = isPanel(panelPath) && (mobile || desktopPanels.has(panelPath)) ? panelPath : null;
  const retained = activeKey
    ? mobile
      ? trimStaffTabCacheOrder([activeKey, ...visited], activeKey, 6, false)
      : [activeKey, ...visited.filter((href) => href !== activeKey)].slice(0, 2)
    : visited;

  useLayoutEffect(() => {
    if (!enabled || !mobile) return;
    markStaffTabPathChange(panelPath);
  }, [enabled, mobile, panelPath]);

  // Ajuste derivado da rota antes do commit: evita um segundo commit de layout.
  if (enabled && activeKey && visited[0] !== activeKey) setVisited(retained);
  if (!enabled) return <>{children}</>;
  return <CooperadoTabPanelProvider activeHref={panelPath}>
    {retained.filter(isPanel).map(href => <RetainedPanel key={href} href={href} active={href === activeKey} />)}
    {!activeKey && children}
  </CooperadoTabPanelProvider>;
}
