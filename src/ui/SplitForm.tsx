import * as React from "react";
import { activeOn } from "../core/ledger";
import { ledgerFiscalYear } from "../core/fiscal";
import {
  contribution, draw, householdCategory, householdPath, readSplit, sameYearHousehold, splitAmounts, transfer, type SplitDraft,
} from "../core/shared-expense";
import { formatNum } from "../format";
import { t, tAccount, tFormat } from "../i18n";
import { useBook } from "../store";
import { TAX_CATEGORIES, type LedgerData, type TaxCategory, type Transaction } from "../types";

interface Props {
  paths: string[];
  draft: SplitDraft;
  change: (draft: SplitDraft) => void;
  date: string;
  home?: LedgerData;
  original?: Transaction;
  cancel?: () => void;
}

export function SplitForm({ paths, draft, change, date, home, original, cancel }: Props) {
  const { ledger, fileName, settings } = useBook();
  const path = fileName;
  const { expense, personal, household, percent, total } = draft;
  const amounts = splitAmounts(total, percent);
  const set = (patch: Partial<SplitDraft>) => change({ ...draft, ...patch });
  const previous = React.useMemo(() => {
    if (!expense) return;
    let last: { date: string; split: SplitDraft } | undefined;
    for (const txn of ledger.transactions) {
      if (txn !== original && txn.postings[0]?.account === expense && txn.date <= date && (!last || txn.date >= last.date)) {
        const split = readSplit(txn);
        if (split) last = { date: txn.date, split };
      }
    }
    return last?.split;
  }, [expense, date, ledger, original]);
  const linked = householdPath(original);
  const start = settings.fiscalYearStartMonth;
  const valid = home && sameYearHousehold(home, household, ledgerFiscalYear(fileName, ledger, start), start);
  const accounts = (book: LedgerData, payment = false) => book.accounts
    .filter(a => activeOn(a, date) && (!a.currencies.length || a.currencies.includes("JPY"))
      && (payment ? a.type === "Assets" || a.type === "Liabilities" : a.type === "Expenses"))
    .map(a => <option key={a.name} value={a.name}>{tAccount(a.name)}</option>);

  return <section className="accounting-posting-group accounting-split">
    <div className="accounting-panel-header">
      <h4>{t("split.title")}</h4>
      {cancel && <button className="accounting-link" type="button" onClick={cancel}>{t("split.back")}</button>}
    </div>
    <label>{t("split.expense")}
      <select value={expense} onChange={e => {
        const name = e.currentTarget.value;
        set({ expense: name, category: householdCategory(name) });
      }}>
        <option value="">{t("ledger.selectAccount")}</option>
        {accounts(ledger)}
      </select>
    </label>
    <div className="accounting-split-values">
      <label>{t("split.total")}
        <input type="text" inputMode="numeric" value={total} onChange={e => set({ total: e.currentTarget.value })} />
      </label>
      <label>{t("split.percent")}
        <input type="text" inputMode="decimal" placeholder="0.01–99.99" value={percent}
          onChange={e => set({ percent: e.currentTarget.value })} />
      </label>
    </div>
    {previous && <button type="button" className="accounting-link"
      onClick={() => set({ percent: previous.percent, basis: previous.basis })}>
      {tFormat("split.reuse", previous.percent)}
    </button>}
    <div aria-live="polite">
      {amounts ? <div className="accounting-split-values accounting-split-preview">
        <span>{t("split.business")}<strong>{formatNum(amounts.business, 0)} JPY</strong></span>
        <span>{t("split.home")}<strong>{formatNum(amounts.household, 0)} JPY</strong></span>
      </div> : <small>{total && percent ? t("split.invalid") : t("split.hint")}</small>}
    </div>
    <label>{t("split.basis")}
      <input type="text" value={draft.basis} placeholder={t("split.example")}
        onChange={e => set({ basis: e.currentTarget.value })} />
    </label>
    <label>{t("split.tax")}
      <select value={draft.taxCategory ?? ""} onChange={e => set({ taxCategory: e.currentTarget.value as TaxCategory || undefined })}>
        <option value="">{t("tax.none")}</option>
        {TAX_CATEGORIES.map(tax => <option key={tax} value={tax}>{t("tax." + tax)}</option>)}
      </select>
    </label>
    <label>{t("split.payer")}
      <select value={personal ? "home" : "business"} onChange={e => set({ personal: e.currentTarget.value === "home", payment: "" })}>
        <option value="business">{t("split.paidBusiness")} · {tAccount(draw)}</option>
        <option value="home">{t("split.paidHome")} · {tAccount(contribution)}</option>
      </select>
    </label>
    {!personal && <label>{t("split.businessAccount")}
      <select value={draft.payment} onChange={e => set({ payment: e.currentTarget.value })}>
        <option value="">{t("ledger.selectAccount")}</option>
        {accounts(ledger, true)}
      </select>
    </label>}
    <label>{t("split.destination")}
      <select value={household} disabled={!!linked && paths.includes(linked)} onChange={e =>
        set(linked ? { household: e.currentTarget.value } :
          { household: e.currentTarget.value, category: householdCategory(expense), payment: personal ? "" : draft.payment })}>
        {!linked && <option value="">{t("split.only")}</option>}
        {household && !paths.includes(household) && <option value={household}>{household}</option>}
        {paths.map(name => <option key={name} value={name}>{name}</option>)}
      </select>
    </label>
    {!household ? <small>{t("split.separate")}</small> : valid ? <>
      <label>{t("split.category")}
        <select value={draft.category} onChange={e => set({ category: e.currentTarget.value })}>
          <option value="">{t("ledger.selectAccount")}</option>
          {accounts(home)}
        </select>
      </label>
      {personal && <label>{t("split.homeAccount")}
        <select value={draft.payment} onChange={e => set({ payment: e.currentTarget.value })}>
          <option value="">{t("ledger.selectAccount")}</option>
          {accounts(home, true)}
        </select>
      </label>}
      <small>{tFormat("split.pair", tAccount(transfer))}</small>
    </> : <small role="alert">{t("split.target")}</small>}
    {household && <div className="accounting-split-paths">
      <div>{t("split.business")} · {path}</div>
      <div>{t("split.home")} · {household}</div>
    </div>}
  </section>;
}
