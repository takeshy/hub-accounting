/**
 * LedgerPanel - Sidebar component for transaction entry and account management.
 */

import { advanceOpeningDates, openingReview } from "../core/opening-dates";
import { OpeningDates } from "./OpeningDates";
import { DecisionSuggestion, useDecisionModels } from "./DecisionSuggestion";
import { DeleteTransaction } from "./DeleteTransaction";
import { decisionClient, type DecisionsAPI } from "../ai/decisions";
import { useLedgerFile } from "./useLedgerFile";
import { SplitForm } from "./SplitForm";
import {
  activeYenAccounts, allocateExpense, canEditSplit, contribution, draw, householdCategory, householdPath, householdEntry,
  mirrorId, readSplit, sameYearHousehold, splitId, type SplitDraft, type SplitChange,
} from "../core/shared-expense";
import { Guide } from "../guide/Guide";
import { percentToBasisPoints, type RuleEntry, ruleEntry, taxSuggestion } from "../core/rule-entry";
import type { RuleHost } from "../ontology";
import { RuleTools } from "./RuleCheckModal";
import * as React from "react";
import { t, tFormat, tAccount } from "../i18n";
import { useLanguage } from "./useLanguage";
import {
  assertReadable, validLedgerPath, closeLedger, createLedgerFile, displayDate, getState,
  openLedger, saveLedger, setState, showError, useSelectedLedger, useStore,
} from "../store";
import {
  Transaction,
  Posting,
  Account,
  AccountType,
  ACCOUNT_TYPES,
  LedgerData,
  BalanceDirective,
  LedgerError,
  TaxCategory,
  JournalTemplate,
  TemplatePosting,
  TAX_CATEGORIES,
} from "../types";
import { getTxnMeta, mergeTransactionMetadata, parseTagsAndLinks } from "../core/metadata";
import { householdKind, canSaveOccurrence, formPostings, monthlyDrafts, occurrenceKey, possibleDuplicate, remainingAmount, scheduleKey, withSchedule } from "../core/workflows";
import { mergeRules, type BankRule } from "../core/suggestions";
import { matchesReceiptTotal, requestDraft, type Draft, type DraftField, type JournalModel, type AiAttachment } from "../ai/journal";
import { amountFields, decimalAmount } from "../core/amount";
import { ReceiptPreview, receiptEvents } from "./ReceiptPreview";
import { duplicateReceiptMessage, receiptDuplicate, formats, MAX_RECEIPT_BYTES, readReceiptFile, receiptMime, saveReceipt, savePickedReceipt, type Attachment } from "../receipts";
import { AttachmentField } from "./AttachmentField";
import { Icon } from "./Icon";
import { formatReceiptTotal, currencyLabel, localDate } from "../format";
import { format, formatLedgerAmount } from "../core/formatter";
import {
  addTransaction,
  updateTransaction,
  addAccount,
  addBalanceDirective,
  createEmptyLedger,
  isBalanced,
  updateBalanceDirective,
  isHousehold,
  autoBalance,
} from "../core/ledger";
import { exportFreeeCSV } from "../core/csv";
import { exportToGoogleSheets, SheetsAPI } from "../core/sheets";
import { ledgerFiscalYear, getFiscalYear, getFiscalYearFileName, getFiscalYearRange, carryForward } from "../core/fiscal";
import { CsvImportDialog } from "./CsvImportDialog";
import { householdTemplates, getDefaultTemplates, buildPostings, parseArgs } from "../core/templates";
import { AutocompleteInput } from "./AutocompleteInput";
import { MarkerField } from "./MarkerField";
import { foodLabel, foodLabels, isFood, postingTag, receiptTags, withPostingTag } from "../core/posting-tags";
import { RenameDialog } from "./RenameDialog";
import { collectPayees, collectNarrations } from "../core/completion";
import { isValidAccountName, RenameTarget } from "../core/rename";
import { formatLedgerErrorMessage } from "../core/diagnostics";

interface PluginAPI extends RuleHost {
  sheets?: SheetsAPI;
  workspaceFiles?: unknown;
  llm?: { listModels(): Promise<Array<{ id: string; label: string }>> };
  decisions?: DecisionsAPI;
  gemini?: JournalModel;
  language?: string;
}

interface LedgerPanelProps {
  api: PluginAPI;
  fileId?: string;
  filePath?: string;
  fileName?: string;
  fileContent?: string;
  language?: string;
}

type PanelView = "main" | "addTransaction" | "addAccount" | "addBalance" | "templates" | "editTemplate";

