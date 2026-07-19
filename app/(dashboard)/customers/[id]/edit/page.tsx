import { createClient } from "@/backend/lib/supabase/server";
import { submitUpdateCustomer } from "@/backend/lib/actions/customers";
import { notFound } from "next/navigation";

export default async function EditCustomerPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams?: { error?: string };
}) {
  const { id } = await params;
  const supabase = await createClient();
  const { data: customer } = await supabase.from("customers").select("*").eq("id", id).single();
  if (!customer) notFound();

  const updateWithId = submitUpdateCustomer.bind(null, id);

  return (
    <main className="max-w-md">
      <h1 className="mb-6 text-2xl font-semibold">Edit customer</h1>
      {searchParams?.error && (
        <p className="mb-4 rounded border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-700">
          {searchParams.error}
        </p>
      )}
      <form action={updateWithId} className="space-y-4">
        <input name="name" required defaultValue={customer.name} className="w-full rounded border px-3 py-2" />
        <input name="phone" defaultValue={customer.phone} className="w-full rounded border px-3 py-2" />
        <input name="email" type="email" defaultValue={customer.email ?? ""} className="w-full rounded border px-3 py-2" />
        <input name="address" defaultValue={customer.address} className="w-full rounded border px-3 py-2" />
        <label className="flex items-center gap-2">
          <input type="checkbox" name="is_vat_registered" defaultChecked={customer.is_vat_registered} /> VAT-registered
          (B2B)
        </label>
        <input name="vat_number" defaultValue={customer.vat_number ?? ""} className="w-full rounded border px-3 py-2" />
        <button type="submit" className="w-full rounded bg-black py-2 text-white">
          Save
        </button>
      </form>
    </main>
  );
}
