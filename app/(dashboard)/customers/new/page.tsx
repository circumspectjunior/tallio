import { submitCreateCustomer } from "@/backend/lib/actions/customers";

export default function NewCustomerPage({
  searchParams,
}: {
  searchParams?: { error?: string };
}) {
  return (
    <main className="max-w-md">
      <h1 className="mb-6 text-2xl font-semibold">Add customer</h1>
      {searchParams?.error && (
        <p className="mb-4 rounded border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-700">
          {searchParams.error}
        </p>
      )}
      <form action={submitCreateCustomer} className="space-y-4">
        <input name="name" required placeholder="Name" className="w-full rounded border px-3 py-2" />
        <input name="phone" placeholder="Phone" className="w-full rounded border px-3 py-2" />
        <input name="email" type="email" placeholder="Email" className="w-full rounded border px-3 py-2" />
        <input name="address" placeholder="Address" className="w-full rounded border px-3 py-2" />
        <label className="flex items-center gap-2">
          <input type="checkbox" name="is_vat_registered" /> VAT-registered (B2B)
        </label>
        <input name="vat_number" placeholder="Customer VAT number" className="w-full rounded border px-3 py-2" />
        <button type="submit" className="w-full rounded bg-black py-2 text-white">
          Save
        </button>
      </form>
    </main>
  );
}
