/**
 * Troca de abas do responsável — lastro na hora, sem remount no toque.
 * npx tsx scripts/test-responsavel-troca-abas-rapida.ts
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  RESPONSAVEL_TROCA_ABAS_PIN_DO_DIA,
  RESPONSAVEL_TROCA_ABAS_RAPIDA_VERSION,
  RESPONSAVEL_TROCA_ABAS_TRABALHO_PESADO_NO_IDLE,
  RESPONSAVEL_TROCA_ABAS_USA_CACHE_KEEP_ALIVE,
} from "../src/lib/responsavel/responsavelTrocaAbasRapida.ts";
import {
  getStaffMobileTabCacheLimit,
  STAFF_TAB_PIN_HREFS,
  trimStaffTabCacheOrder,
} from "../src/lib/performance/staffMobileTabKeepAlive.ts";
import {
  resolveStaffEffectiveTabPath,
  setStaffOptimisticTab,
  clearStaffOptimisticTab,
} from "../src/lib/performance/staffOptimisticTabNavigation.ts";
import { tryStaffCachedInstantTabSwitch } from "../src/lib/performance/staffPinnedTabFastPath.ts";
import { staffTabCacheMayWriteForPath } from "../src/lib/performance/staffTabPanelCache.ts";

assert.equal(RESPONSAVEL_TROCA_ABAS_RAPIDA_VERSION, 3);
assert.equal(RESPONSAVEL_TROCA_ABAS_USA_CACHE_KEEP_ALIVE, true);
assert.equal(RESPONSAVEL_TROCA_ABAS_TRABALHO_PESADO_NO_IDLE, true);
assert.deepEqual([...RESPONSAVEL_TROCA_ABAS_PIN_DO_DIA], [...STAFF_TAB_PIN_HREFS]);
assert.equal(getStaffMobileTabCacheLimit(false), 6);
assert.equal(getStaffMobileTabCacheLimit(true), 5);

const pinados = trimStaffTabCacheOrder(
  ["/dashboard", "/notas-pedido", "/ficha-corrida", "/livro-caixa", "/conta-coop"],
  "/conta-coop",
  5,
  true
);
assert.equal(pinados.length, 5);
assert.ok(pinados.includes("/conta-coop"));
assert.ok(pinados.includes("/notas-pedido"));
assert.ok(pinados.includes("/ficha-corrida"));
assert.ok(pinados.includes("/livro-caixa"));

clearStaffOptimisticTab();
assert.equal(resolveStaffEffectiveTabPath("/notas-pedido"), "/notas-pedido");
setStaffOptimisticTab("/ficha-corrida");
assert.equal(
  resolveStaffEffectiveTabPath("/notas-pedido"),
  "/notas-pedido",
  "fora do mobile gestão a URL prevalece (PC não trava menu)"
);
clearStaffOptimisticTab();

assert.equal(
  tryStaffCachedInstantTabSwitch("/notas-pedido", "/ficha-corrida"),
  false,
  "sem cache não troca no vazio"
);

assert.equal(
  staffTabCacheMayWriteForPath({ pathChanged: true, childrenUnchanged: true, childrenIsLoading: false }),
  false,
  "não grava children da aba anterior na chave nova"
);
assert.equal(
  staffTabCacheMayWriteForPath({ pathChanged: false, childrenUnchanged: false, childrenIsLoading: false }),
  true
);

const keepAlive = readFileSync(
  join(import.meta.dirname ?? __dirname, "../src/components/performance/StaffMobileTabKeepAlive.tsx"),
  "utf8"
);
assert.ok(keepAlive.includes("activeHref={panelPath}"), "o provedor segue o painel efetivo");
assert.ok(keepAlive.includes("mobile && isPanel(pathname) ? effectivePath : pathname"), "só o painel móvel elegível antecipa a navegação");
assert.ok(keepAlive.includes("<RetainedPanel key={href}"), "painéis de folha mantêm identidade");
assert.ok(keepAlive.includes("markStaffTabPathChange"), "quiescência na troca de aba");
assert.ok(keepAlive.includes('mode={active ? "visible" : "hidden"}'), "Activity pausa efeitos das telas ocultas");
assert.ok(keepAlive.includes("useStaffMobileViewport"), "políticas de retenção distintas por viewport");

const dash = readFileSync(
  join(import.meta.dirname ?? __dirname, "../src/app/(app)/dashboard/DashboardContent.tsx"),
  "utf8"
);
assert.ok(dash.includes('useCooperadoTabPanelActive("/dashboard")'), "Início gestão pausa com aba oculta");
assert.ok(dash.includes("useAppDataSelectorWhenActive"), "stats não assinam AppData em background");

const syncReq = readFileSync(
  join(import.meta.dirname ?? __dirname, "../src/services/syncRequest.ts"),
  "utf8"
);
assert.ok(syncReq.includes("staffGestaoPausaTrabalhoPesadoAutomatico"), "sync automático respeita hop de aba");
assert.ok(!keepAlive.includes("{children ?? <PageSkeleton compact />}\n      {renderInactivePanels()}"));

const layout = readFileSync(
  join(import.meta.dirname ?? __dirname, "../src/components/layout/AppLayout.tsx"),
  "utf8"
);
assert.ok(layout.includes("tryStaffCachedInstantTabSwitch"), "toque do responsável pinta o lastro");
assert.ok(layout.includes("setStaffOptimisticTab"), "otimista só no ramo staff");
assert.ok(layout.includes("tryCooperadoPinnedInstantTabSwitch"), "ramo cooperado intacto");

console.log("ok: troca de abas preserva painéis e segue a rota confirmada");
