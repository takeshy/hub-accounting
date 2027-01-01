/**
 * Module-level shared state store (pub/sub).
 * Bridges sidebar (LedgerPanel) and main view (MainView) across separate React trees.
 */

import * as React from "react";
import { householdPath, sameYearHousehold, splitId, updateHousehold, type SplitChange } from "./core/shared-expense";
import { ledgerFiscalYear } from "./core/fiscal";
import { parse } from "./core/parser";
import { readLedger, writeLedger } from "./core/document";
import { t, tFormat } from "./i18n";
import { LedgerData, ReportType, AccountingSettings, DEFAULT_SETTINGS, JournalTemplate } from "./types";

export interface StoreState {
  ledger: LedgerData | null;
  fileName: string;
  fileId: string | null;
  loading: boolean;
  saving: boolean;
  activeReport: ReportType;
  settings: AccountingSettings;
  settingsReady: boolean;
  filterDateFrom: string;
  filterDateTo: string;
  filterAccount: string;
  filterQuery: string;
  editingTxnId: string | null;
  copyTxnId: string | null;
  pendingOnly: boolean;
  receiptPath?: string;
  templates: JournalTemplate[];
  householdTemplates: JournalTemplate[];
}

type Listener = (state: StoreState) => void;

const initialState: StoreState = {
  ledger: null,
  fileName: "",
  fileId: null,
  loading: false,
  saving: false,
  activeReport: "dashboard",
  settings: DEFAULT_SETTINGS,
  settingsReady: false,
  filterDateFrom: "",
  filterDateTo: "",
  filterAccount: "",
  filterQuery: "",
  editingTxnId: null,
  copyTxnId: null,
  pendingOnly: false,
  templates: [],
  householdTemplates: [],
};

let state: StoreState = { ...initialState };
const listeners = new Set<Listener>();

export function getState(): StoreState {
  return state;
}

export function setState(partial: Partial<StoreState>): void {
  state = { ...state, ...partial };
  for (const fn of listeners) fn(state);
}

export function subscribe(fn: Listener): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

export interface LedgerDrive {
  readFile(id: string): Promise<string>;
  updateFile(id: string, content: string): Promise<void>;
}

export interface LedgerFiles extends LedgerDrive {
  createFile(name: string, content: string | ArrayBuffer): Promise<{ id: string; name: string }>;
  listFiles(folder?: string): Promise<Array<{ id: string; name: string; mimeType?: string }>>;
  moveFile?(id: string, from: string, to: string): Promise<{ id: string }>;
  deleteFile?(id: string): Promise<void>;
  createTextIfAbsent?(name: string, text: string): Promise<{ id: string; name: string }>;
  rebuildTree?(): Promise<void>;
  searchFiles?(query: string): Promise<Array<{ id: string; name: string; mimeType?: string }>>;
}

export async function findFile(drive: LedgerFiles, path: string) {
  const folder = path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : undefined;
  const files = drive.searchFiles ? await drive.searchFiles(path) : await drive.listFiles(folder);
  return files.find(file => file.name === path);
}

const creatingPaths = new Set<string>();

export async function createLedgerFile(drive: LedgerFiles, path: string, text: string) {
  if (creatingPaths.has(path)) throw new Error(tFormat("file.exists", path));
  creatingPaths.add(path);
  try {
    if (await findFile(drive, path)) throw new Error(tFormat("file.exists", path));
    return await drive.createFile(path, text);
  } finally {
    creatingPaths.delete(path);
  }
}

let selection = 0;
let source: ReturnType<typeof readLedger> | undefined;
let activeDrive: LedgerDrive | null = null;

export function closeLedger(): void {
  ++selection;
  activeDrive = null;
  source = undefined;
  setState({ ledger: null, fileId: null, fileName: "", loading: false, editingTxnId: null, copyTxnId: null, pendingOnly: false, receiptPath: undefined });
}

export async function openLedger(drive: LedgerDrive, id: string, name: string, content?: string): Promise<void> {
  if (activeDrive === drive && state.fileId === id && state.ledger && content !== undefined && content === source?.text) return;
  const request = ++selection;
  const changed = state.fileId !== id || activeDrive !== drive;
  const previous = changed ? null : state.ledger;
  setState({
    fileId: id, fileName: name, loading: true, ledger: previous, editingTxnId: null,
    ...(changed ? { copyTxnId: null, pendingOnly: false, filterDateFrom: "", filterDateTo: "", filterAccount: "", filterQuery: "" } : {}) });
  try {
    const text = content ?? await drive.readFile(id);
    if (request !== selection) return;
    if (!previous || source?.text !== text) source = readLedger(text);
    const ledger = source.ledger;
    activeDrive = drive;
    setState({ ledger, loading: false });
  } catch (error) {
    if (request !== selection) return;
    activeDrive = null;
    source = undefined;
    setState({ ledger: null, loading: false });
    throw error;
  }
}

export function useSelectedLedger(drive: LedgerDrive, id?: string, name?: string, content?: string): void {
  React.useEffect(() => {
    if (id && name && /\.(bean|beancount|ledger)$/i.test(name)) {
      // Hosts can render a new file ID before delivering its matching content.
      // Read by ID so even an empty file is bound to the correct save target.
      void openLedger(drive, id, name).catch(showError);
    }
  }, [drive, id, name, content]);
}

export function showError(error: unknown): void {
  alert(error instanceof Error ? error.message : String(error));
}

