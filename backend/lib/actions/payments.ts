"use server";
import { z } from "zod";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/backend/lib/supabase/server";

const paymentSchema = z.object({
  amount: z.coerce.number().positive(),
  method: z.enum(["bank_transfer", "card", "cash"]),
  paid_date: z.string().min(1),
  reference: z.string().optional(),
});

export async function recordPayment(invoiceId: string, formData: FormData) {
  const parsed = paymentSchema.parse({
    amount: formData.get("amount"),
    method: formData.get("method"),
    paid_date: formData.get("paid_date"),
    reference: formData.get("reference") || undefined,
  });

  const supabase = await createClient();
  const { error } = await supabase.from("payments").insert({ ...parsed, invoice_id: invoiceId });
  if (error) return { error: error.message };

  // No explicit business_id filter needed on either query below: the
  // payments_all/invoices RLS policies already scope reads/writes to rows
  // owned by the caller's business via invoice_id -> business_id.
  const { data: invoice } = await supabase.from("invoices").select("total_amount").eq("id", invoiceId).single();
  const { data: payments } = await supabase.from("payments").select("amount").eq("invoice_id", invoiceId);
  const totalPaid = (payments ?? []).reduce((sum, p) => sum + Number(p.amount), 0);

  if (invoice && totalPaid >= Number(invoice.total_amount)) {
    // Allowed by invoices_prevent_identity_field_changes: that trigger only
    // blocks business_id/customer_id/quote_id/sequence_number/amount
    // changes, and explicitly permits status updates.
    await supabase.from("invoices").update({ status: "paid" }).eq("id", invoiceId);
  }

  revalidatePath(`/invoices/${invoiceId}`);
  revalidatePath("/invoices");
}

// <form action={...}> requires a (formData) => void | Promise<void> handler.
// recordPayment returns { error } on the insert-failure path but falls
// through to an implicit `undefined` on success (it never redirects), so its
// inferred return type is `Promise<{ error: string } | undefined>` rather
// than the `Promise<{ error: string } | never>` shape the other actions'
// wrappers exist for. That is still not assignable to `Promise<void>` under
// strict mode, so this top-level wrapper (an inline closure breaks Next.js
// server-action resolution in dev -- see Task 4) is needed to adapt it to
// the form-action shape and surface failures via an ?error= query param.
export async function submitRecordPayment(invoiceId: string, formData: FormData): Promise<void> {
  const result = await recordPayment(invoiceId, formData);
  if (result?.error) {
    redirect(`/invoices/${invoiceId}?error=${encodeURIComponent(result.error)}`);
  }
}
