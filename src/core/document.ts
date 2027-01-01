import { t } from "../i18n";
import Big from "big.js";
import { Directive, LedgerData } from "../types";
import { parse } from "./parser";
import { refreshErrors } from "./ledger";
import { formatDirective } from "./formatter";

// The form supports a subset of Beancount. Keep the original source for all
// untouched directives and for gaps (including unknown directives and comments).
export function readLedger(text: string) {
  const spans: { start: number; end: number }[] = [];
  const ledger = refreshErrors(parse(text, spans));
  return { text, spans, ledger };
}

function tokens(text: string) {
  return (text.match(/"(?:\\.|[^"\\])*"|[^\s]+/g) ?? []).map(token =>
    /^[+-]?(?:\d+(?:,\d{3})*(?:\.\d*)?|\.\d+)$/.test(token) ? new Big(token.replace(/,/g, "").replace(/^\+/, "")).toFixed() : token
  );
}

export function writeLedger(doc: ReturnType<typeof readLedger>, next: LedgerData, decimals: number) {
  const lines = doc.text.split("\n");
  const eol = doc.text.includes("\r\n") ? "\r\n" : "\n";
  const old = doc.ledger.directives;
  // Form operations preserve directive order, append new items, or delete a transaction.
  const remaining = new Set(next.transactions.map(txn => txn.id));
  let cursor = 0;
  let output = "";
  let index = 0;
  function replacement(before: Directive, after: Directive | undefined, raw: string) {
    if (before === after) return raw;
    const previous = formatDirective(before, decimals);
    const value = after && formatDirective(after, decimals);
    if (value === previous) return raw;
    // Moving an opening date must preserve spacing, currencies and inline comments verbatim.
    if (before.type === "open" && after?.type === "open" && previous.slice(10) === value?.slice(10)
        && raw.trimStart().startsWith(before.date)) {
      return raw.replace(before.date, after.date);
    }
    if (JSON.stringify(tokens(raw)) !== JSON.stringify(tokens(previous))) {
      throw new Error(t("file.additionalSyntax"));
    }
    return value === undefined ? "" : value.replace(/\n/g, eol) + (raw.endsWith("\n") ? eol : "");
  }
  for (const [i, before] of old.entries()) {
    const { start, end } = doc.spans[i];
    for (; cursor < start; cursor++) output += lines[cursor] + "\n";
    let raw = lines.slice(start, end).join("\n");
    if (end < lines.length) raw += "\n";
    const deleted = before.type === "transaction" && !remaining.has(before.data.id);
    const after = deleted ? undefined : next.directives[index++];
    if (!deleted && (!after || before.type !== after.type ||
        (before.type === "transaction" && after.type === "transaction" && before.data.id !== after.data.id))) {
      throw new Error(t("file.changed"));
    }
    output += replacement(before, after, raw);
    cursor = end;
  }
  output += lines.slice(cursor).join("\n");
  for (const directive of next.directives.slice(index)) {
    if (output && !output.endsWith("\n")) output += eol;
    output += formatDirective(directive, decimals).replace(/\n/g, eol) + eol;
  }
  return output;
}
