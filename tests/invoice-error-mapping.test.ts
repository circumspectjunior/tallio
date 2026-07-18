import { describe, it, expect } from "vitest";
import { mapCreateInvoiceError } from "@/backend/lib/actions/invoice-error-mapping";

// invoices has two unique indexes that both raise Postgres code 23505
// (unique_violation) from the same INSERT inside create_invoice:
// invoices_quote_id_idx (the double-conversion guard this app cares about)
// and invoices_business_sequence_idx (a sequence_number collision -- should
// be practically unreachable, but not something to mislabel if it ever
// fires). These tests pin the mapping to the *specific* constraint named in
// Postgres's own error message, not just the bare code, so a regression back
// to "any 23505 -> already converted" would fail here.
describe("mapCreateInvoiceError", () => {
  it("maps a quote_id unique violation to the friendly already-converted message", () => {
    const message = mapCreateInvoiceError({
      code: "23505",
      message: 'duplicate key value violates unique constraint "invoices_quote_id_idx"',
    });
    expect(message).toBe("This quote has already been converted to an invoice.");
  });

  it("does NOT rewrite a sequence_number unique violation, despite the same 23505 code", () => {
    const raw = 'duplicate key value violates unique constraint "invoices_business_sequence_idx"';
    const message = mapCreateInvoiceError({ code: "23505", message: raw });
    expect(message).toBe(raw);
  });

  it("passes through non-23505 errors unchanged", () => {
    const raw = "quote 123 does not belong to business 456";
    const message = mapCreateInvoiceError({ code: "42501", message: raw });
    expect(message).toBe(raw);
  });
});
