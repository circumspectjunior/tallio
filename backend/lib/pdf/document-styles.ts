import { StyleSheet } from "@react-pdf/renderer";

export const styles = StyleSheet.create({
  page: { padding: 40, fontSize: 10, fontFamily: "Helvetica" },
  header: { marginBottom: 20 },
  title: { fontSize: 18, marginBottom: 4 },
  row: { flexDirection: "row", justifyContent: "space-between", marginBottom: 12 },
  table: { display: "flex", width: "auto", marginTop: 12 },
  tableRow: { flexDirection: "row", borderBottomWidth: 1, borderBottomColor: "#ccc", paddingVertical: 4 },
  tableHeader: { fontWeight: 700, borderBottomWidth: 2, borderBottomColor: "#000" },
  col: { flex: 1 },
  colNarrow: { width: 60 },
  totals: { marginTop: 16, alignItems: "flex-end" },
  notation: { marginTop: 16, fontStyle: "italic", fontSize: 9 },
});
