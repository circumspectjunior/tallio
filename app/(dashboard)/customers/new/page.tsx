import { submitCreateCustomer } from "@/backend/lib/actions/customers";

export default function NewCustomerPage() {
  return (
    <main className="max-w-md">
      <h1 className="mb-6 text-2xl font-semibold">Add customer</h1>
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
