import { createClient } from "@/backend/lib/supabase/server";
import { getCurrentBusiness } from "@/backend/lib/actions/business";

export default async function DashboardPage() {
  const business = await getCurrentBusiness();
  const supabase = await createClient();

  const startOfMonth = new Date();
  startOfMonth.setDate(1);
  const startOfMonthStr = startOfMonth.toISOString().slice(0, 10);

  const { data: quotedThisMonth } = await supabase
    .from("quotes")
    .select("total_incl_vat")
    .gte("issue_date", startOfMonthStr);

  const { data: outstandingInvoices } = await supabase
    .from("invoices")
    .select("total_amount")
    .in("status", ["unpaid", "overdue"]);

  const { data: paidInvoices } = await supabase
    .from("invoices")
    .select("total_amount")
    .eq("status", "paid")
    .gte("issue_date", startOfMonthStr);

  const sum = (rows: { [key: string]: any }[] | null, field: string) =>
    (rows ?? []).reduce((total, row) => total + Number(row[field]), 0);

  const quotedTotal = sum(quotedThisMonth, "total_incl_vat");
  const outstandingTotal = sum(outstandingInvoices, "total_amount");
  const paidTotal = sum(paidInvoices, "total_amount");

  return (
    <main>
      <h1 className="mb-6 text-2xl font-semibold">Welcome back, {business?.name}</h1>
      <div className="grid grid-cols-3 gap-4">
        <div className="rounded border p-4">
          <p className="text-sm text-gray-600">Quoted this month</p>
          <p className="text-2xl font-semibold">€{quotedTotal.toFixed(2)}</p>
        </div>
        <div className="rounded border p-4">
          <p className="text-sm text-gray-600">Outstanding</p>
          <p className="text-2xl font-semibold">€{outstandingTotal.toFixed(2)}</p>
        </div>
        <div className="rounded border p-4">
          <p className="text-sm text-gray-600">Paid this month</p>
          <p className="text-2xl font-semibold">€{paidTotal.toFixed(2)}</p>
        </div>
      </div>
    </main>
  );
}
