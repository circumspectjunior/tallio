import { describe, it, expect } from "vitest";
import { createTestBusiness } from "./helpers/supabase-test-client";

describe("row-level security", () => {
  it("prevents one business from reading another business's customers", async () => {
    const bizA = await createTestBusiness();
    const bizB = await createTestBusiness();

    const { data: customer, error: insertError } = await bizA.userClient
      .from("customers")
      .insert({ business_id: bizA.business.id, name: "A's Customer" })
      .select()
      .single();
    expect(insertError).toBeNull();

    const { data: leaked, error: selectError } = await bizB.userClient
      .from("customers")
      .select("*")
      .eq("id", customer!.id);

    expect(selectError).toBeNull();
    expect(leaked).toEqual([]);
  });

  it("prevents inserting a customer under a business you don't own", async () => {
    const bizA = await createTestBusiness();
    const bizB = await createTestBusiness();

    const { error } = await bizB.userClient
      .from("customers")
      .insert({ business_id: bizA.business.id, name: "Hostile insert" });

    expect(error).not.toBeNull();
  });

  it("blocks a direct invoices insert that bypasses create_invoice with a foreign customer_id and a forged sequence_number", async () => {
    const bizA = await createTestBusiness();
    const bizB = await createTestBusiness();

    const { data: aCustomer, error: aCustomerError } = await bizA.userClient
      .from("customers")
      .insert({ business_id: bizA.business.id, name: "A's Customer" })
      .select()
      .single();
    expect(aCustomerError).toBeNull();

    // bizB tries to forge an invoice under their own business_id (so
    // is_business_owner(business_id) alone would pass) but pointing at
    // bizA's customer_id, with a sequence_number it made up rather than
    // one issued by create_invoice's counter. This must be rejected
    // outright -- direct INSERT on invoices is revoked, so it should never
    // reach the point of even considering customer_id/sequence_number.
    const { error } = await bizB.userClient.from("invoices").insert({
      business_id: bizB.business.id,
      customer_id: aCustomer!.id,
      sequence_number: 99999,
      status: "unpaid",
      taxable_amount: 1000,
      vat_amount: 180,
      total_amount: 1180,
    });

    expect(error).not.toBeNull();
  });

  it("blocks a quote that references another business's customer", async () => {
    const bizA = await createTestBusiness();
    const bizB = await createTestBusiness();

    const { data: aCustomer, error: aCustomerError } = await bizA.userClient
      .from("customers")
      .insert({ business_id: bizA.business.id, name: "A's Customer" })
      .select()
      .single();
    expect(aCustomerError).toBeNull();

    // bizB owns the quote's business_id, so quotes_all's
    // is_business_owner(business_id) check alone would pass. The
    // quotes_customer_business_check trigger has to be what catches this.
    const { error } = await bizB.userClient.from("quotes").insert({
      business_id: bizB.business.id,
      customer_id: aCustomer!.id,
    });

    expect(error).not.toBeNull();
  });

  it("create_invoice RPC still creates a real invoice end-to-end for a business's own customer", async () => {
    const bizA = await createTestBusiness();

    const { data: customer, error: customerError } = await bizA.userClient
      .from("customers")
      .insert({ business_id: bizA.business.id, name: "A's Customer" })
      .select()
      .single();
    expect(customerError).toBeNull();

    const { data: invoice, error: invoiceError } = await bizA.userClient.rpc("create_invoice", {
      p_business_id: bizA.business.id,
      p_customer_id: customer!.id,
      p_quote_id: null,
      p_issue_date: new Date().toISOString().slice(0, 10),
      p_supply_date: null,
      p_notation: "none",
      p_items: [{ description: "Widget", quantity: 2, unit_price: 25, vat_rate: 18 }],
    });

    expect(invoiceError).toBeNull();
    expect(invoice.business_id).toBe(bizA.business.id);
    expect(invoice.customer_id).toBe(customer!.id);
    expect(invoice.sequence_number).toBe(1);
    expect(invoice.taxable_amount).toBe(50);
    expect(invoice.vat_amount).toBe(9);
    expect(invoice.total_amount).toBe(59);
  });

  // Final-review fix: plan.md build-order item 3 ("attach a photo") is
  // implemented as a client-side upload straight from the browser to the
  // public quote-photos bucket (frontend/components/QuotePhotoUpload.tsx),
  // rather than through a server action -- so storage.objects (which has RLS
  // enabled with no policies by default) needed its own explicit policy
  // (quote_photos_insert, 0001_init.sql) or every such upload would fail
  // outright with "new row violates row-level security policy" (confirmed
  // locally before adding the policy). Scoped to an auth.uid()-prefixed
  // folder rather than business ownership, since the quote row doesn't exist
  // yet at upload time.
  describe("quote-photos storage bucket", () => {
    it("allows an authenticated user to upload into their own auth.uid()-prefixed folder", async () => {
      const biz = await createTestBusiness();
      const path = `${biz.userId}/${crypto.randomUUID()}.jpg`;

      const { error } = await biz.userClient.storage
        .from("quote-photos")
        .upload(path, Buffer.from("fake-image-bytes"), { contentType: "image/jpeg" });

      expect(error).toBeNull();
    });

    it("blocks uploading into another user's folder", async () => {
      const bizA = await createTestBusiness();
      const bizB = await createTestBusiness();

      // bizB tries to write into bizA's auth.uid() folder.
      const path = `${bizA.userId}/${crypto.randomUUID()}.jpg`;

      const { error } = await bizB.userClient.storage
        .from("quote-photos")
        .upload(path, Buffer.from("fake-image-bytes"), { contentType: "image/jpeg" });

      expect(error).not.toBeNull();
    });
  });

  it("create_invoice RPC rejects a customer_id that belongs to another business", async () => {
    const bizA = await createTestBusiness();
    const bizB = await createTestBusiness();

    const { data: bCustomer, error: bCustomerError } = await bizB.userClient
      .from("customers")
      .insert({ business_id: bizB.business.id, name: "B's Customer" })
      .select()
      .single();
    expect(bCustomerError).toBeNull();

    const { error } = await bizA.userClient.rpc("create_invoice", {
      p_business_id: bizA.business.id,
      p_customer_id: bCustomer!.id,
      p_quote_id: null,
      p_issue_date: new Date().toISOString().slice(0, 10),
      p_supply_date: null,
      p_notation: "none",
      p_items: [{ description: "Widget", quantity: 1, unit_price: 10, vat_rate: 18 }],
    });

    expect(error).not.toBeNull();
  });
});
