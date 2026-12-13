import { connection } from "next/server";
import { emissaoOficialHabilitada } from "@/lib/faturamento/emissaoProducao";
import FaturamentoHomologacao from "./FaturamentoHomologacao";

export default async function FaturamentoPage() {
  await connection();
  const producao = process.env.VERCEL_ENV === "production";
  const homologacao = process.env.HB_FISCAL_HOMOLOGACAO === "1";
  const cadastroHabilitado = process.env.HB_FISCAL_HOMOLOGACAO === "1" &&
    Boolean(process.env.HB_FOCUS_NFE_TOKEN_MASTER?.trim());
  return <FaturamentoHomologacao cadastroHabilitado={cadastroHabilitado} producao={producao}
    servicoDisponivel={producao ? emissaoOficialHabilitada() : homologacao}
    arquivoDisponivel={producao ? process.env.HB_FISCAL_ARQUIVO_OFICIAL === "1" : homologacao} />;
}
