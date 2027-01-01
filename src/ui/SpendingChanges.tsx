import * as React from "react";
import { change, spendingChanges } from "../core/period-comparison";
import type { householdDashboard } from "../core/household-dashboard";
import { currencyLabel, formatNum } from "../format";
import { t, tAccount, tFormat } from "../i18n";

type Summary = ReturnType<typeof householdDashboard>;
type Row = ReturnType<typeof spendingChanges>[number];

function signed(value: number, format: (n: number) => string) {
  return (value > 0 ? "+" : "") + format(value);
}

function tone(diff: number, expense: boolean) {
  if (!diff) return "";
  return (diff < 0) === expense ? "is-good" : "is-warn";
}

export function Delta({ value, old, money, expense, rate, label }: {
  value: number | null; old: number | null; money: (n: number) => string;
  expense: boolean; rate: boolean; label: string;
}) {
  const format = rate ? (n: number) => formatNum(n, 1) + "%" : money;
  const delta = value === null || old === null ? null : change(value, old);
  const diff = delta?.difference ?? 0;
  return <div className="accounting-change">
    <span className={tone(diff, expense)}>{!delta ? "—" : rate
      ? signed(diff, n => formatNum(n, 1) + " " + t("compare.points"))
      : signed(diff, money) + (delta.percent === null ? "" : " (" + signed(delta.percent, n => formatNum(n, 1)) + "%)")}</span>
    <small>{label} {old === null ? "—" : format(old)}</small>
  </div>;
}

export function SpendingChanges({ current, previous, decimals, currency }: {
  current: Summary; previous: Summary; decimals: number; currency: string;
}) {
  const changes = React.useMemo(() => spendingChanges(current.categories, previous.categories), [current, previous]);
  const [expanded, setExpanded] = React.useState("");
  const amount = (n: number) => formatNum(n, decimals);
  const first = changes[0];
  if (!first) return null;
  const cells = (row: Omit<Row, "tags">) => <>
    <td>{amount(row.value)}</td><td>{amount(row.old)}</td>
    <td className={tone(row.difference, true)}>{signed(row.difference, amount)}</td>
    <td>{row.percent === null ? "—" : signed(row.percent, n => formatNum(n, 1)) + "%"}</td>
  </>;
  return <details className="accounting-report-section accounting-spending-changes">
    <summary>{t("compare.categories")}
      {first.difference !== 0 && <span>{tFormat("compare.biggest", tAccount(first.name))} <strong className={tone(first.difference, true)}>
        {signed(first.difference, amount)} {currencyLabel(currency)}</strong></span>}
    </summary>
    <div className="accounting-change-scroll">
      <table className="accounting-table accounting-comparison">
        <thead><tr><th>{t("household.category")} ({currency})</th><th>{t("compare.current")}</th>
          <th>{t("compare.old")}</th><th>{t("report.change")}</th><th>%</th></tr></thead>
        <tbody>{changes.map(row => {
          const canExpand = row.tags.some(tag => tag.name);
          const open = expanded === row.name && canExpand;
          return <React.Fragment key={row.name}>
            <tr><td>{canExpand
              ? <button type="button" className="accounting-link" aria-expanded={open}
                onClick={() => setExpanded(open ? "" : row.name)}>{open ? "▾" : "▸"} {tAccount(row.name)}</button>
              : tAccount(row.name)}</td>{cells(row)}</tr>
            {open && row.tags.map(tag => <tr key={tag.name} className="accounting-change-tag">
              <td>{tag.name ? "#" + tag.name : t("tags.untagged")}</td>{cells(tag)}
            </tr>)}
          </React.Fragment>;
        })}</tbody>
      </table>
    </div>
    <small>{t("home.primary")}</small>
  </details>;
}
