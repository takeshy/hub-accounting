import { getTxnMeta, mergeTransactionMetadata, parseTagsAndLinks } from "./metadata";
import { expect, it } from "vitest";
import { readLedger, writeLedger } from "./document";
import { addTransaction, updateTransaction, removeTransaction } from "./ledger";
const source = '; original\r\nplugin "custom"\r\n\r\n2025-05-01 * "Coffee"\r\n  Expenses:Food  4.50 USD\r\n  Assets:Cash  -4.50 USD\r\n';
it("appends and edits without rewriting unrelated source or rounding cents", () => {
  const doc = readLedger(source);
  const txn = doc.ledger.transactions[0];
  const added = addTransaction(doc.ledger, { ...txn, narration: "Lunch" });
  expect(writeLedger(doc, added, 0)).toContain(source + '2025-05-01 * "Lunch"\r\n  Expenses:Food  4.5 USD');
  expect(writeLedger(doc, updateTransaction(doc.ledger, txn.id, { narration: "Tea" }), 0)).toContain('plugin "custom"\r\n\r\n2025-05-01 * "Tea"');
  expect(writeLedger(doc, removeTransaction(doc.ledger, txn.id), 0)).toBe(source.slice(0, source.indexOf("2025")));
});
it("preserves a receipt comment when editing an annotated transaction", () => {
  const annotated = source.replace("  Expenses", "  ; receipt\r\n  Expenses");
  const doc = readLedger(annotated);
  const next = updateTransaction(doc.ledger, doc.ledger.transactions[0].id, { narration: "Tea" });
  expect(writeLedger(doc, next, 2)).toBe(annotated.replace('"Coffee"', '"Tea"'));
});

it("refuses a destructive rewrite of a transaction with unsupported cost syntax", () => {
  const doc = readLedger(source.replace("4.50 USD", "4.50 USD {100 JPY}"));
  expect(() => writeLedger(doc, updateTransaction(doc.ledger, doc.ledger.transactions[0].id, { narration: "Tea" }), 0)).toThrow(/source file/);
});

it("reopens edited narrations containing quotation marks", () => {
  const doc = readLedger(source);
  const narration = 'Lunch at "Central"';
  const edited = updateTransaction(doc.ledger, doc.ledger.transactions[0].id, { narration });
  expect(readLedger(writeLedger(doc, edited, 0)).ledger.transactions[0].narration).toBe(narration);
});

it("keeps synthesized pad postings out of the ledger file on save", () => {
  const text = [
    "2026-01-01 open Assets:現金 JPY", "2026-01-01 open Equity:Capital JPY",
    "2026-01-01 pad Assets:現金 Equity:Capital", "2026-01-02 balance Assets:現金 100 JPY",
  ].join("\n");
  const doc = readLedger(text);
  expect(doc.ledger.transactions).toHaveLength(1);
  const written = writeLedger(doc, doc.ledger, 0);
  expect(written).toBe(text);
  expect(readLedger(written).ledger.transactions[0].postings[0].amount).toBe(100);
});

it("preserves exact decimal amounts when changing a narration", () => {
  const text = source.replace(/4\.50/g, "0.123456789012345678");
  const doc = readLedger(text);
  const next = updateTransaction(doc.ledger, doc.ledger.transactions[0].id, { narration: "Tea" });
  expect(writeLedger(doc, next, 2)).toBe(text.replace("Coffee", "Tea"));
});

it("quotes user-entered memo, attachment and tax metadata exactly once", () => {
  const doc = readLedger(source);
  const txn = doc.ledger.transactions[0];
  const note = '支払済み "A"; receipt';
  const path = "receipts/123.pdf";
  const next = updateTransaction(doc.ledger, txn.id, {
    metadata: mergeTransactionMetadata(undefined, note, path),
    postings: [{ ...txn.postings[0], taxCategory: "taxable_10" }, txn.postings[1]],
  });
  const text = writeLedger(doc, next, 2);
  expect(text).toContain('document: "receipts/123.pdf"');
  expect(text).toContain('tax-category: "taxable_10"');
  expect(text).toContain("note: " + JSON.stringify(note));
  const saved = readLedger(text).ledger.transactions[0];
  expect(saved.postings[0].taxCategory).toBe("taxable_10");
  expect(getTxnMeta(saved.metadata, "note")).toBe(note);
  expect(mergeTransactionMetadata(saved.metadata, note, path)).toEqual(saved.metadata);
});

it("accepts space-separated markers and rejects malformed links before writing", () => {
  expect(parseTagsAndLinks("#trip ^train.1 #trip")).toEqual({ tags: ["trip"], links: ["train.1"] });
  expect(parseTagsAndLinks("#trip ^")).toBeNull();
  expect(parseTagsAndLinks("note: text")).toBeNull();
});

it("keeps comments alongside quoted tax and memo values when editing", () => {
  const text = '2026-01-01 * "Lunch"\n  note: "food; drink" ; receipt\n  Expenses:Food  100 JPY\n    tax-category: "taxable_10" ; domestic\n  Assets:Cash  -100 JPY\n';
  const doc = readLedger(text);
  const txn = doc.ledger.transactions[0];
  expect(getTxnMeta(txn.metadata, "note")).toBe("food; drink");
  expect(txn.postings[0].taxCategory).toBe("taxable_10");
  const next = updateTransaction(doc.ledger, txn.id, {
    metadata: mergeTransactionMetadata(txn.metadata, "new", ""),
  });
  expect(writeLedger(doc, next, 0)).toBe(text.replace("food; drink", "new"));
});
