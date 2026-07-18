"use server";
import { z } from "zod";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/backend/lib/supabase/server";
import { getCurrentBusiness } from "@/backend/lib/actions/business";
import { calculateDocumentTotals } from "@/backend/lib/vat/calculate";

const itemSchema = z.object({
  description: z.string().min(1),
  quantity: z.coerce.number().positive(),
  unit_price: z.coerce.number().nonnegative(),
  vat_rate: z.coerce.number(),
});

export async function listQuotes() {
  const supabase = await createClient();
  const { data } = await supabase
    .from("quotes")
    .select("*, customers(name)")
    .order("created_at", { ascending: false });
  return data ?? [];
}

export async function getQuote(id: string) {
  const supabase = await createClient();
  const { data } = await supabase
    .from("quotes")
    .select("*, customers(*), quote_items(*)")
    .eq("id", id)
    .single();
  return data;
}

export async function createQuote(formData: FormData) {
  const business = await getCurrentBusiness();
  if (!business) throw new Error("No business found for current user");

  const customerId = formData.get("customer_id") as string;
  const notes = (formData.get("notes") as string) ?? "";
  const itemsRaw = JSON.parse(formData.get("items") as string);
  const parsed = z.array(itemSchema).safeParse(itemsRaw);
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const items = parsed.data;
  if (items.length === 0) return { error: "Add at least one line item" };

  const totals = calculateDocumentTotals(
    items.map((i) => ({ quantity: i.quantity, unitPrice: i.unit_price, vatRate: i.vat_rate })),
    business.vat_article
  );

  const supabase = await createClient();
  const { data: quote, error } = await supabase
    .from("quotes")
    .insert({
      business_id: business.id,
      customer_id: customerId,
      notes,
      total_excl_vat: totals.taxable,
      total_incl_vat: totals.total,
    })
    .select()
    .single();
  if (error) return { error: error.message };

  const { error: itemsError } = await supabase.from("quote_items").insert(
    items.map((i) => ({
      quote_id: quote.id,
      description: i.description,
      quantity: i.quantity,
      unit_price: i.unit_price,
      vat_rate: i.vat_rate,
    }))
  );
  if (itemsError) return { error: itemsError.message };

  revalidatePath("/quotes");
  redirect(`/quotes/${quote.id}`);
}

// <form action={...}> requires a (formData) => void | Promise<void> handler,
// but createQuote returns { error } on validation/insert-failure paths so
// callers can inspect it. This top-level wrapper adapts it to the
// form-action shape (an inline closure breaks Next.js server-action
// resolution in dev -- see Task 4) and surfaces failures by redirecting
// back to the form with an ?error= message.
export async function submitCreateQuote(formData: FormData): Promise<void> {
  const result = await createQuote(formData);
  if (result?.error) {
    redirect(`/quotes/new?error=${encodeURIComponent(result.error)}`);
  }
}

export async function updateQuoteStatus(
  id: string,
  status: "draft" | "sent" | "accepted" | "declined" | "expired"
): Promise<void> {
  const supabase = await createClient();
  await supabase.from("quotes").update({ status }).eq("id", id);
  revalidatePath(`/quotes/${id}`);
  revalidatePath("/quotes");
}
