/**
 * MainView - Main content area for ledger display and reports.
 */

import * as React from "react";
import { t, tAccount } from "../i18n";
import { displayDate, useStore, setState, useSelectedLedger, LedgerFiles, StoreState, showError, saveLedger, findFile } from "../store";
import { useLanguage } from "./useLanguage";
import { ReportType, LedgerData, AccountBalance, Transaction } from "../types";
import { getTxnMeta } from "../core/metadata";
import { Comparison } from "./Comparison";
import { matchesMarker, monthRange } from "../core/workflows";
import { removeTransaction, updateTransaction } from "../core/ledger";
import { formatLedgerAmount } from "../core/formatter";
import { formatNum, currencyLabel, localDate } from "../format";

import {
  generateBalanceSheet,
  generateIncomeStatement,
  generateTrialBalance,
  generateGeneralLedger,
  generateSubsidiaryLedger,
  BalanceSheetReport,
  IncomeStatementReport,
  TrialBalanceReport,
} from "../core/reports";

import { generateConsumptionTaxReport, ConsumptionTaxReport } from "../core/tax";
import { getFiscalYear, ledgerFiscalYear, getFiscalYearRange } from "../core/fiscal";
import { DashboardView } from "./DashboardView";
import { Icon } from "./Icon";
import { HoverTooltip } from "./HoverTooltip";

interface PluginAPI {
  language?: string;
  drive: LedgerFiles;
  selectFile?(id: string, path: string, mime?: string): void;
  storage: {
    get(key: string): Promise<unknown>;
    set(key: string, value: unknown): Promise<void>;
  };
}

interface MainViewProps {
  api: PluginAPI;
  fileId?: string;
  filePath?: string;
  fileName?: string;
  fileContent?: string;
  language?: string;
}

