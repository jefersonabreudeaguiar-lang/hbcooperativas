/**
 * PC gestão — um único prefetch leve; mobile mantém aquecimento agressivo.
 * npx tsx scripts/test-staff-desktop-prefetch-policy.ts
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { prefetchStaffRoute } from "../src/lib/performance/staffNavPrefetch.ts";

const ROOT = join(import.meta.dirname ?? __dirname, "..");
const read = (rel: string) => readFileSync(join(ROOT, rel), "utf8");

const prefetch = read("src/lib/performance/staffNavPrefetch.ts");
assert.ok(prefetch.includes("scheduleStaffNavPrefetchDesktop"), "desktop scheduler");
assert.ok(prefetch.includes("isStaffMobileViewportActive"), "mobile guard no prefetch agressivo");

const bootstrap = read("src/components/performance/CooperadoMobilePerfBootstrap.tsx");
assert.ok(bootstrap.includes("isStaffMobileViewportActive"), "bootstrap staff só no mobile");

const layout = read("src/components/layout/AppLayout.tsx");
assert.ok(layout.includes("scheduleStaffNavPrefetchDesktop"), "AppShell desktop leve");
assert.ok(layout.includes("max-width: 1023px"), "MobileNav prefetch só no mobile");

const calls: string[] = [];
const router = { prefetch: (href: string) => { calls.push(href); } };
assert.equal(prefetchStaffRoute(router, "/notas-pedido"), true);
assert.equal(prefetchStaffRoute(router, "/notas-pedido"), false);
assert.equal(prefetchStaffRoute(router, "/ficha-corrida"), true);
assert.deepEqual(calls, ["/notas-pedido", "/ficha-corrida"]);

let attempts = 0;
const retryRouter = {
  prefetch() {
    if (++attempts === 1) throw new Error("prefetch unavailable");
  },
};
assert.equal(prefetchStaffRoute(retryRouter, "/notas-pedido"), false);
assert.equal(prefetchStaffRoute(retryRouter, "/notas-pedido"), true);
assert.match(layout, /responsavelNav && <StaffLinkPending/);
assert.match(layout, /useLinkStatus\(\)/);

console.log("OK test-staff-desktop-prefetch-policy");
