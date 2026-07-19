import { submitCreateQuote } from "@/backend/lib/actions/quotes";
import { listCustomers } from "@/backend/lib/actions/customers";
import { getCurrentBusiness } from "@/backend/lib/actions/business";
import { QuoteItemsEditor } from "@/frontend/components/QuoteItemsEditor";
import { QuotePhotoUpload } from "@/frontend/components/QuotePhotoUpload";

export default async function NewQuotePage({
  searchParams,
}: {
  searchParams?: { error?: string };
}) {
  const [customers, business] = await Promise.all([listCustomers(), getCurrentBusiness()]);

  return (
    <main className="max-w-2xl">
      <h1 className="mb-6 text-2xl font-semibold">New quote</h1>
      {searchParams?.error && (
        <p className="mb-4 rounded border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-700">
          {searchParams.error}
        </p>
      )}
      <form action={submitCreateQuote} className="space-y-4">
        <select name="customer_id" required className="w-full rounded border px-3 py-2">
          <option value="">Select a customer</option>
          {customers.map((c) => (
            <option key={c.id} value={c.id}>{c.name}</option>
          ))}
        </select>
        <textarea name="notes" placeholder="Notes" className="w-full rounded border px-3 py-2" />
        <QuoteItemsEditor name="items" vatArticle={business?.vat_article} />
        <QuotePhotoUpload name="photo_url" />
        <button type="submit" className="rounded bg-black px-4 py-2 text-white">Save draft</button>
      </form>
    </main>
  );
}
