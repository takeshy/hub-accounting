import * as React from "react";
import { comparisonPeriods, type ComparisonMode } from "../core/period-comparison";
import { getFiscalYear } from "../core/fiscal";
import { localDate } from "../format";
import { t, tFormat } from "../i18n";
import { displayDate, useBook } from "../store";
import { DashboardView } from "./DashboardView";
import { usePeriodLedger } from "./useLedgerFile";

export function HouseholdOverview({ from, to }: { from: string; to: string }) {
  const { settings, fileName: path } = useBook();
  const [mode, setMode] = React.useState<ComparisonMode>("month");
  const [throughToday, setThroughToday] = React.useState(false);
  const today = localDate();
  const startMonth = settings.fiscalYearStartMonth;
  const display = displayDate;
  const multiYear = getFiscalYear(from, startMonth) !== getFiscalYear(to, startMonth) &&
    /(^|\/)\d{4}\.(beancount|bean|ledger)$/i.test(path);
  const { current, previous, single, label } = comparisonPeriods({ start: from, end: to }, mode, startMonth,
    throughToday && mode !== "off" && !multiYear ? today : undefined);
  const left = usePeriodLedger(current);
  const right = usePeriodLedger(multiYear ? undefined : previous);
  const comparing = previous && !multiYear;
  const baseline = comparing && right.ledger && right.ledger.transactions.some(txn =>
    txn.date >= previous.start && txn.date <= previous.end &&
    txn.postings.some(p => p.currency === settings.defaultCurrency && p.amount !== null))
    ? { ledger: right.ledger, period: previous, label: single ? previous.start.slice(0, 7)
      : t(label === "compare.year" ? "period.lastYear" : "compare.old") } : undefined;
  const choices: ComparisonMode[] = single ? ["month", "year", "off"] : ["year", "off"];
  const active = !single && mode === "month" ? "year" : mode;
  const showPeriod = (start: string, end: string) => display(start) + " – " + display(end);
  const message = left.error || (multiYear && previous ? t("compare.crossYear") : comparing && !baseline
    ? right.error || (right.ledger ? t("compare.noData") : t("compare.loading")) : "");
  return <>
    <div className="accounting-compare-bar">
      <div className="accounting-compare-choices" role="group" aria-label={t("compare.title")}>
        {choices.map(choice => <button type="button" key={choice} aria-pressed={active === choice}
          onClick={() => setMode(choice)}>{t(choice === "off" ? "compare.off" :
            choice === "month" ? "compare.month" : single ? "compare.yearAgo" : label)}</button>)}
      </div>
      {comparing && from <= today && today < to && <label>
        <input type="checkbox" checked={throughToday} onChange={e => setThroughToday(e.currentTarget.checked)} />
        {t("compare.through")}
      </label>}
      {comparing && <small>{throughToday && current.end !== to && showPeriod(from, current.end) + " · "}
        {tFormat("compare.against", showPeriod(previous.start, previous.end))}</small>}
    </div>
    {message && <p className="accounting-compare-status" role="status">{message}</p>}
    {left.path !== path && left.ledger && <p className="accounting-compare-status">{tFormat("compare.source", left.path)}</p>}
    {(left.ledger?.errors.length || baseline?.ledger.errors.length) ? <p className="accounting-compare-status">{t("report.partial")}</p> : null}
    {left.ledger && <DashboardView ledger={left.ledger} dateFrom={from} dateTo={current.end}
      currency={settings.defaultCurrency} decimals={settings.decimalPlaces} dateFormat={settings.dateFormat}
      comparison={baseline} />}
  </>;
}
