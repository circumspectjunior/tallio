import { getInvoice } from "@/backend/lib/actions/invoices";
import { submitRecordPayment } from "@/backend/lib/actions/payments";
import { notFound } from "next/navigation";

export default async function InvoiceDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams?: Promise<{ error?: string }>;
}) {
  const { id } = await params;
  const resolvedSearchParams = await searchParams;
  const invoice = await getInvoice(id);
  if (!invoice) notFound();

  const record = submitRecordPayment.bind(null, id);

  return (
    <main className="max-w-2xl">
      <h1 className="mb-2 text-2xl font-semibold">Invoice #{invoice.sequence_number}</h1>
      <p className="mb-4 text-sm text-gray-600">
        Status: {invoice.status} — Customer: {invoice.customers.name}
      </p>
      <p className="mb-6 font-semibold">Total: €{invoice.total_amount}</p>

      <a
        href={`/api/pdf/invoice/${invoice.id}`}
        target="_blank"
        className="rounded border px-4 py-2 inline-block mb-6"
      >
        Download PDF
      </a>

      {resolvedSearchParams?.error && (
        <p className="mb-4 rounded border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-700">
          {resolvedSearchParams.error}
        </p>
      )}

      {invoice.status !== "paid" && (
        <form action={record} className="space-y-4 max-w-sm border-t pt-4">
          <h2 className="font-semibold">Record payment</h2>
          <input
            name="amount"
            type="number"
            step="0.01"
            required
            placeholder="Amount"
            className="w-full rounded border px-3 py-2"
          />
          <select name="method" required className="w-full rounded border px-3 py-2">
            <option value="bank_transfer">Bank transfer</option>
            <option value="card">Card</option>
            <option value="cash">Cash</option>
          </select>
          <input name="paid_date" type="date" required className="w-full rounded border px-3 py-2" />
          <input name="reference" placeholder="Reference (optional)" className="w-full rounded border px-3 py-2" />
          <button type="submit" className="rounded bg-black px-4 py-2 text-white">
            Record payment
          </button>
        </form>
      )}
    </main>
  );
}
