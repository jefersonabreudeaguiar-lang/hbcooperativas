export type ReferenciasFaturamento = { contrato: string; empenho: string };

export function validarReferenciasFaturamento(input: unknown): ReferenciasFaturamento | null {
  if (!input || typeof input !== "object") return null;
  const dados = input as Record<string, unknown>;
  if (typeof dados.contrato !== "string" || typeof dados.empenho !== "string") return null;
  const contrato = dados.contrato.trim();
  const empenho = dados.empenho.trim();
  if (contrato.length > 80 || empenho.length > 80 || /[\u0000-\u001f]/.test(contrato + empenho)) return null;
  return { contrato, empenho };
}
