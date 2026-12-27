"use client";

import { useEffect, useState } from "react";
import { CheckCircle2, Download, Share2 } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { createHbPaymentReceiptPdf } from "@/lib/hb-credit/createHbPaymentReceiptPdf";
import { formatCentsBRL } from "@/modules/hb-credit/shared/money";

export type HbPaymentReceiptData = {
  amountCents: number;
  payer: string;
  receiver: string;
  paidAt?: string;
  code?: string | null;
  transactionId?: string;
  description?: string | null;
  cashbackCents?: number;
};

export function HbPaymentReceipt({ receipt }: { receipt: HbPaymentReceiptData }) {
  const { amountCents, payer, receiver, paidAt, code, transactionId, description, cashbackCents } = receipt;
  const amount = formatCentsBRL(amountCents);
  const date = paidAt && Number.isFinite(Date.parse(paidAt))
    ? new Intl.DateTimeFormat("pt-BR", {
        dateStyle: "short", timeStyle: "medium", timeZone: "America/Sao_Paulo",
      }).format(new Date(paidAt)) + " (Brasília)"
    : "";
  const filename = "comprovante-hb-" + ((code || transactionId || "").replace(/[^\w-]/g, "").slice(0, 80) || "pagamento") + ".pdf";
  const [pdf, setPdf] = useState<File | null>(null);
  const [message, setMessage] = useState("");

  useEffect(() => {
    let active = true;
    setPdf(null);
    void createHbPaymentReceiptPdf({
      amount, payer, receiver, date, code, transactionId, description,
      cashbackApplied: cashbackCents ? formatCentsBRL(cashbackCents) : undefined,
    }).then((blob) => {
      if (active) setPdf(new File([blob], filename, { type: "application/pdf" }));
    }).catch(() => { if (active) setMessage("Não foi possível gerar o PDF."); });
    return () => { active = false; };
  }, [amount, payer, receiver, date, code, transactionId, description, cashbackCents, filename]);

  function download(file: File) {
    const url = URL.createObjectURL(file);
    const link = document.createElement("a");
    link.href = url;
    link.download = file.name;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
  }

  async function share() {
    if (!pdf) return;
    setMessage("");
    if (navigator.canShare?.({ files: [pdf] })) {
      try {
        await navigator.share({ files: [pdf], title: "Comprovante HB Créditos" });
        return;
      } catch (error) {
        if (error instanceof Error && error.name === "AbortError") return;
      }
    }
    download(pdf);
    setMessage("PDF baixado para compartilhar.");
  }

  return (
    <section aria-label="Comprovante HB Créditos" className="mx-auto w-full max-w-md overflow-hidden rounded-3xl border border-emerald-100 bg-white shadow-sm">
      <header className="bg-emerald-950 px-6 py-6 text-white">
        <p className="text-sm font-semibold text-emerald-200">HB Créditos</p>
        <h1 className="mt-3 flex items-center gap-2 text-lg font-semibold"><CheckCircle2 size={20} /> Pagamento confirmado</h1>
        <p className="mt-2 text-4xl font-bold tabular-nums">{amount}</p>
        <p className="mt-2 text-sm text-emerald-200">Crédito interno HB</p>
      </header>
      <dl className="divide-y divide-gray-100 px-6 text-sm">
        {[
          ["Pagador", payer], ["Recebedor", receiver], ["Data e hora", date], ["Comprovante", code],
          ["ID da transação", transactionId], ["Descrição", description],
          ["Cashback usado", cashbackCents ? formatCentsBRL(cashbackCents) : ""],
        ].filter(([, value]) => value).map(([label, value]) => (
          <div key={label} className="py-3">
            <dt className="text-gray-600">{label}</dt>
            <dd className="mt-1 break-words font-medium text-gray-950">{value}</dd>
          </div>
        ))}
      </dl>
      <div className="space-y-2 p-6 pt-3">
        <Button className="w-full gap-2" onClick={() => void share()} disabled={!pdf}><Share2 size={17} /> Compartilhar comprovante</Button>
        <Button className="w-full gap-2" variant="secondary" onClick={() => pdf && download(pdf)} disabled={!pdf}><Download size={17} /> Baixar PDF</Button>
        {message && <p className="text-sm text-gray-600" role="status">{message}</p>}
      </div>
    </section>
  );
}