export function MainView(props: MainViewProps) {
  const store = useStore();
  const { ledger, activeReport, settings, filterDateFrom, filterDateTo, filterAccount, filterQuery } = store;

  const lang = useLanguage(props.language ?? props.api.language);

  useSelectedLedger(props.api.drive, props.fileId, props.filePath ?? props.fileName, props.fileContent);

  if (!ledger) {
    return (
      <div className="accounting-main" lang={lang}>
        <div className="accounting-welcome">
          <Icon name="dashboard" size={32} />
          <h3>{t("report.dashboard")}</h3>
          <p>{store.loading ? t("file.loading") : t("file.select")}</p>
        </div>
      </div>
    );
  }

  const { pendingOnly } = store;
  const transactions = activeReport === "journal" ? filteredJournal(store, ledger) : [];
  const currency = settings.defaultCurrency;
  const today = localDate();

  const fiscalYear = ledgerFiscalYear(store.fileName, ledger, settings.fiscalYearStartMonth);
  const tabs: { key: ReportType; label: string }[] = [
    { key: "dashboard", label: t("report.dashboard") },
    { key: "journal", label: t("report.journal") },
    { key: "balance_sheet", label: t("report.balanceSheet") },
    { key: "income_statement", label: t("report.incomeStatement") },
    { key: "comparison", label: t("report.comparison") },
    { key: "trial_balance", label: t("report.trialBalance") },
    { key: "consumption_tax", label: t("report.consumptionTax") },
    { key: "general_ledger", label: t("report.generalLedger") },
    { key: "subsidiary_ledger", label: t("report.subsidiaryLedger") },
  ];

  const year = getFiscalYear(today, settings.fiscalYearStartMonth);
  const presets = [
    ["thisMonth", monthRange(today.slice(0, 7))],
    ["lastMonth", monthRange(today.slice(0, 7), -1)],
    ["thisYear", getFiscalYearRange(year, settings.fiscalYearStartMonth)],
    ["lastYear", getFiscalYearRange(year - 1, settings.fiscalYearStartMonth)],
  ] as const;
  const fy = getFiscalYearRange(fiscalYear, settings.fiscalYearStartMonth);
  const fiscalPeriod = activeReport === "dashboard" || activeReport === "general_ledger";
  const asOf = activeReport === "balance_sheet" || activeReport === "trial_balance";
  const journal = activeReport === "journal";
  const dateFrom = filterDateFrom || (fiscalPeriod ? fy.start : "1970-01-01");
  const dateTo = filterDateTo || (fiscalPeriod ? fy.end : today);

  return (
    <div className="accounting-main" lang={lang}>
      <nav className="accounting-tabs" aria-label={t("report.select")}>
        {tabs.map((tab) => (
          <button
            key={tab.key}
            className="accounting-tab"
            aria-current={activeReport === tab.key ? "page" : undefined}
            onClick={() => setState({ activeReport: tab.key })}
          >
            {tab.label}
          </button>
        ))}
      </nav>
      <div className="accounting-toolbar">
        <h3>{tabs.find(tab => tab.key === activeReport)?.label}</h3>
        <select
          className="accounting-report-picker"
          aria-label={t("report.select")}
          value={activeReport}
          onChange={e => setState({ activeReport: e.currentTarget.value as ReportType })}
        >
          {tabs.map(tab => <option key={tab.key} value={tab.key}>{tab.label}</option>)}
        </select>
        {activeReport !== "comparison" && <div className="accounting-period">
          <Icon name="calendar" />
          {!asOf && (
            <>
              <DateFilter label={t("filter.from")} value={filterDateFrom} fallback={fiscalPeriod ? fy.start : ""}
                onChange={filterDateFrom => setState({ filterDateFrom })} />
              <span>–</span>
            </>
          )}
          <DateFilter label={t("filter.to")} value={filterDateTo} fallback={journal ? "" : dateTo}
            onChange={filterDateTo => setState({ filterDateTo })} />
          {(filterDateTo || (!asOf && filterDateFrom)) && (
            <button className="accounting-icon-btn" title={t("reset")} aria-label={t("reset")}
              onClick={() => setState(asOf ? { filterDateTo: "" } : { filterDateFrom: "", filterDateTo: "" })}>
              <Icon name="reset" size={14} />
            </button>
          )}
        </div>}
      </div>
      {activeReport !== "comparison" && <div className="accounting-filters accounting-presets">
        {presets.map(([key, range]) => <button className="accounting-btn accounting-btn-sm" key={key}
          aria-pressed={filterDateTo === range.end && (asOf || filterDateFrom === range.start)}
          onClick={() => setState({ filterDateFrom: asOf ? "" : range.start, filterDateTo: range.end })}>
          {t("period." + key)}
        </button>)}
      </div>}
      {journal && (
        <div className="accounting-filters">
          <label className="accounting-search">
            <Icon name="search" />
            <input type="search" value={filterQuery} aria-label={t("search")}
              onChange={(e) => setState({ filterQuery: e.currentTarget.value })} placeholder={t("search")} />
          </label>
          <button className="accounting-btn" aria-pressed={!!pendingOnly}
            onClick={() => setState({ pendingOnly: !pendingOnly })}>
            {t("txn.flag.incomplete")} ({transactions.filter(txn => txn.flag === "!").length})
          </button>
          {filterAccount && (
            <button className="accounting-btn" onClick={() => setState({ filterAccount: "" })}>
              {tAccount(filterAccount)} ×
            </button>
          )}
        </div>
      )}

      <div className="accounting-report-content">
        {activeReport === "comparison" && <Comparison key={store.fileId} drive={props.api.drive} ledger={ledger} initialMonth={(filterDateTo || (today >= fy.start && today <= fy.end ? today : fy.end)).slice(0, 7)} />}
        {activeReport === "dashboard" && (
          <DashboardView ledger={ledger} dateFrom={dateFrom} dateTo={dateTo}
            currency={currency} decimals={settings.decimalPlaces} />
        )}
        {activeReport === "journal" && <JournalView api={props.api} ledger={ledger} transactions={transactions} />}
        {activeReport === "balance_sheet" && (
          <BalanceSheetView
            report={generateBalanceSheet(ledger, dateTo, currency)}
            decimals={settings.decimalPlaces}
          />
        )}
        {activeReport === "income_statement" && (
          <IncomeStatementView
            report={generateIncomeStatement(
              ledger,
              dateFrom,
              dateTo,
              currency
            )}
            decimals={settings.decimalPlaces}
          />
        )}
        {activeReport === "trial_balance" && (
          <TrialBalanceView
            report={generateTrialBalance(ledger, dateTo, currency)}
            decimals={settings.decimalPlaces}
          />
        )}
        {activeReport === "consumption_tax" && (
          <ConsumptionTaxView
            report={generateConsumptionTaxReport(
              ledger,
              dateFrom,
              dateTo,
              currency
            )}
            decimals={settings.decimalPlaces}
          />
        )}
        {activeReport === "general_ledger" && (
          <GeneralLedgerView ledger={ledger} dateFrom={dateFrom} dateTo={dateTo}
            currency={currency} decimals={settings.decimalPlaces} initialAccount={filterAccount} />
        )}
        {activeReport === "subsidiary_ledger" && (
          <SubsidiaryLedgerView
            ledger={ledger}
            dateFrom={dateFrom}
            dateTo={dateTo}
            currency={currency}
            decimals={settings.decimalPlaces}
          />
        )}
      </div>
    </div>
  );
}

