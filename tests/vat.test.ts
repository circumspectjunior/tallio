import { describe, it, expect } from "vitest";
import { calculateLineTotal, calculateDocumentTotals, isSimplifiedInvoiceEligible } from "@/backend/lib/vat/calculate";

describe("calculateLineTotal", () => {
  it("computes standard 18% VAT", () => {
    expect(calculateLineTotal(2, 50, 18)).toEqual({ taxable: 100, vat: 18, total: 118 });
  });

  it("computes 0% VAT", () => {
    expect(calculateLineTotal(1, 100, 0)).toEqual({ taxable: 100, vat: 0, total: 100 });
  });

  it("rounds to 2 decimal places", () => {
    expect(calculateLineTotal(3, 10.005, 12)).toEqual({ taxable: 30.02, vat: 3.6, total: 33.62 });
  });
});

describe("calculateDocumentTotals", () => {
  const items = [
    { quantity: 1, unitPrice: 100, vatRate: 18 },
    { quantity: 2, unitPrice: 25, vatRate: 5 },
  ];

  it("sums taxable, vat, and total across line items for a VAT-registered business", () => {
    expect(calculateDocumentTotals(items, "10")).toEqual({ taxable: 150, vat: 20.5, total: 170.5 });
  });

  it("zeroes out VAT for an Article 11 exempt business regardless of line vat_rate", () => {
    expect(calculateDocumentTotals(items, "11")).toEqual({ taxable: 150, vat: 0, total: 150 });
  });
});

describe("isSimplifiedInvoiceEligible", () => {
  it("is eligible under 100 incl. VAT", () => {
    expect(isSimplifiedInvoiceEligible(99.99)).toBe(true);
  });

  it("is not eligible at or above 100 incl. VAT", () => {
    expect(isSimplifiedInvoiceEligible(100)).toBe(false);
  });
});
