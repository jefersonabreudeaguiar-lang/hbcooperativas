import assert from "node:assert/strict";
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

const eventos = new EventTarget();
eventos.addEventListener(STAFF_ENTRADA_REFRESH_EVENT, (evento) => evento.preventDefault());
Object.defineProperty(globalThis, "window", { configurable: true, value: eventos });
try {
  assert.equal(requestStaffGestaoAtualizar(), "painel");
} finally {
  Reflect.deleteProperty(globalThis, "window");
}
console.log("OK — entrada da gestão libera a rota, contador aguarda a base, atualização manual chega ao painel");
