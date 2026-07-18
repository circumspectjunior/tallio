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
  //
  // publishQuotePdf returns null when the quote isn't visible to this user
  // (treated as not-found) but throws on storage failures (network blip,
  // bucket misconfig, quota). The latter is transient and this page sits on
  // the critical send-to-customer path, so degrade to an inline retry
  // message instead of crashing to the generic 500 page. Reloading retries
  // naturally, since publishing happens on every render of this page.
  let pdfUrl: string | null = null;
  let publishFailed = false;
  try {
    pdfUrl = await publishQuotePdf(id);
  } catch (err) {
    console.error(`Failed to publish PDF for quote ${id}:`, err);
    publishFailed = true;
  }
  if (!publishFailed && !pdfUrl) notFound();

  if (!pdfUrl) {
    return (
      <main className="max-w-md">
        <h1 className="mb-4 text-2xl font-semibold">Send quote via WhatsApp</h1>
        <p className="mb-6 rounded border border-red-200 bg-red-50 p-3 text-sm text-red-700">
          Couldn&apos;t generate the shareable PDF link. This is usually temporary — please try
          again.
        </p>
        <a
          href={`/quotes/${id}/send`}
          className="rounded bg-green-600 px-4 py-2 text-white inline-block"
        >
          Try again
        </a>
      </main>
    );
  }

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
