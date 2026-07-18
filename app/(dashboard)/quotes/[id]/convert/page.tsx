import { getQuote } from "@/backend/lib/actions/quotes";
import { submitConvertQuoteToInvoice } from "@/backend/lib/actions/invoices";
import { isSimplifiedInvoiceEligible } from "@/backend/lib/vat/calculate";
import { notFound } from "next/navigation";

export default async function ConvertQuotePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams?: Promise<{ error?: string }>;
}) {
  const { id } = await params;
  const resolvedSearchParams = await searchParams;
  const quote = await getQuote(id);
  if (!quote) notFound();

  const convert = submitConvertQuoteToInvoice.bind(null, id);
  // Auto-suggested default for the checkbox below -- the same <€100-incl.-VAT
  // rule create_invoice falls back to server-side when the checkbox value
  // isn't explicitly overridden. The user can flip it either way before
  // submitting; whatever it's set to at submit time is sent as-is.
  const suggestSimplified = isSimplifiedInvoiceEligible(quote.total_incl_vat);

  return (
    <main className="max-w-md">
      <h1 className="mb-6 text-2xl font-semibold">Convert to invoice</h1>
      <p className="mb-4 text-sm text-gray-600">
        Quote for {quote.customers.name} &mdash; total incl. VAT: €{quote.total_incl_vat}
      </p>
      {resolvedSearchParams?.error && (
        <p className="mb-4 rounded border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-700">
          {resolvedSearchParams.error}
        </p>
      )}
      <form action={convert} className="space-y-4">
        <label className="block">
          Supply date (leave blank if same as issue date)
          <input type="date" name="supply_date" className="mt-1 w-full rounded border px-3 py-2" />
        </label>
        <select name="notation" className="w-full rounded border px-3 py-2">
          <option value="none">No special notation</option>
          <option value="cash_accounting">Cash Accounting</option>
          <option value="self_billing">Self-billing</option>
          <option value="reverse_charge">Reverse charge</option>
          <option value="triangulation">Triangulation</option>
        </select>
        <label className="flex items-center gap-2">
          <input type="checkbox" name="is_simplified" defaultChecked={suggestSimplified} />
          Simplified invoice (local transactions under €100 incl. VAT)
        </label>
        <button type="submit" className="rounded bg-black px-4 py-2 text-white">
          Create invoice
        </button>
      </form>
    </main>
  );
}
