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

  // Task 10 review finding: create_invoice computed vat_amount/total_amount
  // from each line's raw vat_rate with zero regard for the business's
  // vat_article or the invoice's notation -- unlike calculateDocumentTotals
  // (backend/lib/vat/calculate.ts), which zeroes VAT for Article 11.
  // Reachable via the normal UI, not just adversarially: QuoteItemsEditor
  // defaults every line to vat_rate: 18 regardless of vat_article, and
  // convertQuoteToInvoice passes quote_items' raw (un-zeroed) vat_rate
  // straight through to create_invoice. So an Article 11 business gets a
  // correctly-zeroed quote (createQuote does call calculateDocumentTotals
  // with vat_article) but, before this fix, a VAT-inflated invoice
  // total_amount/vat_amount silently stored in the DB underneath a PDF that
  // only *displayed* the correct figure via a compensating fallback.
  it("zeroes VAT on the invoice for an Article 11 (exempt) business, even with nonzero-rate line items", async () => {
    const biz = await createTestBusiness({ vat_article: "11", vat_number: null });
    const { data: customer } = await biz.userClient
      .from("customers")
      .insert({ business_id: biz.business.id, name: "Article 11 Customer" })
      .select()
      .single();

    // Mirrors QuoteItemsEditor's real default (vat_rate: 18) -- the point is
    // that even though nothing in the UI stops an Article 11 business from
    // leaving the default nonzero rate on a line item, the invoice must
    // still come out VAT-free.
    const { data: invoice, error } = await biz.userClient.rpc("create_invoice", {
      p_business_id: biz.business.id,
      p_customer_id: customer!.id,
      p_quote_id: null,
      p_issue_date: new Date().toISOString().slice(0, 10),
      p_supply_date: null,
      p_notation: "none",
      p_items: [
        { description: "Labour", quantity: 2, unit_price: 100, vat_rate: 18 },
        { description: "Materials", quantity: 1, unit_price: 50, vat_rate: 5 },
      ],
    });
    expect(error).toBeNull();
    expect(invoice.taxable_amount).toBe(250);
    expect(invoice.vat_amount).toBe(0);
    expect(invoice.total_amount).toBe(250);
  });

  // Same bug, different trigger: plan.md requires reverse-charge invoices to
  // show no VAT (the recipient accounts for it), regardless of vat_article --
  // a normal Article 10 business issuing a reverse_charge-notation invoice
  // must still get a VAT-free total_amount.
  it("zeroes VAT on a reverse_charge invoice, even for a normal (Article 10) business", async () => {
    const biz = await createTestBusiness(); // default Article 10
    const { data: customer } = await biz.userClient
      .from("customers")
      .insert({ business_id: biz.business.id, name: "Reverse Charge Customer" })
      .select()
      .single();

    const { data: invoice, error } = await biz.userClient.rpc("create_invoice", {
      p_business_id: biz.business.id,
      p_customer_id: customer!.id,
      p_quote_id: null,
      p_issue_date: new Date().toISOString().slice(0, 10),
      p_supply_date: null,
      p_notation: "reverse_charge",
      p_items: [{ description: "Consulting", quantity: 10, unit_price: 25, vat_rate: 18 }],
    });
    expect(error).toBeNull();
    expect(invoice.taxable_amount).toBe(250);
    expect(invoice.vat_amount).toBe(0);
    expect(invoice.total_amount).toBe(250);
  });

  // Control: a normal Article 10 business with notation 'none' must still
  // charge VAT as normal -- confirms the fix didn't over-zero everything.
  it("still charges VAT normally for a plain Article 10 invoice", async () => {
    const biz = await createTestBusiness();
    const { data: customer } = await biz.userClient
      .from("customers")
      .insert({ business_id: biz.business.id, name: "Normal Customer" })
      .select()
      .single();

    const { data: invoice, error } = await biz.userClient.rpc("create_invoice", {
      p_business_id: biz.business.id,
      p_customer_id: customer!.id,
      p_quote_id: null,
      p_issue_date: new Date().toISOString().slice(0, 10),
      p_supply_date: null,
      p_notation: "none",
      p_items: [{ description: "Consulting", quantity: 10, unit_price: 25, vat_rate: 18 }],
    });
    expect(error).toBeNull();
    expect(invoice.taxable_amount).toBe(250);
    expect(invoice.vat_amount).toBe(45);
    expect(invoice.total_amount).toBe(295);
  });

  // Final-review fix: create_invoice used to sum each line's taxable/VAT at
  // full numeric precision and only round once, implicitly, on INSERT into
  // the numeric(12,2) columns -- unlike calculateLineTotal/
  // calculateDocumentTotals (backend/lib/vat/calculate.ts), which round each
  // line to 2dp *before* summing. These three line items are chosen so the
  // two methods disagree: each line's raw taxable (10.006) sits just above
  // its own rounding midpoint (rounds up to 10.01), but the *sum* of the raw
  // values (30.018) sits just below its rounding midpoint (rounds to 30.02,
  // not 30.03). So "round once at the end" (the old, wrong behaviour) would
  // have produced taxable_amount 30.02 / total_amount 35.42, while
  // calculateDocumentTotals for the identical items (i.e. what the customer
  // already saw on the quote) produces 30.03 / 35.43 -- a real €0.01
  // divergence a customer could notice between quote and invoice. The fixed
  // create_invoice must agree with calculateDocumentTotals, not the naive
  // sum-then-round approach.
  it("rounds each line's taxable/VAT to 2dp before summing, matching calculateDocumentTotals exactly", async () => {
    const biz = await createTestBusiness();
    const { data: customer } = await biz.userClient
      .from("customers")
      .insert({ business_id: biz.business.id, name: "Rounding Test Customer" })
      .select()
      .single();

    const items = [
      { description: "Line A", quantity: 1, unit_price: 10.006, vat_rate: 18 },
      { description: "Line B", quantity: 1, unit_price: 10.006, vat_rate: 18 },
      { description: "Line C", quantity: 1, unit_price: 10.006, vat_rate: 18 },
    ];

    const { data: invoice, error } = await biz.userClient.rpc("create_invoice", {
      p_business_id: biz.business.id,
      p_customer_id: customer!.id,
      p_quote_id: null,
      p_issue_date: new Date().toISOString().slice(0, 10),
      p_supply_date: null,
      p_notation: "none",
      p_items: items,
    });

    expect(error).toBeNull();
    // Matches calculateDocumentTotals(items, "10") for the same input --
    // NOT the naive sum-then-round result of 30.02 / 5.40 / 35.42.
    expect(invoice.taxable_amount).toBe(30.03);
    expect(invoice.vat_amount).toBe(5.4);
    expect(invoice.total_amount).toBe(35.43);
  });

  // Final-review fix: plan.md's simplified-invoice toggle. is_simplified used
  // to only exist as a render-time computation (isSimplifiedInvoiceEligible)
  // in the PDF template, with no way for the business owner to override it.
  // create_invoice now accepts an explicit p_is_simplified and stores it.
  describe("simplified-invoice toggle (is_simplified)", () => {
    it("auto-computes is_simplified from the <€100-incl.-VAT rule when p_is_simplified is omitted", async () => {
      const biz = await createTestBusiness();
      const { data: customer } = await biz.userClient
        .from("customers")
        .insert({ business_id: biz.business.id, name: "Auto Simplified Customer" })
        .select()
        .single();

      const { data: under100 } = await biz.userClient.rpc("create_invoice", {
        p_business_id: biz.business.id,
        p_customer_id: customer!.id,
        p_quote_id: null,
        p_issue_date: new Date().toISOString().slice(0, 10),
        p_supply_date: null,
        p_notation: "none",
        p_items: [{ description: "Small job", quantity: 1, unit_price: 50, vat_rate: 18 }], // total 59
      });
      expect(under100.is_simplified).toBe(true);

      const { data: over100 } = await biz.userClient.rpc("create_invoice", {
        p_business_id: biz.business.id,
        p_customer_id: customer!.id,
        p_quote_id: null,
        p_issue_date: new Date().toISOString().slice(0, 10),
        p_supply_date: null,
        p_notation: "none",
        p_items: [{ description: "Big job", quantity: 1, unit_price: 200, vat_rate: 18 }], // total 236
      });
      expect(over100.is_simplified).toBe(false);
    });

    it("honours an explicit p_is_simplified override in both directions, regardless of total", async () => {
      const biz = await createTestBusiness();
      const { data: customer } = await biz.userClient
        .from("customers")
        .insert({ business_id: biz.business.id, name: "Override Customer" })
        .select()
        .single();

      // Would auto-suggest simplified=false (total 236 >= 100), but the user
      // explicitly forces it to true via the conversion-page checkbox.
      const { data: forcedTrue } = await biz.userClient.rpc("create_invoice", {
        p_business_id: biz.business.id,
        p_customer_id: customer!.id,
        p_quote_id: null,
        p_issue_date: new Date().toISOString().slice(0, 10),
        p_supply_date: null,
        p_notation: "none",
        p_items: [{ description: "Big job", quantity: 1, unit_price: 200, vat_rate: 18 }],
        p_is_simplified: true,
      });
      expect(forcedTrue.is_simplified).toBe(true);

      // Would auto-suggest simplified=true (total 59 < 100), but the user
      // explicitly unchecks it -- a full Tax Invoice is still allowed under
      // €100, it's just not required.
      const { data: forcedFalse } = await biz.userClient.rpc("create_invoice", {
        p_business_id: biz.business.id,
        p_customer_id: customer!.id,
        p_quote_id: null,
        p_issue_date: new Date().toISOString().slice(0, 10),
        p_supply_date: null,
        p_notation: "none",
        p_items: [{ description: "Small job", quantity: 1, unit_price: 50, vat_rate: 18 }],
        p_is_simplified: false,
      });
      expect(forcedFalse.is_simplified).toBe(false);
    });

    it("blocks changing is_simplified after creation, like the other identity fields", async () => {
      const biz = await createTestBusiness();
      const { data: customer } = await biz.userClient
        .from("customers")
        .insert({ business_id: biz.business.id, name: "Immutable Customer" })
        .select()
        .single();

      const { data: invoice } = await biz.userClient.rpc("create_invoice", {
        p_business_id: biz.business.id,
        p_customer_id: customer!.id,
        p_quote_id: null,
        p_issue_date: new Date().toISOString().slice(0, 10),
        p_supply_date: null,
        p_notation: "none",
        p_items: [{ description: "Small job", quantity: 1, unit_price: 50, vat_rate: 18 }],
        p_is_simplified: true,
      });
      expect(invoice.is_simplified).toBe(true);

      const { error } = await biz.userClient
        .from("invoices")
        .update({ is_simplified: false })
        .eq("id", invoice.id);
      expect(error).not.toBeNull();
      expect(error!.message).toMatch(/is_simplified cannot be changed/);
    });
  });
});
