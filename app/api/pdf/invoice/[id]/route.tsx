export const runtime = "nodejs";
import { createClient } from "@/backend/lib/supabase/server";
import { renderInvoicePdfBuffer } from "@/backend/lib/pdf/render-invoice";
import { NextResponse } from "next/server";

// Authenticated inline PDF download for the dashboard -- mirrors
// /api/pdf/quote/:id (Task 7). No customer-facing WhatsApp-send page exists
// yet for invoices in this 12-task plan (that's future scope), so there is
// no consumer today for an unauthenticated public link the way quotes need
// one. renderInvoicePdfBuffer nonetheless lives in its own module rather
// than being inlined here, and publishInvoicePdf (backend/lib/pdf/publish.ts)
// already exists alongside it, so a future invoice send-page can reuse both
// exactly as the quote send-page reuses renderQuotePdfBuffer/publishQuotePdf
// -- without repeating Task 7's original authenticated-only gap.
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();

  const buffer = await renderInvoicePdfBuffer(supabase, id);
  if (!buffer) return NextResponse.json({ error: "Not found" }, { status: 404 });

  // Node Buffer isn't assignable to the DOM BodyInit type (and a subarray view
  // types as Uint8Array<ArrayBufferLike>); copying into a fresh Uint8Array
  // yields Uint8Array<ArrayBuffer>, which BodyInit accepts (see Task 7).
  return new NextResponse(new Uint8Array(buffer), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="invoice-${id}.pdf"`,
    },
  });
}
