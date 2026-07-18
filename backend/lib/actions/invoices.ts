"use server";
import { z } from "zod";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/backend/lib/supabase/server";
import { getCurrentBusiness } from "@/backend/lib/actions/business";

const notationSchema = z.enum(["none", "cash_accounting", "self_billing", "reverse_charge", "triangulation"]);

export async function convertQuoteToInvoice(quoteId: string, formData: FormData) {
  const business = await getCurrentBusiness();
  if (!business) throw new Error("No business found for current user");

  const supabase = await createClient();
  const { data: quote } = await supabase
    .from("quotes")
    .select("*, quote_items(*)")
    .eq("id", quoteId)
    .single();
  if (!quote) throw new Error("Quote not found");

  const notation = notationSchema.parse(formData.get("notation") ?? "none");
  const supplyDate = (formData.get("supply_date") as string) || null;

  const { data: invoice, error } = await supabase.rpc("create_invoice", {
    p_business_id: business.id,
    p_customer_id: quote.customer_id,
    p_quote_id: quote.id,
    p_issue_date: new Date().toISOString().slice(0, 10),
    p_supply_date: supplyDate,
    p_notation: notation,
    p_items: quote.quote_items.map((i: { description: string; quantity: number; unit_price: number; vat_rate: number }) => ({
      description: i.description,
      quantity: i.quantity,
      unit_price: i.unit_price,
      vat_rate: i.vat_rate,
    })),
  });
  if (error) {
    // 23505 = unique_violation on invoices_quote_id_idx: this quote was
    // already converted to an invoice (e.g. a double-click, or revisiting
    // this page after already converting -- see the migration's comment on
    // that index for why it exists).
    const message =
      error.code === "23505"
        ? "This quote has already been converted to an invoice."
        : error.message;
    return { error: message };
  }

  await supabase.from("quotes").update({ status: "accepted" }).eq("id", quoteId);

  revalidatePath("/invoices");
  revalidatePath(`/quotes/${quoteId}`);
  redirect(`/invoices/${invoice.id}`);
}

// <form action={...}> requires a (formData) => void | Promise<void> handler,
// but convertQuoteToInvoice returns { error } on the RPC-failure path so
// callers can inspect it. This top-level wrapper (an inline closure breaks
// Next.js server-action resolution in dev -- see Task 4) adapts it to the
// form-action shape and surfaces failures by redirecting back to the
// conversion form with an ?error= message.
export async function submitConvertQuoteToInvoice(quoteId: string, formData: FormData): Promise<void> {
  const result = await convertQuoteToInvoice(quoteId, formData);
  if (result?.error) {
    redirect(`/quotes/${quoteId}/convert?error=${encodeURIComponent(result.error)}`);
  }
}

export async function getInvoice(id: string) {
  const supabase = await createClient();
  const { data } = await supabase
    .from("invoices")
    .select("*, customers(*), invoice_items(*)")
    .eq("id", id)
    .single();
  return data;
}

export async function listInvoices() {
  const supabase = await createClient();
  const { data } = await supabase
    .from("invoices")
    .select("*, customers(name)")
    .order("sequence_number", { ascending: false });
  return data ?? [];
}
