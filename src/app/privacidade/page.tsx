import Link from "next/link";
import { PROPRIETARIO_APP } from "@/config/contratoServicoApp";

export const metadata = { title: "Privacidade | HB Cooperativas" };

export default function Page() {
  return (
    <main className="mx-auto max-w-2xl space-y-5 px-6 py-12 text-gray-800">
      <Link href="/login" className="text-sm font-medium text-green-800 hover:underline">Voltar ao login</Link>
      <h1 className="text-3xl font-semibold">Privacidade</h1>
      <p>O HB Cooperativas utiliza dados de cadastro, autenticação e operações para permitir o acesso, executar as funções do aplicativo e manter registros operacionais e de segurança.</p>
      <p>As informações exibidas dependem do seu perfil e do vínculo com a cooperativa. Para dúvidas sobre seus dados ou pedidos de correção, procure sua cooperativa ou o suporte.</p>
      <p>
        Suporte do HB Cooperativas{" "}
        <a className="text-green-800 underline" href={"mailto:" + PROPRIETARIO_APP.emailSuporte}>
          {PROPRIETARIO_APP.emailSuporte}
        </a>
      </p>
    </main>
  );
}
