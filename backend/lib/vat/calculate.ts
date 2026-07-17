export type VatArticle = "10" | "11" | "12";

function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

export function calculateLineTotal(quantity: number, unitPrice: number, vatRate: number) {
  const taxable = round2(quantity * unitPrice);
  const vat = round2(taxable * (vatRate / 100));
  return { taxable, vat, total: round2(taxable + vat) };
}

export function calculateDocumentTotals(
  items: { quantity: number; unitPrice: number; vatRate: number }[],
  vatArticle: VatArticle
) {
  // Article 11 businesses are VAT-exempt: no VAT is charged regardless of
  // the nominal line vat_rate stored against each item.
  const isExempt = vatArticle === "11";

  let taxable = 0;
  let vat = 0;
  for (const item of items) {
    const line = calculateLineTotal(item.quantity, item.unitPrice, isExempt ? 0 : item.vatRate);
    taxable = round2(taxable + line.taxable);
    vat = round2(vat + line.vat);
  }
  return { taxable, vat, total: round2(taxable + vat) };
}

export function isSimplifiedInvoiceEligible(totalInclVat: number): boolean {
  return totalInclVat < 100;
}
