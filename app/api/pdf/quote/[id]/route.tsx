export const runtime = "nodejs";
import { renderToBuffer } from "@react-pdf/renderer";
import { createClient } from "@/backend/lib/supabase/server";
import { QuotePdf } from "@/backend/lib/pdf/quote-template";
import { NextResponse } from "next/server";

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();

  const { data: quote } = await supabase
    .from("quotes")
    .select("*, customers(*), quote_items(*)")
    .eq("id", id)
    .single();
  if (!quote) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const { data: business } = await supabase.from("businesses").select("*").eq("id", quote.business_id).single();
  if (!business) return NextResponse.json({ error: "Business not found" }, { status: 404 });

  const buffer = await renderToBuffer(
    <QuotePdf
      business={business}
      customer={quote.customers}
      quote={quote}
      items={quote.quote_items}
    />
  );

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
