// Split out from invoices.ts (a "use server" module importing next/navigation
// and the Supabase server client) so this pure mapping logic can be unit
// tested directly, without pulling in any Next.js/Supabase runtime.

/**
 * Maps a create_invoice RPC error to a user-facing message.
 *
 * 23505 (unique_violation) can be raised by the same INSERT inside
 * create_invoice from either of invoices' two unique indexes:
 *   - invoices_business_sequence_idx (a sequence_number collision -- should
 *     be practically unreachable, since the counter update inside
 *     create_invoice takes a row lock that serializes concurrent claims, but
 *     not provably impossible)
 *   - invoices_quote_id_idx (this app's actual guard against converting the
 *     same quote into more than one invoice)
 *
 * Postgres always names the violated constraint in the unique_violation
 * message itself (`duplicate key value violates unique constraint "<name>"`),
 * so this matches on that specific name rather than branching on the bare
 * code -- otherwise a sequence_number collision would be mislabeled as
 * "already converted" instead of surfacing as the distinct bug it would be.
 */
export function mapCreateInvoiceError(error: { code: string; message: string }): string {
  if (error.code === "23505" && error.message.includes("invoices_quote_id_idx")) {
    return "This quote has already been converted to an invoice.";
  }
  return error.message;
}
