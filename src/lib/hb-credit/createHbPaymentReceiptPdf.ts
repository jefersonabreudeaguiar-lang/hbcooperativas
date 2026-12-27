export async function createHbPaymentReceiptPdf(input: {
  amount: string;
  payer: string;
  receiver: string;
  date: string;
  code?: string | null;
  transactionId?: string;
  description?: string | null;
  cashbackApplied?: string;
}): Promise<Blob> {
  const { jsPDF } = await import("jspdf");
  const { amount, payer, receiver, date, code, transactionId, description, cashbackApplied } = input;
  const doc = new jsPDF({ unit: "mm", format: "a5" });
  doc.setFillColor("#064E3B");
  doc.rect(0, 0, 148, 59, "F");
  doc.setTextColor("#ffffff");
  doc.setFontSize(12);
  doc.text("HB CRÉDITOS", 13, 14);
  doc.setFontSize(16);
  doc.text("Comprovante de pagamento", 13, 26);
  doc.setFontSize(27);
  doc.text(amount.replace(/\u00a0/g, " "), 13, 42);
  doc.setFontSize(10);
  doc.text("Pagamento confirmado · Crédito interno HB", 13, 52);
  let y = 72;
  const fields = [
    ["Pagador", payer], ["Recebedor", receiver], ["Data e hora", date],
    ["Comprovante", code], ["ID da transação", transactionId], ["Descrição", description],
    ["Cashback usado", cashbackApplied],
  ];
  for (const [label, value] of fields) {
    if (!label || !value) continue;
    const wrapped = doc.splitTextToSize(value.replace(/\u00a0/g, " "), 122) as string[];
    if (y + 16 + wrapped.length * 5 > 196) { doc.addPage(); y = 18; }
    doc.setTextColor("#065F46");
    doc.setFontSize(10);
    doc.text(label, 13, y);
    doc.setTextColor("#111827");
    doc.setFontSize(11);
    doc.text(wrapped, 13, y + 5);
    y += 12 + wrapped.length * 5;
  }
  return doc.output("blob");
}
