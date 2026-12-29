"use client";

import { useEffect, useState } from "react";
import { secureApiFetch } from "@/lib/security/clientSession";
import type { ComunicadoExibicao } from "@/services/comunicadoService";

type Avisos = { sessionUserId: string; avisos: ComunicadoExibicao[] };

export function useAvisosCooperado(userId?: string, ativo = true) {
  const [resultado, setResultado] = useState<Avisos | null>(null);
  useEffect(() => {
    if (!ativo || !userId) return;
    const controller = new AbortController();
    let buscando = false;
    async function atualizar() {
      if (buscando || document.hidden) return;
      buscando = true;
      try {
        const response = await secureApiFetch("/api/cooperado/avisos", {
          cache: "no-store",
          signal: controller.signal,
        });
        if (!response.ok) return;
        const data = await response.json() as Avisos;
        if (!controller.signal.aborted && data.sessionUserId === userId && Array.isArray(data.avisos)) {
          setResultado(data);
        }
      } catch {
        // A próxima ativação ou reconexão tenta novamente.
      } finally {
        buscando = false;
      }
    }
    void atualizar();
    document.addEventListener("visibilitychange", atualizar);
    window.addEventListener("online", atualizar);
    window.addEventListener("focus", atualizar);
    const timer = window.setInterval(atualizar, 60_000);
    return () => {
      controller.abort();
      document.removeEventListener("visibilitychange", atualizar);
      window.removeEventListener("online", atualizar);
      window.removeEventListener("focus", atualizar);
      window.clearInterval(timer);
    };
  }, [ativo, userId]);
  return ativo && resultado?.sessionUserId === userId ? resultado?.avisos : undefined;
}
