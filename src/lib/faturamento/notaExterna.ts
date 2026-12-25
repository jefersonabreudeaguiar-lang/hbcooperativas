import { compararItensXml } from "./compararItensXml";

export const sufixoReferenciaNotaExterna = "e".repeat(20);

export function conferirNotaExterna(
  dados: unknown, cnpj: string, operacao: "entrada" | "saida", documento: string,
  itens: Parameters<typeof compararItensXml>[0], totalCentavos: number,
) {
  const nota = dados as Record<string, unknown> | null;
  const chave = nota?.chave;
  if (!nota || typeof chave !== "string" || !/^\d{44}$/.test(chave) || chave.slice(6, 20) !== cnpj ||
      chave.slice(20, 22) !== "55" || nota.ambiente !== "1" || nota.operacao !== operacao ||
      !documento || nota.documento !== documento || nota.centavos !== totalCentavos ||
      !Array.isArray(nota.itens) || !nota.itens.length || nota.itens.length > 990) return null;
  const soma = [...chave.slice(0, -1)].reverse().reduce((total, numero, indice) =>
    total + Number(numero) * (2 + indice % 8), 0);
  const digito = 11 - soma % 11;
  if (Number(chave.at(-1)) !== (digito < 10 ? digito : 0)) return null;
  if (nota.itens.some(item => !item || typeof item.produto !== "string" || typeof item.unidade !== "string" ||
      !Number.isFinite(item.quantidade) || item.quantidade <= 0 ||
      !Number.isFinite(item.precoUnitario) || item.precoUnitario <= 0 ||
      !Number.isSafeInteger(item.centavos) || item.centavos <= 0) ||
      compararItensXml(itens, nota.itens).length) return null;
  return chave;
}
