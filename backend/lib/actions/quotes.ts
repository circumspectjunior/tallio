"use server";
import { z } from "zod";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/backend/lib/supabase/server";
import { getCurrentBusiness } from "@/backend/lib/actions/business";
import { calculateDocumentTotals } from "@/backend/lib/vat/calculate";

// Must match the quote_items.vat_rate CHECK constraint in 0001_init.sql
// (vat_rate in (18, 12, 7, 5, 0)) so an out-of-range value fails validation
// here instead of passing zod, getting baked into calculateDocumentTotals,
// and only then failing the DB insert -- which would otherwise leave a
// committed quotes row with fabricated totals and zero items.
const VAT_RATES = [18, 12, 7, 5, 0] as const;

const itemSchema = z.object({
  description: z.string().min(1),
  quantity: z.coerce.number().positive(),
  unit_price: z.coerce.number().nonnegative(),
  vat_rate: z.coerce.number().refine((v) => (VAT_RATES as readonly number[]).includes(v), {
    message: "VAT rate must be one of 18, 12, 7, 5, or 0",
  }),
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

  // plan.md build-order item 3: "attach a photo" -- optional. QuotePhotoUpload
  // (frontend/components/QuotePhotoUpload.tsx) uploads the file client-side
  // directly to the quote-photos bucket and only threads the resulting
  // public URL through this hidden field; an empty string means no photo was
  // attached, which is the normal/default case.
  const photoUrlRaw = (formData.get("photo_url") as string) ?? "";
  const photoUrlParsed = z.string().url().optional().or(z.literal("")).safeParse(photoUrlRaw);
  if (!photoUrlParsed.success) return { error: "Invalid photo URL" };
  const photoUrl = photoUrlParsed.data || null;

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
      photo_url: photoUrl,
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
  if (itemsError) {
    // Best-effort cleanup: don't leave an orphaned, zero-item quote row
    // with fabricated totals behind just because the items insert failed
    // (whatever the cause -- the vat_rate CHECK constraint being the
    // reachable one now closed off above, but this covers any other).
    await supabase.from("quotes").delete().eq("id", quote.id);
    return { error: itemsError.message };
  }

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
