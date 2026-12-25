"use client";

import Link, { useLinkStatus } from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  LayoutDashboard, Users, CreditCard, PieChart, Truck, Wallet,
  Percent, Building2,   Landmark, Megaphone, MapPin, Car, FileText,
  CalendarCheck, LogOut, Menu, X, Building, ClipboardList, Receipt, User, Tag,
  BookOpen, FileCheck, Shield, MessageSquareWarning, Vote, Download, ShoppingCart, Scale, QrCode,
} from "lucide-react";
import { useEffect, useLayoutEffect, useState, startTransition } from "react";
import { useAuth } from "@/modules/auth/AuthProvider";
import { useAppDataSelector } from "@/hooks/useAppData";
import {
  AppShellNavigationProvider,
  useAppShellNavigationContext,
} from "@/components/layout/AppShellNavigationContext";
import { getUserFuncaoLabel, isCooperadoAppUser, resolveAppUserRole } from "@/permissions";
import { getData, isAppDataWarm } from "@/services/dataStore";
import { getUserCooperativaNome } from "@/utils/cooperativa";
import { PLATFORM_NAME, PLATFORM_TAGLINE } from "@/utils/constants";
import { AppIcon } from "@/components/ui/AppIcon";
import {
  SyncStatusChip,
  SyncStatusChipLight,
  StaffAtualizarButton,
  StaffSidebarSyncVersionLine,
} from "@/components/sync/SyncStatusChip";
import { CooperadoSubtleUpdateNotice } from "@/components/cooperado/CooperadoSubtleUpdateNotice";
import { CobrancaSaasPainel } from "@/components/cobranca/CobrancaSaasPainel";
import { cn } from "@/utils/format";
import { useHbCreditDescontosWarmup } from "@/hooks/useHbCreditDescontosWarmup";
import { shouldPrefetchHbCreditNav } from "@/lib/hb-credit/hbCreditNavPrefetch";
import { scheduleCooperadoNavPrefetchEarly } from "@/lib/performance/cooperadoNavPrefetch";
import {
  scheduleCooperadoPinnedTabsEagerWarm,
  tryCooperadoPinnedInstantTabSwitch,
} from "@/lib/performance/cooperadoPinnedTabFastPath";
import { COOPERADO_FINANCEIRO_TAB_HREF } from "@/lib/hb-credit/hbCreditNavPrefetch";
import {
  cooperadoTabWarmOnPointerDown,
  cooperadoTabWarmOnTouchStart,
} from "@/lib/performance/cooperadoTabPointerWarmup";
import {
  clearCooperadoOptimisticTab,
  setCooperadoOptimisticTab,
} from "@/lib/performance/cooperadoOptimisticTabNavigation";
import { useCooperadoEffectiveTabPath } from "@/hooks/useCooperadoEffectiveTabPath";
import {
  staffTabWarmOnPointerDown,
  staffTabWarmOnTouchStart,
} from "@/lib/performance/staffTabPointerWarmup";
import { isCooperadoBottomTabPath } from "@/lib/performance/cooperadoBottomTabRoutes";
import { isStaffBottomTabPath } from "@/lib/performance/staffBottomTabRoutes";
import { useStaffEffectiveTabPath } from "@/hooks/useStaffEffectiveTabPath";
import {
  clearStaffOptimisticTab,
  setStaffOptimisticTab,
} from "@/lib/performance/staffOptimisticTabNavigation";
import { tryStaffCachedInstantTabSwitch } from "@/lib/performance/staffPinnedTabFastPath";
import {
  prefetchStaffRoute,
  scheduleStaffNavPrefetchDesktop,
  scheduleStaffNavPrefetchEarly,
} from "@/lib/performance/staffNavPrefetch";
import { markStaffTabPathChange } from "@/lib/staff/staffTabSwitchQuiescence";
import { staffGestaoPerfilAtributosDom } from "@/lib/staff/staffGestaoPerfilDesktop";
import { useMobileBottomTabSwitchFeedback } from "@/lib/performance/tabSwitchFeedback";
import {
  COOPERADO_PILOT_HB_PAY_TAB_HREF,
  cooperadoPilotBottomNavItemActive,
  cooperadoPilotMobileBottomNavEnabled,
  isCooperadoPilotHbPayBottomTab,
} from "@/lib/cooperado/cooperadoMobilePilotBottomNav";
import {
  markRqlShellInteractive,
  markRqlShellVisual,
} from "@/lib/performance/rqlMarks";
import { CooperadoFinanceiroSyncBanner } from "@/components/cooperado/CooperadoFinanceiroShellContext";
import { useMobileTabScrollRestore } from "@/hooks/useMobileTabScrollRestore";
import { StaffDadosAtuaisGate } from "@/components/layout/StaffDadosAtuaisGate";
import type { MobileTabScrollMode } from "@/lib/performance/mobileTabScrollMemory";
import { CooperadoApresentacaoFinanceiraGate } from "@/components/cooperado/CooperadoApresentacaoFinanceiraGate";
import { applyCooperadoMobilePilotPerfDomFlag } from "@/lib/cooperado/cooperadoMobilePilotPerf";
import { CooperadoMobileTabKeepAlive } from "@/components/performance/CooperadoMobileTabKeepAlive";
import { isStaffRetainedPanel, StaffMobileTabKeepAlive } from "@/components/performance/StaffMobileTabKeepAlive";
import { isStaffMobileTabKeepAliveEnabled, STAFF_TAB_PIN_HREFS } from "@/lib/performance/staffMobileTabKeepAlive";
import { CooperadoPwaResumeLifecycle } from "@/components/cooperado/CooperadoPwaResumeLifecycle";
import { CooperadoJefersonDuplaEntradaAutoAtualizar } from "@/components/cooperado/CooperadoJefersonDuplaEntradaAutoAtualizar";
import { CooperadoJefersonAbaDadosReaisLifecycle } from "@/components/cooperado/CooperadoJefersonAbaDadosReaisLifecycle";
import { CooperadoPwaMessengerAppDataWarm } from "@/components/cooperado/CooperadoPwaMessengerAppDataWarm";
import { CooperadoMobileBuildBadge } from "@/components/cooperado/CooperadoMobileBuildBadge";
import { CooperadoPostDeployGate } from "@/components/cooperado/CooperadoPostDeployGate";
import { CooperadoMobilePilotStarBadge } from "@/components/cooperado/CooperadoMobilePilotStarBadge";
import { CooperadoMobileReleaseBar } from "@/components/cooperado/CooperadoMobileReleaseBar";
import { StaffMobileReleaseBar } from "@/components/layout/StaffMobileReleaseBar";
import type { Resource } from "@/types";
import {
  shouldShowBaixarAppInCooperadoOverflowMenu,
  shouldShowBaixarAppInstallPromo,
} from "@/lib/pwa/baixarAppInstallPromo";
import { isCooperadoJefersonSomenteAtualizarPilot } from "@/lib/cooperado/cooperadoJefersonSomenteAtualizarPilot";

