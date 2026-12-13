import { expect, it, vi } from "vitest";
import { saveReceipt } from "./receipts";
import type { Transaction } from "./types";

vi.mock("react", () => ({}));

const txn: Transaction = {
  id: "id", date: "2026-03-04", flag: "*", payee: "Shop/X", narration: "", tags: [], links: [],
  postings: [{ account: "Expenses:Travel", amount: 500, currency: "JPY" }, { account: "Assets:Cash", amount: null, currency: "" }],
};

it("stores the receipt next to its ledger without overwriting the first copy", async () => {
  const files = new Map<string, ArrayBuffer | string>();
  const drive = {
    listFiles: async () => [...files.keys()].map(name => ({ id: name, name })),
    createFile: async (name: string, bytes: ArrayBuffer | string) => {
      files.set(name, bytes);
      return { id: name, name };
    },
    readFile: vi.fn(), updateFile: vi.fn(),
  };
  const receipt = new File(["example"], "test.pdf", { type: "application/pdf" });
  const first = await saveReceipt(drive, "books/2026.bean", txn, receipt);
  const second = await saveReceipt(drive, "books/2026.bean", txn, receipt);
  expect(first.name).toBe("books/receipts/2026/03/2026-03-04_Shop_X_500.pdf");
  expect(second.name).toBe(first.name.replace(".pdf", " (2).pdf"));
  expect(files.get(first.name)).toEqual(await receipt.arrayBuffer());
  await expect(saveReceipt(drive, "books/2026.bean", txn, new File(["x"], "test.txt"))).rejects.toThrow();
  expect(files.size).toBe(2);
});
