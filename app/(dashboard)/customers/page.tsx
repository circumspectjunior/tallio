import Link from "next/link";
import { listCustomers, deleteCustomer } from "@/backend/lib/actions/customers";

export default async function CustomersPage({
  searchParams,
}: {
  searchParams?: { error?: string };
}) {
  const customers = await listCustomers();

  return (
    <main>
      <div className="mb-4 flex items-center justify-between">
        <h1 className="text-2xl font-semibold">Customers</h1>
        <Link href="/customers/new" className="rounded bg-black px-4 py-2 text-white">
          Add customer
        </Link>
      </div>
      {searchParams?.error && (
        <p className="mb-4 rounded border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-700">
          {searchParams.error}
        </p>
      )}
      <table className="w-full border-collapse text-left">
        <thead>
          <tr className="border-b">
            <th className="py-2">Name</th>
            <th className="py-2">Phone</th>
            <th className="py-2">Email</th>
            <th className="py-2"></th>
          </tr>
        </thead>
        <tbody>
          {customers.map((c) => (
            <tr key={c.id} className="border-b">
              <td className="py-2">{c.name}</td>
              <td className="py-2">{c.phone}</td>
              <td className="py-2">{c.email}</td>
              <td className="py-2 space-x-3">
                <Link href={`/customers/${c.id}/edit`} className="text-blue-600">
                  Edit
                </Link>
                <form action={deleteCustomer.bind(null, c.id)} className="inline">
                  <button type="submit" className="text-red-600">
                    Delete
                  </button>
                </form>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </main>
  );
}
