import { Document, Page, Text, View } from "@react-pdf/renderer";
import { styles } from "./document-styles";

type InvoicePdfProps = {
  business: { name: string; address: string; vat_number: string | null; vat_article: string };
  customer: { name: string; address: string; vat_number: string | null; is_vat_registered: boolean };
  invoice: {
    id: string; sequence_number: number; issue_date: string; supply_date: string | null;
    taxable_amount: number; vat_amount: number; total_amount: number; notation: string;
    is_simplified: boolean | null;
  };
  items: { description: string; quantity: number; unit_price: number; vat_rate: number }[];
};

const NOTATION_LABELS: Record<string, string> = {
  cash_accounting: "Cash Accounting",
  self_billing: "Self-billing invoice — issued under prior written agreement",
  reverse_charge: "Reverse charge — VAT to be accounted for by the recipient",
  triangulation: "Intra-EU triangulation transaction",
};

export function InvoicePdf({ business, customer, invoice, items }: InvoicePdfProps) {
  const isArticle11 = business.vat_article === "11";
  const isReverseCharge = invoice.notation === "reverse_charge";
  // Article 11 (VAT-exempt) businesses cannot charge VAT at all, and under a
  // reverse-charge supply the customer -- not the supplier -- accounts for
  // the VAT, so plan.md's compliance checklist requires neither to show VAT
  // figures on the invoice. Self-billing and triangulation don't change
  // whether VAT is shown, only that a notation is printed (below).
  const showVat = !isArticle11 && !isReverseCharge;

  // invoice.total_amount / vat_amount are written by create_invoice()
  // (backend/supabase/migrations/0001_init.sql), which computes VAT purely
  // from each line item's stored vat_rate -- it does not special-case
  // business.vat_article or notation. The quote-item editor also doesn't
  // restrict rate choices for Article 11 businesses. So a line item can
  // carry a nonzero vat_rate even when this invoice must not show VAT,
  // leaving total_amount VAT-inclusive under the hood. Rather than display a
  // "Total" that silently bakes in VAT the business isn't allowed to charge
  // (or isn't charging, under reverse charge), fall back to taxable_amount
  // whenever VAT figures are suppressed -- a no-op when the upstream data is
  // well-formed (taxable_amount === total_amount there already), and a
  // compensating control when it isn't. The proper fix is in create_invoice
  // itself (compute vat_amount = 0 server-side for these cases); that's
  // outside this task's file scope (invoice-template.tsx / route.tsx only)
  // and is flagged as a follow-up in the task report.
  const displayTotal = showVat ? invoice.total_amount : invoice.taxable_amount;
  // Final-review fix: this used to recompute isSimplifiedInvoiceEligible at
  // render time, which meant the business owner had no way to override the
  // auto-detected format (and the PDF could disagree with whatever the user
  // picked on the conversion page). is_simplified is now decided once, at
  // invoice-creation time, by create_invoice (backend/supabase/migrations/
  // 0001_init.sql) -- either the explicit checkbox value from the conversion
  // form, or the same <€100 rule as a fallback -- and stored immutably on the
  // invoice row, so the PDF just reflects that stored decision.
  const simplified = invoice.is_simplified ?? false;

  return (
    <Document>
      <Page size="A4" style={styles.page}>
        <View style={styles.header}>
          <Text style={styles.title}>{simplified ? "Simplified Tax Invoice" : "Tax Invoice"}</Text>
          <Text>Invoice #: {invoice.sequence_number}</Text>
          <Text>{business.name}</Text>
          <Text>{business.address}</Text>
          {business.vat_number && <Text>Supplier VAT: {business.vat_number}</Text>}
        </View>

        <View style={styles.row}>
          <View>
            <Text>Bill to:</Text>
            <Text>{customer.name}</Text>
            <Text>{customer.address}</Text>
            {customer.is_vat_registered && customer.vat_number && (
              <Text>Customer VAT: {customer.vat_number}</Text>
            )}
          </View>
          <View>
            <Text>Date of issue: {invoice.issue_date}</Text>
            {invoice.supply_date && invoice.supply_date !== invoice.issue_date && (
              <Text>Date of supply: {invoice.supply_date}</Text>
            )}
          </View>
        </View>

        <View style={styles.table}>
          <View style={[styles.tableRow, styles.tableHeader]}>
            <Text style={styles.col}>Description</Text>
            <Text style={styles.colNarrow}>Qty</Text>
            <Text style={styles.colNarrow}>Unit price excl. VAT</Text>
            {showVat && <Text style={styles.colNarrow}>VAT rate</Text>}
          </View>
          {items.map((item, i) => (
            <View style={styles.tableRow} key={i}>
              <Text style={styles.col}>{item.description}</Text>
              <Text style={styles.colNarrow}>{item.quantity}</Text>
              <Text style={styles.colNarrow}>€{item.unit_price.toFixed(2)}</Text>
              {showVat && <Text style={styles.colNarrow}>{item.vat_rate}%</Text>}
            </View>
          ))}
        </View>

        <View style={styles.totals}>
          <Text>Taxable amount: €{invoice.taxable_amount.toFixed(2)}</Text>
          {showVat && <Text>Total VAT payable: €{invoice.vat_amount.toFixed(2)}</Text>}
          <Text style={{ fontWeight: 700 }}>Total: €{displayTotal.toFixed(2)}</Text>
        </View>

        {invoice.notation !== "none" && (
          <Text style={styles.notation}>{NOTATION_LABELS[invoice.notation]}</Text>
        )}
      </Page>
    </Document>
  );
}
