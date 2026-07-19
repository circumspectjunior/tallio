"use client";
import { useState } from "react";
import { createClient } from "@/backend/lib/supabase/client";

// plan.md build-order item 3: "Quote builder — add line items, attach a
// photo, save as draft, mark as sent." Uploads directly from the browser to
// the public `quote-photos` Storage bucket (see quote_photos_insert policy,
// backend/supabase/migrations/0001_init.sql) rather than round-tripping the
// file through a server action -- this is the business's own upload of its
// own content into its own auth.uid()-scoped folder, so no service-role
// client is needed. Only the resulting public URL is threaded through
// createQuote via the hidden input below; the file itself never touches the
// server action.
//
// Known limitation: the upload happens on file-select, independently of the
// surrounding form's submit button (which the page renders, not this
// component) -- if the user clicks "Save draft" before the upload finishes,
// the quote is created without a photo rather than blocking submission.
// Acceptable for this MVP per the "keep it optional" requirement: a missed
// attachment on a fast double-click isn't a data-integrity problem, just a
// UX rough edge, and the alternative (lifting upload state up into a single
// client component that also owns the submit button) is more machinery than
// this warrants right now.
export function QuotePhotoUpload({ name }: { name: string }) {
  const [status, setStatus] = useState<"idle" | "uploading" | "done" | "error">("idle");
  const [photoUrl, setPhotoUrl] = useState("");
  const [error, setError] = useState<string | null>(null);

  async function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;

    setStatus("uploading");
    setError(null);

    const supabase = createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) {
      setStatus("error");
      setError("You must be logged in to attach a photo.");
      return;
    }

    // <auth.uid()>/<random>.<ext> -- matches quote_photos_insert's
    // (storage.foldername(name))[1] = auth.uid()::text check. The quote row
    // doesn't exist yet at upload time (photos are attached before the quote
    // is saved), so there's no quote id to key the path on.
    const ext = file.name.includes(".") ? file.name.split(".").pop() : "jpg";
    const path = `${user.id}/${crypto.randomUUID()}.${ext}`;

    const { error: uploadError } = await supabase.storage
      .from("quote-photos")
      .upload(path, file, { contentType: file.type || "application/octet-stream" });

    if (uploadError) {
      setStatus("error");
      setError(uploadError.message);
      return;
    }

    const { data } = supabase.storage.from("quote-photos").getPublicUrl(path);
    setPhotoUrl(data.publicUrl);
    setStatus("done");
  }

  return (
    <div className="space-y-2">
      <input type="hidden" name={name} value={photoUrl} />
      <label className="block text-sm text-gray-700">
        Photo (optional)
        <input
          type="file"
          accept="image/*"
          onChange={handleFileChange}
          disabled={status === "uploading"}
          className="mt-1 block w-full text-sm"
        />
      </label>
      {status === "uploading" && <p className="text-sm text-gray-500">Uploading…</p>}
      {status === "error" && <p className="text-sm text-red-600">{error}</p>}
      {status === "done" && (
        // eslint-disable-next-line @next/next/no-img-element -- external
        // Supabase Storage URL that varies per environment; not worth
        // configuring next/image remotePatterns for a single MVP thumbnail.
        <img
          src={photoUrl}
          alt="Quote photo preview"
          className="h-32 w-32 rounded border object-cover"
        />
      )}
    </div>
  );
}
