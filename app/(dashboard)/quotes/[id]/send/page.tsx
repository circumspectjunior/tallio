import { getQuote } from "@/backend/lib/actions/quotes";
import { notFound } from "next/navigation";

function toWhatsAppPhone(phone: string): string {
  return phone.replace(/[^0-9]/g, "");
}

export default async function SendQuotePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const quote = await getQuote(id);
  if (!quote) notFound();

  const pdfUrl = `${process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000"}/api/pdf/quote/${id}`;
  const message = `Hi ${quote.customers.name}, here's your quote for €${quote.total_incl_vat}: ${pdfUrl}`;
  const waLink = `https://wa.me/${toWhatsAppPhone(quote.customers.phone)}?text=${encodeURIComponent(message)}`;

  return (
    <main className="max-w-md">
      <h1 className="mb-4 text-2xl font-semibold">Send quote via WhatsApp</h1>
      <p className="mb-4 text-sm text-gray-600">Preview message:</p>
      <p className="mb-6 rounded border bg-gray-50 p-3">{message}</p>
      <a href={waLink} target="_blank" className="rounded bg-green-600 px-4 py-2 text-white inline-block">
        Open in WhatsApp
      </a>
    </main>
  );
}
