export const runtime = "nodejs";
import { createClient } from "@/backend/lib/supabase/server";
import { renderQuotePdfBuffer } from "@/backend/lib/pdf/render-quote";
import { NextResponse } from "next/server";

// Authenticated inline PDF download for the dashboard. The customer-facing
// link sent via WhatsApp does NOT use this route (it requires a session);
// that flow uses publishQuotePdf() to upload to public storage instead.
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();

  const buffer = await renderQuotePdfBuffer(supabase, id);
  if (!buffer) return NextResponse.json({ error: "Not found" }, { status: 404 });

  // Node Buffer isn't assignable to the DOM BodyInit type (and a subarray view
  // types as Uint8Array<ArrayBufferLike>); copying into a fresh Uint8Array
  // yields Uint8Array<ArrayBuffer>, which BodyInit accepts.
  return new NextResponse(new Uint8Array(buffer), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="quote-${id}.pdf"`,
    },
  });
}
