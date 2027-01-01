import { describe, expect, it, vi } from "vitest";
import { createEmptyLedger } from "../core/ledger";
import { decimalAmount } from "../core/amount";
import { matchesReceiptTotal, parseDraft, requestDraft, type JournalContext } from "./journal";
import type { JournalModel, AiAttachment } from "./journal";
import { postingTag } from "../core/posting-tags";
import { formatReceiptTotal } from "../format";
import { getLanguage, setLanguage } from "../i18n";

const context: JournalContext = {
  accounts: createEmptyLedger("JPY", "japan_sole_proprietor", "2026-01-01").accounts,
  currency: "JPY", start: "2026-01-01", end: "2026-12-31", today: "2026-06-12", defaultDate: "2026-06-12",
};
const debit = { account: "Expenses:Supplies", amount: "1200", taxCategory: "taxable_10" };
const credit = { account: "Assets:Cash", amount: "1200" };
const result = {
  date: "2026-06-12", currency: "JPY", payee: "Store", narration: "Paper",
  debit: [debit], credit: [credit],
};
const raw = JSON.stringify(result);

it("asks for separate household items only on receipts and validates each suggested food tag", async () => {
  const household = { ...context, household: true, accounts: createEmptyLedger("JPY", "household", context.start).accounts };
  const input = JSON.stringify({ ...result, receiptTotal: "1200", debit: [
    { account: "Expenses:Food", amount: "800", foodTag: "groceries" },
    { account: "Expenses:DailyGoods", amount: "300", foodTag: "groceries" },
    { account: "Expenses:Food", amount: "100", foodTag: "bad\n#tag" },
  ], credit: [{ ...credit, foodTag: "cafe" }] });
  const chat = vi.fn<JournalModel["chat"]>(async () => input);
  const model = { chat };
  const receipt: AiAttachment = { type: "image", mimeType: "image/png", data: "123", name: "receipt.png" };
  const language = getLanguage();
  try {
    setLanguage("ja");
    const draft = await requestDraft(model, { model: "test" }, household, "", [receipt], new AbortController().signal);
    expect(draft.receiptTotal).toBe("1200");
    expect(matchesReceiptTotal("1200", draft.debit, draft.credit)).toBe(true);
    expect(matchesReceiptTotal("1200", draft.debit, [{ ...draft.credit[0], amountInput: "1100" }])).toBe(false);
    expect(matchesReceiptTotal("1200", draft.debit.slice(1), draft.credit)).toBe(false);
    expect(draft.debit.map(postingTag)).toEqual(["自炊", "", ""]);
    expect(draft.credit.map(postingTag)).toEqual([""]);
    expect(chat.mock.calls[0][1].systemPrompt).toContain("foodTag");
    const business = parseDraft(input, { ...household, household: false }, true);
    expect(business.debit.map(postingTag)).toEqual(["", "", ""]);
    expect(business.receiptTotal).toBeUndefined();
    const textOnly = await requestDraft(model, { model: "test" }, household, "test", [], new AbortController().signal);
    expect(chat.mock.calls[1][1].systemPrompt).not.toContain("foodTag");
    expect(textOnly.debit.map(postingTag)).toEqual(["", "", ""]);
    expect(textOnly.receiptTotal).toBeUndefined();
    setLanguage("en");
    expect(postingTag(parseDraft(input.replace("groceries", "#外食"), household, true).debit[0])).toBe("dining-out");
    expect(postingTag(parseDraft(input.replace("groceries", "cafe"), household, true).debit[0])).toBe("cafe");
  } finally { setLanguage(language); }
});

it("checks an independent receipt total exactly and follows unsaved edits", () => {
  const household = { ...context, household: true };
  const draft = parseDraft(JSON.stringify({ ...result, receiptTotal: "1200.000000000000000001" }), household, true);
  const total = "1200.000000000000000001";
  expect(draft.receiptTotal).toBe(total);
  expect(formatReceiptTotal(total)).toBe("1,200.000000000000000001");
  expect(matchesReceiptTotal(total, draft.debit, draft.credit)).toBe(false);
  const edits = [{ ...draft.debit[0], amountInput: total }];
  expect(matchesReceiptTotal(total, edits, [{ ...draft.credit[0], amountInput: total }])).toBe(true);
  expect(matchesReceiptTotal(total, edits, [{ ...draft.credit[0], amountInput: "" }])).toBe(false);
  for (const receiptTotal of [null, "", -1, "1e9", "unknown"]) {
    expect(parseDraft(JSON.stringify({ ...result, receiptTotal }), household, true).receiptTotal).toBeUndefined();
  }
});

it("limits AI hints to known fields and always marks a default date", () => {
  const draft = parseDraft(JSON.stringify({ ...result, date: undefined, inferred: ["credit", "credit", "invalid", 5] }), context);
  expect(draft.inferred).toEqual(["credit", "date"]);
  expect(draft.date).toBe(context.defaultDate);
  expect(parseDraft(raw, context).inferred).toEqual(["debit", "credit"]);
  expect(parseDraft(JSON.stringify({ ...result, inferred: [] }), context).inferred).toEqual([]);
});

