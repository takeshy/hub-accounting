/**
 * Beancount format parser.
 * Parses plain-text beancount files into structured directives.
 */

import {
  Directive,
  Transaction,
  Posting,
  TxnFlag,
  LedgerData,
  Account,
  LedgerError,
  MetadataEntry,
  TransactionMetadataEntry,
  ACCOUNT_TYPES,
  AccountType,
  TaxCategory,
  TAX_CATEGORIES,
} from "../types";
import { uid } from "../format";

/** Extract account type from full account name */
function accountType(name: string): AccountType | null {
  const prefix = name.split(":")[0];
  return ACCOUNT_TYPES.includes(prefix as AccountType) ? (prefix as AccountType) : null;
}

/** Split a trailing comment without treating semicolons inside strings as comments. */
function splitComment(line: string): [string, string?] {
  const suffix = line.match(/^(?:[^";]|"(?:\\.|[^"\\])*")*(;.*)$/)?.[1];
  return suffix ? [line.slice(0, -suffix.length).trimEnd(), suffix] : [line];
}

function unquote(value: string): string {
  return value.replace(/\\(["\\nrt])/g, (_, char: string) =>
    ({ n: "\n", r: "\r", t: "\t" } as Record<string, string>)[char] ?? char);
}

/** Parse a beancount-format string into LedgerData */
export function parse(text: string): LedgerData {
  const lines = text.split("\n");
  const directives: Directive[] = [];
  const errors: LedgerError[] = [];
  const options: Record<string, string> = {};
  const accountsMap = new Map<string, Account>();
  const transactions: Transaction[] = [];

  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    const [trimmed, inlineComment] = splitComment(line.trim());
    const push = (dir: Directive) => directives.push(inlineComment ? { ...dir, inlineComment } : dir);

    // Skip empty lines
    if (trimmed === "") {
      if (inlineComment) directives.push({ type: "comment", text: line });
      i++;
      continue;
    }

    // Comment lines
    if (trimmed.startsWith(";") || trimmed.startsWith("*")) {
      push({ type: "comment", text: trimmed });
      i++;
      continue;
    }

    // Option directive
    const optionMatch = trimmed.match(/^option\s+"((?:\\.|[^"\\])+)"\s+"((?:\\.|[^"\\])*)"$/);
    if (optionMatch) {
      options[unquote(optionMatch[1])] = unquote(optionMatch[2]);
      push({ type: "option", key: unquote(optionMatch[1]), value: unquote(optionMatch[2]) });
      i++;
      continue;
    }

    // Include directive
    const includeMatch = trimmed.match(/^include\s+"((?:\\.|[^"\\])+)"$/);
    if (includeMatch) {
      push({ type: "include", path: unquote(includeMatch[1]) });
      i++;
      continue;
    }

    // Date-prefixed directives
    const dateMatch = trimmed.match(/^(\d{4}-\d{2}-\d{2})\s+(.*)$/);
    if (dateMatch) {
      const date = dateMatch[1];
      const rest = dateMatch[2];
      if (!Number.isFinite(Date.parse(date)) || new Date(date).toISOString().slice(0, 10) !== date) {
        errors.push({ line: i + 1, message: `Invalid date: ${date}`, severity: "error" });
        i++;
        continue;
      }


      // Open directive
      const openMatch = rest.match(/^open\s+([\p{L}\p{N}_:-]+)(?:\s+([\w.-]+(?:\s*,\s*[\w.-]+)*))?$/u);
      if (openMatch) {
        const accName = openMatch[1];
        const currencies = openMatch[2] ? openMatch[2].split(/[,\s]+/).filter(Boolean) : [];
        const type = accountType(accName);
        if (type) {
          const account: Account = { name: accName, type, openDate: date, currencies };
          accountsMap.set(accName, account);
          push({ type: "open", date, account: accName, currencies });
        } else {
          errors.push({ line: i + 1, message: `Invalid account type: ${accName}`, severity: "error" });
        }
        i++;
        continue;
      }

      // Close directive
      const closeMatch = rest.match(/^close\s+([\p{L}\p{N}_:-]+)$/u);
      if (closeMatch) {
        const accName = closeMatch[1];
        const existing = accountsMap.get(accName);
        if (existing) {
          existing.closeDate = date;
        }
        push({ type: "close", date, account: accName });
        i++;
        continue;
      }

      // Balance directive
      const balanceMatch = rest.match(/^balance\s+([\p{L}\p{N}_:-]+)\s+([+-]?(?:\d+(?:,\d{3})*(?:\.\d*)?|\.\d+))\s+(\w+)$/u);
      if (balanceMatch) {
        push({
          type: "balance",
          date,
          account: balanceMatch[1],
          amount: parseAmount(balanceMatch[2]),
          currency: balanceMatch[3],
        });
        i++;
        continue;
      }

      // Pad directive
      const padMatch = rest.match(/^pad\s+([\p{L}\p{N}_:-]+)\s+([\p{L}\p{N}_:-]+)$/u);
      if (padMatch) {
        push({
          type: "pad",
          date,
          account: padMatch[1],
          padAccount: padMatch[2],
        });
        i++;
        continue;
      }

      // Commodity directive
      const commodityMatch = rest.match(/^commodity\s+(\w+)$/);
      if (commodityMatch) {
        push({ type: "commodity", date, currency: commodityMatch[1] });
        i++;
        continue;
      }

      // Note directive
      const noteMatch = rest.match(/^note\s+([\p{L}\p{N}_:-]+)\s+"((?:\\.|[^"\\])*)"(.*)$/u);
      if (noteMatch) {
        const tags: string[] = [];
        const links: string[] = [];
        const remainder = noteMatch[3];
        const tagMatches = remainder.matchAll(/#([\w.-]+)/g);
        for (const m of tagMatches) tags.push(m[1]);
        const linkMatches = remainder.matchAll(/\^([\w.-]+)/g);
        for (const m of linkMatches) links.push(m[1]);
        push({
          type: "note",
          date,
          account: noteMatch[1],
          comment: unquote(noteMatch[2]),
          ...(tags.length > 0 ? { tags } : {}),
          ...(links.length > 0 ? { links } : {}),
        });
        i++;
        continue;
      }

      // Document directive
      const documentMatch = rest.match(/^document\s+([\p{L}\p{N}_:-]+)\s+"((?:\\.|[^"\\])*)"(.*)$/u);
      if (documentMatch) {
        const tags: string[] = [];
        const links: string[] = [];
        const remainder = documentMatch[3];
        const tagMatches = remainder.matchAll(/#([\w.-]+)/g);
        for (const m of tagMatches) tags.push(m[1]);
        const linkMatches = remainder.matchAll(/\^([\w.-]+)/g);
        for (const m of linkMatches) links.push(m[1]);
        push({
          type: "document",
          date,
          account: documentMatch[1],
          path: unquote(documentMatch[2]),
          ...(tags.length > 0 ? { tags } : {}),
          ...(links.length > 0 ? { links } : {}),
        });
        i++;
        continue;
      }

      // Price directive
      const priceMatch = rest.match(/^price\s+(\w+)\s+([+-]?(?:\d+(?:,\d{3})*(?:\.\d*)?|\.\d+))\s+(\w+)$/);
      if (priceMatch) {
        push({
          type: "price",
          date,
          currency: priceMatch[1],
          amount: parseAmount(priceMatch[2]),
          targetCurrency: priceMatch[3],
        });
        i++;
        continue;
      }

      // Transaction directive
      const txnMatch = rest.match(/^([*!]|txn)\s*(.*)/);
      if (txnMatch) {
        const flag: TxnFlag = txnMatch[1] === "!" ? "!" : "*";
        const metaPart = txnMatch[2].trim();

        // Parse payee and narration
        let payee: string | undefined;
        let narration = "";
        const twoStringMatch = metaPart.match(/^"((?:\\.|[^"\\])*)"\s+"((?:\\.|[^"\\])*)"(.*)$/);
        const oneStringMatch = metaPart.match(/^"((?:\\.|[^"\\])*)"(.*)$/);

        if (twoStringMatch) {
          payee = unquote(twoStringMatch[1]);
          narration = unquote(twoStringMatch[2]);
          // Parse tags and links from remainder
        } else if (oneStringMatch) {
          narration = unquote(oneStringMatch[1]);
        } else {
          narration = metaPart;
        }

        // Extract tags and links from remainder after quoted strings only
        const tags: string[] = [];
        const links: string[] = [];
        let remainder = metaPart;
        if (twoStringMatch) {
          remainder = twoStringMatch[3];
        } else if (oneStringMatch) {
          remainder = oneStringMatch[2];
        }
        const tagMatches = remainder.matchAll(/#([\w.-]+)/g);
        for (const m of tagMatches) tags.push(m[1]);
        const linkMatches = remainder.matchAll(/\^([\w.-]+)/g);
        for (const m of linkMatches) links.push(m[1]);

        // Parse postings and metadata (indented lines following the transaction header)
        // Metadata before any posting is transaction-level; after a posting it belongs to that posting.
        const postings: Posting[] = [];
        const comments: NonNullable<Transaction["comments"]> = [];
        const txnMeta: TransactionMetadataEntry[] = [];
        i++;
        while (i < lines.length) {
          const postingLine = lines[i];
          // Posting lines must be indented
          if (!postingLine.match(/^\s+\S/)) break;
          const [pt, comment] = splitComment(postingLine.trim());
          const indent = postingLine.match(/^\s*/)?.[0].length || 0;
          // Capture metadata lines (key: value)
          if (!pt && comment) {
            comments.push({ postingIndex: postings.length, text: postingLine });
            i++;
            continue;
          }
          const metaMatch = pt.match(/^([\w.-]+):\s+(.*)$/);
          if (metaMatch) {
            const entry: MetadataEntry = [metaMatch[1], metaMatch[2] + (comment ? " " + comment : "")];
            if (indent >= 4 && postings.length > 0) {
              // Deeper indentation belongs to the most recent posting.
              const last = postings[postings.length - 1];
              if (!last.metadata) last.metadata = [];
              last.metadata.push(entry);
            } else {
              // Two-space indentation is transaction-level metadata regardless of position.
              txnMeta.push({ entry, postingIndex: postings.length });
            }
            i++;
            continue;
          }

          const postingMatch = pt.match(/^([\p{L}\p{N}_:-]+)(?:\s+([+-]?(?:\d+(?:,\d{3})*(?:\.\d*)?|\.\d+))\s+(\w+))?$/u);
          if (postingMatch) {
            postings.push({
              account: postingMatch[1],
              amount: postingMatch[2] !== undefined ? parseAmount(postingMatch[2]) : null,
              currency: postingMatch[3] || "",
              ...(comment ? { comment } : {}),
            });
          } else {
            errors.push({ line: i + 1, message: `Invalid posting: ${pt}`, severity: "error" });
          }
          i++;
        }

        // Extract tax-category metadata into typed field
        for (const p of postings) {
          if (p.metadata) {
            const taxIdx = p.metadata.findIndex(([k]) => k === "tax-category");
            if (taxIdx !== -1) {
              const value = p.metadata[taxIdx][1];
              if (TAX_CATEGORIES.includes(value as TaxCategory)) {
                p.taxCategory = value as TaxCategory;
                p.metadata.splice(taxIdx, 1);
                if (p.metadata.length === 0) p.metadata = undefined;
              }
            }
          }
        }

        const txn: Transaction = {
          id: uid(),
          date,
          flag,
          payee,
          narration,
          postings,
          tags,
          links,
          ...(comments.length ? { comments } : {}),
          ...(txnMeta.length > 0 ? { metadata: txnMeta } : {}),
        };
        transactions.push(txn);
        push({ type: "transaction", data: txn });
        continue;
      }

      // Unknown date-prefixed directive
      errors.push({ line: i + 1, message: `Unknown directive: ${trimmed}`, severity: "warning" });
      i++;
      continue;
    }

    // Unknown line
    if (trimmed.length > 0 && !trimmed.startsWith(";")) {
      errors.push({ line: i + 1, message: `Unrecognized line: ${trimmed}`, severity: "warning" });
    }
    i++;
  }

  return {
    directives,
    options,
    accounts: Array.from(accountsMap.values()),
    transactions,
    errors,
  };
}

/** Parse a number string, handling comma-separated formats */
function parseAmount(s: string): number {
  // Remove commas used as thousand separators
  const cleaned = s.replace(/,/g, "");
  return Number(cleaned) || 0;
}
