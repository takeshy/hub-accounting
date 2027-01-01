import { expect, it, vi } from "vitest";
import { receiptDuplicate, readReceiptFile, saveReceipt, savePickedReceipt } from "./receipts";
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
  const first = await saveReceipt(drive, "books/2026.beancount", txn, receipt);
  const second = await saveReceipt(drive, "books/2026.beancount", txn, receipt);
  expect(first.name).toBe("books/2026-receipts/03/2026-03-04_Shop_X_500.pdf");
  expect(second.name).toBe(first.name.replace(".pdf", " (2).pdf"));
  expect(files.get(first.name)).toEqual(await receipt.arrayBuffer());
  for (const [path, dir] of [
    ["books/work.beancount", "books/work-receipts"], ["books/2026.bean", "books/2026-receipts-bean"],
    ["books/2026.ledger", "books/2026-receipts-ledger"], ["2026.beancount", "2026-receipts"],
  ]) {
    expect((await saveReceipt(drive, path, txn, receipt)).name).toBe(dir + "/03/2026-03-04_Shop_X_500.pdf");
  }
  await expect(saveReceipt(drive, "books/2026.beancount", txn, new File(["x"], "test.txt"))).rejects.toThrow();
  expect(files.size).toBe(6);
});

it("moves by file identity, keeps shared links and rolls back a failed save using the new ID", async () => {
  const path = "inbox/invoice.pdf";
  const book = "books/2026.beancount";
  const dest = "books/2026-receipts/03/invoice (2).pdf";
  const picked = { source: path, path, move: true };
  const files = new Set([path, dest.replace(" (2)", "")]);
  const drive = {
    listFiles: async () => [...files].map(name => ({ id: name, name })),
    moveFile: vi.fn(async (id: string, from: string, to: string) => {
      if (from !== id || files.has(to) || !files.delete(from)) throw new Error("Path changed");
      files.add(to);
      return { id: to };
    }),
    readFile: vi.fn(), updateFile: vi.fn(), createFile: vi.fn(),
  };
  const save = vi.fn(async (_path: string) => true);
  const other: Transaction = { ...txn, metadata: [{ entry: ["document", JSON.stringify(path)], postingIndex: 0 }] };
  await expect(savePickedReceipt(drive, book, txn.date, picked, [other], save)).rejects.toThrow();
  await expect(savePickedReceipt(drive, book, txn.date, { ...picked, source: "stale" }, [], save)).rejects.toThrow();
  expect(await savePickedReceipt(drive, book, txn.date, { ...picked, move: false }, [other], save)).toBe(true);
  expect(save).toHaveBeenCalledWith(path);
  expect(drive.moveFile).not.toHaveBeenCalled();
  save.mockRejectedValueOnce(new Error("Save failed"));
  await expect(savePickedReceipt(drive, book, txn.date, picked, [], save)).rejects.toThrow("Save failed");
  expect(drive.moveFile).toHaveBeenLastCalledWith(dest, dest, path);
  expect(files.has(path)).toBe(true);
  expect(await savePickedReceipt(drive, book, txn.date, picked, [], save)).toBe(true);
  expect(save).toHaveBeenLastCalledWith(dest);
  expect(files.has(path)).toBe(false);
  expect(files.has(dest)).toBe(true);
});

it.each(["dGVzdA==", "data:image/png;base64,dGVzdA=="])("loads a workspace receipt from Web or Desktop (%s)", async data => {
  const file = await readReceiptFile({ readFile: async () => data }, "id", "folder/photo.png");
  expect(file.name).toBe("photo.png");
  expect(file.type).toBe("image/png");
  expect(await file.text()).toBe("test");
});

it("checks receipt paths and bytes before saving or sending, ignoring missing and private paths", async () => {
  const path = "receipts/file.pdf";
  const linked = (name: string): Transaction => ({ ...txn, metadata: [{ entry: ["document", JSON.stringify(name)], postingIndex: 0 }] });
  const row = linked(path);
  const drive = {
    listFiles: async () => [path, ".private/a.pdf", "missing.pdf"].map(name => ({ name, id: name })),
    createFile: vi.fn(), updateFile: vi.fn(),
    readFile: vi.fn(async (name: string) => {
      if (name !== path) throw new Error("missing");
      return btoa("receipt");
    }),
  };
  expect(await receiptDuplicate(drive, [row], path)).toBe(row);
  expect(await receiptDuplicate(drive, [row], path, row.id)).toBeUndefined();
  expect(drive.readFile).not.toHaveBeenCalled();
  const file = new File(["receipt"], "other.pdf", { type: "application/pdf" });
  expect(await receiptDuplicate(drive, [linked(".private/a.pdf"), linked("missing.pdf"), row], file)).toBe(row);
  expect(drive.readFile.mock.calls.flat()).toEqual(["missing.pdf", path]);
  expect(await receiptDuplicate(drive, [row], new File(["another"], "new.pdf"))).toBeUndefined();
});
