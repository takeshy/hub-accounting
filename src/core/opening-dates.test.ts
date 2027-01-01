import { expect, it, vi } from "vitest";
import { readLedger, writeLedger } from "./document";
import { earlyTransactions, fixOpeningDates, openingReview } from "./opening-dates";
import { openingAdvice } from "../ai/opening-dates";
import { formatLedgerErrorMessage } from "./diagnostics";
import { setLanguage } from "../i18n";

const period = { start: "2026-01-01", end: "2026-12-31" };
const source = [
  "2026-04-06  open Expenses:Supplies JPY, USD ; keep",
  "2026-04-06 open Assets:OrdinaryDeposit JPY",
  "2026-04-06 open Income:Sales JPY",
  '2026-03-17 * "Private Store" "Purchase" #work',
  '  document: "private.pdf"',
  "  Expenses:Supplies  5,478 JPY",
  "  Assets:OrdinaryDeposit",
].join("\r\n");

it("repairs only the two open dates, keeping original text and a single link to the entry", () => {
  const doc = readLedger(source);
  const transactions = earlyTransactions(doc.ledger);
  const { rows } = openingReview(doc.ledger, period, transactions[0]);
  expect(transactions).toEqual(doc.ledger.transactions);
  expect(rows).toHaveLength(2);
  expect(doc.ledger.errors).toHaveLength(2);
  setLanguage("ja");
  try { expect(formatLedgerErrorMessage(doc.ledger.errors[0])).toContain("消耗品費"); }
  finally { setLanguage("en"); }
  const next = fixOpeningDates(doc.ledger, period, transactions[0])!;
  const saved = writeLedger(doc, next, 0);
  expect(saved).toBe(source.replace("04-06", "03-17").replace("04-06", "03-17"));
  expect(readLedger(saved).ledger.errors).toEqual([]);
  expect(next.transactions).toEqual(doc.ledger.transactions);
  expect(doc.ledger.accounts.every(a => a.openDate === "2026-04-06")).toBe(true);
});

it("only changes accounts used by the chosen entry and preserves unrelated errors", () => {
  const { ledger } = readLedger(source + '\n2026-02-15 * "Early"\n  Expenses:Supplies  20 JPY\n  Assets:Unknown');
  const next = fixOpeningDates(ledger, period, earlyTransactions(ledger)[0])!;
  expect(next.accounts.find(a => a.name === "Expenses:Supplies")?.openDate).toBe("2026-02-15");
  expect(next.errors).toHaveLength(2);
  expect(fixOpeningDates(next, period, earlyTransactions(ledger)[0])).toBeUndefined();
  expect(fixOpeningDates(next, period, { ...next.transactions[0] })).toBeUndefined();
});

it("does not backdate across years or guess between duplicate directives", () => {
  const { ledger } = readLedger("2026-01-01 open Expenses:Supplies\n" + source);
  expect(fixOpeningDates(ledger, period, earlyTransactions(ledger)[0])).toBeUndefined();
  expect(fixOpeningDates(ledger, { ...period, start: "2026-04-01" }, ledger.transactions[0])).toBeUndefined();
});

it("limits model input, ignores arbitrary edits, and discards aborted or invalid responses", async () => {
  const { ledger } = readLedger(source);
  const { rows } = openingReview(ledger, period, ledger.transactions[0]);
  const ask = vi.fn(async (_system: string, _input: string) =>
    '{"action":"first_use","reason":"Together","date":"1980-01-01"}');
  const controller = new AbortController();
  expect(await openingAdvice(ask, rows, controller.signal)).toEqual({ action: "first_use", reason: "Together" });
  expect(ask.mock.calls[0][1]).not.toMatch(/private|Supplies|Deposit|5478|Purchase/i);
  expect(ask.mock.calls[0][1]).toContain("2026-03-17");
  await expect(openingAdvice(async () => "{}", rows, controller.signal)).rejects.toThrow();
  const pending = openingAdvice(ask, rows, controller.signal);
  controller.abort();
  await expect(pending).rejects.toThrow();
  expect(ledger.errors).toHaveLength(2);
});
