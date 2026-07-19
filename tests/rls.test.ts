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

  // Final-review fix: rls.test.ts only ever exercised customers directly
  // (plus invoices/quotes indirectly through their own cross-tenant-reference
  // guards above) -- quote_items, invoice_items, and payments had no direct
  // RLS coverage of their own. All three share the same "join up to
  // business_id via a parent row" policy shape (quote_items_all/
  // invoice_items_all/payments_all in 0001_init.sql), so these mirror the
  // customers tests' read/write boundary shape for each.
  describe("quote_items", () => {
    it("prevents one business from reading another business's quote_items", async () => {
      const bizA = await createTestBusiness();
      const bizB = await createTestBusiness();

      const { data: customerA } = await bizA.userClient
        .from("customers")
        .insert({ business_id: bizA.business.id, name: "A's Customer" })
        .select()
        .single();
      const { data: quoteA } = await bizA.userClient
        .from("quotes")
        .insert({ business_id: bizA.business.id, customer_id: customerA!.id })
        .select()
        .single();
      const { data: itemA, error: insertError } = await bizA.userClient
        .from("quote_items")
        .insert({ quote_id: quoteA!.id, description: "A's line item", quantity: 1, unit_price: 100, vat_rate: 18 })
        .select()
        .single();
      expect(insertError).toBeNull();

      const { data: leaked, error: selectError } = await bizB.userClient
        .from("quote_items")
        .select("*")
        .eq("id", itemA!.id);

      expect(selectError).toBeNull();
      expect(leaked).toEqual([]);
    });

    it("prevents inserting a quote_item under another business's quote", async () => {
      const bizA = await createTestBusiness();
      const bizB = await createTestBusiness();

      const { data: customerA } = await bizA.userClient
        .from("customers")
        .insert({ business_id: bizA.business.id, name: "A's Customer" })
        .select()
        .single();
      const { data: quoteA } = await bizA.userClient
        .from("quotes")
        .insert({ business_id: bizA.business.id, customer_id: customerA!.id })
        .select()
        .single();

      // bizB has no ownership claim on quoteA at all -- quote_items_all's
      // is_business_owner((select business_id from quotes where id = quote_id))
      // has to resolve against quoteA's real owner (bizA), not bizB, so this
      // must be rejected regardless of what bizB puts in the row otherwise.
      const { error } = await bizB.userClient
        .from("quote_items")
        .insert({ quote_id: quoteA!.id, description: "Hostile insert", quantity: 1, unit_price: 1, vat_rate: 18 });

      expect(error).not.toBeNull();
    });
  });

  describe("invoice_items", () => {
    it("prevents one business from reading another business's invoice_items", async () => {
      const bizA = await createTestBusiness();
      const bizB = await createTestBusiness();

      const { data: customerA } = await bizA.userClient
        .from("customers")
        .insert({ business_id: bizA.business.id, name: "A's Customer" })
        .select()
        .single();
      const { data: invoiceA } = await bizA.userClient.rpc("create_invoice", {
        p_business_id: bizA.business.id,
        p_customer_id: customerA!.id,
        p_quote_id: null,
        p_issue_date: new Date().toISOString().slice(0, 10),
        p_supply_date: null,
        p_notation: "none",
        p_items: [{ description: "A's invoice line", quantity: 1, unit_price: 100, vat_rate: 18 }],
      });

      const { data: itemsA, error: itemsAError } = await bizA.userClient
        .from("invoice_items")
        .select("*")
        .eq("invoice_id", invoiceA.id);
      expect(itemsAError).toBeNull();
      expect(itemsA).toHaveLength(1);

      const { data: leaked, error: selectError } = await bizB.userClient
        .from("invoice_items")
        .select("*")
        .eq("id", itemsA![0].id);

      expect(selectError).toBeNull();
      expect(leaked).toEqual([]);
    });

    it("prevents inserting an invoice_item under another business's invoice", async () => {
      const bizA = await createTestBusiness();
      const bizB = await createTestBusiness();

      const { data: customerA } = await bizA.userClient
        .from("customers")
        .insert({ business_id: bizA.business.id, name: "A's Customer" })
        .select()
        .single();
      const { data: invoiceA } = await bizA.userClient.rpc("create_invoice", {
        p_business_id: bizA.business.id,
        p_customer_id: customerA!.id,
        p_quote_id: null,
        p_issue_date: new Date().toISOString().slice(0, 10),
        p_supply_date: null,
        p_notation: "none",
        p_items: [{ description: "A's invoice line", quantity: 1, unit_price: 100, vat_rate: 18 }],
      });

      const { error } = await bizB.userClient
        .from("invoice_items")
        .insert({ invoice_id: invoiceA.id, description: "Hostile insert", quantity: 1, unit_price: 1, vat_rate: 18 });

      expect(error).not.toBeNull();
    });
  });

  describe("payments", () => {
    it("prevents one business from reading another business's payments", async () => {
      const bizA = await createTestBusiness();
      const bizB = await createTestBusiness();

      const { data: customerA } = await bizA.userClient
        .from("customers")
        .insert({ business_id: bizA.business.id, name: "A's Customer" })
        .select()
        .single();
      const { data: invoiceA } = await bizA.userClient.rpc("create_invoice", {
        p_business_id: bizA.business.id,
        p_customer_id: customerA!.id,
        p_quote_id: null,
        p_issue_date: new Date().toISOString().slice(0, 10),
        p_supply_date: null,
        p_notation: "none",
        p_items: [{ description: "A's invoice line", quantity: 1, unit_price: 100, vat_rate: 18 }],
      });
      const { data: paymentA, error: insertError } = await bizA.userClient
        .from("payments")
        .insert({ invoice_id: invoiceA.id, amount: 118, method: "cash", paid_date: new Date().toISOString().slice(0, 10) })
        .select()
        .single();
      expect(insertError).toBeNull();

      const { data: leaked, error: selectError } = await bizB.userClient
        .from("payments")
        .select("*")
        .eq("id", paymentA!.id);

      expect(selectError).toBeNull();
      expect(leaked).toEqual([]);
    });

    it("prevents business B from inserting a payment against business A's invoice", async () => {
      const bizA = await createTestBusiness();
      const bizB = await createTestBusiness();

      const { data: customerA } = await bizA.userClient
        .from("customers")
        .insert({ business_id: bizA.business.id, name: "A's Customer" })
        .select()
        .single();
      const { data: invoiceA } = await bizA.userClient.rpc("create_invoice", {
        p_business_id: bizA.business.id,
        p_customer_id: customerA!.id,
        p_quote_id: null,
        p_issue_date: new Date().toISOString().slice(0, 10),
        p_supply_date: null,
        p_notation: "none",
        p_items: [{ description: "A's invoice line", quantity: 1, unit_price: 100, vat_rate: 18 }],
      });

      // bizB tries to record a payment against bizA's invoice -- e.g. to
      // force it into "paid" status (recordPayment marks an invoice paid
      // once total payments reach total_amount). payments_all's
      // is_business_owner((select business_id from invoices where id =
      // invoice_id)) has to resolve against invoiceA's real owner (bizA).
      const { error } = await bizB.userClient
        .from("payments")
        .insert({ invoice_id: invoiceA.id, amount: 118, method: "cash", paid_date: new Date().toISOString().slice(0, 10) });

      expect(error).not.toBeNull();
    });
  });
});
