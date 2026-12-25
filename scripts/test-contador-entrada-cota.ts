import assert from "node:assert/strict";
import { aplicarEntradaContadorEmMemoria, getDataOperationalTruth } from "../src/services/dataStore";
import { emptyInitialData } from "../src/mock/data";
import { subscribeAppDataDomain } from "../src/lib/performance/appDataDomainNotify";
import type { AppData } from "../src/types";

const cnpj = "62351750000165";
const userId = "contador-teste";
let session = { id: userId, role: "contador", cooperativaCnpj: cnpj, active: true };
let gravacoes = 0;
const storage = {
  getItem: (key: string) => key === "coopeagriplla_session" ? JSON.stringify(session) : null,
  setItem: () => {
    gravacoes++;
    throw new DOMException("Armazenamento cheio", "QuotaExceededError");
  },
};
Object.defineProperty(globalThis, "window", { configurable: true, value: new EventTarget() });
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: storage });

let valorNotificado: number | undefined;
const unsubscribe = subscribeAppDataDomain("financeiro", () => {
  valorNotificado = getDataOperationalTruth().fichaCorrida[0]?.valorBruto;
});

try {
  const data = {
    ...emptyInitialData,
    fichaCorrida: [{ id: "ficha-confirmada", cooperativaId: "coop-teste", valorBruto: 125 }],
  } as AppData;
  assert.equal(aplicarEntradaContadorEmMemoria(data, cnpj, userId), true);
  assert.equal(getDataOperationalTruth().fichaCorrida[0]?.valorBruto, 125);
  assert.equal(valorNotificado, 125);
  assert.equal(gravacoes, 0);
  assert.equal(aplicarEntradaContadorEmMemoria(emptyInitialData, "11222333000181", userId), false);
  session = { ...session, active: false };
  assert.equal(aplicarEntradaContadorEmMemoria(emptyInitialData, cnpj, userId), false);
  assert.equal(getDataOperationalTruth(), data);
} finally {
  unsubscribe();
  Reflect.deleteProperty(globalThis, "localStorage");
  Reflect.deleteProperty(globalThis, "window");
}

console.log("OK — contador consulta dados confirmados com cota esgotada e respeita a sessão e o CNPJ");