export function assertReadable(ledger: LedgerData | null): void {
  const issues = ledger?.errors.filter(error => error.line !== undefined) ?? [];
  const unsupported = issues.find(error => error.severity === "error") ?? issues[0];
  if (unsupported?.line !== undefined) throw new Error(tFormat("file.parseError", unsupported.line) + " " + unsupported.message);
}

export function validLedgerPath(path: string) {
  return /\.(beancount|bean|ledger)$/i.test(path) && !/[\\:\p{Cc}]/u.test(path) &&
    path.split("/").every(part => part && !part.startsWith("."));
}

function ledgerFiles(drive: LedgerDrive): LedgerFiles {
  if (!("listFiles" in drive && typeof drive.listFiles === "function" &&
        "createFile" in drive && typeof drive.createFile === "function")) throw new Error(t("file.changed"));
  return drive as LedgerFiles;
}

async function prepareHousehold(drive: LedgerFiles, previous: LedgerData, change: SplitChange, path: string) {
  const oldPath = householdPath(change.before);
  const id = splitId(change.after ?? change.before);
  const { fileName, fileId, settings } = state;
  if (!validLedgerPath(path) || path === fileName || !id ||
      previous.transactions.filter(t => splitId(t) === id).length !== (splitId(change.before) ? 1 : 0) ||
      (oldPath && change.after && (!householdPath(change.after) ||
        (oldPath !== path && await findFile(drive, oldPath))))) throw new Error(t("split.conflict"));
  const files = drive.searchFiles ? await drive.searchFiles(path) : await drive.listFiles();
  const matches = files.filter(file => file.name === path);
  if (matches.length !== 1 || matches[0].id === fileId) throw new Error(t("split.target"));
  const file = matches[0];
  const home = readLedger(await drive.readFile(file.id));
  const month = settings.fiscalYearStartMonth;
  if (!sameYearHousehold(home.ledger, path, ledgerFiscalYear(fileName, previous, month), month)) throw new Error(t("split.target"));
  assertReadable(home.ledger);
  const next = updateHousehold(home.ledger, change);
  const text = writeLedger(home, next, settings.decimalPlaces);
  const parsed = parse(text);
  if (parsed.directives.length !== next.directives.length || parsed.errors.some(e => e.severity === "error")) {
    throw new Error(t("file.additionalSyntax"));
  }
  return {
    write: async () => {
      if (await drive.readFile(file.id) !== home.text || state.ledger !== previous) throw new Error(t("file.changed"));
      await drive.updateFile(file.id, text);
    },
    rollback: async () => {
      try {
        if (await drive.readFile(file.id) !== text) throw new Error();
        await drive.updateFile(file.id, home.text);
      } catch { throw new Error(tFormat("split.rollback", path)); }
    },
  };
}

export async function saveLedger(previous: LedgerData, updated: LedgerData, change?: SplitChange): Promise<void> {
  const { fileId, ledger, settings } = state;
  const drive = activeDrive;
  const original = source;
  if (!drive || !fileId || original?.ledger !== previous || ledger !== previous || state.saving || state.loading) {
    throw new Error(t("file.changed"));
  }
  // Standalone unknown directives stay in the gaps between parsed entries.
  // Refuse malformed postings and files with no recognized ledger content.
  if (!ledger.directives.length || ledger.errors.some(e => e.line !== undefined && e.severity === "error")) assertReadable(ledger);
  const text = writeLedger(original, updated, settings.decimalPlaces);
  const spans: typeof original.spans = [];
  const parsed = parse(text, spans);
  if (parsed.directives.length !== updated.directives.length || parsed.errors.some(e => e.severity === "error")) {
    throw new Error(t("file.additionalSyntax"));
  }
  setState({ saving: true });
  try {
    const path = householdPath(change?.after) || householdPath(change?.before);
    const paired = path && change ? await prepareHousehold(ledgerFiles(drive), previous, change, path) : undefined;
    const verify = async () => {
      if (await drive.readFile(fileId) !== original.text || source !== original || state.loading) throw new Error(t("file.changed"));
    };
    if (paired) {
      await verify();
      await paired.write();
    }
    try {
      await verify();
      await drive.updateFile(fileId, text);
    } catch (error) {
      await paired?.rollback();
      throw error;
    }
    if (state.fileId === fileId && state.ledger === previous) {
      // Keep the form and report transaction IDs stable across local saves.
      source = { text, spans, ledger: updated };
      setState({ ledger: updated });
    }
  } finally {
    setState({ saving: false });
  }
}

export function displayDate(date: string): string {
  return dateFormatter(state.settings.dateFormat)(date);
}

/** React hook - subscribes to store changes. */
export function useStore(): StoreState {
  return React.useSyncExternalStore(subscribe, getState, getState);
}

/** For mounted report and entry children that require an open file. */
export function useBook() {
  const state = useStore();
  const { ledger, settings } = state;
  if (!ledger || !activeDrive) throw new Error(t("file.changed"));
  return { ...state, ledger, drive: ledgerFiles(activeDrive),
    settings: { ...settings, defaultCurrency: ledger.options.operating_currency || settings.defaultCurrency } };
}
export function dateFormatter(format: AccountingSettings["dateFormat"]) {
  return (date: string) => {
    if (format === "yyyy-MM-dd") return date;
    const [year, month, day] = date.split("-");
    return format === "dd/MM/yyyy" ? [day, month, year].join("/") : [month, day, year].join("/");
  };
}
