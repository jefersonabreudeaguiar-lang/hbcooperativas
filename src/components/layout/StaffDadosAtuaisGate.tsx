"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { RefreshCw } from "lucide-react";
import type { User } from "@/types";
import { useStaffPrimeiroDiaContratos } from "@/hooks/useStaffPrimeiroDiaContratos";
import { fingerprintCooperativaCloudRevision } from '@/lib/performance/cooperadoEventDrivenSync';
import { fetchCooperativaCloudRevision } from '@/services/cooperativaSyncRevisionService';
import { criarContadorRevisionWatch } from '@/lib/staff/contadorRevisionWatch';
import { STAFF_ENTRADA_REFRESH_EVENT } from "@/lib/staff/staffEntradaCoordination";

function RedirecionarPrimeiroDia() {
  useStaffPrimeiroDiaContratos();
  return null;
}

/** A rota permanece montada; o aviso informa se a base foi confirmada na nuvem. */
export function StaffDadosAtuaisGate({ user, children }: { user: Omit<User, "password">; children: ReactNode }) {
  const [status, setStatus] = useState<"carregando" | "pronto" | "erro">("carregando");
  const [tentativa, setTentativa] = useState(0);
  const [erro, setErro] = useState("A consulta demorou além do esperado. Tente novamente.");
  const appliedRevision = useRef('');
  const [confirmedAt, setConfirmedAt] = useState<number | null>(null);
  const contador = user.role === "contador";
  const atualizar = useCallback(() => {
    if (status === "carregando") return;
    setStatus("carregando");
    setTentativa((v) => v + 1);
  }, [status]);

  useEffect(() => {
    const manual = (event: Event) => {
      event.preventDefault();
      atualizar();
    };
    const conectado = () => { if (status === "erro") atualizar(); };
    window.addEventListener(STAFF_ENTRADA_REFRESH_EVENT, manual);
    window.addEventListener("online", conectado);
    return () => {
      window.removeEventListener(STAFF_ENTRADA_REFRESH_EVENT, manual);
      window.removeEventListener("online", conectado);
    };
  }, [atualizar, status]);

  useEffect(() => {
    let ativa = true;
    let paintedTask: number | undefined;
    const timeout = window.setTimeout(() => {
      ativa = false;
      setErro("A consulta demorou além do esperado. Tente novamente.");
      setStatus("erro");
    }, 75_000);
    const iniciar = () => {
      void import("@/services/staffEntradaAtualizadaService")
        .then(({ atualizarEntradaStaff }) => atualizarEntradaStaff(user, () => ativa))
        .then((revision) => {
          if (!ativa) return;
          if (contador) {
            appliedRevision.current = fingerprintCooperativaCloudRevision(revision);
            setConfirmedAt(Date.now());
          }
          setStatus("pronto");
        })
        .catch((e: unknown) => { if (ativa) { setErro(e instanceof Error ? e.message : "Não foi possível consultar a nuvem."); setStatus("erro"); } })
        .finally(() => window.clearTimeout(timeout));
    };
    const frame = window.requestAnimationFrame(() => { paintedTask = window.setTimeout(iniciar, 0); });
    return () => {
      ativa = false;
      window.cancelAnimationFrame(frame);
      window.clearTimeout(paintedTask);
      window.clearTimeout(timeout);
    };
  // Atualizações do objeto de perfil não devem reiniciar a entrada ao salvar a base.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user.id, user.cooperativaId, user.cooperativaCnpj, contador, tentativa]);

  useEffect(() => {
    if (user.role !== 'contador' || status !== 'pronto' || !user.cooperativaCnpj) return;
    const watch = criarContadorRevisionWatch({ applied: appliedRevision.current,
      read: async () => { const revision = await fetchCooperativaCloudRevision(user.cooperativaCnpj!); return revision ? fingerprintCooperativaCloudRevision(revision) : null; },
      changed: () => { setStatus('carregando'); setTentativa(v => v + 1); },
      failed: () => { setErro('Não foi possível confirmar a atualização da nuvem. Tente novamente.'); setStatus('erro'); },
    });
    const check = () => { if (!document.hidden) void watch.check(); };
    const timer = window.setInterval(check, 60_000);
    window.addEventListener('focus', check);
    window.addEventListener('online', check);
    document.addEventListener('visibilitychange', check);
    return () => { watch.stop(); window.clearInterval(timer); window.removeEventListener('focus', check); window.removeEventListener('online', check); document.removeEventListener('visibilitychange', check); };
  }, [user.id, user.role, user.cooperativaCnpj, status]);

  return <>
    {!contador && status === "pronto" && <RedirecionarPrimeiroDia />}
    <div className="empty:hidden">
      {status === "carregando" && <p role="status" className="mb-3 flex items-center gap-2 text-sm text-gray-600">
        <RefreshCw size={14} className="animate-spin" aria-hidden />
        {contador
          ? confirmedAt ? "Atualizando a última consulta confirmada…" : "Carregando os dados da cooperativa na nuvem…"
          : "Atualizando dados da cooperativa…"}
      </p>}
      {contador && status === "pronto" && <p className="mb-4 text-xs text-gray-600" role="status">
        Dados conferidos na nuvem{confirmedAt ? ` · ${new Date(confirmedAt).toLocaleString("pt-BR")}` : ""}
      </p>}
      {status === "erro" && <div role="status" className="mb-3 flex flex-wrap items-center gap-2 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">
        <span>{erro} {contador
          ? confirmedAt ? "O painel exibe a última consulta confirmada." : "Os dados da cooperativa ainda não foram carregados."
          : "O painel está mostrando os dados disponíveis neste aparelho."}</span>
        <button type="button" onClick={atualizar} className="font-semibold underline">Tentar novamente</button>
      </div>}
    </div>
    {(!contador || confirmedAt !== null) && children}
  </>;
}
