import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { StaffDadosAtuaisGate } from "../src/components/layout/StaffDadosAtuaisGate";
import { STAFF_ENTRADA_REFRESH_EVENT } from "../src/lib/staff/staffEntradaCoordination";
import { requestStaffGestaoAtualizar } from "../src/services/syncRequest";
import type { User } from "../src/types";

const user = { id: "staff-teste", role: "responsavel" } as User;
const painel = createElement("main", null, "Painel disponível");
const render = (role: User["role"]) => renderToStaticMarkup(
  createElement(StaffDadosAtuaisGate, { user: { ...user, role }, children: painel })
);

assert.match(render("responsavel"), /Painel disponível/);
assert.match(render("tesoureiro"), /Atualizando dados da cooperativa/);
assert.doesNotMatch(render("contador"), /Painel disponível/);
assert.match(render("contador"), /Carregando os dados da cooperativa na nuvem/);
assert.doesNotMatch(render("contador"), /Dados conferidos na nuvem/);
const botao = readFileSync("src/components/sync/SyncStatusChip.tsx", "utf8");
assert.doesNotMatch(botao, /requestManualCooperadoReleaseUpgrade/);

const eventos = new EventTarget();
eventos.addEventListener(STAFF_ENTRADA_REFRESH_EVENT, (evento) => evento.preventDefault());
Object.defineProperty(globalThis, "window", { configurable: true, value: eventos });
try {
  assert.equal(requestStaffGestaoAtualizar(), "painel");
} finally {
  Reflect.deleteProperty(globalThis, "window");
}
console.log("OK — gestão abre imediatamente e contador aguarda confirmação antes de exibir relatórios");
