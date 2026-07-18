import { renderToBuffer } from "@react-pdf/renderer";
import type { SupabaseClient } from "@supabase/supabase-js";
import { QuotePdf } from "./quote-template";

// Fetches a quote (with customer + items) and its business through the given
// Supabase client and renders the PDF. Authorization is inherited from the
// client: pass the session-scoped server client so RLS decides visibility --
// a quote the caller can't see just returns null (indistinguishable from
// nonexistent).
export async function renderQuotePdfBuffer(
  supabase: SupabaseClient,
  quoteId: string
): Promise<Buffer | null> {
  const { data: quote } = await supabase
    .from("quotes")
    .select("*, customers(*), quote_items(*)")
    .eq("id", quoteId)
    .single();
  if (!quote) return null;

  const { data: business } = await supabase
    .from("businesses")
    .select("*")
    .eq("id", quote.business_id)
    .single();
  if (!business) return null;

  return renderToBuffer(
    <QuotePdf business={business} customer={quote.customers} quote={quote} items={quote.quote_items} />
  );
}