const ICONS: Record<string, React.ReactNode> = {
  dashboard: <LayoutDashboard size={20} />,
  "/dashboard": <LayoutDashboard size={20} />,
  "/notas-pedido": <ClipboardList size={20} />,
  "/ficha-corrida": <Receipt size={20} />,
  "/meu-cadastro": <User size={20} />,
  "/precos": <Tag size={20} />,
  "/contratos": <FileText size={20} />,
  "/meu-perfil": <Building size={20} />,
  "/admin": <Shield size={20} />,
  "/comunicados": <Megaphone size={20} />,
  "/votacoes": <Vote size={20} />,
  "/reclamacoes": <MessageSquareWarning size={20} />,
  "/livro-caixa": <BookOpen size={20} />,
  "/prestacao-contas": <FileCheck size={20} />,
  "/conta-coop": <Wallet size={20} />,
  "/minha-conta-coop": <Wallet size={20} />,
  "/minha-ficha-hb": <FileText size={20} />,
  "/mercado-parceiro": <ShoppingCart size={20} />,
  "/contador/dashboard": <Shield size={20} />,
  "/contador/conciliacao": <Scale size={20} />,
  "/contador/trilha-auditoria": <FileCheck size={20} />,
  "/contador/parecer": <FileText size={20} />,
  contador: <Shield size={20} />,
  conta_coop: <Wallet size={20} />,
  "/cooperativas": <Building size={20} />,
  "/cooperados": <Users size={20} />,
  "/instituicoes": <Building2 size={20} />,
  cooperativas: <Building size={20} />,
  cooperados: <Users size={20} />,
  mensalidades: <CreditCard size={20} />,
  cotas: <PieChart size={20} />,
  entregas: <Truck size={20} />,
  pagamentos: <Wallet size={20} />,
  descontos: <Percent size={20} />,
  instituicoes: <Building2 size={20} />,
  notas_pedido: <ClipboardList size={20} />,
  ficha_corrida: <Receipt size={20} />,
  financeiro: <Landmark size={20} />,
  comunicados: <Megaphone size={20} />,
  votacoes: <Vote size={20} />,
  reclamacoes: <MessageSquareWarning size={20} />,
  propriedades: <MapPin size={20} />,
  veiculos: <Car size={20} />,
  relatorios: <FileText size={20} />,
  fechamento: <CalendarCheck size={20} />,
  livro_caixa: <BookOpen size={20} />,
  prestacao_contas: <FileCheck size={20} />,
};

