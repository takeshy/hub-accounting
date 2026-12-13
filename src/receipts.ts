import { t, tFormat } from "./i18n";
import type { Transaction } from "./types";
import { autoBalance } from "./core/ledger";
import { decimalAmount } from "./core/amount";
import { findFile, type LedgerFiles } from "./store";

const formats = new Map([
  ["image/jpeg", "jpg"], ["image/png", "png"], ["image/webp", "webp"], ["application/pdf", "pdf"],
  ["image/gif", "gif"], ["image/bmp", "bmp"], ["image/tiff", "tiff"],
]);

export function receiptMime(path: string) {
  const ext = path.split(".").pop()?.toLowerCase();
  return [...formats].find(([, value]) => value === (ext === "jpeg" ? "jpg" : ext))?.[0];
}

export async function saveReceipt(drive: LedgerFiles, ledger: string, txn: Omit<Transaction, "id">, file: File) {
  const ext = formats.get(file.type);
  if (!ext || !file.size) throw new Error(tFormat("ai.attach.unsupported", file.name));
  if (file.size > 20 * 1024 * 1024) throw new Error(tFormat("ai.attach.tooLarge", file.name));
  if (!/^\d{4}-\d\d-\d\d$/.test(txn.date)) throw new Error(t("txn.invalid"));
  const folder = ledger.split("/").slice(0, -1).concat("receipts", txn.date.slice(0, 4), txn.date.slice(5, 7)).join("/");
  const label = Array.from((txn.payee || txn.narration || "receipt").replace(/[\\/:*?"<>|#^[\]\s]/g, "_")).slice(0, 36).join("");
  const amount = autoBalance({ ...txn, id: "" }).postings.reduce((total, p) =>
    decimalAmount(p).gt(0) ? total.plus(decimalAmount(p)) : total, decimalAmount({ amount: 0 }));
  const base = folder + "/" + txn.date + "_" + label + "_" + amount.toFixed().slice(0, 36);
  let path = base + "." + ext;
  for (let i = 2; await findFile(drive, path); i++) path = base + " (" + i + ")." + ext;
  const result = await drive.createFile(path, await file.arrayBuffer());
  void drive.rebuildTree?.().catch(() => {});
  return result;
}
