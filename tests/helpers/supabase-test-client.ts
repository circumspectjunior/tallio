import { createClient } from "@supabase/supabase-js";
import { randomUUID } from "crypto";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY!;

export const adminClient = createClient(url, serviceKey);

export async function createTestBusiness(businessOverrides?: Record<string, unknown>) {
  const email = `test-${randomUUID()}@example.com`;
  const password = "test-password-123";

  const { data: signUp, error: signUpError } = await adminClient.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
  });
  if (signUpError) throw signUpError;
  const userId = signUp.user.id;

  const userClient = createClient(url, anonKey);
  const { error: signInError } = await userClient.auth.signInWithPassword({ email, password });
  if (signInError) throw signInError;

  // Article 10 (standard-rated, VAT-registered) by default; pass e.g.
  // { vat_article: "11" } to get an exempt test business instead.
  const { data: business, error: businessError } = await userClient
    .from("businesses")
    .insert({
      name: `Test Biz ${userId.slice(0, 8)}`,
      vat_article: "10",
      vat_number: "MT12345678",
      ...businessOverrides,
    })
    .select()
    .single();
  if (businessError) throw businessError;

  return { userId, userClient, business };
}