/** Keep native keyboard/date-picker behavior while showing the configured date format at rest. */
function DateFilter({ label, value, fallback, onChange }: {
  label: string;
  value: string;
  fallback: string;
  onChange: (date: string) => void;
}) {
  const [editing, setEditing] = React.useState(false);
  return (
    <label className="accounting-date">
      <span>{value || fallback ? displayDate(value || fallback) : label}</span>
      <input type="date" aria-label={label} value={editing ? value : value || fallback}
        onChange={event => {
          setEditing(true);
          onChange(event.currentTarget.value);
        }}
        onBlur={() => setEditing(false)} />
    </label>
  );
}

/** Journal (transaction list) view */
function filteredJournal(store: StoreState, ledger: LedgerData) {
  const { filterDateFrom, filterDateTo, filterQuery, filterAccount } = store;

  let txns = ledger.transactions;

  // Apply filters
  if (filterDateFrom) {
    txns = txns.filter((t) => t.date >= filterDateFrom);
  }
  if (filterDateTo) {
    txns = txns.filter((t) => t.date <= filterDateTo);
  }
  if (filterQuery) {
    const q = filterQuery.trim().toLowerCase();
    txns = txns.filter(
      (t) =>
        matchesMarker(t, q) || t.narration.toLowerCase().includes(q) ||
        (t.payee && t.payee.toLowerCase().includes(q)) ||
        getTxnMeta(t.metadata, "note").toLowerCase().includes(q) ||
        getTxnMeta(t.metadata, "document").toLowerCase().includes(q) ||
        t.postings.some((p) => p.account.toLowerCase().includes(q) || tAccount(p.account).toLowerCase().includes(q))
    );
  }
  if (filterAccount) {
    txns = txns.filter((t) => t.postings.some((p) => p.account.includes(filterAccount)));
  }

  return txns;
}

