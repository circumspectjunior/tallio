import Link from "next/link";
import { listQuotes } from "@/backend/lib/actions/quotes";

export default async function QuotesPage() {
  const quotes = await listQuotes();

  return (
    <main>
      <div className="mb-4 flex items-center justify-between">
        <h1 className="text-2xl font-semibold">Quotes</h1>
        <Link href="/quotes/new" className="rounded bg-black px-4 py-2 text-white">New quote</Link>
      </div>
      <table className="w-full border-collapse text-left">
        <thead>
          <tr className="border-b">
            <th className="py-2">Customer</th>
            <th className="py-2">Status</th>
            <th className="py-2">Total incl. VAT</th>
            <th className="py-2"></th>
          </tr>
        </thead>
        <tbody>
          {quotes.map((q) => (
            <tr key={q.id} className="border-b">
              <td className="py-2">{q.customers?.name}</td>
              <td className="py-2">{q.status}</td>
              <td className="py-2">€{q.total_incl_vat}</td>
              <td className="py-2"><Link href={`/quotes/${q.id}`} className="text-blue-600">View</Link></td>
            </tr>
          ))}
        </tbody>
      </table>
    </main>
  );
}
