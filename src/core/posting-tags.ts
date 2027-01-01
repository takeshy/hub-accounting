import type { MetadataEntry, Posting, Transaction } from "../types";
import { splitComment, stringValue } from "./metadata";
import { validTag } from "./tags";

// Beancount's native tags belong to the whole transaction. Keep a classification
// that applies to just one part of a receipt in that posting's string metadata.
const key = "accounting-tag";
const labels = {
  ja: ["外食", "自炊", "カフェ"],
  en: ["dining-out", "groceries", "cafe"],
} as const;

export function foodLabels(japanese: boolean) {
  return japanese ? labels.ja : labels.en;
}

export function foodLabel(input: unknown, japanese: boolean) {
  if (typeof input !== "string") return;
  const token = input.trim().replace(/^[#＃]/, "").toLowerCase();
  const index = labels.en.findIndex((id, i) => id === token || labels.ja[i] === token);
  return foodLabels(japanese)[index];
}

export function isFood(account: string) {
  return account === "Expenses:Food" || account.startsWith("Expenses:Food:");
}

export function postingTag(posting: Posting) {
  const entry = posting.metadata?.find(([name]) => name === key);
  if (!entry) return "";
  const tag = stringValue(splitComment(entry[1])[0]);
  return validTag(tag) ? tag : "";
}

export function withPostingTag<T extends Posting>(posting: T, tag: string): T {
  if (postingTag(posting) === tag) return posting;
  if (tag && !validTag(tag)) throw new Error("Invalid posting tag");
  const metadata = [...(posting.metadata ?? [])];
  const index = metadata.findIndex(([name]) => name === key);
  if (tag) {
    const comment = index < 0 ? undefined : splitComment(metadata[index][1])[1];
    const pair: MetadataEntry = [key, JSON.stringify(tag) + (comment ? " " + comment : "")];
    if (index < 0) metadata.push(pair);
    else metadata[index] = pair;
  } else if (index >= 0) metadata.splice(index, 1);
  return { ...posting, metadata: metadata.length ? metadata : undefined };
}

export function transactionTags(txn: Transaction) {
  const scoped = txn.postings.map(postingTag).filter(Boolean);
  return scoped.length ? [...new Set([...txn.tags, ...scoped])] : txn.tags;
}

/** A single-category receipt can use ordinary Beancount transaction tags. */
export function receiptTags(txn: Omit<Transaction, "id">) {
  const expenses = txn.postings.filter(p => /^(Expenses|Income):/.test(p.account));
  if (expenses.length !== 1) return txn;
  const tag = postingTag(expenses[0]);
  if (!tag) return txn;
  return {
    ...txn, tags: [...new Set([tag, ...txn.tags])],
    postings: txn.postings.map(p => p === expenses[0] ? withPostingTag(p, "") : p),
  };
}