function JournalView({ api, ledger, transactions }: { api: PluginAPI; ledger: LedgerData; transactions: Transaction[] }) {
  const store = useStore();
  const { settings } = store;
  async function openDocument(path: string) {
    const file = await findFile(api.drive, path);
    if (!file || !api.selectFile) throw new Error(t("receipt.missing"));
    api.selectFile(file.id, file.name, file.mimeType);
  }
  const txns = transactions.filter(txn => !store.pendingOnly || txn.flag === "!");

  // Sort by date descending
  txns.sort((a, b) => b.date.localeCompare(a.date));

  async function handleDelete(id: string) {
    if (!confirm(t("delete") + "?")) return;
    const newLedger = removeTransaction(ledger, id);
    await saveLedger(ledger, newLedger);
  }

  return (
    <div className="accounting-journal">
      {txns.length === 0 && (
        <p className="accounting-empty-state">
          {t("txn.empty")}
        </p>
      )}
      {txns.map((txn) => {
        const note = getTxnMeta(txn.metadata, "note");
        const document = getTxnMeta(txn.metadata, "document");
        return (
        <div key={txn.id} className={`accounting-txn-card ${txn.flag === "!" ? "accounting-txn-pending" : ""}`}>
          <div className="accounting-txn-header">
            <span className="accounting-txn-date">{displayDate(txn.date)}</span>
            <span className={`accounting-txn-flag ${txn.flag === "!" ? "accounting-flag-pending" : ""}`}>
              {txn.flag === "!" ? t("txn.flag.incomplete") : (
                <span role="img" aria-label={t("txn.flag.complete")}><Icon name="check" /></span>
              )}
            </span>
            {txn.payee && <span className="accounting-txn-payee">{txn.payee}</span>}
            <span className="accounting-txn-narration">{txn.narration}</span>
            {txn.flag === "!" && !txn.generatedPad && <button className="accounting-btn accounting-btn-sm"
              onClick={() => void saveLedger(ledger, updateTransaction(ledger, txn.id, { flag: "*" })).catch(showError)}>
              {t("txn.confirm")}
            </button>}
            <button className="accounting-icon-btn" aria-label={t("txn.copy")} title={t("txn.copy")}
              disabled={txn.generatedPad} onClick={() => setState({ copyTxnId: txn.id })}><Icon name="copy" /></button>
            <button
              className="accounting-icon-btn" aria-label={t("edit")}
              disabled={txn.generatedPad}
              onClick={() => setState({ editingTxnId: txn.id })}
              title={t("edit")}
            >
              <Icon name="edit" />
            </button>
            <button
              className="accounting-icon-btn accounting-btn-danger" aria-label={t("delete")}
              disabled={txn.generatedPad}
              onClick={() => void handleDelete(txn.id).catch(showError)}
              title={t("delete")}
            >
              <Icon name="delete" />
            </button>
          </div>
          <div className="accounting-txn-postings">
            {txn.postings.map((p, i) => (
              <div key={i} className="accounting-txn-posting">
                <HoverTooltip ledger={ledger} type="account" name={p.account}>
                  <span className="accounting-posting-account">{tAccount(p.account)}</span>
                </HoverTooltip>
                <span className={`accounting-posting-amount ${(p.amount || 0) < 0 ? "accounting-negative" : ""}`}>
                  {formatLedgerAmount(p, settings.decimalPlaces)}{" "}
                  <HoverTooltip ledger={ledger} type="currency" name={p.currency}>
                    <span>{currencyLabel(p.currency)}</span>
                  </HoverTooltip>
                  {p.taxCategory && (
                    <span className="accounting-tax-badge">{t(`tax.${p.taxCategory}`)}</span>
                  )}
                </span>
              </div>
            ))}
          </div>
          {(txn.tags.length > 0 || txn.links.length > 0) && (
            <div className="accounting-txn-tags">
              {txn.tags.map((tag) => (
                <button key={"#" + tag} className="accounting-tag" onClick={() => setState({ filterQuery: "#" + tag })}>#{tag}</button>
              ))}
              {txn.links.map(link => <button key={"^" + link} className="accounting-tag" onClick={() => setState({ filterQuery: "^" + link })}>^{link}</button>)}
            </div>
          )}
          {(note || document) && (
            <div className="accounting-txn-metadata">
              {note && <div className="accounting-txn-meta-line">{t("txn.note")}: {note}</div>}
              {document && <div className="accounting-txn-meta-line">{t("txn.document")}: <button className="accounting-link accounting-document"
                onClick={() => void openDocument(document).catch(showError)}>{document}</button></div>}
            </div>
          )}
        </div>
        );
      })}
    </div>
  );
}

