import { t, tFormat } from "./i18n";
import type { Transaction } from "./types";
import { getTxnMeta } from "./core/metadata";
import { autoBalance } from "./core/ledger";
import { decimalAmount } from "./core/amount";
import { findFile, type LedgerFiles } from "./store";

export const MAX_RECEIPT_BYTES = 20 * 1024 * 1024;

export const formats = new Map([
  ["image/jpeg", "jpg"], ["image/png", "png"], ["image/webp", "webp"], ["application/pdf", "pdf"],
  ["image/gif", "gif"], ["image/bmp", "bmp"], ["image/tiff", "tiff"],
]);

export function receiptMime(path: string) {
  const ext = path.split(".").pop()?.toLowerCase();
  return [...formats].find(([, value]) => value === (ext === "jpeg" ? "jpg" : ext))?.[0];
}

export function receiptExtension(file: File) {
  const ext = formats.get(file.type);
  if (!ext || !file.size) throw new Error(tFormat("ai.attach.unsupported", file.name));
  if (file.size > MAX_RECEIPT_BYTES) throw new Error(tFormat("ai.attach.tooLarge", file.name));
  return ext;
}

function receiptFolder(ledger: string, date: string) {
  if (!/^\d{4}-\d\d-\d\d$/.test(date)) throw new Error(t("txn.invalid"));
  // Distinguish e.g. 2026.bean and 2026.beancount in the same directory.
  const directory = ledger.replace(/\.(beancount|bean|ledger)$/i, (_, ext: string) =>
    ext.toLowerCase() === "beancount" ? "-receipts" : "-receipts-" + ext.toLowerCase());
  return directory + "/" + date.slice(5, 7);
}

export async function saveReceipt(drive: LedgerFiles, ledger: string, txn: Omit<Transaction, "id">, file: File) {
  const ext = receiptExtension(file);
  const folder = receiptFolder(ledger, txn.date);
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

export interface PickedReceipt {
  source: string;
  path: string;
  move: boolean;
}

export type Attachment = string | File | PickedReceipt;

// A picked file is only moved once the entry passes validation. Existing
// document metadata and device uploads follow their own save paths.
export async function savePickedReceipt(
  drive: LedgerFiles, ledger: string, date: string, picked: PickedReceipt,
  others: Transaction[], save: (path: string) => Promise<boolean>,
) {
  const { source, path } = picked;
  if ((await findFile(drive, path))?.id !== source) throw new Error(t("receipt.missing"));
  if (!picked.move) return save(path);
  if (/\.(beancount|bean|ledger)$/i.test(path)) throw new Error(t("attachment.protected"));
  const folder = receiptFolder(ledger, date);
  const name = path.slice(path.lastIndexOf("/") + 1);
  let target = folder + "/" + name;
  if (target === path) return save(path);
  if (others.some(txn => getTxnMeta(txn.metadata, "document") === path)) {
    throw new Error(t("attachment.shared"));
  }
  const dot = name.lastIndexOf(".");
  const base = dot > 0 ? name.slice(0, dot) : name;
  const ext = dot > 0 ? name.slice(dot) : "";
  if (!drive.moveFile) throw new Error(t("attachment.unavailable"));
  for (let i = 2; await findFile(drive, target); i++) target = folder + "/" + base + " (" + i + ")" + ext;
  const moved = await drive.moveFile(source, path, target);
  const restore = async () => {
    try {
      await drive.moveFile!(moved.id, target, path);
    } catch {
      throw new Error(tFormat("attachment.restoreFailed", target));
    }
  };
  try {
    if (await save(target)) return true;
  } catch (error) {
    await restore();
    throw error;
  }
  await restore();
  return false;
}

/** Web returns base64, Desktop may include a data-URL prefix. */
export async function readReceiptFile(drive: Pick<LedgerFiles, "readFile">, id: string, path: string): Promise<File> {
  const name = path.split("/").pop()!;
  const type = receiptMime(name);
  if (!type) throw new Error(tFormat("ai.attach.unsupported", name));
  const data = (await drive.readFile(id)).replace(/^data:[^,]*;base64,/i, "");
  if (data.length > Math.ceil(MAX_RECEIPT_BYTES / 3) * 4) throw new Error(tFormat("ai.attach.tooLarge", name));
  const binary = atob(data);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  const file = new File([bytes], name, { type });
  receiptExtension(file);
  return file;
}

function receiptPath(name: string) {
  return receiptMime(name) && !/[\\:\p{Cc}]/u.test(name) && name.split("/").every(part => part && !part.startsWith("."));
}

export async function receiptDuplicate(drive: LedgerFiles, rows: Transaction[], attachment: Attachment,
  editingId: string | null = null, signal?: AbortSignal): Promise<Transaction | undefined> {
  if (!attachment) return;
  const path = typeof attachment === "string" ? attachment : "move" in attachment ? attachment.path : "";
  const documents = new Map<string, Transaction>();
  for (const txn of rows) {
    if (txn.id === editingId || txn.generatedPad) continue;
    const linked = getTxnMeta(txn.metadata, "document");
    if (!linked || !receiptPath(linked)) continue;
    if (linked === path) return txn;
    documents.set(linked, txn);
  }
  if (!documents.size) return;
  const file = typeof attachment === "string" || "move" in attachment ? undefined : attachment;
  if (path && !receiptPath(path)) return;
  signal?.throwIfAborted();
  const files = drive.searchFiles ? await drive.searchFiles("") : await drive.listFiles();
  const ids = new Map(files.map(f => [f.name, f.id]));
  const read = (name: string) => readReceiptFile(drive, ids.get(name)!, name);
  const incoming = file ?? (ids.has(path) ? await read(path) : undefined);
  if (!incoming || !incoming.size || incoming.size > MAX_RECEIPT_BYTES) return;
  const bytes = new Uint8Array(await incoming.arrayBuffer());
  for (const [name, txn] of documents) {
    signal?.throwIfAborted();
    if (!ids.has(name)) continue;
    const other = await read(name).catch(() => undefined);
    if (other?.size !== incoming.size) continue;
    const data = new Uint8Array(await other.arrayBuffer());
    if (bytes.every((byte, i) => byte === data[i])) return txn;
  }
}

export function duplicateReceiptMessage(txn: Transaction, action: "send" | "save") {
  return tFormat(action === "send" ? "receipt.duplicateSend" : "receipt.duplicateSave",
    txn.date, txn.payee || txn.narration, getTxnMeta(txn.metadata, "document"));
}