function navIcon(href: string, resource: Resource, size = 20) {
  const icon = ICONS[href] ?? ICONS[resource] ?? <LayoutDashboard size={size} />;
  if (size === 20) return icon;
  const IconComponent =
    href === "/dashboard" || resource === "dashboard" ? LayoutDashboard :
    href === "/notas-pedido" || resource === "notas_pedido" ? ClipboardList :
    href === "/precos" || resource === "instituicoes" ? Tag :
    href === "/ficha-corrida" || resource === "ficha_corrida" ? Receipt :
    href === "/mensalidades" || resource === "mensalidades" ? CreditCard :
    LayoutDashboard;
  return <IconComponent size={size} />;
}

function BrandHeader({ compact = false }: { compact?: boolean }) {
  const { user } = useAuth();
  const coopNome = useAppDataSelector(
    (data) => (user ? getUserCooperativaNome(user, data) : ""),
    [user?.id, user?.cooperativaId, user?.role]
  );

  return (
    <div className="flex items-center gap-3">
      <AppIcon size={compact ? "sm" : "md"} />
      <div className="min-w-0">
        <p className={cn("font-bold leading-tight truncate flex items-center gap-1", compact ? "text-sm" : "text-sm")}>
          <span className="truncate">{PLATFORM_NAME}</span>
          <CooperadoMobilePilotStarBadge />
        </p>
        <p className="text-xs text-green-300 truncate">
          {coopNome || PLATFORM_TAGLINE}
        </p>
      </div>
    </div>
  );
}

function StaffLinkPending() {
  const { pending } = useLinkStatus();
  if (!pending) return null;
  return (
    <span
      role="status"
      className="pointer-events-none absolute inset-0 rounded-lg ring-2 ring-inset ring-emerald-400"
    >
      <span className="sr-only">Carregando página</span>
    </span>
  );
}

