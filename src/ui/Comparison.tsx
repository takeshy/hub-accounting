import * as React from "react";
import { getFiscalYear } from "../core/fiscal";
import Big from "big.js";
import { comparisonAmounts, comparisonChange } from "../core/reports";
import { monthRange } from "../core/workflows";
import { formatNum } from "../format";
import { t, tAccount } from "../i18n";
import { LedgerFiles, useStore } from "../store";
import type { LedgerData } from "../types";
import { useLedgerFile } from "./useLedgerFile";

export function Comparison({ initialMonth, ledger, drive }: { ledger: LedgerData; drive: LedgerFiles; initialMonth: string }) {
  const { fileName: path, settings } = useStore();
  const [month, setMonth] = React.useState(initialMonth);
  const [offset, setOffset] = React.useState(-1);
  const current = monthRange(month);
  const previous = monthRange(month, offset);
  const { fiscalYearStartMonth, defaultCurrency: currency, decimalPlaces } = settings;
  const source = (range: typeof current) => {
    if (ledger.transactions.some(txn => txn.date >= range.start && txn.date <= range.end)) return path;
    const year = getFiscalYear(range.start, fiscalYearStartMonth);
    return path.replace(/(^|\/)\d{4}(\.(?:beancount|bean|ledger))$/i, (_, prefix: string, suffix: string) => prefix + year + suffix);
  };
  const a = source(current);
  const b = source(previous);
  const now = useLedgerFile(drive, a === path ? "" : a);
  const before = useLedgerFile(drive, b === path ? "" : b);
  const first = a === path ? ledger : now?.ledger;
  const second = b === path ? ledger : before?.ledger;

  function table(left: LedgerData, right: LedgerData) {
    if ([left, right].some(data => data.options.operating_currency && data.options.operating_currency !== currency)) {
      return <p>{t("report.currencyMismatch")}</p>;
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
          <thead><tr><th>{t("account")} ({currency})</th><th>{month}</th><th>{previous.start.slice(0, 7)}</th>
            <th>{t("report.change")}</th><th>%</th></tr></thead>
          <tbody>{names.map(name => row(name, x.values.get(name), y.values.get(name)))}</tbody>
          <tfoot>{row(t("report.netIncome"), x.net, y.net)}</tfoot>
        </table>
      </div>
    </>;
  }

  return <div className="accounting-report">
    <div className="accounting-filters">
      <input aria-label={t("date")} type="month" value={month} onChange={e => {
        if (/^[1-9]\d{3}-(0[1-9]|1[0-2])$/.test(e.currentTarget.value)) setMonth(e.currentTarget.value);
      }} />
      <select aria-label={t("report.comparison")} value={offset} onChange={e => setOffset(Number(e.currentTarget.value))}>
        <option value={-1}>{t("period.lastMonth")}</option>
        <option value={-12}>{t("period.yearAgo")}</option>
      </select>
    </div>
    <small>{a}{a !== b && " / " + b}</small>
    {first && second ? table(first, second) : <p>{now?.error ?? before?.error}</p>}
  </div>;
}
