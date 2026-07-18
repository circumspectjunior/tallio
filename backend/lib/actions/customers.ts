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
  return customerSchema.parse({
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

export async function createCustomer(formData: FormData) {
  const business = await getCurrentBusiness();
  if (!business) throw new Error("No business found for current user");
  const parsed = parseCustomerForm(formData);

  const supabase = await createClient();
  const { error } = await supabase
    .from("customers")
    .insert({ ...parsed, business_id: business.id });
  if (error) return { error: error.message };

  revalidatePath("/customers");
  redirect("/customers");
}

export async function updateCustomer(id: string, formData: FormData) {
  const parsed = parseCustomerForm(formData);
  const supabase = await createClient();
  // No explicit business_id filter needed: the customers_all RLS policy
  // (is_business_owner(business_id), USING + WITH CHECK) already scopes
  // every read/write to rows owned by the caller's business.
  const { error } = await supabase.from("customers").update(parsed).eq("id", id);
  if (error) return { error: error.message };

  revalidatePath("/customers");
  redirect("/customers");
}

export async function deleteCustomer(id: string) {
  const supabase = await createClient();
  await supabase.from("customers").delete().eq("id", id);
  revalidatePath("/customers");
}

// <form action={...}> requires a (formData) => void | Promise<void> handler,
// but createCustomer/updateCustomer return { error } on failure paths so
// callers can inspect it. These top-level wrappers adapt them to the
// form-action shape (an inline closure breaks Next.js server-action
// resolution in dev — see Task 4).
export async function submitCreateCustomer(formData: FormData): Promise<void> {
  await createCustomer(formData);
}

export async function submitUpdateCustomer(id: string, formData: FormData): Promise<void> {
  await updateCustomer(id, formData);
}
