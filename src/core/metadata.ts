import { TransactionMetadataEntry } from "../types";
import { normalizeMarker, tagToken, validLink, validTag } from "./tags";

type Metadata = TransactionMetadataEntry[] | undefined;

/** Split a trailing comment without treating semicolons inside strings as comments. */
export function splitComment(line: string): [string, string?] {
  const suffix = line.match(/^(?:[^";]|"(?:\\.|[^"\\])*")*(;.*)$/)?.[1];
  return suffix ? [line.slice(0, -suffix.length).trimEnd(), suffix] : [line];
}

// Keep arbitrary Beancount metadata as source tokens. Only decode string fields
// that are exposed as plain text in the journal and the entry form.
export function stringValue(token: string): string {
  try {
    const value: unknown = JSON.parse(token);
    if (typeof value === "string") return value;
  } catch { /* Not a quoted string. */ }
  return token;
}

export function getTxnMeta(metadata: Metadata, key: string): string {
  const item = metadata?.find(m => m.entry[0] === key);
  return item ? stringValue(splitComment(item.entry[1])[0]) : "";
}

export function mergeTransactionMetadata(metadata: Metadata, note: string, document: string): Metadata {
  const next = [...(metadata ?? [])];
  for (const [key, value] of Object.entries({ note, document })) {
    if (getTxnMeta(metadata, key) === value) continue;
    const index = next.findIndex(m => m.entry[0] === key);
    if (!value.trim()) {
      if (index >= 0) next.splice(index, 1);
    } else {
      const comment = index >= 0 ? splitComment(next[index].entry[1])[1] : undefined;
      const entry: TransactionMetadataEntry = {
        entry: [key, JSON.stringify(value.trim()) + (comment ? " " + comment : "")],
        postingIndex: next[index]?.postingIndex ?? 0,
      };
      if (index >= 0) next[index] = entry;
      else next.push(entry);
    }
  }
  return next.length ? next : undefined;
}

export function parseTagsAndLinks(input: string) {
  const tags = new Set<string>();
  const links = new Set<string>();
  for (const token of input.trim().split(/\s+/).filter(Boolean).map(normalizeMarker)) {
    const name = token.slice(1);
    if (token.startsWith("#") && validTag(name)) tags.add(name);
    else if (token.startsWith("^") && validLink(name)) links.add(name);
    else return null;
  }
  if (new Set([...tags].map(tagToken)).size !== tags.size) return null;
  return { tags: [...tags], links: [...links] };
}
