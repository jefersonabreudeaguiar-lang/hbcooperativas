import { isV2HbOnlyClient } from "../product/v2HbOnly";

/** O portal completo mantém o envio disponível quando o build não recebe a flag. */
export function resolveCooperadoEnvioFotosPublicEnv(raw?: string): "0" | "1" {
  const v = (raw ?? "").trim().toLowerCase();
  if (!v) return "1";
  if (v === "1" || v === "true" || v === "yes") return "1";
  return "0";
}

/** Cooperado pode tirar/enviar fotos de entrega (notas). Desligado no app oficial V2 e com flag `0`. */
export function cooperadoEnvioFotosEntregaEnabled(): boolean {
  if (isV2HbOnlyClient()) return false;
  return resolveCooperadoEnvioFotosPublicEnv(process.env.NEXT_PUBLIC_COOPERADO_ENVIO_FOTOS_ENTREGA) === "1";
}