/** Balance sheet view */
export function BalanceSheetView({ report, decimals }: { report: BalanceSheetReport; decimals: number }) {
  return (
    <div className="accounting-report">
      <div className="accounting-report-section">
        <h4>{t("account.assets")}</h4>
        <AccountBalanceList balances={report.assets} currencyCode={report.currency} decimals={decimals} />
        <div className="accounting-report-total">
          <strong>{t("report.total")}</strong>
          <strong>{formatNum(report.totalAssets, decimals)} {currencyLabel(report.currency)}</strong>
        </div>
      </div>

      <div className="accounting-report-section">
        <h4>{t("account.liabilities")}</h4>
        <AccountBalanceList balances={report.liabilities} currencyCode={report.currency} decimals={decimals} negate />
        <div className="accounting-report-total">
          <strong>{t("report.total")}</strong>
          <strong>{formatNum(report.totalLiabilities, decimals)} {currencyLabel(report.currency)}</strong>
        </div>
      </div>

      <div className="accounting-report-section">
        <h4>{t("account.equity")}</h4>
        <AccountBalanceList balances={report.equity} currencyCode={report.currency} decimals={decimals} negate />
        <div className="accounting-report-total">
          <strong>{t("report.total")}</strong>
          <strong>{formatNum(report.totalEquity, decimals)} {currencyLabel(report.currency)}</strong>
        </div>
      </div>
    </div>
  );
}

/** Income statement view */
export function IncomeStatementView({ report, decimals }: { report: IncomeStatementReport; decimals: number }) {
  return (
    <div className="accounting-report">
      <div className="accounting-report-section">
        <h4>{t("account.income")}</h4>
        <AccountBalanceList balances={report.income} currencyCode={report.currency} decimals={decimals} negate />
        <div className="accounting-report-total">
          <strong>{t("report.total")}</strong>
          <strong>{formatNum(report.totalIncome, decimals)} {currencyLabel(report.currency)}</strong>
        </div>
      </div>

      <div className="accounting-report-section">
        <h4>{t("account.expenses")}</h4>
        <AccountBalanceList balances={report.expenses} currencyCode={report.currency} decimals={decimals} />
        <div className="accounting-report-total">
          <strong>{t("report.total")}</strong>
          <strong>{formatNum(report.totalExpenses, decimals)} {currencyLabel(report.currency)}</strong>
        </div>
      </div>

      <div className="accounting-report-grand-total">
        <strong>{t("report.netIncome")}</strong>
        <strong className={report.netIncome < 0 ? "accounting-negative" : ""}>
          {formatNum(report.netIncome, decimals)} {currencyLabel(report.currency)}
        </strong>
      </div>
    </div>
  );
}