export function LedgerPanel(props: LedgerPanelProps) {
  const { api } = props;
  const store = useStore();
  const [view, setView] = React.useState<PanelView>("main");
  const { ledger, fileId, fileName } = store;
  const settings = { ...store.settings, defaultCurrency: ledger?.options.operating_currency || store.settings.defaultCurrency };
  const household = !!ledger && isHousehold(ledger);
  const bookTemplates = household ? store.householdTemplates : store.templates;
  const templateKey = household ? "householdTemplates" : "journalTemplates";
  const [simple, setSimple] = React.useState<ReturnType<typeof householdKind>>(null);
  const [split, setSplit] = React.useState<SplitDraft>();
  const target = useLedgerFile(api.drive, split?.household ?? "");
  const creating = React.useRef(false);

  // Transaction form state
  const [txnDate, setTxnDate] = React.useState(localDate());
  const [txnPayee, setTxnPayee] = React.useState("");
  const [txnNarration, setTxnNarration] = React.useState("");
  const [txnFlag, setTxnFlag] = React.useState<"*" | "!">("*");
  const [txnNote, setTxnNote] = React.useState("");
  // Existing attachments are paths. A local file is only copied on Save.
  const [attachment, setAttachment] = React.useState<Attachment>("");

  const [txnMarkers, setTxnMarkers] = React.useState("");
  const [moveAttachments, setMoveAttachments] = React.useState<boolean>();
  const moveWrites = React.useRef(Promise.resolve());
  function rememberMove(move: boolean) {
    setMoveAttachments(move);
    moveWrites.current = moveWrites.current.then(() => api.storage.set("moveAttachments", move)).catch(showError);
  }
  const [rules, setRules] = React.useState<BankRule[]>([]);
  React.useEffect(() => {
    let active = true;
    void api.storage.get("moveAttachments").then(saved => {
      if (active) setMoveAttachments(saved !== false);
    }).catch(error => {
      if (active) setMoveAttachments(false);
      showError(error);
    });
    void api.storage.get("bankRules").then(saved => {
      if (active && Array.isArray(saved)) setRules(saved);
    }).catch(showError);
    return () => { active = false; };
  }, [api.storage]);

  const [saving, setSaving] = React.useState(false);
  const [monthly, setMonthly] = React.useState(false);
  const [occurrence, setOccurrence] = React.useState<string>();
  const [month, setMonth] = React.useState("");
  interface PostingEntry extends Posting { originalIndex?: number; amountInput?: string; receiptItem?: string }
  const emptyEntry = (): PostingEntry => ({ account: "", amount: null, currency: "" });
  const [debitEntries, setDebitEntries] = React.useState<PostingEntry[]>([emptyEntry()]);
  const [creditEntries, setCreditEntries] = React.useState<PostingEntry[]>([emptyEntry()]);
  const [showAllAccounts, setShowAllAccounts] = React.useState(false);
  const [showImport, setShowImport] = React.useState(false);
  const [showAccountsModal, setShowAccountsModal] = React.useState(false);
  const [showBalancesModal, setShowBalancesModal] = React.useState(false);

  // AI modal state
  const [showAiModal, setShowAiModal] = React.useState(false);
  const [aiInput, setAiInput] = React.useState("");
  const [aiError, setAiError] = React.useState("");
  const [classify, setClassify] = React.useState(false);
  const [aiLoading, setAiLoading] = React.useState(false);
  const [acIndex, setAcIndex] = React.useState(0);
  const aiInputRef = React.useRef<HTMLTextAreaElement>(null);
  const [models, setModels] = React.useState<{ id: string; label: string }[]>([]);
  const classifier = settings.decisionModel;
  const decisionModels = useDecisionModels(classifier ? api.decisions : undefined);
  const decisions = React.useMemo(() => decisionClient(api.decisions, decisionModels.find(m => m.id === classifier)),
    [api.decisions, classifier, decisionModels]);
  const [selectedModel, setSelectedModel] = React.useState("");
  const modelKey = api.workspaceFiles ? "desktopModel" : "webModel";
  React.useEffect(() => {
    let active = true;
    void Promise.all([api.storage.get(modelKey), api.llm?.listModels()]).then(([saved, available]) => {
      if (!active) return;
      setModels(available ?? []);
      if (typeof saved === "string" && (!api.workspaceFiles || available?.some(m => m.id === saved))) setSelectedModel(saved);
    }).catch(showError);
    return () => { active = false; };
  }, [api.storage, api.llm, modelKey]);
  const activePath = props.filePath ?? props.fileName;
  const currentReceipt = activePath && receiptMime(activePath) ? activePath : "";
  const camera = React.useRef<HTMLInputElement>(null);
  const [aiAttachments, setAiAttachments] = React.useState<{ file: File; path?: string }[]>([]);
  const aiRequest = React.useRef<AbortController | null>(null);
  React.useEffect(() => () => aiRequest.current?.abort(), []);
  const aiFileInputRef = React.useRef<HTMLInputElement>(null);

  // Template editing state
  const [editingTemplate, setEditingTemplate] = React.useState<JournalTemplate | null>(null);
  const [tplName, setTplName] = React.useState("");
  const [tplDescription, setTplDescription] = React.useState("");
  const [tplPayee, setTplPayee] = React.useState("");
  const [tplNarration, setTplNarration] = React.useState("");
  const [tplPostings, setTplPostings] = React.useState<TemplatePosting[]>([
    { account: "", multiplier: 1 },
    { account: "", multiplier: null },
  ]);

  // Rename dialog state
  const [renameTarget, setRenameTarget] = React.useState<{ target: RenameTarget; oldName: string } | null>(null);

  // Fiscal year state
  const currentFiscalYear = ledgerFiscalYear(fileName, ledger, settings.fiscalYearStartMonth);
  const [newYear, setNewYear] = React.useState<string>();
  const creationYear = newYear ?? String(currentFiscalYear);
  const validYear = /^[1-9]\d{3}$/.test(creationYear) && Number(creationYear) < 9999;
  const [books, setBooks] = React.useState<{ name: string; id: string }[]>([]);
  const bookPaths = books.map(file => file.name).filter(name => name !== fileName);
  const [template, setTemplate] = React.useState<"default" | "household" | "japan_sole_proprietor">();
  const selectedTemplate = template ?? (store.settings.defaultCurrency === "JPY" ? "japan_sole_proprietor" : "default");
  const [availableYears, setAvailableYears] = React.useState<{ year: number; fileId: string }[]>([]);

  const fiscalPeriod = getFiscalYearRange(currentFiscalYear, settings.fiscalYearStartMonth);
  const today = localDate();
  const defaultDate = today >= fiscalPeriod.start && today <= fiscalPeriod.end ? today : fiscalPeriod.start;

  const selectedMonth = month || defaultDate.slice(0, 7);
  const drafts = React.useMemo(() => ledger ? monthlyDrafts(ledger, selectedMonth) : [], [ledger, selectedMonth]);

  const [aiDraft, setAiDraft] = React.useState<Draft>();
  const [nextReceipt, setNextReceipt] = React.useState(false);
  const journal = React.useRef<HTMLDivElement>(null);
  const [showOptions, setShowOptions] = React.useState(false);
  const [showAttachment, setShowAttachment] = React.useState(false);
  React.useLayoutEffect(() => { if (attachment) setShowAttachment(true); }, [attachment]);
  const dateInput = React.useRef<HTMLInputElement>(null);
  const [editingId, setEditingId] = React.useState<string | null>(null);

  function closeEditor() {
    setEditingId(null);
    setSplit(undefined);
    setAiDraft(undefined);
    setTxnNote("");
    setAttachment("");
    setView("main");
  }

  React.useLayoutEffect(() => {
    if (view !== "addTransaction" || !journal.current) return;
    journal.current.scrollTop = 0;
    journal.current.focus({ preventScroll: true });
  }, [view, editingId]);

  // The same entry can be deleted from the journal while the drawer is closed.
  // Keep edits to other entries and drafts intact.
  const previousCount = React.useRef(ledger?.transactions.length ?? 0);
  React.useLayoutEffect(() => {
    if (!ledger) return;
    if (ledger.transactions.length < previousCount.current && editingId &&
        !ledger.transactions.some(txn => txn.id === editingId)) closeEditor();
    previousCount.current = ledger.transactions.length;
  }, [ledger, editingId]);

  // When MainView sets editingTxnId, populate form and switch to edit view
  React.useEffect(() => {
    const txnId = store.copyTxnId ?? store.editingTxnId;
    if (!txnId || !ledger) return;
    const txn = ledger.transactions.find((t) => t.id === txnId);
    if (!txn || txn.generatedPad) {
      setState({ editingTxnId: null, copyTxnId: null });
      return;
    }

    setState({ editingTxnId: null, copyTxnId: null });
    if (saving) return;
    if (view === "main" || confirm(t("txn.replace"))) loadForm(txn, !!store.copyTxnId);
  }, [store.editingTxnId, store.copyTxnId, ledger]);

  function loadForm(txn: Transaction, copy: boolean, date = defaultDate, key?: string) {
    closeAI();
    setNextReceipt(false);
    if (mirrorId(txn)) return void showError(t("split.mirror"));
    if (splitId(txn) && !canEditSplit(txn)) return void showError(t("split.conflict"));
    setSimple(household ? householdKind(txn, settings.defaultCurrency) : null);
    setSplit(readSplit(txn));
    setAiDraft(undefined);
    setShowAllAccounts(false);
    setShowOptions(!!(getTxnMeta(txn.metadata, "note")
      || txn.flag === "!" || (!copy && getTxnMeta(txn.metadata, scheduleKey))));
    setShowAttachment(false);
    setEditingId(copy ? null : txn.id);
    setMonthly(!copy && !!getTxnMeta(txn.metadata, scheduleKey));
    setOccurrence(key);
    setTxnDate(copy ? date : txn.date);
    setTxnPayee(txn.payee || "");
    setTxnNarration(txn.narration);
    setTxnFlag(txn.flag);
    setTxnMarkers([...txn.tags.map(tag => "#" + tag), ...txn.links.map(link => "^" + link)].join(" "));
    setTxnNote(getTxnMeta(txn.metadata, "note"));
    setAttachment(copy ? "" : getTxnMeta(txn.metadata, "document"));

    const debits: PostingEntry[] = [];
    const credits: PostingEntry[] = [];
    for (const { entry, credit } of formPostings(txn, copy)) {
      (credit ? credits : debits).push(entry);
    }
    setDebitEntries(debits.length > 0 ? debits : [emptyEntry()]);
    setCreditEntries(credits.length > 0 ? credits : [emptyEntry()]);
    setView("addTransaction");
  }

  // Account form state
  const [accName, setAccName] = React.useState("");
  const [accType, setAccType] = React.useState<AccountType>("Expenses");
  const [accDate, setAccDate] = React.useState(localDate());

  // Balance assertion form state
  const [balanceDate, setBalanceDate] = React.useState(localDate());
  const [balanceAccount, setBalanceAccount] = React.useState("");
  const [balanceAmount, setBalanceAmount] = React.useState("");
  const [balanceCurrency, setBalanceCurrency] = React.useState(settings.defaultCurrency);
  const [editingBalance, setEditingBalance] = React.useState<BalanceDirective | null>(null);

  React.useEffect(() => {
    setBalanceCurrency(settings.defaultCurrency);
  }, [settings.defaultCurrency]);

  // Language
  const japanese = useLanguage(props.language ?? props.api.language) === "ja";

  useSelectedLedger(api.drive, props.fileId, props.filePath ?? props.fileName, props.fileContent);
  const previousDirectory = React.useRef<string | undefined>(undefined);
  const selectedByHost = !!props.fileId && /\.(bean|beancount|ledger)$/i.test(props.fileName ?? "");

  React.useEffect(() => {
    if (!store.settingsReady) return;
    let cancelled = false;
    const directory = settings.directory.trim().replace(/^\/+|\/+$/g, "");
    const prefix = (directory ? directory + "/" : "") + (household ? "household/" : "");
    if (!selectedByHost && previousDirectory.current !== undefined && previousDirectory.current !== directory) {
      closeLedger();
      setAvailableYears([]);
    }
    previousDirectory.current = directory;
    void (async () => {
      const files = api.drive.searchFiles ? await api.drive.searchFiles("") : await api.drive.listFiles();
      if (cancelled) return;
      setBooks(files.filter(file => validLedgerPath(file.name)).sort((a, b) => a.name.localeCompare(b.name)));
      const years = files.flatMap((file) => {
        if (!file.name.startsWith(prefix)) return [];
        const match = file.name.slice(prefix.length).match(/^(\d{4})\.beancount$/);
        return match ? [{ year: Number(match[1]), fileId: file.id }] : [];
      }).sort((a, b) => b.year - a.year);
      setAvailableYears(years);
      if (selectedByHost || getState().fileId || !years.length) return;
      const year = getFiscalYear(localDate(), settings.fiscalYearStartMonth);
      const target = years.find((item) => item.year === year) ?? years[0];
      await openLedger(api.drive, target.fileId, getFiscalYearFileName(target.year, directory));
    })().catch(showError);
    return () => { cancelled = true; };
  }, [api.drive, selectedByHost, store.settingsReady, settings.directory, settings.fiscalYearStartMonth, household, fileId]);

  const previousFile = React.useRef(fileId);
  React.useEffect(() => {
    if (previousFile.current === fileId) return;
    previousFile.current = fileId;
    setNewYear(undefined);
    setView("main");
    setEditingId(null);
    setEditingBalance(null);
    setSplit(undefined);
    setSimple(null);
    setMonth("");
    setAttachment("");
    setShowImport(false);
    setRenameTarget(null);
    closeAI();
    setShowAllAccounts(false);
    setAiDraft(undefined);
    setNextReceipt(false);
  }, [fileId]);

  const openGeneralLedger = React.useCallback((accountName: string) => {
    const fy = getFiscalYearRange(currentFiscalYear, settings.fiscalYearStartMonth);
    setState({ activeReport: "general_ledger", filterAccount: accountName, filterDateFrom: fy.start, filterDateTo: fy.end, filterQuery: "" });
    if (fileId) {
      api.selectFile?.(fileId, fileName);
    }
  }, [api, fileId, fileName, currentFiscalYear, settings.fiscalYearStartMonth]);

  async function handleNewLedger() {
    if (!validYear) return;
    const year = Number(creationYear);
    const period = getFiscalYearRange(year, settings.fiscalYearStartMonth);
    await createYear(year, createEmptyLedger(store.settings.defaultCurrency, selectedTemplate, period.start));
  }

  async function createYear(year: number, data: LedgerData) {
    if (creating.current || !store.settingsReady) return;
    creating.current = true;
    try {
      const path = getFiscalYearFileName(year, settings.directory, isHousehold(data) ? "household" : undefined);
      assertReadable(ledger);
      const text = format(data, settings.decimalPlaces);
      const file = await createLedgerFile(api.drive, path, text);
      await openLedger(api.drive, file.id, path, text);
      setTemplate(undefined);
      setNewYear(undefined);
      api.selectFile?.(file.id, file.name);
    } catch (error) {
      showError(error);
    } finally {
      creating.current = false;
    }
  }

  async function persist(updated: LedgerData, change?: SplitChange): Promise<boolean> {
    if (!ledger) return false;
    try {
      await saveLedger(ledger, updated, change);
      return true;
    } catch (error) {
      showError(error);
      return false;
    }
  }

  /** Check if an account is Income or Expenses (tax-relevant) */
  function isTaxRelevantAccount(accountName: string): boolean {
    if (!ledger) return false;
    const acc = ledger.accounts.find((a) => a.name === accountName);
    return acc ? acc.type === "Income" || acc.type === "Expenses" : false;
  }

  function validAmountInput(value: string) {
    return /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(value) && Number.isFinite(Number(value));
  }

  function handleEntryChange(
    side: "debit" | "credit",
    idx: number,
    field: string,
    value: string
  ) {
    const setter = side === "debit" ? setDebitEntries : setCreditEntries;
    const otherEntries = side === "debit" ? creditEntries : debitEntries;
    setter((prev) => {
      const next = [...prev];
      if (field === "amount") {
        next[idx] = { ...next[idx], amountInput: value, exactAmount: undefined, amount: value === "" ? null : Number(value) };
      } else if (field === "postingTag") {
        next[idx] = withPostingTag(next[idx], value);
      } else if (field === "taxCategory") {
        next[idx] = { ...next[idx], taxCategory: value ? (value as TaxCategory) : undefined };
      } else if (field === "account") {
        // Clear taxCategory when switching to a non-tax-relevant account
        const newEntry = { ...withPostingTag(next[idx], ""), account: value };
        const acc = ledger?.accounts.find((a) => a.name === value);
        if (acc && acc.type !== "Income" && acc.type !== "Expenses") {
          newEntry.taxCategory = undefined;
        }
        next[idx] = newEntry;
        // Auto-fill amount from the other side when selecting account
        if (next.length === 1 && otherEntries.length === 1 && newEntry.amount === null && otherEntries[0].amount !== null) {
          next[idx] = { ...next[idx], ...newEntry, amount: otherEntries[0].amount, amountInput: otherEntries[0].amountInput };
        }
      }
      return next;
    });
  }

  function handleAddEntry(side: "debit" | "credit") {
    const setter = side === "debit" ? setDebitEntries : setCreditEntries;
    setter((prev) => [...prev, emptyEntry()]);
  }

  function handleRemoveEntry(side: "debit" | "credit", idx: number) {
    const setter = side === "debit" ? setDebitEntries : setCreditEntries;
    setter((prev) => prev.length <= 1 ? prev : prev.filter((_, i) => i !== idx));
  }

  function startSplit() {
    if (!ledger) return;
    const debit = debitEntries[0], credit = creditEntries[0];
    const personal = credit.account === contribution;
    const used = new Set(ledger.transactions.map(householdPath).filter(Boolean));
    const path = used.size === 1 ? [...used][0] :
      !used.size && fileName === getFiscalYearFileName(currentFiscalYear, settings.directory)
        ? getFiscalYearFileName(currentFiscalYear, settings.directory, "household") : "";
    const total = (entry: PostingEntry) => entry.amountInput || (entry.amount === null ? "" : decimalAmount(entry).abs().toFixed());
    setSplit({
      expense: debit.account, taxCategory: debit.taxCategory, category: householdCategory(debit.account),
      total: total(debit) || total(credit), percent: "", basis: "", personal, payment: personal ? "" : credit.account,
      household: path && path !== fileName && bookPaths.includes(path) ? path : "",
    });
  }

  async function handleSubmitTransaction(next: boolean) {
    if (!ledger) return;

    const original = ledger.transactions.find((t) => t.id === editingId);
    if (editingId && !original) return showError(t("file.changed"));
    const entries = [
      ...debitEntries.map((entry) => ({ entry, sign: 1 })),
      ...creditEntries.map((entry) => ({ entry, sign: -1 })),
    ].filter(({ entry }) => entry.account)
      .sort((a, b) => (a.entry.originalIndex ?? Infinity) - (b.entry.originalIndex ?? Infinity));
    if (!split && entries.some(({ entry }) => entry.amountInput && !validAmountInput(entry.amountInput))) {
      return void showError(t("error.invalidAmount"));
    }
    const postings: Posting[] = split ? [] : entries.map(({ entry, sign }) => {
      const { originalIndex: _index, amountInput, exactAmount: _exact, receiptItem: _item, ...posting } = entry;
      const raw = amountInput ?? decimalAmount(entry).abs().toFixed();
      return {
        ...posting,
        ...(posting.amount === null ? { amount: null }
          : amountFields((sign < 0 ? "-" : "") + raw.replace(/^[+-]/, ""))),
        currency: posting.currency || settings.defaultCurrency,
      };
    });
    if (simple && (postings.length !== 2 || postings[0].account === postings[1].account ||
        !(Number(debitEntries[0].amount) > 0))) {
      return void showError(t("household.invalid"));
    }
    if (!txnDate || postings.some((p) => !ledger.accounts.some((a) => a.name === p.account && (!a.closeDate || txnDate <= a.closeDate)))) {
      return void showError(t("txn.invalid"));
    }

    const markers = parseTagsAndLinks(txnMarkers);
    if (!markers) return void showError(t("txn.invalidMarkers"));
    let txn: Omit<Transaction, "id"> = {
      date: txnDate,
      flag: txnFlag,
      payee: txnPayee || undefined,
      narration: txnNarration,
      postings,
      ...markers,
      metadata: withSchedule(original?.metadata, monthly, occurrence),
    };
    if (household && !editingId && postings.some(p => postingTag(p))) {
      txn = receiptTags(txn);
      if (!parseTagsAndLinks(txn.tags.map(tag => "#" + tag).join(" "))) return void showError(t("txn.invalidMarkers"));
    }

    if (split) {
      txn = allocateExpense(txn, split);
      if (household || settings.defaultCurrency !== "JPY" || !activeYenAccounts(ledger, txn)
          || txnDate < fiscalPeriod.start || txnDate > fiscalPeriod.end) throw new Error(t("split.accounts"));
      if (split.household) {
        const home = target?.ledger;
        const mirror = householdEntry(txn);
        if (!home || !sameYearHousehold(home, split.household, currentFiscalYear, settings.fiscalYearStartMonth) ||
            !activeYenAccounts(home, mirror)) throw new Error(t("split.target"));
        const existing = home.transactions.find(row => mirrorId(row) === splitId(txn));
        const similar = possibleDuplicate(home.transactions, mirror, existing?.id ?? null);
        if (similar && !confirm(t("book.household") + " · " +
            tFormat("txn.duplicate", similar.date, similar.payee ?? "", similar.narration))) return;
      }
    }

    if (!isBalanced(txn)) {
      alert(t("error.unbalanced"));
      return;
    }

    if (!canSaveOccurrence(ledger, original, occurrence, txnDate, fiscalPeriod)) {
      return void alert(t("txn.monthTaken"));
    }
    const unchanged = original && attachment === getTxnMeta(original.metadata, "document");
    const sameReceipt = unchanged ? undefined : await receiptDuplicate(api.drive, ledger.transactions, attachment, editingId);
    if (sameReceipt) {
      if (!confirm(duplicateReceiptMessage(sameReceipt, "save"))) return;
    } else {
      const duplicate = possibleDuplicate(ledger.transactions, txn, editingId);
      if (duplicate && !confirm(tFormat("txn.duplicate", duplicate.date, duplicate.payee ?? "", duplicate.narration))) return;
    }

    let base = ledger;
    const { rows, blocked } = openingReview(ledger, fiscalPeriod, txn);
    if (rows.length) {
      if (blocked) throw new Error(t(blocked));
      const changes = rows.map(row => tAccount(row.name) + " · " + row.openDate + " → " + txnDate);
      if (!confirm([t("opening.confirm"), ...changes].join("\n"))) return;
      const adjusted = advanceOpeningDates(ledger, fiscalPeriod, txn);
      if (!adjusted) throw new Error(t("file.changed"));
      base = adjusted;
    }
    if (getState().ledger !== ledger) throw new Error(t("file.changed"));
    const save = (path: string) => {
      txn.metadata = mergeTransactionMetadata(txn.metadata, txnNote, path);
      const updated = editingId ? updateTransaction(base, editingId, txn) : addTransaction(base, txn);
      return persist(updated, split ? { before: original, after: txn } : undefined);
    };
    if (typeof attachment === "string") {
      if (!await save(attachment)) return;
    } else if ("move" in attachment) {
      const others = ledger.transactions.filter(entry => entry.id !== editingId);
      if (!await savePickedReceipt(api.drive, fileName, txn.date, attachment, others, save)) return;
    } else {
      const savedPath = (await saveReceipt(api.drive, fileName, txn, attachment)).name;
      if (getState().fileId !== fileId) return alert(tFormat("receipt.retained", savedPath));
      setAttachment(savedPath);
      if (!await save(savedPath)) {
        alert(tFormat("receipt.retained", savedPath));
        return;
      }
    }

    if (getState().fileId !== fileId) return;
    prefillForm(txnDate, "", "", [], []);
    setNextReceipt(!!attachment && !editingId);
    if (next) {
      setShowOptions(false);
      setShowAttachment(false);
      window.requestAnimationFrame(() => {
        dateInput.current?.focus();
        dateInput.current?.scrollIntoView({ block: "center" });
      });
    } else setView("main");
  }

  function submit(next: boolean) {
    if (saving || store.saving) return;
    setSaving(true);
    void handleSubmitTransaction(next).catch(showError).finally(() => setSaving(false));
  }

  function guess(field: DraftField, unchanged: boolean) {
    return unchanged && aiDraft?.inferred?.includes(field) && <span className="accounting-inferred">{t("ai.guess")}</span>;
  }

  function renderSimple(kind: NonNullable<typeof simple>) {
    const picker = (side: "debit" | "credit", label: string, type?: AccountType) => {
      const current = (side === "debit" ? debitEntries : creditEntries)[0];
      return <label>{t("household." + label)}
        <select value={current.account} onChange={e => handleEntryChange(side, 0, "account", e.currentTarget.value)}>
          <option value="">{t("ledger.selectAccount")}</option>
          {ledger!.accounts.filter(a => (type ? a.type === type : a.type === "Assets" || a.type === "Liabilities")
            && (!a.closeDate || txnDate <= a.closeDate) && (!a.currencies.length || a.currencies.includes(settings.defaultCurrency)))
            .map(a => <option key={a.name} value={a.name}>{tAccount(a.name)}</option>)}
        </select>
      </label>;
    };
    return <section className="accounting-posting-group accounting-simple">
      <div className="accounting-actions">
        {(["expense", "income", "transfer"] as const).map(value =>
          <button key={value} type="button" className="accounting-btn" aria-pressed={kind === value}
            onClick={() => {
              if (kind === value) return;
              setSimple(value);
              setDebitEntries([{ ...debitEntries[0], account: "" }]);
              setCreditEntries([{ ...creditEntries[0], account: "" }]);
            }}>{t("household." + value)}</button>)}
      </div>
      <label>{t("amount")} ({settings.defaultCurrency})
        <input type="number" min="0" step="any" value={debitEntries[0].amountInput ?? ""}
          onChange={e => {
            handleEntryChange("debit", 0, "amount", e.currentTarget.value);
            handleEntryChange("credit", 0, "amount", e.currentTarget.value);
          }} />
      </label>
      {kind === "expense" ? picker("debit", "category", "Expenses")
        : kind === "income" ? picker("credit", "category", "Income") : picker("credit", "from")}
      {kind === "expense" ? picker("credit", "from") : picker("debit", "to")}
      <button type="button" className="accounting-link" onClick={() => setSimple(null)}>{t("household.advanced")}</button>
    </section>;
  }

  /** Filter accounts by side: debit=Expenses+Assets, credit=Assets+Liabilities+Income */
  function accountsForSide(side: "debit" | "credit") {
    if (showAllAccounts) return ledger!.accounts;
    const debitTypes = new Set(["Expenses", "Assets"]);
    const creditTypes = new Set(["Assets", "Liabilities", "Income", "Equity"]);
    const allowed = side === "debit" ? debitTypes : creditTypes;
    return ledger!.accounts.filter((a) => allowed.has(a.type));
  }

  function showRowTag(e: PostingEntry, i: number) {
    return !!postingTag(e) || (household && isFood(e.account) &&
      (debitEntries.length > 1 || (aiDraft?.debit[i] && !!postingTag(aiDraft.debit[i]))));
  }

  function renderPostingGroup(side: "debit" | "credit", label: string, entries: PostingEntry[]) {
    const allowed = new Set(accountsForSide(side));
    const accounts = ledger!.accounts.filter((a) => allowed.has(a) || entries.some((e) => e.account === a.name));
    return (
      <div className="accounting-posting-group">
        <h4>{label}{guess(side, entries.some((e, i) => aiDraft?.[side][i]?.account === e.account))}</h4>
        {entries.map((e, i) => (
          <div key={i} className="accounting-posting-row">
            <select
              className={aiDraft?.inferred?.includes(side) && aiDraft[side][i]?.account === e.account ? "is-inferred" : undefined}
              title={e.account ? tAccount(e.account) : undefined}
              aria-label={label + " " + t("account")}
              value={e.account}
              onChange={(ev) => handleEntryChange(side, i, "account", ev.target.value)}
            >
              <option value="">{t("account")}</option>
              {accounts.map((a) => (
                <option key={a.name} value={a.name}>{tAccount(a.name)}</option>
              ))}
            </select>
            <input
              type="number"
              step="any"
              className={aiDraft?.inferred?.includes("amount") && aiDraft[side][i] && decimalAmount(aiDraft[side][i]).toFixed() === e.amountInput ? "is-inferred" : undefined}
              aria-label={label + " " + t("amount")}
              value={e.amountInput ?? e.amount ?? ""}
              onChange={(ev) => handleEntryChange(side, i, "amount", ev.currentTarget.value)}
              placeholder={t("amount")}
            />
            {e.amount === null && <button type="button" className="accounting-btn accounting-btn-sm"
              onClick={() => {
                const value = remainingAmount(entries, side === "debit" ? creditEntries : debitEntries, i, settings.defaultCurrency);
                if (value) handleEntryChange(side, i, "amount", value);
                else alert(t("txn.noDifference"));
              }}>{t("txn.difference")}</button>}
            {isTaxRelevantAccount(e.account) && (
              <select
                className={aiDraft?.inferred?.includes("taxCategory") && e.taxCategory && aiDraft[side][i]?.taxCategory === e.taxCategory ? "is-inferred" : undefined}
                value={e.taxCategory || ""}
                onChange={(ev) => handleEntryChange(side, i, "taxCategory", ev.target.value)}
              >
                <option value="">{t("tax.none")}</option>
                <option value="taxable_10">{t("tax.taxable_10")}</option>
                <option value="taxable_8">{t("tax.taxable_8")}</option>
                <option value="exempt">{t("tax.exempt")}</option>
                <option value="non_taxable">{t("tax.non_taxable")}</option>
                <option value="tax_free">{t("tax.tax_free")}</option>
              </select>
            )}
            {entries.length > 1 && (
              <button
                className="accounting-btn accounting-btn-sm"
                onClick={() => handleRemoveEntry(side, i)}
              >
                ×
              </button>
            )}
            {(side === "debit" ? showRowTag(e, i) : !!postingTag(e)) && <label className="accounting-row-tag">
              {t("receipt.rowTag")}
              <select aria-label={tFormat("receipt.categoryTag", tAccount(e.account), i + 1)}
                value={postingTag(e)} onChange={ev => handleEntryChange(side, i, "postingTag", ev.currentTarget.value)}>
                <option value="">{t("tags.untagged")}</option>
                {[...new Set([...foodLabels(japanese), postingTag(e)])].filter(Boolean).map(tag =>
                  <option key={tag} value={tag}>#{tag}</option>)}
              </select>
              {aiDraft?.[side][i] && postingTag(e) && postingTag(e) === postingTag(aiDraft[side][i]) &&
                <span className="accounting-inferred">{t("ai.guess")}</span>}
            </label>}
            {e.receiptItem && <small className="accounting-receipt-item">{e.receiptItem}</small>}
          </div>
        ))}
        <button className="accounting-btn accounting-btn-sm" onClick={() => handleAddEntry(side)}>
          + {t("add")}
        </button>
      </div>
    );
  }

  async function handleSubmitAccount() {
    if (!ledger || !accName) return;

    const fullName = `${accType}:${accName}`;
    if (!accDate || !isValidAccountName(fullName)) return showError(t("rename.error.invalid"));
    const account: Account = {
      name: fullName,
      type: accType,
      openDate: accDate,
      currencies: [settings.defaultCurrency],
    };

    const newLedger = addAccount(ledger, account);
    if (!await persist(newLedger)) return;
    setAccName("");
    setView("main");
  }

  async function handleSubmitBalance() {
    if (!balanceDate || !ledger || !balanceAccount || balanceAmount === "") return;
    if (!validAmountInput(balanceAmount)) {
      return showError(t("error.invalidAmount"));
    }

    const balanceDirective = {
      type: "balance" as const,
      date: balanceDate,
      account: balanceAccount,
      ...amountFields(balanceAmount),
      currency: balanceCurrency || settings.defaultCurrency,
    };
    const newLedger = editingBalance === null
      ? addBalanceDirective(ledger, balanceDirective)
      : updateBalanceDirective(ledger, editingBalance, balanceDirective);
    if (!newLedger) return showError(t("file.changed"));
    if (!await persist(newLedger)) return;
    setBalanceAmount("");
    setEditingBalance(null);
    setView("main");
  }

  function handleEditBalanceFromError(error: LedgerError) {
    if (error.directiveIndex !== undefined) startEditBalanceDirective(error.directiveIndex);
  }

  function startEditBalanceDirective(index: number) {
    if (!ledger) return;
    const dir = ledger.directives[index];
    if (dir.type !== "balance") return;
    setShowBalancesModal(false);
    setEditingBalance(dir);
    setBalanceDate(dir.date);
    setBalanceAccount(dir.account);
    setBalanceAmount(decimalAmount(dir).toFixed());
    setBalanceCurrency(dir.currency);
    setView("addBalance");
  }

  async function handleExportFreeeCSV() {
    if (!ledger) return;
    setExporting(true);
    try {
      const { start, end } = getFiscalYearRange(currentFiscalYear, settings.fiscalYearStartMonth);
      const txns = ledger.transactions.filter((txn) => txn.date >= start && txn.date <= end);
      if (txns.length === 0) {
        alert(t("export.noTransactions"));
        return;
      }

      const csv = exportFreeeCSV(ledger, start, end, settings.defaultCurrency, t);
      const file = await api.drive.createFile(`freee_${currentFiscalYear}.csv`, csv);
      api.selectFile?.(file.id, file.name, "text/csv");
      alert(tFormat("export.freeeSuccess", file.name));
    } catch (e) {
      alert(e instanceof Error ? e.message : String(e));
    } finally {
      setExporting(false);
    }
  }

  const [exporting, setExporting] = React.useState(false);

  async function handleExportGoogleSheets() {
    if (!ledger || !api.sheets) return;
    setExporting(true);
    try {
      const { start, end } = getFiscalYearRange(currentFiscalYear, settings.fiscalYearStartMonth);
      const url = await exportToGoogleSheets(
        api.sheets, ledger, currentFiscalYear, start, end, settings.defaultCurrency, t
      );
      window.open(url, "_blank");
    } catch (e) {
      alert(e instanceof Error ? e.message : String(e));
    } finally {
      setExporting(false);
    }
  }

  async function handleSwitchYear(year: number) {
    const entry = availableYears.find((y) => y.year === year);
    if (!entry) return;
    const path = getFiscalYearFileName(year, settings.directory, household ? "household" : undefined);
    try {
      await openLedger(api.drive, entry.fileId, path);
      api.selectFile?.(entry.fileId, path);
    } catch (error) {
      showError(error);
    }
  }

  async function handleCarryForward() {
    if (!ledger) return;
    const problem = ledger.errors.find(error => error.severity === "error");
    if (problem) return showError(formatLedgerErrorMessage(problem));
    const nextYear = currentFiscalYear + 1;
    if (availableYears.some((entry) => entry.year === nextYear)) {
      showError(tFormat("file.exists", getFiscalYearFileName(nextYear, settings.directory, household ? "household" : undefined)));
      return;
    }
    if (!confirm(tFormat("fiscal.carryForwardConfirm", nextYear))) return;
    await createYear(nextYear, carryForward(ledger, nextYear, settings.fiscalYearStartMonth, settings.defaultCurrency));
  }

  // --- Template management ---
  function startEditTemplate(tmpl: JournalTemplate | null) {
    if (tmpl) {
      setEditingTemplate(tmpl);
      setTplName(tmpl.name);
      setTplDescription(tmpl.description);
      setTplPayee(tmpl.payee || "");
      setTplNarration(tmpl.narration);
      setTplPostings([...tmpl.postings]);
    } else {
      setEditingTemplate(null);
      setTplName("");
      setTplDescription("");
      setTplPayee("");
      setTplNarration("");
      setTplPostings([
        { account: "", multiplier: 1 },
        { account: "", multiplier: null },
      ]);
    }
    setView("editTemplate");
  }

  async function handleSaveTemplate() {
    if (!tplName || !tplNarration) return;

    // Validate name uniqueness (exclude self when editing)
    const duplicate = bookTemplates.find(
      (t) => t.name === tplName && t.id !== (editingTemplate?.id ?? ""),
    );
    if (duplicate) {
      alert(t("template.error.duplicateName"));
      return;
    }

    // Validate postings: filter empties, then enforce rules
    const validPostings = tplPostings.filter((p) => p.account);
    if (validPostings.length < 2) {
      alert(t("template.error.minPostings"));
      return;
    }
    const autoCount = validPostings.filter((p) => p.multiplier === null).length;
    if (autoCount > 1) {
      alert(t("template.error.multiAuto"));
      return;
    }

    const templates = [...bookTemplates];
    const newTmpl: JournalTemplate = {
      id: editingTemplate?.id || `tpl_${Date.now().toString(36)}`,
      name: tplName,
      description: tplDescription || tplNarration,
      payee: tplPayee || undefined,
      narration: tplNarration,
      postings: validPostings,
    };

    if (editingTemplate) {
      const idx = templates.findIndex((t) => t.id === editingTemplate.id);
      if (idx >= 0) templates[idx] = newTmpl;
    } else {
      templates.push(newTmpl);
    }

    setState(household ? { householdTemplates: templates } : { templates });
    await api.storage.set(templateKey, templates);

    setView("templates");
  }

  async function handleDeleteTemplate(id: string) {
    const templates = bookTemplates.filter((t) => t.id !== id);
    setState(household ? { householdTemplates: templates } : { templates });
    await api.storage.set(templateKey, templates);
    // Note: deleted command names remain in autocomplete until reload (host has no unregister API)
  }

  async function handleResetTemplates() {
    if (!confirm(t("template.resetConfirm"))) return;
    const templates = household ? householdTemplates() : getDefaultTemplates();
    setState(household ? { householdTemplates: templates } : { templates });
    await api.storage.set(templateKey, templates);

  }

  function handleTplPostingChange(idx: number, field: string, value: string) {
    setTplPostings((prev) => {
      const next = [...prev];
      if (field === "account") {
        next[idx] = { ...next[idx], account: value };
      } else if (field === "multiplier") {
        next[idx] = { ...next[idx], multiplier: value === "" ? null : Number(value) };
      } else if (field === "taxCategory") {
        next[idx] = { ...next[idx], taxCategory: value ? (value as TaxCategory) : undefined };
      }
      return next;
    });
  }

  // --- AI modal with / autocomplete ---
  const acItems = React.useMemo(() => {
    if (!aiInput.startsWith("/")) return [];
    const query = aiInput.slice(1).split(/\s/)[0].toLowerCase();
    return bookTemplates.filter(
      (tmpl) =>
        tmpl.name.toLowerCase().includes(query) ||
        tmpl.description.toLowerCase().includes(query),
    );
  }, [aiInput, bookTemplates]);

  const showAc = aiInput.startsWith("/") && !aiInput.includes(" ") && acItems.length > 0;

  function handleAiInputChange(value: string) {
    setAiInput(value);
    setAcIndex(0);
    setAiError("");
  }

  function handleAcSelect(tmpl: JournalTemplate) {
    setAiInput(`/${tmpl.name} `);
    setAcIndex(0);
    aiInputRef.current?.focus();
  }

  function handleAiKeyDown(e: React.KeyboardEvent) {
    if (e.nativeEvent.isComposing) return;
    if (showAc) {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        setAcIndex((i) => (i + 1) % acItems.length);
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        setAcIndex((i) => (i - 1 + acItems.length) % acItems.length);
      } else if (e.key === "Tab" || e.key === "Enter") {
        e.preventDefault();
        handleAcSelect(acItems[acIndex]);
      } else if (e.key === "Escape") {
        e.preventDefault();
        setAiInput("");
      }
      return;
    }
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleAiSubmit();
    }
  }

  /** Pre-fill the transaction form and switch to edit view. */
  function prefillForm(
    date: string,
    payee: string,
    narration: string,
    debits: PostingEntry[],
    credits: PostingEntry[],
  ) {
    setSplit(undefined);
    setSimple(household && !debits.length && !credits.length ? "expense" : null);
    setAiDraft(undefined);
    setShowOptions(false);
    setShowAttachment(false);
    setShowAllAccounts(false);
    setTxnMarkers("");
    setMonthly(false);
    setOccurrence(undefined);
    setTxnNote("");
    setAttachment("");
    setTxnDate(date);
    setTxnPayee(payee);
    setTxnNarration(narration);
    setTxnFlag("*");
    setDebitEntries(debits.length > 0 ? debits : [emptyEntry()]);
    setCreditEntries(credits.length > 0 ? credits : [emptyEntry()]);
    setEditingId(null);
    closeAI();
    setShowAllAccounts(false);
    setAiDraft(undefined);
    setNextReceipt(false);
    setView("addTransaction");
  }

  function closeAI() {
    aiRequest.current?.abort();
    aiRequest.current = null;
    setShowAiModal(false);
    setClassify(false);
    setAiLoading(false);
    setAiAttachments([]);
    setAiInput("");
    setAiError("");
  }

  function handleAttachFiles(files: FileList | File[] | null) {
    if (!files?.length || aiLoading) return;
    setAiError("");
    const added: { file: File }[] = [];
    for (const file of Array.from(files)) {
      if (!file.size || !(file.type.startsWith("image/") || file.type === "application/pdf")) {
        setAiError(tFormat("ai.attach.unsupported", file.name));
      } else if (file.size > MAX_RECEIPT_BYTES) {
        setAiError(tFormat("ai.attach.tooLarge", file.name));
      } else added.push({ file });
    }
    setAiAttachments(prev => [...prev, ...added]);
  }

  async function attachCurrentReceipt() {
    if (!props.fileId || !currentReceipt || aiLoading || aiRequest.current) return;
    const controller = new AbortController();
    aiRequest.current = controller;
    setAiLoading(true);
    setAiError("");
    try {
      const file = await readReceiptFile(api.drive, props.fileId, currentReceipt);
      if (!controller.signal.aborted && getState().ledger === ledger)
        setAiAttachments(prev => [...prev, { file, path: currentReceipt }]);
    } catch {
      if (!controller.signal.aborted) setAiError(t("receipt.missing"));
    } finally {
      if (aiRequest.current === controller) {
        aiRequest.current = null;
        setAiLoading(false);
      }
    }
  }

  function fileToAttachment(file: File): Promise<AiAttachment> {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve({
        name: file.name,
        type: file.type.startsWith("image/") ? "image" : "pdf",
        mimeType: file.type,
        data: (reader.result as string).split(",")[1],
      });
      reader.onerror = () => reject(new Error(t("receipt.missing")));
      reader.readAsDataURL(file);
    });
  }

  function linkSingleAttachment() {
    if (aiAttachments.length !== 1) return;
    const { file, path } = aiAttachments[0];
    if (path) setAttachment(path);
    else if (formats.has(file.type)) setAttachment(file);
  }

  function removeAttachment(index: number) {
    setAiAttachments((prev) => prev.filter((_, i) => i !== index));
  }

  function modelPicker(aiLoading: boolean) {
    return (<label className="accounting-form">{t("ai.model")}
                {api.workspaceFiles ? <select value={selectedModel} disabled={aiLoading} onChange={e => setSelectedModel(e.target.value)}>
                  <option value="">{t("ai.default")}</option>
                  {models.map(m => <option key={m.id} value={m.id}>{m.label}</option>)}
                </select> : <input value={selectedModel} disabled={aiLoading} placeholder={t("ai.default")} onChange={e => setSelectedModel(e.target.value.trim())} />}
              </label>);
  }

  function modelOptions(hasAttachments: boolean) {
    if (api.workspaceFiles) return { modelId: selectedModel || undefined };
    return { model: selectedModel || (hasAttachments ? "gemini-2.5-flash"
      : api.sheets ? "gemini-3.1-flash-lite-preview" : "gemma-4-31b-it") };
  }

  async function handleAiSubmit() {
    const input = aiInput.trim();
    if (!ledger || aiLoading || aiRequest.current) return;
    if (!input && aiAttachments.length === 0) return;

    // Slash command: /{name} {amount} [{narration}]
    const slashMatch = input.match(/^\/(\S+)\s*(.*)/);
    if (slashMatch) {
      const cmdName = slashMatch[1];
      const args = slashMatch[2];
      const tmpl = bookTemplates.find((tt) => tt.name === cmdName);
      if (!tmpl) { setAiError(t("template.error.deleted")); return; }
      const parsed = parseArgs(args);
      if (!parsed) { setAiError(`${t("template.error.usage")}\n/${tmpl.name} {${t("amount")}} [${t("txn.narration")}]`); return; }

      const postings = buildPostings(tmpl.postings, parsed.amount, settings.defaultCurrency, settings.decimalPlaces);
      const tmp = autoBalance({ id: "__tmp__", date: "", flag: "*", narration: "", postings, tags: [], links: [] });
      const debits: PostingEntry[] = [];
      const credits: PostingEntry[] = [];
      for (const p of tmp.postings) {
        if (p.amount !== null && p.amount < 0) {
          credits.push({ ...p, amount: Math.abs(p.amount) });
        } else {
          debits.push({ ...p });
        }
      }
      prefillForm(defaultDate, tmpl.payee || "", parsed.narration || tmpl.narration, debits, credits);
      linkSingleAttachment();
      return;
    }

    // Free-text: send to AI
    if (!api.gemini) { setAiError(t("ai.noApi")); return; }

    const controller = new AbortController();
    aiRequest.current = controller;
    setAiLoading(true);
    setAiError("");
    try {
      const hasAttachments = aiAttachments.length > 0;
      for (const att of aiAttachments) {
        const duplicate = await receiptDuplicate(api.drive, ledger.transactions, att.path || att.file, null, controller.signal);
        if (controller.signal.aborted || (duplicate && !confirm(duplicateReceiptMessage(duplicate, "send")))) return;
      }
      const receipts = api.workspaceFiles ? [] : await Promise.all(aiAttachments.map(att => fileToAttachment(att.file)));
      const draft = await requestDraft(api.gemini, modelOptions(hasAttachments),
        { household, reviewOpeningDates: true, accounts: ledger.accounts, currency: settings.defaultCurrency, today, defaultDate, ...fiscalPeriod },
        input, receipts, controller.signal, classify ? decisions : undefined);
      if (controller.signal.aborted || !aiInputRef.current) return;
      if (getState().ledger !== ledger) return setAiError(t("file.changed"));
      void api.storage.set(modelKey, selectedModel).catch(showError);
      const toEntry = (p: Posting): PostingEntry => ({ ...p, amountInput: decimalAmount(p).toFixed() });
      prefillForm(draft.date, draft.payee, draft.narration, draft.debit.map((p, i) => ({ ...toEntry(p), receiptItem: draft.items?.[i] })), draft.credit.map(toEntry));
      setAiDraft(draft);
      linkSingleAttachment();
    } catch (err) {
      if (!controller.signal.aborted) setAiError(err instanceof Error ? err.message : t("ai.failed"));
    } finally {
      if (aiRequest.current === controller) {
        aiRequest.current = null;
        setAiLoading(false);
      }
    }
  }

  function linkReceipt(path: string) {
    prefillForm(defaultDate, "", "", [], []);
    setAttachment(path);
  }

  React.useEffect(() => {
    if (!store.receiptPath || !ledger || store.loading) return;
    setState({ receiptPath: undefined });
    if (view !== "main" || showAiModal || saving) return alert(t("receipt.busy"));
    linkReceipt(store.receiptPath);
  }, [store.receiptPath, ledger, store.loading]);

  // --- Render ---

  if (!store.settingsReady || store.loading) return <p>{t("file.loading")}</p>;

  const bookControls = <div className="accounting-form">
    {!!books.length && <label>{t("file.open")}
      <select value={fileName} disabled={store.saving} onChange={e => {
        const file = books.find(book => book.name === e.currentTarget.value);
        if (file) void openLedger(api.drive, file.id, file.name)
          .then(() => api.selectFile?.(file.id, file.name)).catch(showError);
      }}>
        {!books.some(book => book.name === fileName) && <option value={fileName}>{fileName || t("file.select")}</option>}
        {books.map(book => <option key={book.id} value={book.name}>{book.name}</option>)}
      </select>
    </label>}
    <label>{t("book.type")}
      <select value={selectedTemplate} onChange={e => setTemplate(e.currentTarget.value as typeof selectedTemplate)}>
        <option value="japan_sole_proprietor">{t("book.business")}</option>
        <option value="default">{t("book.default")}</option>
        <option value="household">{t("book.household")}</option>
      </select>
    </label>
    <label>{t("book.year")}
      <input type="number" min="1000" max="9998" value={creationYear} onChange={e => setNewYear(e.currentTarget.value)} />
    </label>
    <button className="accounting-btn accounting-btn-primary" disabled={store.saving || !validYear} onClick={handleNewLedger}>
      <Icon name="plus" /> {t("file.new")}
    </button>
  </div>;

  if (!ledger) {
    return (
      <div className="accounting-panel">
        <div className="accounting-welcome">
          <Icon name="book" size={36} />
          <h3>{t("plugin.name")}</h3>
          <p>{t("file.start")}</p>
          <Guide />
          {bookControls}
        </div>
        <RuleTools api={api} profile={settings.taxProfile} manage />
      </div>
    );
  }

  if (view === "addTransaction") {
    const busy = saving || store.saving;
    const original = ledger.transactions.find(txn => txn.id === editingId);
    const receiptTotal = aiDraft?.receiptTotal;
    const decision = aiDraft?.decision;
    const income = simple === "income" || creditEntries[0].account.startsWith("Income:");
    const category = income ? creditEntries[0] : debitEntries[0];
    const categoryType = income ? "Income" : "Expenses";
    const suggest = decisions && !split && !aiDraft && !editingId && simple !== "transfer" &&
      debitEntries.length === 1 && creditEntries.length === 1 && (txnPayee.trim() || txnNarration.trim()) &&
      (!category.account || category.account.startsWith(categoryType + ":"));
    const mismatch = receiptTotal && !matchesReceiptTotal(receiptTotal, debitEntries, creditEntries);
    const subject = japanese && !household && (split ? "SharedExpense" : taxSuggestion(txnPayee + " " + txnNarration, debitEntries));
    const entry = (): RuleEntry => split ? { date: txnDate, businessShareBp: percentToBasisPoints(split.percent) }
      : ruleEntry(txnDate, debitEntries, settings.defaultCurrency);
    const canSplit = !household && settings.defaultCurrency === "JPY" &&
      ledger.accounts.some(a => a.name === draw || a.name === contribution) &&
      debitEntries.length === 1 && creditEntries.length === 1 &&
      (!debitEntries[0].account || debitEntries[0].account.startsWith("Expenses:")) &&
      (!creditEntries[0].account || /^(Assets|Liabilities):/.test(creditEntries[0].account) || creditEntries[0].account === contribution) &&
      [...debitEntries, ...creditEntries].every(p => (!p.currency || p.currency === "JPY") && !p.comment && !p.taxComment && !p.metadata);
    return (
      <div className="accounting-panel accounting-journal" ref={journal} tabIndex={-1}
        {...receiptEvents(setAttachment, showError, saving)}>
        <div className="accounting-panel-header">
          <h3>{editingId ? t("txn.edit") : t("txn.new")}{household && <small className="accounting-book-label">{t("book.household")}</small>}</h3>
          {original && <DeleteTransaction txn={original} editor={{ saving, setSaving }} />}
        </div>
        {aiDraft && <p className="accounting-review">{t("ai.review")}</p>}
        {decision && <div className="accounting-decision-status" role="status">
          {tFormat(decision.failed ? "decision.fallback" : "decision.result", decision.label, decision.applied, decision.total)}
          {!decision.failed && decision.applied < decision.total && " " + t("decision.kept")}
        </div>}
        <div className="accounting-review-grid">
          <ReceiptPreview drive={api.drive} value={attachment} />
          <fieldset className="accounting-form" disabled={busy}>
            {receiptTotal && <div className="accounting-receipt-total" data-mismatch={!!mismatch}>
              <span>{t("receipt.readTotal")}</span>
              <strong>{formatReceiptTotal(receiptTotal)} {currencyLabel(settings.defaultCurrency)}</strong>
              {mismatch && <small role="alert">{t("receipt.totalMismatch")}</small>}
            </div>}
            <label>{t("date")}{guess("date", txnDate === aiDraft?.date)}</label>
            <input ref={dateInput} type="date" value={txnDate} onChange={(e) => setTxnDate(e.target.value)} />

            <label>{t("txn.payee")}{guess("payee", txnPayee === aiDraft?.payee)}</label>
            <AutocompleteInput
              value={txnPayee}
              onChange={setTxnPayee}
              suggestions={ledger ? collectPayees(ledger).map((c) => c.label) : []}
              placeholder={t("txn.payee")}
            />

            <label>{t("txn.narration")}{guess("narration", txnNarration === aiDraft?.narration)}</label>
            <AutocompleteInput
              value={txnNarration}
              onChange={setTxnNarration}
              suggestions={ledger ? collectNarrations(ledger, txnPayee || undefined).map((c) => c.label) : []}
              placeholder={t("txn.narration")}
            />

            {suggest && decisions && <DecisionSuggestion client={decisions}
              line={{ date: txnDate, payee: txnPayee, description: txnNarration, kind: categoryType }}
              allowTag={!parseTagsAndLinks(txnMarkers)?.tags.some(tag => foodLabel(tag, japanese))}
              apply={({ account, tag }) => {
                handleEntryChange(income ? "credit" : "debit", 0, "account", account);
                if (tag) setTxnMarkers(("#" + tag + " " + txnMarkers).trim());
              }} />}
            {split ? <SplitForm paths={bookPaths} draft={split} change={setSplit} date={txnDate} home={target?.ledger}
              original={original} cancel={splitId(original) ? undefined : () => setSplit(undefined)} />
              : simple ? renderSimple(simple) : <>
                {canSplit && <button className="accounting-btn accounting-btn-sm" type="button" onClick={startSplit}>
                  {t("split.title")}
                </button>}
                {renderPostingGroup("debit", t("table.debit"), debitEntries)}
                {renderPostingGroup("credit", t("table.credit"), creditEntries)}
              </>}

            <MarkerField value={txnMarkers} onChange={setTxnMarkers}
              scoped={debitEntries.some(showRowTag)} food={debitEntries.some(p => isFood(p.account))} />
            <details className="accounting-option" open={showAttachment}
              onToggle={e => setShowAttachment(e.currentTarget.open)}>
              <summary>{t("txn.document")}{!attachment && <small>{t("receipt.drop")}</small>}</summary>
              <AttachmentField drive={api.drive} moveDefault={moveAttachments} rememberMove={rememberMove}
                value={attachment} onChange={setAttachment} disabled={busy} />
            </details>
            <details className="accounting-option" open={showOptions} onToggle={e => setShowOptions(e.currentTarget.open)}>
              <summary>{t("txn.more")}</summary>
              <div className="accounting-form">
                <label>{t("txn.note")}</label>
                <input
                  type="text"
                  value={txnNote}
                  onChange={(e) => setTxnNote(e.currentTarget.value)}
                  placeholder={t("txn.note")}
                />

                {!occurrence && !getTxnMeta(ledger.transactions.find(txn => txn.id === editingId)?.metadata, occurrenceKey) && <label>
                  <input type="checkbox" checked={monthly} onChange={e => setMonthly(e.currentTarget.checked)} />
                  {" "}{t("txn.monthly")}
                </label>}

                <label>
                  <input
                    type="checkbox"
                    checked={txnFlag === "!"}
                    onChange={(e) => setTxnFlag(e.target.checked ? "!" : "*")}
                  />
                  {" "}{t("txn.flag.incomplete")}
                </label>

                <label>
                  <input
                    type="checkbox"
                    checked={showAllAccounts}
                    onChange={(e) => setShowAllAccounts(e.target.checked)}
                  />
                  {" "}{t("txn.showAllAccounts")}
                </label>
              </div>
            </details>
          </fieldset>
        </div>
        <RuleTools api={api} profile={settings.taxProfile} disabled={saving || store.saving}
          entry={entry()} suggestion={subject || undefined} />

        <div className="accounting-form-actions">
          <button className="accounting-btn accounting-btn-primary" disabled={busy} onClick={() => submit(false)}>
            {t("save")}
          </button>
          {!editingId && <button className="accounting-btn" disabled={busy} onClick={() => submit(true)}>
            {t("txn.next")}
          </button>}
          <button className="accounting-btn" disabled={busy} onClick={() => {
            setEditingId(null);
            setAttachment("");
            setAiDraft(undefined);
            setNextReceipt(false);
            setView("main");
          }}>
            {t("cancel")}
          </button>
        </div>
      </div>
    );
  }

  if (view === "addAccount") {
    return (
      <div className="accounting-panel">
        <h3>{t("accounts.open")}</h3>
        <div className="accounting-form">
          <label>{t("accounts.type")}</label>
          <select value={accType} onChange={(e) => setAccType(e.target.value as AccountType)}>
            {ACCOUNT_TYPES.map((at) => (
              <option key={at} value={at}>{t(`account.${at.toLowerCase()}`)}</option>
            ))}
          </select>

          <label>{t("accounts.name")}</label>
          <input
            type="text"
            value={accName}
            onChange={(e) => setAccName(e.target.value)}
            placeholder={t("accounts.nameExample")}
          />

          <label>{t("date")}</label>
          <input type="date" value={accDate} onChange={(e) => setAccDate(e.target.value)} />
        </div>

        <div className="accounting-form-actions">
          <button className="accounting-btn accounting-btn-primary" onClick={handleSubmitAccount}>
            {t("save")}
          </button>
          <button className="accounting-btn" onClick={() => setView("main")}>
            {t("cancel")}
          </button>
        </div>
      </div>
    );
  }

  if (view === "addBalance") {
    return (
      <div className="accounting-panel">
        <h3>{editingBalance === null ? t("balance.new") : t("balance.edit")}</h3>
        <div className="accounting-form">
          <label>{t("date")}</label>
          <input type="date" value={balanceDate} onChange={(e) => setBalanceDate(e.target.value)} />

          <label>{t("account")}</label>
          <select value={balanceAccount} onChange={(e) => setBalanceAccount(e.target.value)}>
            <option value="">{t("account")}</option>
            {ledger.accounts.map((a) => (
              <option key={a.name} value={a.name}>{tAccount(a.name)}</option>
            ))}
          </select>

          <label>{t("amount")}</label>
          <input
            type="number"
            value={balanceAmount}
            onChange={(e) => setBalanceAmount(e.target.value)}
            placeholder={t("amount")}
            step="any"
          />

          <label>{t("currency")}</label>
          <input
            type="text"
            value={balanceCurrency}
            onChange={(e) => setBalanceCurrency(e.target.value.toUpperCase())}
            placeholder={settings.defaultCurrency}
          />
        </div>

        <div className="accounting-form-actions">
          <button className="accounting-btn accounting-btn-primary" onClick={handleSubmitBalance}>
            {t("save")}
          </button>
          <button className="accounting-btn" onClick={() => { setEditingBalance(null); setView("main"); }}>
            {t("cancel")}
          </button>
        </div>
      </div>
    );
  }

  if (view === "templates") {
    return (
      <div className="accounting-panel">
        <h3>{t("template.title")}</h3>
        <div className="accounting-actions">
          <button className="accounting-btn accounting-btn-primary" onClick={() => startEditTemplate(null)}>
            + {t("template.new")}
          </button>
          <button className="accounting-btn accounting-btn-sm" onClick={handleResetTemplates}>
            {t("template.resetDefaults")}
          </button>
        </div>

        <div className="accounting-account-list">
          {bookTemplates.map((tmpl) => (
            <div key={tmpl.id} className="accounting-account-item" style={{ flexDirection: "column", alignItems: "flex-start", gap: 4 }}>
              <div style={{ display: "flex", width: "100%", justifyContent: "space-between", alignItems: "center" }}>
                <span style={{ fontWeight: 600 }}>/{tmpl.name}</span>
                <div style={{ display: "flex", gap: 4 }}>
                  <button className="accounting-btn accounting-btn-sm" onClick={() => startEditTemplate(tmpl)}>
                    {t("edit")}
                  </button>
                  <button className="accounting-btn accounting-btn-sm" onClick={() => handleDeleteTemplate(tmpl.id)}>
                    {t("delete")}
                  </button>
                </div>
              </div>
              <span style={{ fontSize: 12, color: "var(--ac-muted)" }}>{tmpl.description}</span>
              <span style={{ fontSize: 11, color: "var(--ac-muted)" }}>
                {tmpl.postings.map((p) => tAccount(p.account)).join(" / ")}
              </span>
            </div>
          ))}
        </div>

        <div className="accounting-form-actions">
          <button className="accounting-btn" onClick={() => setView("main")}>
            {t("close")}
          </button>
        </div>
      </div>
    );
  }

  if (view === "editTemplate") {
    const accounts = ledger?.accounts || [];
    return (
      <div className="accounting-panel">
        <h3>{editingTemplate ? t("template.edit") : t("template.new")}</h3>
        <div className="accounting-form">
          <label>{t("template.name")}</label>
          <input
            type="text"
            value={tplName}
            onChange={(e) => setTplName(e.target.value)}
            placeholder="売上入金"
          />

          <label>{t("template.description")}</label>
          <input
            type="text"
            value={tplDescription}
            onChange={(e) => setTplDescription(e.target.value)}
            placeholder={t("template.description")}
          />

          <label>{t("template.payee")}</label>
          <input
            type="text"
            value={tplPayee}
            onChange={(e) => setTplPayee(e.target.value)}
            placeholder={t("template.payee")}
          />

          <label>{t("template.narration")}</label>
          <input
            type="text"
            value={tplNarration}
            onChange={(e) => setTplNarration(e.target.value)}
            placeholder={t("template.narration")}
          />

          <h4>{t("template.postings")}</h4>
          {tplPostings.map((p, i) => (
            <div key={i} className="accounting-posting-row">
              <select
                value={p.account}
                onChange={(e) => handleTplPostingChange(i, "account", e.target.value)}
              >
                <option value="">{t("account")}</option>
                {accounts.map((a) => (
                  <option key={a.name} value={a.name}>{tAccount(a.name)}</option>
                ))}
              </select>
              <input
                type="number"
                value={p.multiplier === null ? "" : p.multiplier}
                onChange={(e) => handleTplPostingChange(i, "multiplier", e.target.value)}
                placeholder={t("template.auto")}
                title={t("template.multiplier")}
                step="any"
              />
              <select
                value={p.taxCategory || ""}
                onChange={(e) => handleTplPostingChange(i, "taxCategory", e.target.value)}
              >
                <option value="">{t("tax.none")}</option>
                {TAX_CATEGORIES.map((tc) => (
                  <option key={tc} value={tc}>{t(`tax.${tc}`)}</option>
                ))}
              </select>
              {tplPostings.length > 2 && (
                <button
                  className="accounting-btn accounting-btn-sm"
                  onClick={() => setTplPostings((prev) => prev.filter((_, j) => j !== i))}
                >
                  ×
                </button>
              )}
            </div>
          ))}
          <button
            className="accounting-btn accounting-btn-sm"
            onClick={() => setTplPostings((prev) => [...prev, { account: "", multiplier: null }])}
          >
            + {t("template.addPosting")}
          </button>
        </div>

        <div className="accounting-form-actions">
          <button className="accounting-btn accounting-btn-primary" onClick={handleSaveTemplate}>
            {t("save")}
          </button>
          <button className="accounting-btn" onClick={() => setView("templates")}>
            {t("cancel")}
          </button>
        </div>
      </div>
    );
  }

  // Main view
  const openReport = (activeReport: "dashboard" | "journal") => {
    const annual = activeReport === "dashboard" && !household;
    setState({
      activeReport, pendingOnly: false, filterDateFrom: annual ? fiscalPeriod.start : "",
      filterDateTo: annual ? fiscalPeriod.end : "", filterQuery: "", filterAccount: "",
    });
    if (fileId) {
      api.selectFile?.(fileId, fileName);
    }
  };

  const recentTransactions = [...ledger.transactions]
    .sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id))
    .slice(0, 5);
  const balanceDirectives = ledger.directives
    .map((dir, index) => ({ dir, index }))
    .filter((item): item is { dir: Extract<typeof item.dir, { type: "balance" }>; index: number } => item.dir.type === "balance");

  return (
    <div className="accounting-panel">
      <div className="accounting-panel-header">
        <h3><span className="accounting-brand"><Icon name="book" size={20} /></span>{t("plugin.name")}</h3>
        <button className="accounting-link" onClick={() => openReport("dashboard")}>
          <Icon name="dashboard" size={15} />{t("report.dashboard")}
        </button>
        <Guide />
      </div>

      <details className="accounting-option">
        <summary>{household && t("book.household") + " · "}{fileName}</summary>
        {bookControls}
      </details>
      <div className="accounting-year">
        <Icon name="calendar" />
        {availableYears.length > 1 ? (
          <select
            value={currentFiscalYear}
            onChange={(e) => handleSwitchYear(Number(e.target.value))}
            aria-label={tFormat("fiscal.year", currentFiscalYear)}
          >
            {availableYears.map((y) => (
              <option key={y.year} value={y.year}>{tFormat("fiscal.year", y.year)}</option>
            ))}
          </select>
        ) : (
          <strong>{tFormat("fiscal.year", currentFiscalYear)}</strong>
        )}
        <button className="accounting-link" disabled={store.saving} onClick={handleCarryForward}>
          {t("fiscal.carryForward")} <Icon name="next" size={14} />
        </button>
      </div>

      {currentReceipt && <button className="accounting-link" onClick={() => linkReceipt(currentReceipt)}>
        <Icon name="attach" />{t("receipt.menu")}
      </button>}
      <div className="accounting-entry">
        <button className="accounting-btn accounting-btn-primary" onClick={() => {
          prefillForm(defaultDate, "", "", [], []);
          if (nextReceipt && api.workspaceFiles) window.requestAnimationFrame(() => {
            setShowAttachment(true);
          });
        }}>
          <Icon name="plus" size={18} />{t(nextReceipt && api.workspaceFiles ? "receipt.next" : "txn.new")}
        </button>
        <button className="accounting-btn accounting-btn-ai" onClick={() => setShowAiModal(true)}>
          <Icon name="spark" size={18} />{t(nextReceipt && !api.workspaceFiles ? "ai.next" : "ai.button")}
        </button>
      </div>
      {ledger.transactions.some(txn => getTxnMeta(txn.metadata, scheduleKey)) && (
        <details className="accounting-recurring">
          <summary>{tFormat("txn.drafts", drafts.length)} · {selectedMonth}</summary>
          <input type="month" aria-label={t("date")} value={selectedMonth} min={fiscalPeriod.start.slice(0, 7)}
            max={fiscalPeriod.end.slice(0, 7)} onChange={e => {
              const value = e.currentTarget.value;
              if (/^[1-9]\d{3}-(0[1-9]|1[0-2])$/.test(value) && value + "-01" >= fiscalPeriod.start && value + "-01" <= fiscalPeriod.end) setMonth(value);
            }} />
          {drafts.map(({ txn, key, date }) => (
            <button key={key} className="accounting-link" onClick={() => loadForm(txn, true, date, key)}>
              {displayDate(date)} · {txn.payee || txn.narration || txn.postings[0].account}
            </button>
          ))}
        </details>
      )}
      <div className="accounting-tools">
        <button title={t("accounts.open")} onClick={() => { setAccDate(fiscalPeriod.start); setView("addAccount"); }}>
          <Icon name="accounts" size={18} />{t("tools.accounts")}
        </button>
        <button
          title={t("balance.new")}
          onClick={() => {
            setEditingBalance(null);
            setBalanceDate(localDate());
            setBalanceAccount("");
            setBalanceAmount("");
            setBalanceCurrency(settings.defaultCurrency);
            setView("addBalance");
          }}
        >
          <Icon name="check" size={18} />{t("tools.balance")}
        </button>
        <button title={t("template.title")} onClick={() => setView("templates")}>
          <Icon name="template" size={18} />{t("tools.templates")}
        </button>
      </div>

      <RuleTools api={api} profile={settings.taxProfile} manage={!household}
        fiscalYear={settings.fiscalYearStartMonth === 1 ? currentFiscalYear : undefined} />

      {showAiModal && (
        <div className="accounting-dialog-overlay" onClick={closeAI}>
          <div {...(!api.workspaceFiles ? receiptEvents(file => handleAttachFiles([file]), error => setAiError(error.message), aiLoading) : {})}
            className="accounting-dialog" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 500 }}>
            <div className="accounting-dialog-header">
              <h3>{t("ai.title")}</h3>
              <button className="accounting-icon-btn" aria-label={t("close")} onClick={closeAI}>×</button>
            </div>
            <div className="accounting-dialog-body">
              <p>{t(api.workspaceFiles ? "ai.desktopHint" : "ai.hint")}</p>
              {modelPicker(aiLoading)}
              <div style={{ position: "relative" }}>
                <textarea
                  ref={aiInputRef}
                  value={aiInput}
                  onChange={(e) => handleAiInputChange(e.target.value)}
                  onKeyDown={handleAiKeyDown}
                  placeholder={t("ai.placeholder")}
                  disabled={aiLoading}
                  autoFocus
                  rows={3}
                />
                {showAc && (
                  <div className="accounting-autocomplete">
                    {acItems.map((tmpl, i) => (
                      <div
                        key={tmpl.id}
                        className={`accounting-autocomplete-item${i === acIndex ? " accounting-autocomplete-active" : ""}`}
                        onMouseDown={(e) => { e.preventDefault(); handleAcSelect(tmpl); }}
                        onMouseEnter={() => setAcIndex(i)}
                      >
                        <span className="accounting-autocomplete-name">/{tmpl.name}</span>
                        <span className="accounting-autocomplete-desc">{tmpl.description}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
              {!api.workspaceFiles && <div className="accounting-actions">
                <button className="accounting-btn accounting-btn-sm" disabled={aiLoading} onClick={() => camera.current?.click()}>
                  {t("receipt.camera")}
                </button>
                <input hidden ref={camera} type="file" accept="image/*" capture="environment"
                  onChange={e => { void handleAttachFiles(e.target.files); e.target.value = ""; }} />
                {currentReceipt && props.fileId && <button className="accounting-btn accounting-btn-sm" disabled={aiLoading}
                  onClick={attachCurrentReceipt}>{t("receipt.menu")}</button>}
                <button
                  type="button"
                  className="accounting-btn accounting-btn-sm"
                  onClick={() => aiFileInputRef.current?.click()}
                  disabled={aiLoading}
                >
                  <Icon name="attach" /> {t("ai.attach.button")}
                </button>
                <input
                  ref={aiFileInputRef}
                  type="file"
                  accept="image/*,application/pdf"
                  multiple
                  style={{ display: "none" }}
                  onChange={(e) => {
                    handleAttachFiles(e.target.files);
                    if (aiFileInputRef.current) aiFileInputRef.current.value = "";
                  }}
                />
                {aiAttachments.map((att, i) => (
                  <span
                    key={i}
                    className="accounting-ai-attachment"
                    title={att.file.name}
                  >
                    <span style={{ marginRight: 4 }}>{att.file.type.startsWith("image/") ? "\u{1F5BC}" : "\u{1F4C4}"}</span>
                    <span className="accounting-ai-attachment-name">{att.file.name}</span>
                    <button
                      type="button"
                      className="accounting-ai-attachment-remove"
                      onClick={() => removeAttachment(i)}
                      aria-label={t("ai.attach.remove")}
                      disabled={aiLoading}
                    >
                      ×
                    </button>
                  </span>
                ))}
              </div>}
              {!api.workspaceFiles && <small className="accounting-drop-hint">{t("receipt.drop")}</small>}
              {aiAttachments.length === 1 && <ReceiptPreview drive={api.drive} value={aiAttachments[0].file} />}
              {decisions && !!aiAttachments.length && <label>
                <input type="checkbox" checked={classify} disabled={aiLoading} onChange={e => setClassify(e.currentTarget.checked)} />
                {tFormat("decision.receipt", decisions.label)}
              </label>}
              {aiAttachments.length > 1 && <p>{t("ai.multiple")}</p>}
              {aiLoading && (
                <div style={{ fontSize: 12, color: "var(--ac-muted)", marginTop: 8 }}>{t("ai.loading")}</div>
              )}
              {aiError && (
                <pre className="accounting-ai-result">{aiError}</pre>
              )}
            </div>
            <div className="accounting-dialog-footer">
              <button className="accounting-btn" onClick={closeAI}>{t("cancel")}</button>
              <button className="accounting-btn accounting-btn-primary" onClick={handleAiSubmit} disabled={aiLoading || (!aiInput.trim() && aiAttachments.length === 0)}>
                {t("ai.submit")}
              </button>
            </div>
          </div>
        </div>
      )}

      <div className="accounting-stats">
        <button
          type="button"
          className="accounting-stat"
          onClick={() => setShowAccountsModal(true)}
        >
          <span className="accounting-stat-label">{t("accounts.list")}</span>
          <span className="accounting-stat-value">{ledger.accounts.length}<Icon name="right" size={14} /></span>
        </button>
        <button type="button" className="accounting-stat" onClick={() => openReport("journal")}>
          <span className="accounting-stat-label">{t("report.journal")}</span>
          <span className="accounting-stat-value">{ledger.transactions.length}<Icon name="right" size={14} /></span>
        </button>
        <button
          type="button"
          className="accounting-stat"
          onClick={() => setShowBalancesModal(true)}
        >
          <span className="accounting-stat-label">{t("balance.list")}</span>
          <span className="accounting-stat-value">{balanceDirectives.length}<Icon name="right" size={14} /></span>
        </button>
      </div>

      {ledger.errors.length > 0 && (
        <div className="accounting-errors">
          {ledger.errors.some(e => e.messageKey === "error.beforeOpen") &&
            <OpeningDates ledger={ledger} period={fiscalPeriod} edit={txn => loadForm(txn, false)} save={persist}
              ai={api.gemini && {
                picker: modelPicker(false),
                ask: (systemPrompt, content) => api.gemini!.chat([{ role: "user", content }], { ...modelOptions(false), systemPrompt }),
              }} />}
          {ledger.errors.filter(e => e.messageKey !== "error.beforeOpen").slice(0, 5).map((e, i) => (
            <div key={i} className={`accounting-error accounting-error-${e.severity}`}>
              <span>{formatLedgerErrorMessage(e)}</span>
              {e.messageKey === "error.balanceAssertion" && (
                <button
                  type="button"
                  className="accounting-error-action"
                  onClick={() => handleEditBalanceFromError(e)}
                >
                  {t("edit")}
                </button>
              )}
            </div>
          ))}
        </div>
      )}

      <h4>{t("txn.recent")}</h4>
      <div className="accounting-recent-txn-list">
        {recentTransactions.length === 0 ? (
          <div className="accounting-empty-state">{t("txn.empty")}</div>
        ) : recentTransactions.map((txn) => {
          const amountPosting = txn.postings.find((p) => p.amount !== null && p.amount > 0)
            || txn.postings.find((p) => p.amount !== null);
          const amount = amountPosting?.amount ?? null;
          const kind = txn.postings.some(p => p.account.startsWith("Income:")) ? "income"
            : txn.postings.some(p => p.account.startsWith("Expenses:")) ? "expenses" : "transfer";
          const accountSummary = txn.postings
            .slice(0, 2)
            .map((p) => tAccount(p.account))
            .join(" / ");
          return (
            <div key={txn.id} className="accounting-recent-row">
            <button
              type="button"
              className="accounting-recent-txn-item"
              title={mirrorId(txn) ? t("split.mirror") : [txn.payee, txn.narration, accountSummary].filter(Boolean).join(" · ")}
              disabled={txn.generatedPad || !!mirrorId(txn)} onClick={() => setState({ editingTxnId: txn.id })}
            >
              <span className={`accounting-symbol accounting-tone-${kind}`}><Icon name={kind} size={17} /></span>
              <span className="accounting-recent-main">
                <strong>{txn.payee || txn.narration || accountSummary}</strong>
                <span>{[!!(splitId(txn) || mirrorId(txn)) && t("split.title"), txn.payee && txn.narration, accountSummary].filter(Boolean).join(" · ")}</span>
              </span>
              <span className="accounting-recent-end">
                {amount !== null && amountPosting && (
                  <strong>{formatLedgerAmount(amountPosting, settings.decimalPlaces).replace(/^-/, "")} {currencyLabel(amountPosting.currency)}</strong>
                )}
                <span>{displayDate(txn.date)}</span>
              </span>
            </button>
            <button className="accounting-icon-btn" aria-label={t("txn.copy")} title={t("txn.copy")}
              disabled={txn.generatedPad || !!mirrorId(txn)} onClick={() => loadForm(txn, true)}><Icon name="copy" /></button>
            <DeleteTransaction txn={txn} />
            </div>
          );
        })}
      </div>

      {showAccountsModal && (
        <div className="accounting-dialog-overlay" onClick={() => setShowAccountsModal(false)}>
          <div className="accounting-dialog" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 520 }}>
            <div className="accounting-dialog-header">
              <h3>{t("accounts.list")}</h3>
              <button className="accounting-icon-btn" aria-label={t("close")} onClick={() => setShowAccountsModal(false)}>×</button>
            </div>
            <div className="accounting-dialog-body">
              <div className="accounting-account-list accounting-account-list-modal">
                {ledger.accounts.map((a) => (
                  <div
                    key={a.name}
                    className="accounting-account-item"
                  >
                    <button className="accounting-account-open" onClick={() => {
                      openGeneralLedger(a.name);
                      setShowAccountsModal(false);
                    }}>
                      <span className={`accounting-account-type accounting-type-${a.type.toLowerCase()}`}>
                        {t(`account.${a.type.toLowerCase()}`)}
                      </span>
                      <span className="accounting-account-name">{tAccount(a.name)}</span>
                    </button>
                    <button
                      className="accounting-icon-btn" aria-label={t("rename")}
                      onClick={() => {
                        setShowAccountsModal(false);
                        setRenameTarget({ target: "account", oldName: a.name });
                      }}
                      title={t("rename")}
                    >
                      <Icon name="edit" size={14} />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {showBalancesModal && (
        <div className="accounting-dialog-overlay" onClick={() => setShowBalancesModal(false)}>
          <div className="accounting-dialog" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 560 }}>
            <div className="accounting-dialog-header">
              <h3>{t("balance.list")}</h3>
              <button className="accounting-icon-btn" aria-label={t("close")} onClick={() => setShowBalancesModal(false)}>×</button>
            </div>
            <div className="accounting-dialog-body">
              <div className="accounting-balance-list">
                {balanceDirectives.length === 0 ? (
                  <div className="accounting-empty-state">{t("balance.empty")}</div>
                ) : balanceDirectives.map(({ dir, index }) => (
                  <button
                    key={`${dir.date}:${dir.account}:${dir.currency}:${index}`}
                    type="button"
                    className="accounting-balance-item"
                    onClick={() => startEditBalanceDirective(index)}
                  >
                    <span className="accounting-balance-date">{displayDate(dir.date)}</span>
                    <span className="accounting-balance-account">{tAccount(dir.account)}</span>
                    <span className="accounting-balance-amount">
                      {formatLedgerAmount(dir, settings.decimalPlaces)} {dir.currency}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {renameTarget && (
        <RenameDialog
          ledger={ledger}
          target={renameTarget.target}
          oldName={renameTarget.oldName}
          onRename={persist}
          onClose={() => setRenameTarget(null)}
        />
      )}

      <h4>{t("tools.data")}</h4>
      <div className="accounting-io">
        <button className="accounting-btn" onClick={() => setShowImport(true)}>
          <Icon name="upload" />{t("import.csv")}
        </button>
        <button className="accounting-btn" onClick={handleExportFreeeCSV} disabled={exporting}>
          <Icon name="download" />{exporting ? t("export.exporting") : t("export.freeeCSV")}
        </button>
        {api.sheets && (
          <button className="accounting-btn" onClick={handleExportGoogleSheets} disabled={exporting}>
            <Icon name="download" />{exporting ? t("export.exporting") : t("export.googleSheets")}
          </button>
        )}
      </div>

      {showImport && (
        <CsvImportDialog decisions={decisions}
          ledger={ledger}
          settings={settings}
          path={fileName}
          rules={rules.filter(rule => rule.ledger === fileName)}
          remember={async additions => {
            const next = mergeRules(rules, additions);
            await api.storage.set("bankRules", next);
            setRules(next);
          }}
          onImport={async (newLedger) => {
            if (!await persist(newLedger)) return false;
            setShowImport(false);
            return true;
          }}
          onClose={() => setShowImport(false)}
        />
      )}
    </div>
  );
}