export function Sidebar({ mobile = false, onClose }: { mobile?: boolean; onClose?: () => void }) {
  const pathname = usePathname();
  const router = useRouter();
  const { logout } = useAuth();
  const shell = useAppShellNavigationContext();
  if (!shell) return null;
  const { navUser, desktopMenu, drawerMenu } = shell;
  const menuItems = mobile && isCooperadoAppUser(navUser) ? drawerMenu : desktopMenu;
  const staffUser = navUser && !isCooperadoAppUser(navUser);

  return (
    <aside className={cn(
      "flex flex-col bg-green-900 text-white h-full",
      mobile ? "w-full" : "w-64 hidden lg:flex"
    )}>
      <div className="flex items-center gap-3 px-5 py-5 border-b border-green-800">
        <BrandHeader />
        {mobile && onClose && (
          <button onClick={onClose} className="ml-auto p-1 hover:bg-green-800 rounded-lg" aria-label="Fechar menu">
            <X size={20} />
          </button>
        )}
      </div>

      <nav className="flex-1 overflow-y-auto py-4 px-3 space-y-1">
        {menuItems.map((item) => {
          const active = pathname === item.href || (item.href !== "/dashboard" && pathname.startsWith(item.href));
          const prefetchOnIntent = staffUser && !active
            ? () => {
                if (shell.staffPainelUi) prefetchStaffRoute(router, item.href);
                else router.prefetch(item.href);
              }
            : undefined;
          return (
            <Link
              key={item.href}
              href={item.href}
              prefetch={staffUser ? false : shouldPrefetchHbCreditNav(item.href)}
              onMouseEnter={prefetchOnIntent}
              onFocus={prefetchOnIntent}
              onPointerDown={shell.staffPainelUi ? prefetchOnIntent : undefined}
              onClick={() => onClose?.()}
              scroll={false}
              aria-current={active ? "page" : undefined}
              className={cn(
                "flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors",
                shell.staffPainelUi && "relative active:bg-green-700",
                active ? "bg-green-700 text-white" : "text-green-200 hover:bg-green-800 hover:text-white"
              )}
            >
              {navIcon(item.href, item.resource)}
              {item.label}
              {shell.staffPainelUi && <StaffLinkPending />}
            </Link>
          );
        })}
      </nav>

      <div className="p-4 border-t border-green-800 space-y-1">
        <div className="px-3 py-2 mb-1">
          <p className="text-sm font-medium truncate">{navUser.name}</p>
          <p className="text-xs text-green-300">{getUserFuncaoLabel(navUser)}</p>
        </div>
        {!isCooperadoAppUser(navUser) && <StaffSidebarSyncVersionLine />}
        {(shouldShowBaixarAppInstallPromo() ||
          (isCooperadoAppUser(navUser) && shouldShowBaixarAppInCooperadoOverflowMenu())) && (
          <Link
            href="/baixar-app"
            onClick={onClose}
            className="flex items-center gap-2 w-full px-3 py-2 text-sm text-green-200 hover:bg-green-800 hover:text-white rounded-lg transition-colors"
          >
            <Download size={18} />
            Baixar aplicativo
          </Link>
        )}
        <button
          onClick={logout}
          className="flex items-center gap-2 w-full px-3 py-2 text-sm text-green-200 hover:bg-green-800 hover:text-white rounded-lg transition-colors"
          title="Encerra sua sessão neste dispositivo"
        >
          <LogOut size={18} />
          Desconectar
        </button>
      </div>
    </aside>
  );
}