/** Trial balance view */
export function TrialBalanceView({ report, decimals }: { report: TrialBalanceReport; decimals: number }) {
  return (
    <div className="accounting-report">
      <div className="accounting-table-wrap">
        <table className="accounting-table">
          <thead>
            <tr>
              <th>{t("account")}</th>
              <th style={{ textAlign: "right" }}>{t("table.debit")}</th>
              <th style={{ textAlign: "right" }}>{t("table.credit")}</th>
            </tr>
          </thead>
          <tbody>
            {report.entries.map((entry) => (
              <tr key={entry.account}>
                <td>{tAccount(entry.account)}</td>
                {[entry.debit, entry.credit].map((amount, i) => <td key={i} style={{ textAlign: "right" }}>
                  {amount > 0 && <DetailAmount account={entry.account} text={formatNum(amount, decimals)} />}
                </td>)}
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="accounting-table-total">
              <td><strong>{t("report.total")}</strong></td>
              <td style={{ textAlign: "right" }}>
                <strong>{formatNum(report.totalDebit, decimals)}</strong>
              </td>
              <td style={{ textAlign: "right" }}>
                <strong>{formatNum(report.totalCredit, decimals)}</strong>
              </td>
            </tr>
          </tfoot>
        </table>
      </div>
    </div>
  );
}

/** Shared component for account balance lists */
export const EmbeddedReport = React.createContext(false);

function DetailAmount({ account, text }: { account: string; text: string }) {
  const store = useStore();
  const { ledger } = store;
  if (React.useContext(EmbeddedReport) || !ledger) return <span>{text}</span>;
  return <button className="accounting-link" title={tAccount(account) + " · " + t("report.generalLedger")}
    onClick={() => setState({
      activeReport: "general_ledger", filterAccount: account,
      filterDateFrom: store.activeReport === "income_statement" ? store.filterDateFrom || "1970-01-01" :
        ledger.transactions.reduce((date, txn) => txn.date < date ? txn.date : date, store.filterDateTo || localDate()),
      filterDateTo: store.filterDateTo || localDate(),
    })}>{text}</button>;
}

function AccountBalanceList({
  balances,
  currencyCode,
  decimals,
  negate,
}: {
  balances: AccountBalance[];
  currencyCode: string;
  decimals: number;
  negate?: boolean;
}) {
  return (
    <div className="accounting-balance-list">
      {balances.map((ab) => {
        const amount = ab.balances[currencyCode] || 0;
        const display = negate ? -amount : amount;
        return (
          <div key={ab.account} className="accounting-balance-row">
            <span className="accounting-balance-account">{tAccount(ab.account)}</span>
            <span className={`accounting-balance-amount ${display < 0 ? "accounting-negative" : ""}`}>
              <DetailAmount account={ab.account} text={formatNum(display, decimals) + " " + currencyLabel(currencyCode)} />
            </span>
          </div>
        );
      })}
    </div>
  );
}

/** Consumption tax report view */
function ConsumptionTaxView({ report, decimals }: { report: ConsumptionTaxReport; decimals: number }) {
  function TaxSection({ title, data }: { title: string; data: ConsumptionTaxReport["sales"] }) {
    return (
      <div className="accounting-report-section">
        <h4>{title}</h4>
        <table className="accounting-table">
          <thead>
            <tr>
              <th>{t("tax.category")}</th>
              <th style={{ textAlign: "right" }}>{t("amount")}</th>
              <th style={{ textAlign: "right" }}>{t("tax.taxAmount")}</th>
              <th style={{ textAlign: "right" }}>{t("tax.netAmount")}</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>{t("tax.rate10")}</td>
              <td style={{ textAlign: "right" }}>{formatNum(data.taxable10.totalAmount, decimals)}</td>
              <td style={{ textAlign: "right" }}>{formatNum(data.taxable10.taxAmount, decimals)}</td>
              <td style={{ textAlign: "right" }}>{formatNum(data.taxable10.netAmount, decimals)}</td>
            </tr>
            <tr>
              <td>{t("tax.rate8")}</td>
              <td style={{ textAlign: "right" }}>{formatNum(data.taxable8.totalAmount, decimals)}</td>
              <td style={{ textAlign: "right" }}>{formatNum(data.taxable8.taxAmount, decimals)}</td>
              <td style={{ textAlign: "right" }}>{formatNum(data.taxable8.netAmount, decimals)}</td>
            </tr>
            <tr>
              <td>{t("tax.exempt")}</td>
              <td style={{ textAlign: "right" }}>{formatNum(data.exempt.totalAmount, decimals)}</td>
              <td style={{ textAlign: "right" }}>-</td>
              <td style={{ textAlign: "right" }}>{formatNum(data.exempt.netAmount, decimals)}</td>
            </tr>
          </tbody>
          <tfoot>
            <tr className="accounting-table-total">
              <td><strong>{t("tax.totalTax")}</strong></td>
              <td></td>
              <td style={{ textAlign: "right" }}><strong>{formatNum(data.totalTax, decimals)}</strong></td>
              <td></td>
            </tr>
          </tfoot>
        </table>
      </div>
    );
  }

  return (
    <div className="accounting-report">
      <TaxSection title={t("tax.sales")} data={report.sales} />
      <TaxSection title={t("tax.purchases")} data={report.purchases} />
      <div className="accounting-report-grand-total">
        <strong>{t("tax.netPayable")}</strong>
        <strong className={report.netTaxPayable < 0 ? "accounting-negative" : ""}>
          {formatNum(report.netTaxPayable, decimals)} {currencyLabel(report.currency)}
        </strong>
      </div>
    </div>
  );
}

/** General ledger (勘定元帳) view - detail by account */
function GeneralLedgerView({
  ledger,
  dateFrom,
  dateTo,
  currency,
  decimals,
  initialAccount,
}: {
  ledger: LedgerData;
  dateFrom: string;
  dateTo: string;
  currency: string;
  decimals: number;
  initialAccount?: string;
}) {
  const [selectedAccount, setSelectedAccount] = React.useState(initialAccount || "");

  React.useEffect(() => {
    if (initialAccount) setSelectedAccount(initialAccount);
  }, [initialAccount]);

  // Get all accounts sorted
  const accounts = ledger.accounts
    .map((a) => a.name)
    .sort((a, b) => a.localeCompare(b));

  const report = selectedAccount
    ? generateGeneralLedger(ledger, selectedAccount, dateFrom, dateTo, currency)
    : null;

  return (
    <div className="accounting-report">

      <div className="accounting-ledger-selector">
        <select
          value={selectedAccount}
          onChange={(e) => setSelectedAccount(e.currentTarget.value)}
          className="accounting-ledger-select"
        >
          <option value="">{t("ledger.selectAccount")}</option>
          {accounts.map((acc) => (
            <option key={acc} value={acc}>
              {tAccount(acc)}
            </option>
          ))}
        </select>
      </div>

      {report && (
        <div className="accounting-report-section">
          <h4>{tAccount(report.account)}</h4>
          <table className="accounting-table">
            <thead>
              <tr>
                <th>{t("date")}</th>
                <th>{t("ledger.counterpart")}</th>
                <th>{t("txn.narration")}</th>
                <th style={{ textAlign: "right" }}>{t("table.debit")}</th>
                <th style={{ textAlign: "right" }}>{t("table.credit")}</th>
                <th style={{ textAlign: "right" }}>{t("ledger.balance")}</th>
              </tr>
            </thead>
            <tbody>
              {report.openingBalance !== 0 && (
                <tr className="accounting-ledger-opening">
                  <td></td>
                  <td colSpan={2}><em>{t("ledger.openingBalance")}</em></td>
                  <td style={{ textAlign: "right" }}>
                    {report.openingBalance > 0 ? formatNum(report.openingBalance, decimals) : ""}
                  </td>
                  <td style={{ textAlign: "right" }}>
                    {report.openingBalance < 0 ? formatNum(-report.openingBalance, decimals) : ""}
                  </td>
                  <td style={{ textAlign: "right" }} className="accounting-mono">
                    {formatNum(report.openingBalance, decimals)}
                  </td>
                </tr>
              )}
              {report.entries.length === 0 && (
                <tr>
                  <td colSpan={6} style={{ textAlign: "center", color: "var(--ac-muted)" }}>
                    {t("ledger.noEntries")}
                  </td>
                </tr>
              )}
              {report.entries.map((entry, i) => (
                <tr
                  key={i}
                  className="accounting-ledger-row"
                  onClick={() => setState({ editingTxnId: entry.txnId })}
                >
                  <td className="accounting-txn-date">{displayDate(entry.date)}</td>
                  <td className="accounting-ledger-counterpart">
                    {entry.counterpart.split(", ").map((c) => tAccount(c)).join(", ")}
                  </td>
                  <td>
                    {entry.payee && <span className="accounting-txn-payee">{entry.payee} </span>}
                    {entry.narration}
                  </td>
                  <td style={{ textAlign: "right" }} className="accounting-mono">
                    {entry.debit > 0 ? formatNum(entry.debit, decimals) : ""}
                  </td>
                  <td style={{ textAlign: "right" }} className="accounting-mono">
                    {entry.credit > 0 ? formatNum(entry.credit, decimals) : ""}
                  </td>
                  <td
                    style={{ textAlign: "right" }}
                    className={`accounting-mono ${entry.balance < 0 ? "accounting-negative" : ""}`}
                  >
                    {formatNum(entry.balance, decimals)}
                  </td>
                </tr>
              ))}
            </tbody>
            {report.entries.length > 0 && (
              <tfoot>
                <tr className="accounting-table-total">
                  <td colSpan={3}><strong>{t("report.total")}</strong></td>
                  <td style={{ textAlign: "right" }}>
                    <strong>{formatNum(report.totalDebit, decimals)}</strong>
                  </td>
                  <td style={{ textAlign: "right" }}>
                    <strong>{formatNum(report.totalCredit, decimals)}</strong>
                  </td>
                  <td
                    style={{ textAlign: "right" }}
                    className={report.closingBalance < 0 ? "accounting-negative" : ""}
                  >
                    <strong>{formatNum(report.closingBalance, decimals)}</strong>
                  </td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      )}
    </div>
  );
}

/** Subsidiary ledger (補助元帳) view - detail by payee */
function SubsidiaryLedgerView({
  ledger,
  dateFrom,
  dateTo,
  currency,
  decimals,
}: {
  ledger: LedgerData;
  dateFrom: string;
  dateTo: string;
  currency: string;
  decimals: number;
}) {
  const [selectedPayee, setSelectedPayee] = React.useState("");

  // Collect unique payees from all transactions
  const payees = [...new Set(
    ledger.transactions
      .filter((t) => t.payee)
      .map((t) => t.payee!)
  )].sort();

  const report = selectedPayee
    ? generateSubsidiaryLedger(ledger, selectedPayee, dateFrom, dateTo, currency)
    : null;

  return (
    <div className="accounting-report">

      <div className="accounting-ledger-selector">
        <select
          value={selectedPayee}
          onChange={(e) => setSelectedPayee(e.currentTarget.value)}
          className="accounting-ledger-select"
        >
          <option value="">{t("ledger.selectPayee")}</option>
          {payees.map((p) => (
            <option key={p} value={p}>
              {p}
            </option>
          ))}
        </select>
      </div>

      {payees.length === 0 && (
        <p className="accounting-empty-state">
          {t("ledger.noPayees")}
        </p>
      )}

      {report && (
        <div className="accounting-report-section">
          <h4>{report.payee}</h4>
          <table className="accounting-table">
            <thead>
              <tr>
                <th>{t("date")}</th>
                <th>{t("account")}</th>
                <th>{t("txn.narration")}</th>
                <th style={{ textAlign: "right" }}>{t("table.debit")}</th>
                <th style={{ textAlign: "right" }}>{t("table.credit")}</th>
              </tr>
            </thead>
            <tbody>
              {report.entries.length === 0 && (
                <tr>
                  <td colSpan={5} style={{ textAlign: "center", color: "var(--ac-muted)" }}>
                    {t("ledger.noEntries")}
                  </td>
                </tr>
              )}
              {report.entries.map((entry, i) => (
                <tr
                  key={i}
                  className="accounting-ledger-row"
                  onClick={() => setState({ editingTxnId: entry.txnId })}
                >
                  <td className="accounting-txn-date">{displayDate(entry.date)}</td>
                  <td>{tAccount(entry.account)}</td>
                  <td>{entry.narration}</td>
                  <td style={{ textAlign: "right" }} className="accounting-mono">
                    {entry.debit > 0 ? formatNum(entry.debit, decimals) : ""}
                  </td>
                  <td style={{ textAlign: "right" }} className="accounting-mono">
                    {entry.credit > 0 ? formatNum(entry.credit, decimals) : ""}
                  </td>
                </tr>
              ))}
            </tbody>
            {report.entries.length > 0 && (
              <tfoot>
                <tr className="accounting-table-total">
                  <td colSpan={3}><strong>{t("report.total")}</strong></td>
                  <td style={{ textAlign: "right" }}>
                    <strong>{formatNum(report.totalDebit, decimals)}</strong>
                  </td>
                  <td style={{ textAlign: "right" }}>
                    <strong>{formatNum(report.totalCredit, decimals)}</strong>
                  </td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      )}
    </div>
  );
}
