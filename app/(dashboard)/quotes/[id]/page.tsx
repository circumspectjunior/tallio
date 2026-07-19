import { getQuote, updateQuoteStatus } from "@/backend/lib/actions/quotes";
import { notFound } from "next/navigation";
import Link from "next/link";

export default async function QuoteDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const quote = await getQuote(id);
  if (!quote) notFound();

  const markSent = async () => {
    "use server";
    await updateQuoteStatus(id, "sent");
  };

  return (
    <main className="max-w-2xl">
      <h1 className="mb-2 text-2xl font-semibold">Quote for {quote.customers.name}</h1>
      <p className="mb-4 text-sm text-gray-600">Status: {quote.status}</p>
      <table className="w-full border-collapse text-left mb-4">
        <thead>
          <tr className="border-b"><th>Description</th><th>Qty</th><th>Unit price</th><th>VAT</th></tr>
        </thead>
        <tbody>
          {quote.quote_items.map((item: {
            id: string;
            description: string;
            quantity: number;
            unit_price: number;
            vat_rate: number;
          }) => (
            <tr key={item.id} className="border-b">
              <td>{item.description}</td><td>{item.quantity}</td><td>€{item.unit_price}</td><td>{item.vat_rate}%</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mb-1 text-sm text-gray-600">Subtotal (excl. VAT): €{quote.total_excl_vat}</p>
      <p className="mb-4 font-semibold">Total incl. VAT: €{quote.total_incl_vat}</p>
      {quote.photo_url && (
        <div className="mb-4">
          {/* eslint-disable-next-line @next/next/no-img-element -- external
              Supabase Storage URL; see QuotePhotoUpload.tsx for why plain
              img is used instead of next/image here. */}
          <img
            src={quote.photo_url}
            alt="Quote photo"
            className="max-h-64 rounded border object-contain"
          />
        </div>
      )}
      <div className="flex gap-3">
        <a href={`/api/pdf/quote/${quote.id}`} target="_blank" className="rounded border px-4 py-2">
          Download PDF
        </a>
        {quote.status === "draft" && (
          <form action={markSent}>
            <button type="submit" className="rounded bg-black px-4 py-2 text-white">Mark as sent</button>
          </form>
        )}
        <Link href={`/quotes/${quote.id}/send`} className="rounded border px-4 py-2">Send via WhatsApp</Link>
        <Link href={`/quotes/${quote.id}/convert`} className="rounded border px-4 py-2">Convert to invoice</Link>
      </div>
    </main>
  );
}