describe("AI entry validation", () => {
  it("reads fenced JSON, exact split amounts and optional tax categories", () => {
    const value = JSON.stringify({ ...result,
      debit: [{ ...debit, amount: "0.123456789012345678" }, { ...debit, amount: 2 }],
      credit: [{ ...credit, amount: "2.123456789012345678" }],
    });
    const draft = parseDraft("```json\n" + value + "\n```", context);
    expect(decimalAmount(draft.credit[0]).toFixed()).toBe("2.123456789012345678");
    expect(draft.debit[0].taxCategory).toBe("taxable_10");
    expect(draft.payee).toBe("Store");
  });

  it("detects a mismatch beyond numeric JSON precision", () => {
    const amounts = raw.replace('"1200"', "0.123456789012345678").replace('"1200"', "0.123456789012345679");
    expect(() => parseDraft(amounts, context)).toThrow();
  });

  it.each([
    { date: "2026-02-30" }, { date: "2025-12-31" }, { currency: "USD" }, { payee: "A\nB" },
    { credit: [] }, { debit: [{}] }, { debit: [{ ...debit, account: "Expenses:Unknown" }] },
    { debit: [{ ...debit, taxCategory: "unknown" }] }, { credit: [{ ...credit, taxCategory: "taxable_10" }] },
    { debit: [{ ...debit, amount: 100 }] }, { credit: [{ ...credit, currency: "EUR" }] },
    { debit: [{ ...debit, amount: "1.2e3" }] }, { debit: [{ ...debit, amount: -1200 }] },
  ])("rejects invalid data %j", patch => {
    expect(() => parseDraft(JSON.stringify({ ...result, ...patch }), context)).toThrow();
  });

  it.each(["{}", "Not a receipt", raw + raw, "[]"])("rejects incomplete or multiple drafts", value => {
    expect(() => parseDraft(value, context)).toThrow();
  });

  it("allows early entries only with an opening date review and still rejects closed accounts", () => {
    const review = { ...context, reviewOpeningDates: true };
    const accounts = context.accounts.map(a => a.name === credit.account ? { ...a, openDate: "2026-07-01" } : a);
    expect(parseDraft(raw, { ...review, accounts }).date).toBe(result.date);
    const closed = accounts.map(a => a.name === debit.account ? { ...a, closeDate: "2026-05-01" } : a);
    expect(() => parseDraft(raw, { ...review, accounts: closed })).toThrow();
    expect(() => parseDraft(raw, { ...review, accounts: accounts.filter(a => a.name !== credit.account) })).toThrow();
  });

  it("rejects inactive accounts and incompatible currencies", () => {
    for (const change of [{ openDate: "2026-07-01" }, { closeDate: "2026-05-01" }, { currencies: ["USD"] }]) {
      const accounts = context.accounts.map(a => a.name === credit.account ? { ...a, ...change } : a);
      expect(() => parseDraft(raw, { ...context, accounts })).toThrow();
    }
  });
});

it("sends one message with only the selected receipt and necessary account information", async () => {
  const chat = vi.fn<JournalModel["chat"]>(async () => raw);
  const receipt: AiAttachment = { type: "pdf", mimeType: "application/pdf", data: "cGRm", name: "receipt.pdf" };
  const signal = new AbortController().signal;
  const draft = await requestDraft({ chat }, { model: "api:test" }, { ...context,
    accounts: context.accounts.map(a => ({ ...a, privateNote: "SECRET" })),
  }, "paid cash", [{ ...receipt, path: "SECRET" } as AiAttachment], signal);
  expect(draft.narration).toBe("Paper");
  const [messages, req] = chat.mock.calls[0];
  expect(req.model).toBe("api:test");
  expect(messages).toEqual([{ role: "user", content: "paid cash", attachments: [receipt] }]);
  expect(req.systemPrompt).toContain("Expenses:Supplies");
  expect(req.systemPrompt).not.toContain("SECRET");
});

it("uses a desktop model ID for text without sending attachments", async () => {
  const chat = vi.fn<JournalModel["chat"]>(async () => raw);
  await requestDraft({ chat }, { modelId: "local" }, context, "paper", [], new AbortController().signal);
  expect(chat.mock.calls[0][0][0].attachments).toBeUndefined();
  expect(chat.mock.calls[0][1].modelId).toBe("local");
});

it("keeps account examples out of the prompt when those IDs are unavailable", async () => {
  const chat = vi.fn<JournalModel["chat"]>(async () => raw);
  const accounts = context.accounts.map(a => a.name === "Expenses:Supplies" ? { ...a, currencies: ["USD"] } : a);
  await expect(requestDraft({ chat }, {}, { ...context, accounts }, "paper", [],
    new AbortController().signal)).rejects.toThrow();
  expect(chat.mock.calls[0][1].systemPrompt).not.toContain("Expenses:Supplies");
});

it("does not submit cancelled input or apply a late response", async () => {
  const controller = new AbortController();
  const chat = vi.fn<JournalModel["chat"]>(async () => {
    controller.abort();
    return raw;
  });
  const run = () => requestDraft({ chat }, {}, context, "paid cash", [], controller.signal);
  await expect(run()).rejects.toThrow();
  await expect(run()).rejects.toThrow();
  expect(chat).toHaveBeenCalledTimes(1);
});

it("does not display sensitive provider errors", async () => {
  const hub = { chat: async () => { throw new Error("SECRET"); } };
  await expect(requestDraft(hub, {}, context, "cash", [], new AbortController().signal))
    .rejects.toThrow(/^(?!.*SECRET)/);
});
