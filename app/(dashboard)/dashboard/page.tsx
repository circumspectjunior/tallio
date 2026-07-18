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

  // "Paid this month" means cash actually collected this month, so this
  // sums payments.amount by payments.paid_date -- not invoices.total_amount
  // filtered by invoices.issue_date + status=paid. The latter would miss
  // (permanently -- in no month's figure, ever) an invoice issued in an
  // earlier month but paid this month, and would count an invoice issued
  // this month but paid next month as "paid this month" a month early.
  // payments_all's RLS policy scopes this to the caller's own business via
  // is_business_owner(invoices.business_id) through invoice_id, so no
  // explicit business_id/invoice ownership filter is needed here (same
  // pattern already relied on in backend/lib/actions/payments.ts).
  const { data: paidThisMonth } = await supabase
    .from("payments")
    .select("amount")
    .gte("paid_date", startOfMonthStr);

  const sum = <T extends Record<string, unknown>>(rows: T[] | null, field: keyof T) =>
    (rows ?? []).reduce((total, row) => total + Number(row[field]), 0);

  const quotedTotal = sum(quotedThisMonth, "total_incl_vat");
  const outstandingTotal = sum(outstandingInvoices, "total_amount");
  const paidTotal = sum(paidThisMonth, "amount");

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
