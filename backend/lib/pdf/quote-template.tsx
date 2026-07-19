import { Document, Page, Text, View } from "@react-pdf/renderer";
import { styles } from "./document-styles";

type QuotePdfProps = {
  business: { name: string; address: string; vat_number: string | null; vat_article: string };
  customer: { name: string; address: string; vat_number: string | null };
  quote: { id: string; issue_date: string; notes: string; total_excl_vat: number; total_incl_vat: number };
  items: { description: string; quantity: number; unit_price: number; vat_rate: number }[];
};

export function QuotePdf({ business, customer, quote, items }: QuotePdfProps) {
  const showVat = business.vat_article !== "11";

  return (
    <Document>
      <Page size="A4" style={styles.page}>
        <View style={styles.header}>
          <Text style={styles.title}>Quote</Text>
          <Text>{business.name}</Text>
          <Text>{business.address}</Text>
          {business.vat_number && <Text>VAT: {business.vat_number}</Text>}
        </View>

        <View style={styles.row}>
          <View>
            <Text>Bill to:</Text>
            <Text>{customer.name}</Text>
            <Text>{customer.address}</Text>
            {customer.vat_number && <Text>VAT: {customer.vat_number}</Text>}
          </View>
          <View>
            <Text>Date: {quote.issue_date}</Text>
          </View>
        </View>

        <View style={styles.table}>
          <View style={[styles.tableRow, styles.tableHeader]}>
            <Text style={styles.col}>Description</Text>
            <Text style={styles.colNarrow}>Qty</Text>
            <Text style={styles.colNarrow}>Unit price</Text>
            {showVat && <Text style={styles.colNarrow}>VAT %</Text>}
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
          {showVat && <Text>Subtotal excl. VAT: €{quote.total_excl_vat.toFixed(2)}</Text>}
          <Text style={{ fontWeight: 700 }}>Total: €{quote.total_incl_vat.toFixed(2)}</Text>
        </View>

        {quote.notes && <Text style={styles.notation}>{quote.notes}</Text>}
      </Page>
    </Document>
  );
}
