import { taxNotePaths } from "./core/rule-entry";
import type { LedgerFiles } from "./store";
import { loadRuleBook, subjectConcepts } from "./core/rule-check";

export interface RuleHost {
  drive: LedgerFiles;
  storage: {
    get(key: string): Promise<unknown>;
    set(key: string, value: unknown): Promise<void>;
  };
  assets?: { fetch(name: string): Promise<ArrayBuffer> };
  selectFile?(id: string, name: string, mimeType?: string): void;
}

export type WorkspaceFile = { id: string; name: string; mimeType?: string };

function publicPath(path: string) {
  return !/^(?:secrets\/|settings\.json$|_?encrypted-auth\.json$|_sync-meta\.json$)/i.test(path)
    && !/[\\:*?"<>|\p{Cc}]/u.test(path)
    && path.split("/").every(part => part && !part.startsWith(".") && part !== "node_modules");
}

export const suggested = (path: string) =>
  Object.values(taxNotePaths).includes(path) || /\.jsonld$|(?:^|[/.])ontology\.(?:md|json)$|(?:^|\/)ontologies\//i.test(path);

/** Web search covers nested folders without the listFiles limit. Desktop lists the whole workspace. */
export async function ontologyCandidates(drive: LedgerFiles) {
  const files = drive.searchFiles ? await drive.searchFiles("") : await drive.listFiles();
  return files.filter(f => /\.(md|jsonld|json)$/i.test(f.name) && publicPath(f.name))
    .sort((a, b) => Number(suggested(b.name)) - Number(suggested(a.name)) || a.name.localeCompare(b.name));
}

function frontmatter(text: string) {
  return /^\uFEFF?---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/.exec(text)?.[1] ?? "";
}

// Plugin APIs lack a metadata index. Only inspect note contents on explicit request.
export async function findOntologyDocuments(drive: LedgerFiles, files: WorkspaceFile[], signal: AbortSignal) {
  const matches: WorkspaceFile[] = [];
  for (let start = 0; start < files.length && !signal.aborted; start += 8) {
    const batch = await Promise.all(files.slice(start, start + 8).map(async file => {
      if (suggested(file.name)) return file;
      if (!/\.md$/i.test(file.name)) return;
      const text = await drive.readFile(file.id).catch(() => "");
      if (/^type:[ \t]*["']?Ontology["']?[ \t]*(?:#.*)?$/im.test(frontmatter(text))) return file;
    }));
    for (const match of batch) if (match) matches.push(match);
  }
  return matches;
}

export async function readRuleBook(drive: LedgerFiles, file: WorkspaceFile, lang: string) {
  let text = await drive.readFile(file.id);
  // Drive can store standalone JSON-LD as binary, returning its base64 content.
  if (/\.json(?:ld)?$/i.test(file.name) && !text.trimStart().startsWith("{") && /^[A-Za-z0-9+/=\s]+$/.test(text)) {
    try {
      text = new TextDecoder("utf-8", { fatal: true }).decode(Uint8Array.from(atob(text), c => c.charCodeAt(0)));
    } catch { /* Let the reader report invalid data. */ }
  }
  const schema = loadRuleBook(text, lang);
  const subjects = subjectConcepts(schema);
  if (!subjects.length) throw new Error(lang === "ja"
    ? "入力フォームで判定できるルールがありません。" : "This ontology has no rules with supported input fields.");
  const review = /^stale_after:[ \t]*["']?(\d{4}-\d\d-\d\d)["']?[ \t]*(?:#.*)?$/m.exec(frontmatter(text))?.[1];
  return { file, schema, subjects, review };
}

/** A leading slash is relative to the bundle. Plain paths can refer to workspace notes. */
export async function sourceFile(drive: LedgerFiles, document: string, resource: string) {
  const name = resource.replace(/^\/+/, "");
  if (!publicPath(name) || resource.startsWith("//")) return;
  const folder = document.slice(0, document.lastIndexOf("/") + 1);
  const files = drive.searchFiles ? await drive.searchFiles(name) : await drive.listFiles();
  const path = folder + name;
  return (!resource.startsWith("/") ? files.find(file => file.name === name) : undefined)
    ?? files.find(file => file.name === path);
}
