import * as React from "react";
import { generateTagReport, type TagScope } from "../core/tag-report";
import { currencyLabel, formatNum } from "../format";
import { t, tAccount, tFormat } from "../i18n";
import { displayDate, useBook } from "../store";

const entryCount = (count: number) => count === 1 ? t("tags.single") : tFormat("tags.count", count);

export function TagReport({ from, to }: { from: string; to: string }) {
  const { ledger, settings } = useBook();
  const [scope, setScope] = React.useState<TagScope>("Expenses");
  const [selected, setSelected] = React.useState("");
  const [firstOnly, setFirstOnly] = React.useState(false);
  const currency = settings.defaultCurrency;
  const accounts = ledger.accounts.filter(a => a.type === scope);
  const account = accounts.some(a => a.name === selected) ? selected : "";
  const report = React.useMemo(() => generateTagReport(ledger, from, to, currency, scope, account, firstOnly),
    [ledger, from, to, currency, scope, account, firstOnly]);
  const money = (amount: number) => formatNum(amount, settings.decimalPlaces) + " " + currencyLabel(currency);
  const all = t(scope === "Expenses" ? "tags.allExpenses" : "tags.allIncome");

  return <section className="accounting-report-section accounting-tag-report">
    <div className="accounting-filters">
      {(["Expenses", "Income"] as const).map(type =>
        <button type="button" className="accounting-btn" key={type} aria-pressed={scope === type}
          onClick={() => { if (type !== scope) { setScope(type); setSelected(""); } }}>
          {t(type === "Expenses" ? "household.expense" : "household.income")}
        </button>)}
      <select className="accounting-ledger-select" value={account} aria-label={t("account")}
        onChange={e => setSelected(e.currentTarget.value)}>
        <option value="">{all}</option>
        {accounts.map(a => <option key={a.name} value={a.name}>{tAccount(a.name)}</option>)}
      </select>
    </div>
    <div className="accounting-chart-header">
      <h4>{account ? tAccount(account) : all} · {entryCount(report.count)}</h4>
      <strong>{money(report.total)}</strong>
    </div>
    {report.multiple && <div className="accounting-tag-mode">
      <label><input type="checkbox" checked={firstOnly} onChange={e => setFirstOnly(e.currentTarget.checked)} />
        {" "}{t("tags.firstOnly")}</label>
      {!firstOnly && <p>{t("tags.overlap")}</p>}
    </div>}
    {!report.count && <p className="accounting-empty-state">{t("tags.empty")}</p>}
    <TagRows report={report} money={money} displayDate={displayDate} />
  </section>;
}

export function TagRows({ report, money, displayDate }: {
  report: ReturnType<typeof generateTagReport>;
  money: (amount: number) => string;
  displayDate: (date: string) => string;
}) {
  const max = report.rows.reduce((m, row) => Math.max(m, Math.abs(row.amount)), Math.abs(report.total)) || 1;
  return <>{report.rows.map(row => <details key={row.tag} className="accounting-tag-row">
      <summary>
        <span className="accounting-tag-label">{row.tag ? "#" + row.tag : t("tags.untagged")}
          <small>{entryCount(row.entries.length)}</small>
        </span>
        <strong className={row.amount < 0 ? "accounting-negative" : ""}>{money(row.amount)}</strong>
        <span className="accounting-tag-share">{row.percentage === null ? "—" : formatNum(row.percentage, 1) + "%"}</span>
        <span aria-hidden="true" className="accounting-tag-track">
          <span className={row.amount < 0 ? "is-refund" : row.tag ? "" : "is-untagged"}
            style={{ width: Math.abs(row.amount) / max * 100 + "%" }} />
        </span>
      </summary>
      {row.entries.map(({ transaction: txn, amount }) => <div className="accounting-tag-detail" key={txn.id}>
        <time>{displayDate(txn.date)}</time>
        <span>{txn.flag === "!" && "! "}{[txn.payee, txn.narration].filter(Boolean).join(" · ") || "—"}</span>
        <strong>{money(amount)}</strong>
      </div>)}
    </details>)}</>;
}
