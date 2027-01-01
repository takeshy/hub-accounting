import * as React from "react";
import { getFiscalYear, getFiscalYearRange } from "../core/fiscal";
import { isHousehold } from "../core/ledger";
import Big from "big.js";
import { comparisonAmounts, comparisonChange } from "../core/reports";
import { monthRange } from "../core/workflows";
import { formatNum } from "../format";
import { t, tAccount } from "../i18n";
import { useBook } from "../store";
import type { LedgerData } from "../types";
import { usePeriodLedger } from "./useLedgerFile";

export function Comparison({ initialMonth }: { initialMonth: string }) {
  const { ledger, settings } = useBook();
  const home = isHousehold(ledger);
  const [month, setMonth] = React.useState(initialMonth);
  const [mode, setMode] = React.useState("month");
  const { fiscalYearStartMonth, defaultCurrency: currency, decimalPlaces } = settings;
  const year = getFiscalYear(month + "-01", fiscalYearStartMonth);
  const annual = home && mode === "annual";
  const current = annual ? getFiscalYearRange(year, fiscalYearStartMonth) : monthRange(month);
  const previous = annual ? getFiscalYearRange(year - 1, fiscalYearStartMonth) : monthRange(month, mode === "year" ? -12 : -1);
  const now = usePeriodLedger(current);
  const before = usePeriodLedger(previous);
  const label = (range: typeof current) => annual ? range.start.slice(0, 7) + " – " + range.end.slice(0, 7) : range.start.slice(0, 7);

  function table(left: LedgerData, right: LedgerData) {
    if (home && !right.transactions.some(txn => txn.date >= previous.start && txn.date <= previous.end)) {
      return <p>{t("compare.noData")}</p>;
    }
    const x = comparisonAmounts(left, current, currency);
    const y = comparisonAmounts(right, previous, currency);
    const names = [...new Set([...x.values.keys(), ...y.values.keys()])].sort();
    const zero = new Big(0);
    const row = (label: string, value = zero, old = zero) => {
      const { difference, percent } = comparisonChange(value, old);
      return <tr key={label}>
        <td>{tAccount(label)}</td><td>{formatNum(value.toNumber(), decimalPlaces)}</td><td>{formatNum(old.toNumber(), decimalPlaces)}</td>
        <td>{formatNum(difference, decimalPlaces)}</td>
        <td>{percent !== null ? formatNum(percent, 1) + "%" : "—"}</td>
      </tr>;
    };
    return <>
      {(left.errors.length > 0 || right.errors.length > 0) && <p>{t("report.partial")}</p>}
      <div className="accounting-table-wrap">
        <table className="accounting-table accounting-comparison">
          <thead><tr><th>{t("account")} ({currency})</th><th>{label(current)}</th><th>{label(previous)}</th>
            <th>{t("report.change")}</th><th>%</th></tr></thead>
          <tbody>{names.map(name => row(name, x.values.get(name), y.values.get(name)))}</tbody>
          <tfoot>{row(t(home ? "home.balance" : "report.netIncome"), x.net, y.net)}</tfoot>
        </table>
      </div>
    </>;
  }

  return <div className="accounting-report">
    <div className="accounting-filters">
      <input aria-label={t("date")} type="month" value={month} onChange={e => {
        if (/^[1-9]\d{3}-(0[1-9]|1[0-2])$/.test(e.currentTarget.value)) setMonth(e.currentTarget.value);
      }} />
      <select aria-label={t(home ? "compare.report" : "report.comparison")} value={mode} onChange={e => setMode(e.currentTarget.value)}>
        <option value="month">{t("period.lastMonth")}</option>
        <option value="year">{t("period.yearAgo")}</option>
        {home && <option value="annual">{t("compare.fullYear")}</option>}
      </select>
    </div>
    <small>{now.path}{now.path !== before.path && " / " + before.path}</small>
    {now.ledger && before.ledger ? table(now.ledger, before.ledger) : <p>{now.error ?? before.error}</p>}
  </div>;
}
