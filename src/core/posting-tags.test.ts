import { describe, expect, it } from "vitest";
import { collectTags } from "./completion";
import { readLedger, writeLedger } from "./document";
import { format } from "./formatter";
import { householdDashboard } from "./household-dashboard";
import { parse } from "./parser";
import { postingTag, receiptTags, transactionTags, withPostingTag } from "./posting-tags";
import { renameTag } from "./rename";
import { generateTagReport } from "./tag-report";
import { formPostings, matchesMarker } from "./workflows";

const source = `2026-12-11 * "食品スーパー" "野菜と洗剤" #family
  Expenses:Food  1,000 JPY
    accounting-tag: "自炊" ; reviewed
    item: "野菜"
  Expenses:Food  500 JPY
    accounting-tag: "自炊"
  Expenses:DailyGoods  850 JPY
  Assets:Cash  -2,350 JPY
`;
const range = ["2026-12-01", "2026-12-31", "JPY"] as const;

describe("receipt tags", () => {
  it("round trips row tags and keeps unrelated metadata while renaming, copying and clearing", () => {
    const doc = readLedger(source);
    const txn = doc.ledger.transactions[0];
    expect(format(doc.ledger)).toBe(source);
    expect(transactionTags(txn)).toEqual(["family", "自炊"]);
    expect(matchesMarker(txn, "#自炊")).toBe(true);
    expect(collectTags(doc.ledger).find(t => t.label === "自炊")?.count).toBe(1);
    const copied = formPostings(txn, true)[0].entry;
    expect(postingTag(copied)).toBe("自炊");
    expect(copied.metadata).toEqual([["accounting-tag", '"自炊"']]);
    expect(withPostingTag(txn.postings[0], "").metadata).toEqual([["item", '"野菜"']]);
    const renamed = renameTag(doc.ledger, "自炊", "食材");
    expect(renamed.changedCount).toBe(2);
    const saved = writeLedger(doc, renamed.ledger, 0);
    expect(saved).toBe(source.replace(/自炊/g, "食材"));
    expect(transactionTags(parse(saved).transactions[0])).toEqual(["family", "食材"]);
  });

  it("applies a food tag only to its rows, totaling one receipt once even for repeated tags", () => {
    const ledger = parse(source);
    const all = generateTagReport(ledger, ...range, "Expenses");
    expect(all.total).toBe(2350);
    expect(all.count).toBe(1);
    expect(all.rows.map(row => [row.tag, row.amount, row.entries.length])).toEqual([["family", 2350, 1], ["自炊", 1500, 1]]);
    const first = generateTagReport(ledger, ...range, "Expenses", "", true);
    expect(first.rows.map(row => [row.tag, row.amount])).toEqual([["自炊", 1500], ["family", 850]]);
    const daily = generateTagReport(ledger, ...range, "Expenses", "Expenses:DailyGoods");
    expect(daily.rows.map(row => row.tag)).toEqual(["family"]);
    const [food, supplies] = householdDashboard(ledger, ...range).categories;
    expect(food.byTag.get("自炊")).toBe(1500);
    expect(supplies.byTag.has("自炊")).toBe(false);
    expect(supplies.byTag.get("family")).toBe(850);
    const plain = parse(source.replace(" #family", ""));
    expect(generateTagReport(plain, ...range, "Expenses").rows[1].tag).toBe("");
  });

  it("keeps mixed purchases scoped but promotes a single expense to a native tag", () => {
    const txn = parse(source).transactions[0];
    expect(receiptTags(txn)).toBe(txn);
    const single = receiptTags({ ...txn, postings: [txn.postings[1], txn.postings[3]] });
    expect(single.tags).toEqual(["自炊", "family"]);
    expect(postingTag(single.postings[0])).toBe("");
  });
});
