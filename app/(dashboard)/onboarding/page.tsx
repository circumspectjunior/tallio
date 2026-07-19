import { submitBusinessProfile } from "@/backend/lib/actions/business";

export default function OnboardingPage({
  searchParams,
}: {
  searchParams?: { error?: string };
}) {
  return (
    <main className="mx-auto mt-24 max-w-md">
      <h1 className="mb-6 text-2xl font-semibold">Set up your business</h1>
      {searchParams?.error && (
        <p className="mb-4 rounded border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-700">
          {searchParams.error}
        </p>
      )}
      <form action={submitBusinessProfile} className="space-y-4">
        <input name="name" required placeholder="Business name" className="w-full rounded border px-3 py-2" />
        <select name="vat_article" required className="w-full rounded border px-3 py-2">
          <option value="10">Article 10 — VAT registered</option>
          <option value="11">Article 11 — exempt small undertaking</option>
          <option value="12">Article 12</option>
        </select>
        <input name="vat_number" placeholder="VAT number (e.g. MT12345678)" className="w-full rounded border px-3 py-2" />
        <input name="address" placeholder="Address" className="w-full rounded border px-3 py-2" />
        <input name="phone" placeholder="Phone" className="w-full rounded border px-3 py-2" />
        <button type="submit" className="w-full rounded bg-black py-2 text-white">
          Save and continue
        </button>
      </form>
    </main>
  );
}
