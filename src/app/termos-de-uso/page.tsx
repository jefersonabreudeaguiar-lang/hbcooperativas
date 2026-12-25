import Link from "next/link";
import { PROPRIETARIO_APP } from "@/config/contratoServicoApp";

export const metadata = { title: "Termos de uso | HB Cooperativas" };

export default function Page() {
  return (
    <main className="mx-auto max-w-2xl space-y-5 px-6 py-12 text-gray-800">
      <Link href="/login" className="text-sm font-medium text-green-800 hover:underline">Voltar ao login</Link>
      <h1 className="text-3xl font-semibold">Termos de uso</h1>
      <p>O HB Cooperativas oferece ferramentas para a gestão da cooperativa e o acompanhamento de entregas, pagamentos e registros vinculados à sua conta.</p>
      <p>Use a plataforma conforme as permissões do seu perfil. Guarde suas credenciais, confira os dados antes de confirmar operações e comunique divergências à sua cooperativa.</p>
      <p>
        Suporte do HB Cooperativas{" "}
        <a className="text-green-800 underline" href={"mailto:" + PROPRIETARIO_APP.emailSuporte}>
          {PROPRIETARIO_APP.emailSuporte}
        </a>
      </p>
    </main>
  );
}
