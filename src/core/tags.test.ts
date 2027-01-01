import { describe, expect, it } from "vitest";
import { collectTags } from "./completion";
import { readLedger, writeLedger } from "./document";
import { format } from "./formatter";
import { updateTransaction } from "./ledger";
import { parseTagsAndLinks } from "./metadata";
import { parse } from "./parser";
import { renameTag } from "./rename";
import { generateTagReport } from "./tag-report";
import { formatMarkers, markerCompletion, readMarkers, tagToken } from "./tags";
import { matchesMarker } from "./workflows";

const line = '2026-01-10 * "Cafe" "Lunch #1" #food/out ^trip/1 ; keep me\n  Expenses:Food  1,500 JPY\n  Assets:Cash  -1,500 JPY\n';

describe("Beancount tag labels", () => {
  it("round-trips Japanese names alongside literal markers, links and human comments", () => {
    const markers = parseTagsAndLinks("＃外食 #food/out #家族 #外食 ^trip/1")!;
    expect(markers).toEqual({ tags: ["外食", "food/out", "家族"], links: ["trip/1"] });
    const original = readLedger(line);
    const updated = updateTransaction(original.ledger, original.ledger.transactions[0].id, markers);
    const saved = writeLedger(original, updated, 0);
    expect(saved).toContain('#ac-u-5916-98df #food/out #ac-u-5bb6-65cf ^trip/1 ; keep me ; accounting-tags: #外食 #家族');
    const reopened = readLedger(saved);
    const txn = reopened.ledger.transactions[0];
    expect(txn.tags).toEqual(markers.tags);
    expect(txn.links).toEqual(markers.links);
    expect(matchesMarker(txn, "#外食")).toBe(true);
    expect(collectTags(reopened.ledger).map(c => c.label)).toContain("外食");
    expect(format(reopened.ledger)).toBe(saved);
    expect(writeLedger(reopened, updateTransaction(reopened.ledger, txn.id, { tags: ["food/out"] }), 0)).toBe(line);
  });

  it("leaves literal ASCII tokens and unmatched comments alone", () => {
    const alias = tagToken("自炊");
    expect(readMarkers("#" + alias).tags).toEqual([alias]);
    const comment = "; accounting-tags: #外食";
    expect(readMarkers("#" + alias, comment)).toEqual({ tags: [alias], links: [], comment });
    expect(parseTagsAndLinks("#" + alias + " #自炊")).toBeNull();
    expect(parseTagsAndLinks("#食費 ^日本語")).toBeNull();
    expect(parseTagsAndLinks("#外食 #")).toBeNull();
    expect(parseTagsAndLinks("#外食;comment")).toBeNull();
    expect(formatMarkers(["old.name-1", "a/b"], ["ref1"])).toBe(" #old.name-1 #a/b ^ref1");
  });

  it("renames tags across entries, documents and notes without exposing raw Unicode tags", () => {
    const ledger = parse(line + '2026-01-11 note Assets:Cash "Note" #food/out\n' +
      '2026-01-11 document Assets:Cash "file.pdf" #food/out ; file\n');
    const renamed = renameTag(ledger, "food/out", "外食/昼");
    expect(renamed.changedCount).toBe(3);
    const text = format(renamed.ledger);
    expect(text.split("\n").every(l => !l.split(";")[0].includes("外食"))).toBe(true);
    expect(collectTags(parse(text))).toEqual([{ label: "外食/昼", count: 3, kind: "tag" }]);
    expect(format(parse(text))).toBe(text);
  });

  it("completes only the token at the caret and excludes tags already selected", () => {
    const input = "#家族 #外 ^trip";
    const result = markerCompletion(input, 6, ["外食", "自炊", "家族"], ["trip"]);
    expect(result.options).toEqual(["#外食"]);
    expect(result.insert("#外食")).toEqual({ value: "#家族 #外食 ^trip", caret: 8 });
    expect(markerCompletion("#家族 ", 4, ["家族", "外食"], []).options).toEqual(["#外食"]);
    expect(markerCompletion("＃自", 2, ["自炊"], []).options).toEqual(["#自炊"]);
    expect(markerCompletion("#家族 ^tr", 7, [], ["trip", "other"]).options).toEqual(["^trip"]);
    const edit = markerCompletion("#外食 ^trip", null, ["家族", "外食"], []);
    expect(edit.options).toEqual(["#家族"]);
    expect(edit.insert("#家族").value).toBe("#外食 ^trip #家族 ");
    expect(markerCompletion("#外食", 0, ["家族"], []).insert("#家族").value).toBe("#家族 #外食");
  });
});

const data = parse([
  '2026-01-01 * "Lunch" #out #family #out', "  Expenses:Food  1500 JPY", "  Expenses:Travel  200 JPY", "  Assets:Cash",
  '2026-01-02 * "Groceries" #home', "  Assets:Cash  -3000 JPY", "  Expenses:Food",
  '2026-01-03 ! "Dinner" #out', "  Expenses:Food  900 JPY", "  Assets:Cash",
  '2026-01-04 * "Coffee"', "  Expenses:Food  500 JPY", "  Assets:Cash",
  '2026-01-05 * "Return" #home', "  Expenses:Food:Fruit  -100 JPY", "  Assets:Cash",
  '2026-01-05 * "Other" #other', "  Expenses:FoodCourt  200 JPY", "  Assets:Cash",
  '2026-01-05 * "Salary" #pay', "  Income:Salary  -9000 JPY", "  Assets:Cash",
  '2026-01-06 * "Different currency" #usd', "  Expenses:Food  10 USD", "  Assets:Cash",
  '2026-02-01 * "Other month" #later', "  Expenses:Food  2000 JPY", "  Assets:Cash",
].join("\n"));

describe("tag reports", () => {
  const period = ["2026-01-01", "2026-01-04", "JPY"] as const;
  it("attributes only matching postings, includes untagged items and counts the total once", () => {
    const report = generateTagReport(data, ...period, "Expenses", "Expenses:Food");
    expect(report.total).toBe(5900);
    expect(report.count).toBe(4);
    expect(report.multiple).toBe(true);
    expect(report.rows.map(r => [r.tag, r.amount, r.percentage, r.entries.length])).toEqual([
      ["home", 3000, 50.8, 1], ["out", 2400, 40.7, 2], ["family", 1500, 25.4, 1], ["", 500, 8.5, 1],
    ]);
    const first = generateTagReport(data, ...period, "Expenses", "Expenses:Food", true);
    expect(first.rows.reduce((sum, r) => sum + r.amount, 0)).toBe(5900);
    expect(first.rows.map(r => r.tag)).not.toContain("family");
    const all = generateTagReport(data, ...period, "Expenses");
    expect(all.rows.find(r => r.tag === "out")?.entries.map(e => e.amount)).toEqual([900, 1700]);
    expect(all.total).toBe(6100);
  });

  it("handles refunds, subaccounts, currency, exact date limits and income signs", () => {
    const range = ["2026-01-01", "2026-01-31", "JPY"] as const;
    expect(generateTagReport(data, ...range, "Expenses", "Expenses:Food").total).toBe(5800);
    expect(generateTagReport(data, ...range, "Income").total).toBe(9000);
    expect(generateTagReport(data, ...range, "Expenses", "Expenses:Food:Fruit").rows[0].percentage).toBeNull();
    expect(generateTagReport(data, ...range, "Expenses", "Expenses:Missing").rows).toEqual([]);
    expect(generateTagReport(data, "2026-01-06", "2026-01-06", "USD", "Expenses").total).toBe(10);
  });
});
