"use server";
import { z } from "zod";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/backend/lib/supabase/server";
import { getCurrentBusiness } from "@/backend/lib/actions/business";
import { mapCreateInvoiceError } from "@/backend/lib/actions/invoice-error-mapping";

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
  // Checkbox on the conversion form: present in the FormData (value "on")
  // when checked, absent when unchecked. The form starts checked/unchecked
  // according to isSimplifiedInvoiceEligible on the quote's own total (see
  // the convert page), but the submitted value here is always the user's
  // final choice, explicit either way -- so this always passes a concrete
  // true/false to create_invoice, not null/undefined.
  const isSimplified = formData.get("is_simplified") === "on";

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
    p_is_simplified: isSimplified,
  });
  if (error) return { error: mapCreateInvoiceError(error) };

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
