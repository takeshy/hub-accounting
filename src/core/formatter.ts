/**
 * Beancount format formatter.
 * Converts structured LedgerData back to plain-text beancount format.
 */

import { LedgerData, Directive, Transaction, Posting } from "../types";

/** Format a number with optional decimal places */
function formatAmount(amount: number, decimalPlaces: number = 0): string {
  if (decimalPlaces === 0 && Number.isInteger(amount)) {
    return amount.toLocaleString("en-US");
  }
  const padded = amount.toLocaleString("en-US", {
    minimumFractionDigits: decimalPlaces,
    maximumFractionDigits: decimalPlaces,
  });
  return Number(padded.replace(/,/g, "")) === amount
    ? padded
    : amount.toLocaleString("en-US", { maximumSignificantDigits: 21 });
}

/** Format a single posting line */
function formatPosting(p: Posting, decimalPlaces: number): string {
  if (p.amount === null) {
    return `  ${p.account}`;
  }
  const cur = p.currency || "???";
  return `  ${p.account}  ${formatAmount(p.amount, decimalPlaces)} ${cur}`;
}

/** Format a transaction to beancount text */
function formatTransaction(txn: Transaction, decimalPlaces: number, inlineComment?: string): string {
  const parts: string[] = [];

  // Header line
  let header = `${txn.date} ${txn.flag}`;
  if (txn.payee) {
    header += ` ${JSON.stringify(txn.payee)} ${JSON.stringify(txn.narration)}`;
  } else {
    header += ` ${JSON.stringify(txn.narration)}`;
  }

  // Tags and links
  for (const tag of txn.tags) {
    header += ` #${tag}`;
  }
  for (const link of txn.links) {
    header += ` ^${link}`;
  }

  parts.push(inlineComment ? header + " " + inlineComment : header);

  const txnMetaByPostingIndex = new Map<number, string[]>();
  if (txn.metadata) {
    for (const { entry: [key, value], postingIndex } of txn.metadata) {
      const index = Math.min(postingIndex, txn.postings.length);
      const existing = txnMetaByPostingIndex.get(index) || [];
      existing.push(`  ${key}: ${value}`);
      txnMetaByPostingIndex.set(index, existing);
    }
  }

  for (const comment of txn.comments ?? []) {
    const index = Math.min(comment.postingIndex, txn.postings.length);
    const lines = txnMetaByPostingIndex.get(index) ?? [];
    lines.push(comment.text);
    txnMetaByPostingIndex.set(index, lines);
  }

  // Transaction-level metadata before the first posting
  for (const line of txnMetaByPostingIndex.get(0) || []) {
    parts.push(line);
  }

  // Postings with their metadata, plus transaction-level metadata between postings
  for (let i = 0; i < txn.postings.length; i++) {
    const p = txn.postings[i];
    parts.push(formatPosting(p, decimalPlaces) + (p.comment ? " " + p.comment : ""));
    if (p.taxCategory) {
      parts.push(`    tax-category: ${p.taxCategory}`);
    }
    if (p.metadata) {
      for (const [key, value] of p.metadata) {
        parts.push(`    ${key}: ${value}`);
      }
    }
    for (const line of txnMetaByPostingIndex.get(i + 1) || []) {
      parts.push(line);
    }
  }

  return parts.join("\n");
}

/** Format a directive to beancount text */
function formatDirective(dir: Directive, decimalPlaces: number): string {
  switch (dir.type) {
    case "option":
      return `option ${JSON.stringify(dir.key)} ${JSON.stringify(dir.value)}`;
    case "include":
      return `include ${JSON.stringify(dir.path)}`;
    case "open": {
      const currencies = dir.currencies.length > 0 ? " " + dir.currencies.join(",") : "";
      return `${dir.date} open ${dir.account}${currencies}`;
    }
    case "close":
      return `${dir.date} close ${dir.account}`;
    case "balance":
      return `${dir.date} balance ${dir.account} ${formatAmount(dir.amount, decimalPlaces)} ${dir.currency}`;
    case "pad":
      return `${dir.date} pad ${dir.account} ${dir.padAccount}`;
    case "commodity":
      return `${dir.date} commodity ${dir.currency}`;
    case "note": {
      let line = `${dir.date} note ${dir.account} ${JSON.stringify(dir.comment)}`;
      if (dir.tags) for (const tag of dir.tags) line += ` #${tag}`;
      if (dir.links) for (const link of dir.links) line += ` ^${link}`;
      return line;
    }
    case "document": {
      let line = `${dir.date} document ${dir.account} ${JSON.stringify(dir.path)}`;
      if (dir.tags) for (const tag of dir.tags) line += ` #${tag}`;
      if (dir.links) for (const link of dir.links) line += ` ^${link}`;
      return line;
    }
    case "price":
      return `${dir.date} price ${dir.currency} ${formatAmount(dir.amount, decimalPlaces)} ${dir.targetCurrency}`;
    case "transaction":
      return formatTransaction(dir.data, decimalPlaces, dir.inlineComment);
    case "comment":
      return dir.text;
  }
}

/** Format a complete ledger to beancount text */
export function format(ledger: LedgerData, decimalPlaces: number = 0): string {
  if (ledger.directives.length === 0) {
    return "\n";
  }

  return ledger.directives.map((dir) => {
    const text = formatDirective(dir, decimalPlaces);
    return dir.inlineComment && dir.type !== "transaction" ? text + " " + dir.inlineComment : text;
  }).join("\n") + "\n";
}
