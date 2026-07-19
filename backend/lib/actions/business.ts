"use server";
import { z } from "zod";
import { createClient } from "@/backend/lib/supabase/server";
import { redirect } from "next/navigation";

const businessSchema = z.object({
  name: z.string().min(1, "Business name is required"),
  vat_article: z.enum(["10", "11", "12"]),
  vat_number: z.string().optional(),
  address: z.string().optional(),
  phone: z.string().optional(),
});

export async function createBusinessProfile(formData: FormData) {
  const parsed = businessSchema.safeParse({
    name: formData.get("name"),
    vat_article: formData.get("vat_article"),
    vat_number: formData.get("vat_number") || undefined,
    address: formData.get("address") || "",
    phone: formData.get("phone") || "",
  });
  if (!parsed.success) {
    return { error: parsed.error.issues[0].message };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return { error: "You must be logged in to set up a business." };
  }

  const { error } = await supabase.from("businesses").insert(parsed.data);
  if (error) {
    if (error.code === "23505") {
      // unique violation on businesses_owner_id_idx: this user already has a business
      redirect("/dashboard");
    }
    return { error: error.message };
  }
  redirect("/dashboard");
}

// <form action={...}> requires a (formData) => void | Promise<void> handler,
// but createBusinessProfile returns { error } on the non-redirecting
// (validation/insert-failure) path so callers can inspect it. This top-level
// wrapper adapts it to the form-action shape and surfaces failures by
// redirecting back to the form with an ?error= message -- matching every
// other submitX wrapper in the codebase (submitCreateCustomer,
// submitCreateQuote, submitConvertQuoteToInvoice). Final-review fix: this
// used to just `await createBusinessProfile(formData)` and discard the
// result, so a validation or insert failure here silently did nothing --
// no redirect, no error shown, the page just sat there with no feedback.
export async function submitBusinessProfile(formData: FormData): Promise<void> {
  const result = await createBusinessProfile(formData);
  if (result?.error) {
    redirect(`/onboarding?error=${encodeURIComponent(result.error)}`);
  }
}

export async function getCurrentBusiness() {
  const supabase = await createClient();
  const { data } = await supabase.from("businesses").select("*").maybeSingle();
  return data;
}

export type Business = Awaited<ReturnType<typeof getCurrentBusiness>>;
