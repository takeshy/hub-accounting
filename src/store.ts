/**
 * Module-level shared state store (pub/sub).
 * Bridges sidebar (LedgerPanel) and main view (MainView) across separate React trees.
 */

import * as React from "react";
import { parse } from "./core/parser";
import { format } from "./core/formatter";
import { refreshErrors } from "./core/ledger";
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
let sourceText = "";
let activeDrive: LedgerDrive | null = null;

export function closeLedger(): void {
  ++selection;
  activeDrive = null;
  sourceText = "";
  setState({ ledger: null, fileId: null, fileName: "", loading: false, editingTxnId: null, copyTxnId: null, pendingOnly: false, receiptPath: undefined });
}

export async function openLedger(drive: LedgerDrive, id: string, name: string, content?: string): Promise<void> {
  if (activeDrive === drive && state.fileId === id && state.ledger && content === sourceText) return;
  const request = ++selection;
  const changed = state.fileId !== id || activeDrive !== drive;
  const previous = changed ? null : state.ledger;
  setState({
    fileId: id, fileName: name, loading: true, ledger: previous, editingTxnId: null,
    ...(changed ? { copyTxnId: null, pendingOnly: false, filterDateFrom: "", filterDateTo: "", filterAccount: "", filterQuery: "" } : {}) });
  try {
    const text = content ?? await drive.readFile(id);
    if (request !== selection) return;
    const ledger = previous && text === sourceText ? previous : refreshErrors(parse(text));
    sourceText = text;
    activeDrive = drive;
    setState({ ledger, loading: false });
  } catch (error) {
    if (request !== selection) return;
    activeDrive = null;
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
  const unsupported = ledger?.errors.find((error) => error.line !== undefined);
  if (unsupported?.line !== undefined) throw new Error(tFormat("file.parseError", unsupported.line) + " " + unsupported.message);
}

export async function saveLedger(previous: LedgerData, updated: LedgerData): Promise<void> {
  const { fileId, ledger, settings } = state;
  const drive = activeDrive;
  if (!drive || !fileId || ledger !== previous || state.saving || state.loading) throw new Error(t("file.changed"));
  assertReadable(ledger);
  const original = sourceText;
  const text = format(updated, settings.decimalPlaces);
  setState({ saving: true });
  try {
    if (await drive.readFile(fileId) !== original) throw new Error(t("file.changed"));
    await drive.updateFile(fileId, text);
    if (state.fileId === fileId && state.ledger === previous) {
      sourceText = text;
      setState({ ledger: updated });
    }
  } finally {
    setState({ saving: false });
  }
}

export function displayDate(date: string): string {
  const pattern = state.settings.dateFormat;
  if (pattern === "yyyy-MM-dd") return date;
  const [year, month, day] = date.split("-");
  return pattern === "dd/MM/yyyy" ? [day, month, year].join("/") : [month, day, year].join("/");
}

/** React hook - subscribes to store changes. */
export function useStore(): StoreState {
  return React.useSyncExternalStore(subscribe, getState, getState);
}
