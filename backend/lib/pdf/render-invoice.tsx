import { renderToBuffer } from "@react-pdf/renderer";
import type { SupabaseClient } from "@supabase/supabase-js";
import { InvoicePdf } from "./invoice-template";

// Fetches an invoice (with customer + items) and its business through the
// given Supabase client and renders the PDF. Authorization is inherited from
// the client: pass the session-scoped server client so RLS decides
// visibility -- an invoice the caller can't see just returns null
// (indistinguishable from nonexistent). Mirrors renderQuotePdfBuffer
// (Task 7) exactly, so the authenticated route and a future publish path
// share one implementation.
export async function renderInvoicePdfBuffer(
  supabase: SupabaseClient,
  invoiceId: string
): Promise<Buffer | null> {
  const { data: invoice } = await supabase
    .from("invoices")
    .select("*, customers(*), invoice_items(*)")
    .eq("id", invoiceId)
    .single();
  if (!invoice) return null;

  const { data: business } = await supabase
    .from("businesses")
    .select("*")
    .eq("id", invoice.business_id)
    .single();
  if (!business) return null;

  return renderToBuffer(
    <InvoicePdf business={business} customer={invoice.customers} invoice={invoice} items={invoice.invoice_items} />
  );
}
