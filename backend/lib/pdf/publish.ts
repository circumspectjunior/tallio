import { createClient } from "@/backend/lib/supabase/server";
import { createAdminClient } from "@/backend/lib/supabase/admin";
import { renderQuotePdfBuffer } from "./render-quote";

// Renders the quote PDF and uploads it to the public `documents` storage
// bucket so customers can open the link from WhatsApp without a Tallio
// session. Returns the stable public URL, or null if the quote isn't
// visible to the current user.
//
// Authorization model: the render step uses the session-scoped client, so
// RLS guarantees only the owning business can trigger (re)publication of a
// quote's PDF. Only the storage upload uses the service-role client --
// storage.objects has no insert policy for `authenticated`, and the content
// being written was already authorized by the render step. The bucket is
// public, so reads need no session; discovery is prevented by the
// unguessable UUID path (same model as quote ids themselves) and by the
// absence of any list policy for `anon` on storage.objects.
//
// Upsert on every call keeps the stored PDF fresh: the send page republishes
// each time it renders, so the URL never serves a stale document.
//
// Note on timing: this runs on every render of /quotes/[id]/send -- i.e.
// merely *visiting* the send preview publishes the PDF publicly, even if the
// owner never taps "Open in WhatsApp". That is intentional for this MVP
// (gating on the click would need a client component + server action for
// little gain); do not mistake it for "publish happens only when actually
// sent". Exposure is still limited to quotes the visiting user owns (RLS
// gates the render step above).
export async function publishQuotePdf(quoteId: string): Promise<string | null> {
  const supabase = await createClient();
  const buffer = await renderQuotePdfBuffer(supabase, quoteId);
  if (!buffer) return null;

  const admin = createAdminClient();
  const path = `quotes/${quoteId}.pdf`;
  const { error } = await admin.storage.from("documents").upload(path, buffer, {
    contentType: "application/pdf",
    upsert: true,
  });
  if (error) throw new Error(`Failed to publish quote PDF: ${error.message}`);

  return admin.storage.from("documents").getPublicUrl(path).data.publicUrl;
}
