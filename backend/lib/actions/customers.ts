"use server";
import { z } from "zod";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/backend/lib/supabase/server";
import { getCurrentBusiness } from "@/backend/lib/actions/business";

const customerSchema = z.object({
  name: z.string().min(1, "Name is required"),
  phone: z.string().optional().default(""),
  email: z.string().email().optional().or(z.literal("")),
  address: z.string().optional().default(""),
  vat_number: z.string().optional(),
  is_vat_registered: z.boolean().default(false),
});

function parseCustomerForm(formData: FormData) {
  return customerSchema.safeParse({
    name: formData.get("name"),
    phone: formData.get("phone") ?? "",
    email: formData.get("email") ?? "",
    address: formData.get("address") ?? "",
    vat_number: formData.get("vat_number") || undefined,
    is_vat_registered: formData.get("is_vat_registered") === "on",
  });
}

export async function listCustomers() {
  const supabase = await createClient();
  const { data } = await supabase.from("customers").select("*").order("name");
  return data ?? [];
}

export type Customer = Awaited<ReturnType<typeof listCustomers>>[number];

export async function createCustomer(formData: FormData) {
  const business = await getCurrentBusiness();
  if (!business) throw new Error("No business found for current user");
  const parsed = parseCustomerForm(formData);
  if (!parsed.success) return { error: parsed.error.issues[0].message };

  const supabase = await createClient();
  const { error } = await supabase
    .from("customers")
    .insert({ ...parsed.data, business_id: business.id });
  if (error) return { error: error.message };

  revalidatePath("/customers");
  redirect("/customers");
}

export async function updateCustomer(id: string, formData: FormData) {
  const parsed = parseCustomerForm(formData);
  if (!parsed.success) return { error: parsed.error.issues[0].message };

  const supabase = await createClient();
  // No explicit business_id filter needed: the customers_all RLS policy
  // (is_business_owner(business_id), USING + WITH CHECK) already scopes
  // every read/write to rows owned by the caller's business.
  const { error } = await supabase.from("customers").update(parsed.data).eq("id", id);
  if (error) return { error: error.message };

  revalidatePath("/customers");
  redirect("/customers");
}

export async function deleteCustomer(id: string) {
  const supabase = await createClient();
  const { error } = await supabase.from("customers").delete().eq("id", id);
  if (error) {
    // 23503 = foreign_key_violation: quotes/invoices reference this customer
    // (on delete restrict), so the DB refuses the delete.
    const message =
      error.code === "23503"
        ? "This customer has quotes or invoices and cannot be deleted."
        : error.message;
    redirect(`/customers?error=${encodeURIComponent(message)}`);
  }
  revalidatePath("/customers");
  // Redirect to the bare path so a stale ?error= from an earlier failed
  // delete doesn't linger in the URL after a successful one.
  redirect("/customers");
}

// <form action={...}> requires a (formData) => void | Promise<void> handler,
// but createCustomer/updateCustomer return { error } on failure paths so
// callers can inspect it. These top-level wrappers adapt them to the
// form-action shape (an inline closure breaks Next.js server-action
// resolution in dev — see Task 4) and surface failures by redirecting
// back to the form with an ?error= message.
export async function submitCreateCustomer(formData: FormData): Promise<void> {
  const result = await createCustomer(formData);
  if (result?.error) {
    redirect(`/customers/new?error=${encodeURIComponent(result.error)}`);
  }
}

export async function submitUpdateCustomer(id: string, formData: FormData): Promise<void> {
  const result = await updateCustomer(id, formData);
  if (result?.error) {
    redirect(`/customers/${id}/edit?error=${encodeURIComponent(result.error)}`);
  }
}
