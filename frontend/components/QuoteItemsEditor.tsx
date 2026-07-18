"use client";
import { useState } from "react";

type Item = { description: string; quantity: number; unit_price: number; vat_rate: number };

// Article 11 (VAT-exempt) businesses can never legally charge VAT, so their
// line items shouldn't default to (or even offer) a nonzero rate in the
// first place -- calculateDocumentTotals/create_invoice both zero it out
// server-side regardless, but leaving the UI free to suggest 18% invites the
// exact "correct quote, VAT-inflated invoice under the hood" gap that
// motivated create_invoice's own fix (see 0001_init.sql). Nicer UX than
// silently correcting it downstream; not a substitute for the server-side
// fix, since this component isn't the only writer of vat_rate.
const RATE_OPTIONS = [18, 12, 7, 5, 0];

export function QuoteItemsEditor({ name, vatArticle }: { name: string; vatArticle?: string | null }) {
  const isExempt = vatArticle === "11";
  const defaultRate = isExempt ? 0 : 18;
  const rateOptions = isExempt ? [0] : RATE_OPTIONS;

  const [items, setItems] = useState<Item[]>([
    { description: "", quantity: 1, unit_price: 0, vat_rate: defaultRate },
  ]);

  function updateItem(index: number, field: keyof Item, value: string) {
    setItems((prev) =>
      prev.map((item, i) =>
        i === index
          ? { ...item, [field]: field === "description" ? value : Number(value) }
          : item
      )
    );
  }

  function addItem() {
    setItems((prev) => [...prev, { description: "", quantity: 1, unit_price: 0, vat_rate: defaultRate }]);
  }

  function removeItem(index: number) {
    setItems((prev) => prev.filter((_, i) => i !== index));
  }

  return (
    <div className="space-y-3">
      <input type="hidden" name={name} value={JSON.stringify(items)} />
      {items.map((item, i) => (
        <div key={i} className="flex gap-2">
          <input
            placeholder="Description"
            value={item.description}
            onChange={(e) => updateItem(i, "description", e.target.value)}
            className="flex-1 rounded border px-2 py-1"
          />
          <input
            type="number"
            step="0.01"
            min="0"
            placeholder="Qty"
            value={item.quantity}
            onChange={(e) => updateItem(i, "quantity", e.target.value)}
            className="w-20 rounded border px-2 py-1"
          />
          <input
            type="number"
            step="0.01"
            min="0"
            placeholder="Unit price"
            value={item.unit_price}
            onChange={(e) => updateItem(i, "unit_price", e.target.value)}
            className="w-28 rounded border px-2 py-1"
          />
          <select
            value={item.vat_rate}
            onChange={(e) => updateItem(i, "vat_rate", e.target.value)}
            disabled={isExempt}
            className="w-24 rounded border px-2 py-1 disabled:opacity-50"
          >
            {rateOptions.map((rate) => (
              <option key={rate} value={rate}>{rate}%</option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => removeItem(i)}
            disabled={items.length === 1}
            className="text-red-600 disabled:opacity-30"
          >
            ✕
          </button>
        </div>
      ))}
      <button type="button" onClick={addItem} className="text-sm text-blue-600">+ Add line item</button>
    </div>
  );
}
