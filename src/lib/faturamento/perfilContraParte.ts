const ufs = new Set("AC AL AP AM BA CE DF ES GO MA MT MS MG PA PB PR PE PI RJ RN RS RO RR SC SP SE TO".split(" "));

export type PerfilContraParte = {
  logradouro: string;
  numero: string;
  bairro: string;
  municipio: string;
  uf: string;
  cep: string;
  indicadorIe: "1" | "2" | "9";
  inscricaoEstadual: string;
};

export function validarPerfilContraParte(entrada: unknown): PerfilContraParte | null {
  if (!entrada || typeof entrada !== "object" || Array.isArray(entrada)) return null;
  const campos = entrada as Record<string, unknown>;
  function ler(nome: string, limite: number) {
    const valor = campos[nome];
    if (typeof valor !== "string" || /[\x00-\x1f\x7f]/.test(valor)) return "";
    const limpo = valor.trim();
    return limpo.length <= limite ? limpo : "";
  }
  const logradouro = ler("logradouro", 60);
  const numero = ler("numero", 60);
  const bairro = ler("bairro", 60);
  const municipio = ler("municipio", 60);
  const uf = ler("uf", 2).toUpperCase();
  const cep = ler("cep", 9).replace(/-/g, "");
  const indicadorIe = campos.indicadorIe;
  const inscricaoEstadual = ler("inscricaoEstadual", 20).replace(/[. -]/g, "");
  if (logradouro.length < 2 || !numero || bairro.length < 2 || municipio.length < 2 ||
      !ufs.has(uf) || !/^\d{8}$/.test(cep) || (indicadorIe !== "1" && indicadorIe !== "2" && indicadorIe !== "9") ||
      (indicadorIe === "1" && !inscricaoEstadual) || (indicadorIe === "2" && inscricaoEstadual) ||
      (inscricaoEstadual && !/^\d{2,14}$/.test(inscricaoEstadual)) ||
      (campos.inscricaoEstadual && !inscricaoEstadual)) return null;
  return { logradouro, numero, bairro, municipio, uf, cep, indicadorIe, inscricaoEstadual };
}
