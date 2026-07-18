import { describe, it, expect } from "vitest";
import { createTestBusiness } from "./helpers/supabase-test-client";

describe("sequential invoice numbering", () => {
  it("assigns gapless, unique sequence numbers under concurrent creation", async () => {
    const biz = await createTestBusiness();
    const { data: customer } = await biz.userClient
      .from("customers")
      .insert({ business_id: biz.business.id, name: "Concurrent Test Customer" })
      .select()
      .single();

    const items = [{ description: "Labour", quantity: 1, unit_price: 100, vat_rate: 18 }];

    const results = await Promise.all(
      Array.from({ length: 5 }).map(() =>
        biz.userClient.rpc("create_invoice", {
          p_business_id: biz.business.id,
          p_customer_id: customer!.id,
          p_quote_id: null,
          p_issue_date: new Date().toISOString().slice(0, 10),
          p_supply_date: null,
          p_notation: "none",
          p_items: items,
        })
      )
    );

    for (const r of results) expect(r.error).toBeNull();

    const numbers = results.map((r) => r.data.sequence_number).sort((a, b) => a - b);
    expect(numbers).toEqual([1, 2, 3, 4, 5]);
  });

  // NOTE: this originally targeted an invalid-customer failure as a way to
  // exercise "counter incremented, then later statement fails, so the whole
  // function call (including the counter update) rolls back." That's still
  // true in principle, but create_invoice (0001_init.sql) now validates
  // p_customer_id belongs to p_business_id *before* it ever touches
  // next_invoice_number (a cross-tenant-reference guard added after this
  // test was first drafted -- see the migration's comment above that check).
  // So a bogus customer_id no longer reaches the counter update or the FK
  // constraint at all; it's rejected immediately by that explicit exists()
  // check. The counter-never-burned assertion below is still meaningful,
  // just for a different reason than the original comment claimed.
  it("never burns a number on a failed invoice creation (invalid customer)", async () => {
    const biz = await createTestBusiness();

    const { error } = await biz.userClient.rpc("create_invoice", {
      p_business_id: biz.business.id,
      p_customer_id: "00000000-0000-0000-0000-000000000000",
      p_quote_id: null,
      p_issue_date: new Date().toISOString().slice(0, 10),
      p_supply_date: null,
      p_notation: "none",
      p_items: [{ description: "x", quantity: 1, unit_price: 1, vat_rate: 18 }],
    });
    expect(error).not.toBeNull();
    // Confirms the failure is the customer/business ownership guard inside
    // create_invoice, not some unrelated error (missing function, auth, etc).
    expect(error!.message).toMatch(/does not belong to business/);

    const { data: business } = await biz.userClient
      .from("businesses")
      .select("next_invoice_number")
      .eq("id", biz.business.id)
      .single();
    // The customer/business check runs before the counter update, so a
    // rejected reference never claims a sequence_number in the first place.
    expect(business!.next_invoice_number).toBe(1);
  });

  it("rejects a quote_id that does not belong to the target business", async () => {
    const bizA = await createTestBusiness();
    const bizB = await createTestBusiness();

    const { data: customerA } = await bizA.userClient
      .from("customers")
      .insert({ business_id: bizA.business.id, name: "Business A Customer" })
      .select()
      .single();

    const { data: customerB } = await bizB.userClient
      .from("customers")
      .insert({ business_id: bizB.business.id, name: "Business B Customer" })
      .select()
      .single();

    const { data: quoteB } = await bizB.userClient
      .from("quotes")
      .insert({ business_id: bizB.business.id, customer_id: customerB!.id })
      .select()
      .single();

    // Business A tries to create an invoice against its own business/customer
    // but referencing business B's quote_id -- must be rejected.
    const { error } = await bizA.userClient.rpc("create_invoice", {
      p_business_id: bizA.business.id,
      p_customer_id: customerA!.id,
      p_quote_id: quoteB!.id,
      p_issue_date: new Date().toISOString().slice(0, 10),
      p_supply_date: null,
      p_notation: "none",
      p_items: [{ description: "x", quantity: 1, unit_price: 1, vat_rate: 18 }],
    });
    expect(error).not.toBeNull();
    expect(error!.message).toMatch(/quote .* does not belong to business/);

    const { data: business } = await bizA.userClient
      .from("businesses")
      .select("next_invoice_number")
      .eq("id", bizA.business.id)
      .single();
    expect(business!.next_invoice_number).toBe(1);
  });

  // Self-review finding (see 0001_init.sql's comment on invoices_quote_id_idx):
  // neither create_invoice nor the app-layer convertQuoteToInvoice action
  // originally stopped the same quote from being converted twice (a
  // double-click, or revisiting /quotes/:id/convert after already
  // converting, would silently mint a second invoice + a second burned
  // sequence_number for the same underlying quote). Closed with a partial
  // unique index on invoices(quote_id) where quote_id is not null.
  it("rejects converting the same quote into a second invoice", async () => {
    const biz = await createTestBusiness();
    const { data: customer } = await biz.userClient
      .from("customers")
      .insert({ business_id: biz.business.id, name: "Double Conversion Customer" })
      .select()
      .single();
    const { data: quote } = await biz.userClient
      .from("quotes")
      .insert({ business_id: biz.business.id, customer_id: customer!.id })
      .select()
      .single();

    const items = [{ description: "Labour", quantity: 1, unit_price: 100, vat_rate: 18 }];
    const rpcArgs = {
      p_business_id: biz.business.id,
      p_customer_id: customer!.id,
      p_quote_id: quote!.id,
      p_issue_date: new Date().toISOString().slice(0, 10),
      p_supply_date: null,
      p_notation: "none",
      p_items: items,
    };

    const first = await biz.userClient.rpc("create_invoice", rpcArgs);
    expect(first.error).toBeNull();
    expect(first.data.sequence_number).toBe(1);

    const second = await biz.userClient.rpc("create_invoice", rpcArgs);
    expect(second.error).not.toBeNull();
    expect(second.error!.code).toBe("23505");

    // The unique-quote_id violation is only detectable at INSERT time (unlike
    // the customer/quote ownership checks above, which run as pre-checks
    // before the counter is touched), so it fires *after* the counter update.
    // Per the same all-or-nothing plpgsql function semantics exercised by the
    // "never burns a number" test above, the whole function call -- counter
    // update included -- rolls back, so the rejected attempt still doesn't
    // burn a number: the next legitimate invoice gets 2, not 3.
    const { data: otherCustomer } = await biz.userClient
      .from("customers")
      .insert({ business_id: biz.business.id, name: "Other Customer" })
      .select()
      .single();
    const third = await biz.userClient.rpc("create_invoice", {
      ...rpcArgs,
      p_customer_id: otherCustomer!.id,
      p_quote_id: null,
    });
    expect(third.error).toBeNull();
    expect(third.data.sequence_number).toBe(2);
  });
});
