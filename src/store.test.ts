import { expect, it, vi } from "vitest";
import { addTransaction, removeTransaction, updateTransaction } from "./core/ledger";
import { createFiscalLedger } from "./core/fiscal";
import { format } from "./core/formatter";
import { allocateExpense, householdCategory } from "./core/shared-expense";
import { readLedger } from "./core/document";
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

it("retains raw text, CRLF and legacy tax metadata across repeated edits and deletions", async () => {
  const drive = memoryDrive();
  const prefix = '; original  \r\nplugin "custom"\r\n\r\n2026-01-01 * "First"\r\n  Assets:Cash  0.123456789012345678 USD\r\n  Income:Sales\r\n\r\n';
  const editable = '2026-01-02 * "Second" ; comment\r\n  Expenses:Books  12 USD\r\n    tax-category: taxable_10 ; legacy\r\n  Assets:Cash\r\n';
  drive.files.set("A", prefix + editable);
  await openLedger(drive, "A", "2026.bean");
  const first = getState().ledger!;
  const transaction = first.transactions[1];
  const added = addTransaction(first, { ...transaction, narration: "Added" });
  await saveLedger(first, added);
  const edited = updateTransaction(added, transaction.id, { narration: "Edited" });
  await saveLedger(added, edited);
  await saveLedger(edited, removeTransaction(edited, added.transactions[2].id));
  expect(drive.files.get("A")).toBe(prefix + editable.replace("Second", "Edited"));
});

it("leaves the original ledger intact if a posting could not be parsed", async () => {
  const drive = memoryDrive();
  drive.files.set("A", '2026-01-01 * "Broken"\n  Assets:Cash 12.3.4 USD\n  Income:Sales');
  await openLedger(drive, "A", "2026.bean");
  const before = getState().ledger!;
  await expect(saveLedger(before, updateTransaction(before, before.transactions[0].id, { narration: "Edit" }))).rejects.toThrow();
  expect(drive.updateFile).not.toHaveBeenCalled();
});

async function splitFixture() {
  const drive = memoryDrive();
  const path = "accounting/household/2026.beancount";
  const home = format(createFiscalLedger(path, 1, "JPY", "household"));
  drive.files.set(path, home);
  drive.files.set("A", format(createFiscalLedger("2026.beancount", 1, "JPY")));
  await openLedger(drive, "A", "accounting/2026.beancount");
  const before = getState().ledger!;
  const after = allocateExpense({
    date: "2026-03-17", flag: "*", narration: "Rent", postings: [], tags: [], links: [],
  }, {
    expense: "Expenses:Rent", total: "10000", percent: "30", basis: "", personal: false,
    payment: "Assets:OrdinaryDeposit", household: path, category: householdCategory("Expenses:Rent"),
  });
  const next = addTransaction(before, after);
  return { drive, path, home, before, next, save: () => saveLedger(before, next, { after }) };
}

it("adds and deletes a linked household share, keeping the business book selected", async () => {
  const { drive, next, path, save } = await splitFixture();
  const mirrors = () => readLedger(drive.files.get(path)!).ledger.transactions;
  await save();
  expect(mirrors()).toHaveLength(1);
  expect(mirrors()[0].postings[0].amount).toBe(7000);
  expect(getState().fileId).toBe("A");
  const entry = next.transactions[0];
  await saveLedger(next, removeTransaction(next, entry.id), { before: entry });
  expect(mirrors()).toHaveLength(0);
});

it.each([false, true])("rolls back a failed split without overwriting concurrent work (concurrent=%s)", async concurrent => {
  const { drive, path, home, before, save } = await splitFixture();
  drive.updateFile.mockImplementation(async (id, text) => {
    if (id === "A") {
      if (concurrent) drive.files.set(path, "; edited elsewhere");
      throw new Error("offline");
    }
    drive.files.set(id, text);
  });
  await expect(save()).rejects.toThrow(concurrent ? path : "offline");
  expect(drive.files.get(path)).toBe(concurrent ? "; edited elsewhere" : home);
  expect(getState().ledger).toBe(before);
  expect(getState().saving).toBe(false);
});