export function MobileNav() {
  const [open, setOpen] = useState(false);
  const pathname = usePathname();
  const cooperadoEffectiveTabPath = useCooperadoEffectiveTabPath(pathname);
  const staffEffectiveTabPath = useStaffEffectiveTabPath(pathname);
  const router = useRouter();
  const shell = useAppShellNavigationContext();
  const navUser = shell?.navUser;
  const mobileItems = shell?.mobileMenu ?? [];
  const pilotHbBottomNav = cooperadoPilotMobileBottomNavEnabled(
    navUser,
    Boolean(shell?.moduleNavEligible)
  );

  useLayoutEffect(() => {
    if (!navUser) return;
    const mobileShell =
      typeof window !== "undefined" && window.matchMedia("(max-width: 1023px)").matches;
    if (!mobileShell && isCooperadoAppUser(navUser)) return;
    if (!mobileShell && !isCooperadoAppUser(navUser)) return;
    markRqlShellVisual();
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        markRqlShellInteractive();
      });
    });
  }, [navUser?.id, navUser?.role]);

  useEffect(() => {
    if (!navUser) return;
    if (isCooperadoAppUser(navUser)) {
      if (isCooperadoJefersonSomenteAtualizarPilot(navUser)) return;
      scheduleCooperadoPinnedTabsEagerWarm(router);
      return scheduleCooperadoNavPrefetchEarly(router);
    }
    if (
      typeof window !== "undefined" &&
      window.matchMedia("(max-width: 1023px)").matches
    ) {
      return scheduleStaffNavPrefetchEarly(router);
    }
    return undefined;
  }, [navUser?.id, navUser?.role, router]);

  const bottomTabProfile = navUser
    ? isCooperadoAppUser(navUser)
      ? "cooperado"
      : "staff"
    : null;
  const feedbackTabPath = isCooperadoAppUser(navUser)
    ? cooperadoEffectiveTabPath
    : staffEffectiveTabPath;
  useMobileBottomTabSwitchFeedback(feedbackTabPath, bottomTabProfile);

  if (!shell || !navUser) {
    return (
      <header
        className="lg:hidden flex items-center justify-between gap-2 px-4 py-3 bg-green-900 text-white sticky top-0 z-40 min-h-[52px]"
        aria-busy="true"
      >
        <div className="h-5 w-36 max-w-[45vw] rounded bg-green-800/70 animate-pulse" />
        <div className="h-7 w-20 rounded bg-green-800/70 animate-pulse shrink-0" />
      </header>
    );
  }

  return (
    <>
      <header className="lg:hidden flex items-center justify-between gap-2 px-4 py-3 bg-green-900 text-white sticky top-0 z-40">
        <BrandHeader compact />
        <div className="flex items-center gap-1 shrink-0">
          {isCooperadoAppUser(navUser) ? (
            <CooperadoMobileBuildBadge />
          ) : (
            <SyncStatusChip showBuild />
          )}
          <button onClick={() => setOpen(true)} className="p-2 hover:bg-green-800 rounded-lg" aria-label="Abrir menu">
            <Menu size={22} />
          </button>
        </div>
      </header>

      {open && (
        <div className="lg:hidden fixed inset-0 z-50 flex">
          <div className="absolute inset-0 bg-black/50" onClick={() => setOpen(false)} />
          <div className="relative w-72 h-full">
            <Sidebar mobile onClose={() => setOpen(false)} />
          </div>
        </div>
      )}

      <div className="lg:hidden fixed bottom-0 left-0 right-0 z-40 flex flex-col safe-area-pb shadow-[0_-6px_24px_rgba(0,0,0,0.12)]">
        {isCooperadoAppUser(navUser) && <CooperadoMobileReleaseBar />}
        <nav className="flex bg-white border-t-2 border-green-200">
        {mobileItems.map((item) => {
          const tabPath = isCooperadoAppUser(navUser!)
            ? cooperadoEffectiveTabPath
            : staffEffectiveTabPath;
          const active = pilotHbBottomNav
            ? cooperadoPilotBottomNavItemActive(tabPath, item.href)
            : tabPath === item.href || (item.href !== "/dashboard" && tabPath.startsWith(item.href));
          const isCooperadoNav = isCooperadoAppUser(navUser);
          const mobileTabUx = isCooperadoNav || isStaffBottomTabPath(item.href);
          const responsavelNav = !isCooperadoNav && shell.staffPainelUi;
          const pilotPayTab = pilotHbBottomNav && isCooperadoPilotHbPayBottomTab(item.href);
          return (
            <Link
              key={item.href}
              href={item.href}
              scroll={false}
              aria-current={active ? "page" : undefined}
              prefetch={
                isCooperadoNav
                  ? item.href === COOPERADO_FINANCEIRO_TAB_HREF ||
                    isCooperadoBottomTabPath(item.href) ||
                    item.href === COOPERADO_PILOT_HB_PAY_TAB_HREF
                  : responsavelNav
                    ? STAFF_TAB_PIN_HREFS.some((href) => href === item.href)
                    : isStaffBottomTabPath(item.href)
              }
              onTouchStart={() => {
                if (responsavelNav) return;
                if (isCooperadoNav && pilotPayTab) {
                  try {
                    router.prefetch(item.href);
                  } catch {
                    /* ignore */
                  }
                }
                if (isCooperadoNav && isCooperadoBottomTabPath(item.href)) {
                  setCooperadoOptimisticTab(item.href);
                  cooperadoTabWarmOnTouchStart(item.href);
                  try {
                    router.prefetch(item.href);
                  } catch {
                    /* ignore */
                  }
                } else if (!isCooperadoNav && isStaffBottomTabPath(item.href)) {
                  setStaffOptimisticTab(item.href);
                  staffTabWarmOnTouchStart(item.href);
                  try {
                    router.prefetch(item.href);
                  } catch {
                    /* ignore */
                  }
                }
              }}
              onPointerDown={(e) => {
                if (responsavelNav) {
                  if (!active && e.isPrimary && e.button === 0) {
                    prefetchStaffRoute(router, item.href);
                    staffTabWarmOnPointerDown(item.href);
                  }
                  return;
                }
                if (isCooperadoNav && isCooperadoBottomTabPath(item.href)) {
                  if (e.pointerType === "touch") return;
                  setCooperadoOptimisticTab(item.href);
                  cooperadoTabWarmOnPointerDown(item.href);
                  try {
                    router.prefetch(item.href);
                  } catch {
                    /* ignore */
                  }
                } else if (!isCooperadoNav) {
                  if (e.pointerType === "touch") return;
                  setStaffOptimisticTab(item.href);
                  staffTabWarmOnPointerDown(item.href);
                  try {
                    router.prefetch(item.href);
                  } catch {
                    /* ignore */
                  }
                }
              }}
              onNavigate={() => {
                if (!responsavelNav) return;
                if (pathname === item.href || !isStaffMobileTabKeepAliveEnabled() ||
                    !isStaffRetainedPanel(pathname) || !isStaffRetainedPanel(item.href)) {
                  clearStaffOptimisticTab();
                  return;
                }
                const nav = document.documentElement.dataset;
                const started = String(performance.now());
                nav.staffTabRequested = item.href;
                nav.staffTabRequestedAt = started;
                setStaffOptimisticTab(item.href);
                window.setTimeout(() => {
                  if (nav.staffTabRequestedAt === started) clearStaffOptimisticTab(item.href);
                }, 15_000);
              }}
              onClick={(e) => {
                if (isCooperadoNav && pilotPayTab) {
                  clearCooperadoOptimisticTab();
                }
                if (!active && isCooperadoNav && isCooperadoBottomTabPath(item.href)) {
                  e.preventDefault();
                  if (tryCooperadoPinnedInstantTabSwitch(tabPath, item.href)) {
                    startTransition(() => {
                      router.replace(item.href);
                    });
                    return;
                  }
                  setCooperadoOptimisticTab(item.href);
                  startTransition(() => {
                    router.push(item.href);
                  });
                  return;
                }
                if (!active && mobileTabUx && !isCooperadoNav && !responsavelNav) {
                  e.preventDefault();
                  if (tryStaffCachedInstantTabSwitch(staffEffectiveTabPath, item.href)) {
                    startTransition(() => {
                      router.replace(item.href);
                    });
                    return;
                  }
                  setStaffOptimisticTab(item.href);
                  startTransition(() => {
                    router.push(item.href);
                  });
                }
              }}
              className={cn(
                "flex-1 flex flex-col items-center justify-center min-w-0 px-0.5 select-none hb-mobile-tab-link",
                responsavelNav && "relative active:bg-green-50",
                mobileTabUx ? "min-h-[72px] py-2 gap-1" : "py-2 text-[10px] sm:text-xs gap-0.5",
                pilotPayTab && "-mt-2",
                active
                  ? pilotPayTab
                    ? "text-white"
                    : mobileTabUx
                      ? "text-green-800 bg-green-50"
                      : "text-green-700"
                  : mobileTabUx
                    ? "text-gray-700"
                    : "text-gray-500"
              )}
            >
              <span
                data-hb-tab-icon={mobileTabUx ? "" : undefined}
                className={cn(
                  "flex items-center justify-center rounded-xl",
                  pilotPayTab ? "h-12 w-12 rounded-2xl shadow-lg shadow-emerald-900/30" : mobileTabUx && "w-11 h-11",
                  pilotPayTab
                    ? active
                      ? "bg-emerald-500 text-white ring-2 ring-emerald-300/50"
                      : "bg-emerald-600 text-white"
                    : active && mobileTabUx
                      ? "bg-green-700 text-white"
                      : active
                        ? "text-green-700"
                        : mobileTabUx
                          ? "text-green-700"
                          : "text-gray-400"
                )}
              >
                {pilotPayTab ? (
                  <QrCode size={26} strokeWidth={2.25} />
                ) : (
                  navIcon(item.href, item.resource, mobileTabUx ? 24 : 20)
                )}
              </span>
              <span
                className={cn(
                  "truncate w-full text-center leading-tight",
                  mobileTabUx
                    ? cn(
                        "text-[10px] sm:text-[11px] px-0.5",
                        pilotPayTab
                          ? "font-bold text-emerald-800"
                          : active
                            ? "font-bold text-green-900"
                            : "font-semibold"
                      )
                    : ""
                )}
              >
                {item.label}
              </span>
              {responsavelNav && <StaffLinkPending />}
            </Link>
          );
        })}
        </nav>
      </div>

      {!isCooperadoAppUser(navUser) && (
        <div className="lg:hidden fixed bottom-0 left-0 right-0 z-40 shadow-[0_-4px_16px_rgba(0,0,0,0.08)]">
          <StaffMobileReleaseBar />
        </div>
      )}
    </>
  );
}

