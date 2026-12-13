type ItemComparavel = {
  produto: string;
  unidade: string;
  quantidade: number;
  precoUnitario: number;
  centavos: number;
};

function normalizar(texto: string) {
  return texto.normalize("NFD").replace(/\p{Diacritic}/gu, "").trim().replace(/\s+/g, " ").toUpperCase();
}

export function compararItensXml(entregas: readonly ItemComparavel[], xml: readonly ItemComparavel[]) {
  const grupos = new Map<string, {
    produto: string; unidade: string; precoUnitario: number;
    hb: { quantidade: number; centavos: number }; xml: { quantidade: number; centavos: number };
  }>();
  function inserir(origem: "hb" | "xml", item: ItemComparavel) {
    const chave = JSON.stringify([normalizar(item.produto), normalizar(item.unidade), item.precoUnitario]);
    let grupo = grupos.get(chave);
    if (!grupo) {
      grupo = { produto: item.produto, unidade: item.unidade, precoUnitario: item.precoUnitario,
        hb: { quantidade: 0, centavos: 0 }, xml: { quantidade: 0, centavos: 0 } };
      grupos.set(chave, grupo);
    }
    grupo[origem].quantidade += item.quantidade;
    grupo[origem].centavos += item.centavos;
  }
  for (const item of entregas) inserir("hb", item);
  for (const item of xml) inserir("xml", item);
  return [...grupos.values()].filter(item => item.hb.centavos !== item.xml.centavos ||
    Math.abs(item.hb.quantidade - item.xml.quantidade) > 1e-8).sort((a, b) => a.produto.localeCompare(b.produto, "pt-BR"));
}
