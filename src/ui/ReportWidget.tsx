import * as React from "react";
import { localDate } from "../format";
import { t } from "../i18n";
import { useStore, type LedgerFiles } from "../store";
import { monthRange } from "../core/workflows";
import { generateBalanceSheet, generateIncomeStatement, generateTrialBalance } from "../core/reports";
import { BalanceSheetView, IncomeStatementView, TrialBalanceView, EmbeddedReport } from "./MainView";
import { DashboardView } from "./DashboardView";
import { useLanguage } from "./useLanguage";
import { useLedgerFile } from "./useLedgerFile";

const reports = new Map([
  ["income-statement", "report.incomeStatement"], ["balance-sheet", "report.balanceSheet"],
  ["trial-balance", "report.trialBalance"], ["dashboard", "report.dashboard"],
]);

function readConfig(config: unknown) {
  const { ledger, month, report } = (config ?? {}) as Record<string, unknown>;
  return {
    ledger: typeof ledger === "string" ? ledger : "",
    month: typeof month === "string" ? month : "",
    report: typeof report === "string" ? report : "income-statement",
  };
}

export function validLedgerPath(path: string) {
  return /\.(beancount|bean|ledger)$/i.test(path) && !path.includes("\\") &&
    path.split("/").every(part => part && !part.startsWith("."));
}

function ConfigEditor({ config, onChange }: { config: unknown; onChange: (value: unknown) => void }) {
  const data = readConfig(config);
  useLanguage();
  return <div className="accounting-settings accounting-form">
    <label>{t("widget.path")}
      <input value={data.ledger} placeholder="accounting/2026.beancount" onChange={e => onChange({ ...data, ledger: e.target.value })} />
    </label>
    <label>{t("report.select")}
      <select value={data.report} onChange={e => onChange({ ...data, report: e.target.value })}>
        {[...reports].map(([value, label]) => <option key={value} value={value}>{t(label)}</option>)}
      </select>
    </label>
    <label>{t("widget.month")}
      <input type="month" value={data.month} onChange={e => onChange({ ...data, month: e.target.value })} />
    </label>
  </div>;
}

export function reportWidget(drive: LedgerFiles) {
  return {
    type: "accounting-report",
    label: t("widget.title"),
    defaultConfig: readConfig({}),
    defaultSize: { w: 6, h: 5 },
    ConfigEditor,
    render: (config: unknown) => <Report drive={drive} config={config} />,
  };
}

function Report({ drive, config }: { drive: LedgerFiles; config: unknown }) {
  const lang = useLanguage();
  const { settings, ledger: active, fileName, settingsReady } = useStore();
  const data = readConfig(config);
  const { ledger: path, report } = data;
  const month = data.month || localDate().slice(0, 7);
  const valid = validLedgerPath(path) && reports.has(report) && /^[1-9]\d{3}-(0[1-9]|1[0-2])$/.test(month);
  const [revision, reload] = React.useReducer((n: number) => n + 1, 0);
  const selected = path === fileName && !!active;
  const result = useLedgerFile(drive, valid && !selected ? path : "", revision);
  if (!valid) return <p>{t("report.invalidBlock")}</p>;
  const ledger = selected ? active : result?.ledger;
  if (!ledger || !settingsReady) return <p>{result?.error ?? t("file.loading")}</p>;
  const { start, end } = monthRange(month);
  const currency = ledger.options.operating_currency || settings.defaultCurrency;
  const decimals = settings.decimalPlaces;
  return <EmbeddedReport.Provider value={true}>
    <div className="accounting-main accounting-embed" lang={lang}>
      <strong>{t(reports.get(report)!)} · {month}</strong>
      {!selected && <button className="accounting-link" onClick={reload}>{t("widget.reload")}</button>}
      <small>{path}</small>
      {!!ledger.errors.length && <p>{t("report.partial")}</p>}
      {report === "income-statement" && <IncomeStatementView report={generateIncomeStatement(ledger, start, end, currency)} decimals={decimals} />}
      {report === "balance-sheet" && <BalanceSheetView report={generateBalanceSheet(ledger, end, currency)} decimals={decimals} />}
      {report === "trial-balance" && <TrialBalanceView report={generateTrialBalance(ledger, end, currency)} decimals={decimals} />}
      {report === "dashboard" && <DashboardView ledger={ledger} dateFrom={start} dateTo={end} currency={currency} decimals={decimals} />}
    </div>
  </EmbeddedReport.Provider>;
}
