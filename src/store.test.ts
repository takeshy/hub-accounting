import { expect, it, vi } from "vitest";
import { addTransaction, removeTransaction, updateTransaction } from "./core/ledger";
import { createLedgerFile, getState, openLedger, saveLedger } from "./store";

// Persistence is shared by both React views and has no dependency on a mounted sidebar.
vi.mock("react", () => ({}));

function memoryDrive() {
  const files = new Map([["A", '2025-01-01 * "A"\n  Assets:Cash  12 JPY\n  Income:Sales\n'], ["B", ""]]);
  return {
    files,
    readFile: async (id: string) => files.get(id)!,
    updateFile: vi.fn(async (id: string, text: string) => { files.set(id, text); }),
    listFiles: async () => Array.from(files.keys(), (id) => ({ id, name: id })),
    createFile: vi.fn(async (id: string, text: string) => {
      files.set(id, text);
      return { id, name: id };
    }),
  };
}

it("saves only to the ledger currently displayed, including an empty file", async () => {
  const drive = memoryDrive();
  await openLedger(drive, "A", "2025.bean");
  const original = getState().ledger!;
  await openLedger(drive, "B", "2024.bean");
  const empty = getState().ledger!;
  await expect(saveLedger(original, original)).rejects.toThrow();
  const next = addTransaction(empty, original.transactions[0]);
  await saveLedger(empty, next);
  expect(drive.updateFile.mock.calls.map(([id]) => id)).toEqual(["B"]);
  expect(drive.files.get("A")).toContain('12 JPY');
  expect(getState().ledger).toBe(next);
});

it("ignores a late read for an older selection", async () => {
  const drive = memoryDrive();
  let finish!: (text: string) => void;
  drive.readFile = (id) => id === "A" ? new Promise((resolve) => { finish = resolve; }) : Promise.resolve("");
  const first = openLedger(drive, "A", "A.bean");
  await openLedger(drive, "B", "B.bean");
  finish(drive.files.get("A")!);
  await first;
  expect(getState().fileId).toBe("B");
  expect(getState().ledger?.transactions).toEqual([]);
});

it("keeps the current ledger after a failed write and detects external edits", async () => {
  const drive = memoryDrive();
  await openLedger(drive, "A", "A.bean");
  const previous = getState().ledger!;
  const next = removeTransaction(previous, previous.transactions[0].id);
  drive.updateFile.mockRejectedValueOnce(new Error("offline"));
  await expect(saveLedger(previous, next)).rejects.toThrow("offline");
  expect(getState().ledger).toBe(previous);
  drive.files.set("A", "; edited elsewhere");
  await expect(saveLedger(previous, next)).rejects.toThrow();
  expect(drive.files.get("A")).toBe("; edited elsewhere");
  await openLedger(drive, "A", "A.bean");
  expect(getState().ledger?.transactions).toHaveLength(0);
});

it("preserves unsupported source text on attempted save", async () => {
  const drive = memoryDrive();
  drive.files.set("A", '2025-01-01 event "location" "Tokyo"');
  await openLedger(drive, "A", "A.bean");
  const ledger = getState().ledger!;
  await expect(saveLedger(ledger, ledger)).rejects.toThrow();
  expect(drive.updateFile).not.toHaveBeenCalled();
});

it("prevents overwriting an existing or concurrently created fiscal year", async () => {
  const drive = memoryDrive();
  drive.files.set("books/2026.beancount", "existing journal");
  await expect(createLedgerFile(drive, "books/2026.beancount", "")).rejects.toThrow();
  expect(drive.files.get("books/2026.beancount")).toBe("existing journal");
  const writes = await Promise.allSettled([
    createLedgerFile(drive, "books/2027.beancount", "first"),
    createLedgerFile(drive, "books/2027.beancount", "second"),
  ]);
  expect(writes.map((w) => w.status)).toEqual(["fulfilled", "rejected"]);
  expect(drive.createFile).toHaveBeenCalledTimes(1);
});

it("keeps the transaction being edited when another entry is marked complete", async () => {
  const drive = memoryDrive();
  drive.files.set("A", drive.files.get("A")! + '2025-01-02 ! "B"\n  Expenses:Books  10 JPY\n  Assets:Cash\n');
  await openLedger(drive, "A", "books/2025.bean");
  const ledger = getState().ledger!;
  const [edit, pending] = ledger.transactions;
  await saveLedger(ledger, updateTransaction(ledger, pending.id, { flag: "*" }));
  await openLedger(drive, "A", "books/2025.bean");
  const after = getState().ledger!;
  expect(after.transactions[0].id).toBe(edit.id);
  await saveLedger(after, updateTransaction(after, edit.id, { narration: "Updated" }));
  expect(drive.files.get("A")).toContain('* "Updated"');
  expect(drive.files.get("A")).toContain('* "B"');
});
