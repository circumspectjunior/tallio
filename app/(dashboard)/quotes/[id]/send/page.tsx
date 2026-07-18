import { getQuote } from "@/backend/lib/actions/quotes";
import { publishQuotePdf } from "@/backend/lib/pdf/publish";
import { notFound } from "next/navigation";

function toWhatsAppPhone(phone: string): string {
  return phone.replace(/[^0-9]/g, "");
}

export default async function SendQuotePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const quote = await getQuote(id);
  if (!quote) notFound();

  // Publish (or refresh) the PDF in public Supabase Storage and link to that:
  // the customer opening this from WhatsApp has no Tallio session, so the
  // authenticated /api/pdf/quote/:id route would be unreachable for them.
  const pdfUrl = await publishQuotePdf(id);
  if (!pdfUrl) notFound();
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
