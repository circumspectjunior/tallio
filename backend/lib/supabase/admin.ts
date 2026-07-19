import { createClient } from "@supabase/supabase-js";

// Service-role client. Server-side only: SUPABASE_SERVICE_ROLE_KEY is not
// NEXT_PUBLIC_-prefixed, so this throws if ever bundled for the browser.
// Bypasses RLS -- callers must do their own authorization (e.g. fetch the
// data being acted on through the session-scoped client first) before using
// this for privileged writes like storage uploads.
export function createAdminClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) {
    throw new Error("Supabase admin client requires NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY");
  }
  return createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
