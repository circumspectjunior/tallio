import Link from "next/link";
import { listInvoices } from "@/backend/lib/actions/invoices";

export default async function InvoicesPage() {
  const invoices = await listInvoices();

  return (
    <main>
      <h1 className="mb-4 text-2xl font-semibold">Invoices</h1>
      <table className="w-full border-collapse text-left">
        <thead>
          <tr className="border-b">
            <th className="py-2">#</th>
            <th className="py-2">Customer</th>
            <th className="py-2">Status</th>
            <th className="py-2">Total</th>
            <th className="py-2"></th>
          </tr>
        </thead>
        <tbody>
          {invoices.map((inv) => (
            <tr key={inv.id} className="border-b">
              <td className="py-2">{inv.sequence_number}</td>
              <td className="py-2">{inv.customers?.name}</td>
              <td className="py-2">{inv.status}</td>
              <td className="py-2">€{inv.total_amount}</td>
              <td className="py-2">
                <Link href={`/invoices/${inv.id}`} className="text-blue-600">
                  View
                </Link>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </main>
  );
}
