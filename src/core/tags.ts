// Beancount accepts ASCII tag tokens. Store the original labels next to them
// in a comment, so a plain ledger is sufficient to restore the display names.
const native = /^[\w./-]+$/;
const labelPrefix = "; accounting-tags: ";

export const validTag = (name: string) => /^[\p{L}\p{M}\p{N}_./-]+$/u.test(name);
export const validLink = (name: string) => native.test(name);

export function tagToken(label: string) {
  if (native.test(label)) return label;
  return "ac-u-" + Array.from(label, c => c.codePointAt(0)!.toString(16)).join("-");
}

export function formatMarkers(tags: string[] = [], links: string[] = [], comment?: string) {
  const labels = tags.filter(tag => !native.test(tag));
  const tokens = tags.map(tagToken);
  if (new Set(tokens).size !== new Set(tags).size) throw new Error("Conflicting Beancount tag names");
  const parts = [...tokens.map(token => "#" + token), ...links.map(link => "^" + link)];
  if (comment) parts.push(comment);
  if (labels.length) parts.push(labelPrefix + labels.map(label => "#" + label).join(" "));
  return parts.length ? " " + parts.join(" ") : "";
}

export function readMarkers(remainder: string, comment = "") {
  const tags = Array.from(remainder.matchAll(/#([\w./-]+)/g), m => m[1]);
  const links = Array.from(remainder.matchAll(/\^([\w./-]+)/g), m => m[1]);
  const start = comment.lastIndexOf(labelPrefix);
  if (start >= 0) {
    const labels = comment.slice(start + labelPrefix.length).split(" ");
    const names = new Map<string, string>();
    for (const marker of labels) {
      const name = marker.slice(1);
      if (!marker.startsWith("#") || !validTag(name) || native.test(name)) break;
      names.set(tagToken(name), name);
    }
    // Leave lookalike comments and ordinary ASCII tags untouched.
    if (names.size === labels.length && [...names.keys()].every(token => tags.includes(token))) {
      return { tags: tags.map(tag => names.get(tag) ?? tag), links, comment: comment.slice(0, start).trimEnd() };
    }
  }
  return { tags, links, comment };
}

export function normalizeMarker(token: string) {
  return token.replace(/^＃/, "#").replace(/^＾/, "^");
}

// Replace only the token at the caret. A blank token starts a new tag.
export function markerCompletion(value: string, caret: number | null, tags: string[], links: string[]) {
  // An untouched edit form may already contain several tags. A chip adds one.
  if (caret === null) {
    if (/\S$/.test(value)) value += " ";
    caret = value.length;
  }
  const start = value.slice(0, caret).search(/\S*$/);
  const end = caret === start ? caret : caret + (value.slice(caret).match(/^\S*/)?.[0].length ?? 0);
  const token = normalizeMarker(value.slice(start, caret));
  const prefix = token.startsWith("^") ? "^" : "#";
  const query = token.replace(/^[#^]/, "").toLowerCase();
  const used = new Set((value.slice(0, start) + " " + value.slice(end)).split(/\s+/).map(normalizeMarker));
  const options = (prefix === "#" ? tags : links)
    .filter(label => label.toLowerCase().startsWith(query) && !used.has(prefix + label) && prefix + label !== token)
    .slice(0, 8).map(name => prefix + name);
  return { options, insert: (marker: string) => {
    const before = value.slice(0, start) + marker + " ";
    return { value: before + value.slice(end).trimStart(), caret: before.length };
  } };
}