function AppShellInner({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const mercadoQrImmersive = pathname === "/mercado-parceiro/cobrar";
  const shell = useAppShellNavigationContext();
  const navUser = shell?.navUser ?? null;
  const staffPainelUi = shell?.staffPainelUi ?? false;
  const cooperadoKeepAliveShell =
    Boolean(navUser) &&
    !staffPainelUi &&
    (navUser!.role === "cooperado" || isCooperadoAppUser(navUser));

  const staffKeepAliveShell =
    Boolean(navUser) &&
    staffPainelUi &&
    !isCooperadoAppUser(navUser);

  const mobileTabScrollMode: MobileTabScrollMode = cooperadoKeepAliveShell
    ? "cooperado"
    : staffKeepAliveShell
      ? "staff"
      : "none";
  const cooperadoEffectiveTabPath = useCooperadoEffectiveTabPath(pathname);
  const staffEffectiveTabPath = useStaffEffectiveTabPath(pathname);
  const scrollPathname =
    mobileTabScrollMode === "cooperado" && cooperadoKeepAliveShell
      ? cooperadoEffectiveTabPath
      : mobileTabScrollMode === "staff" && staffKeepAliveShell
        ? staffEffectiveTabPath
        : pathname;
  const mainScrollRef = useMobileTabScrollRestore({
    pathname: scrollPathname,
    scrollMode: mobileTabScrollMode,
  });

  useLayoutEffect(() => {
    try {
      applyCooperadoMobilePilotPerfDomFlag(navUser);
      if (!navUser) {
        document.documentElement.setAttribute("data-hb-shell-mode", "loading");
        return;
      }
      const cooperadoMobileShell =
        isCooperadoAppUser(navUser) &&
        typeof window !== "undefined" &&
        window.matchMedia("(max-width: 1023px)").matches;
      if (cooperadoMobileShell) {
        markRqlShellVisual();
        requestAnimationFrame(() => {
          requestAnimationFrame(() => markRqlShellInteractive());
        });
      }
      const role = isAppDataWarm()
        ? resolveAppUserRole(navUser, getData())
        : navUser.role;
      document.documentElement.setAttribute("data-hb-shell-mode", role);
      document.documentElement.setAttribute(
        "data-hb-keep-alive-wrap",
        cooperadoKeepAliveShell || staffKeepAliveShell ? "1" : "0"
      );
      if (!isCooperadoAppUser(navUser)) {
        const attrs = staffGestaoPerfilAtributosDom();
        for (const [k, v] of Object.entries(attrs)) {
          document.documentElement.setAttribute(k, v);
        }
      } else {
        document.documentElement.removeAttribute("data-staff-gestao-perfil");
        document.documentElement.removeAttribute("data-staff-gestao-perfil-version");
      }
      const cooperadoMobile =
        isCooperadoAppUser(navUser) &&
        typeof window !== "undefined" &&
        window.matchMedia("(max-width: 1023px)").matches;
      if (!cooperadoMobile) {
        markRqlShellVisual();
        markRqlShellInteractive();
      }
    } catch {
      /* ignore */
    }
  }, [navUser, cooperadoKeepAliveShell, staffKeepAliveShell]);

  useHbCreditDescontosWarmup(navUser);

  const router = useRouter();

  useEffect(() => {
    if (!navUser || isCooperadoAppUser(navUser)) return;
    markStaffTabPathChange(pathname);
  }, [pathname, navUser?.id]);

  useEffect(() => {
    if (!navUser || isCooperadoAppUser(navUser)) return;
    if (
      typeof window !== "undefined" &&
      window.matchMedia("(max-width: 1023px)").matches
    ) {
      return;
    }
    return scheduleStaffNavPrefetchDesktop(router);
  }, [navUser?.id, navUser?.role, router]);

  const routePanels = cooperadoKeepAliveShell
    ? (
        <CooperadoMobileTabKeepAlive pathname={pathname}>{children}</CooperadoMobileTabKeepAlive>
      )
    : staffKeepAliveShell
      ? (
          <StaffMobileTabKeepAlive key={`${navUser?.id}:${navUser?.cooperativaCnpj ?? navUser?.cooperativaId}`} pathname={pathname}>{children}</StaffMobileTabKeepAlive>
        )
      : children;

  const routePanelsWrapped =
    navUser && isCooperadoAppUser(navUser)
      ? (
          <CooperadoPostDeployGate>
            <CooperadoApresentacaoFinanceiraGate>{routePanels}</CooperadoApresentacaoFinanceiraGate>
          </CooperadoPostDeployGate>
        )
      : navUser && (staffPainelUi || navUser.role === "responsavel" || navUser.role === "tesoureiro" || navUser.role === "contador")
        ? <StaffDadosAtuaisGate key={`${navUser.id}:${navUser.role}:${navUser.cooperativaCnpj ?? navUser.cooperativaId}`} user={navUser}>{navUser.role !== "contador" && <CobrancaSaasPainel />}{routePanels}</StaffDadosAtuaisGate>
        : navUser ? <><CobrancaSaasPainel />{routePanels}</> : <div role="status" className="p-8 text-sm text-gray-600">Preparando seu painel…</div>;

  return (
    <div className="flex h-[100dvh] max-h-[100dvh] bg-gray-50 overflow-hidden">
      {navUser && <CooperadoSubtleUpdateNotice />}
      <Sidebar />
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        {!mercadoQrImmersive && <MobileNav />}
        <main
          ref={mainScrollRef}
          className={cn(
            "flex-1 overflow-y-auto overflow-x-hidden overscroll-y-contain",
            mercadoQrImmersive
              ? "p-0 pb-0"
              : cn(
                  "p-4 lg:p-6 lg:pb-6",
                  navUser && isCooperadoAppUser(navUser)
                    ? "pb-[max(6.5rem,env(safe-area-inset-bottom,0px)+4.25rem)]"
                    : "pb-[max(6.5rem,env(safe-area-inset-bottom,0px)+4.25rem)] lg:pb-6"
                )
          )}
        >
          {navUser && !isCooperadoAppUser(navUser) && (
            <div className="flex justify-end mb-2 lg:mb-3">
              <div className="hidden lg:flex items-center gap-2">
                <SyncStatusChipLight />
                <StaffAtualizarButton className="border border-gray-200 bg-white text-gray-800 hover:bg-gray-50" />
              </div>
            </div>
          )}
          {navUser && isCooperadoAppUser(navUser) && <CooperadoFinanceiroSyncBanner />}
          {navUser && isCooperadoAppUser(navUser) && <CooperadoPwaMessengerAppDataWarm />}
          {navUser && isCooperadoAppUser(navUser) && <CooperadoPwaResumeLifecycle />}
          {navUser && isCooperadoAppUser(navUser) && (
            <>
              <CooperadoJefersonDuplaEntradaAutoAtualizar />
              <CooperadoJefersonAbaDadosReaisLifecycle />
            </>
          )}
          {routePanelsWrapped}
        </main>
      </div>
    </div>
  );
}

export function AppShell({ children }: { children: React.ReactNode }) {
  return (
    <AppShellNavigationProvider>
      <AppShellInner>{children}</AppShellInner>
    </AppShellNavigationProvider>
  );
}
