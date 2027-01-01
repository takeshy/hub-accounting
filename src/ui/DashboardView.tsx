import * as React from "react";
import { getLanguage, t, tAccount, tFormat } from "../i18n";
import { formatNum, currencyLabel } from "../format";
import { AccountingSettings, LedgerData } from "../types";
import { dateFormatter } from "../store";
import { isHousehold } from "../core/ledger";
import { householdDashboard, spendingTrend } from "../core/household-dashboard";
import { generateTagReport } from "../core/tag-report";
import { generateDashboardData } from "../core/reports";
import { Icon } from "./Icon";
import { TagRows } from "./TagReport";
import { Delta, SpendingChanges } from "./SpendingChanges";
import type { Period } from "../core/period-comparison";

interface DashboardViewProps {
  ledger: LedgerData;
  dateFrom: string;
  dateTo: string;
  currency: string;
  decimals: number;
  dateFormat?: AccountingSettings["dateFormat"];
  comparison?: { ledger: LedgerData; period: Period; label: string };
}

export function DashboardView(props: DashboardViewProps) {
  return isHousehold(props.ledger) ? <HouseholdDashboard {...props} /> : <BusinessDashboard {...props} />;
}

function BusinessDashboard({ ledger, dateFrom, dateTo, currency, decimals }: DashboardViewProps) {
  const data = React.useMemo(
    () => generateDashboardData(ledger, dateFrom, dateTo, currency),
    [ledger, dateFrom, dateTo, currency]
  );
  const months = data.monthlySummary.map(d => d.month);
  const income = data.monthlySummary.map(d => d.income);
  const expenses = data.monthlySummary.map(d => d.expenses);
  const worth = data.netWorth.map(d => d.netWorth);
  const cards = [
    { icon: "income", label: t("account.income"), total: data.totalIncome, series: income },
    { icon: "expenses", label: t("account.expenses"), total: data.totalExpenses, series: expenses },
    { icon: "profit", label: t("report.netIncome"), total: data.totalIncome - data.totalExpenses,
      series: data.monthlySummary.map(d => d.income - d.expenses) },
    { icon: "wallet", label: t("dashboard.netWorth"), total: data.currentNetWorth, series: worth },
  ] as const;
  const unit = currencyLabel(currency);
  const money = (value: number) => `${formatNum(value, decimals)} ${unit}`;
  const hasTransactions = ledger.transactions.some(txn => txn.date >= dateFrom && txn.date <= dateTo);

  return (
    <div className="accounting-dashboard">
      <div className="accounting-dashboard-cards">
        {cards.map(card => (
          <div key={card.icon} className={`accounting-dashboard-card accounting-tone-${card.icon}`}>
            <div className="accounting-dashboard-label">
              <span className="accounting-symbol"><Icon name={card.icon} size={17} /></span>
              {card.label}
            </div>
            <div className={`accounting-value${card.total < 0 ? " accounting-negative" : ""}`}>
              {formatNum(card.total, decimals)} <small>{unit}</small>
            </div>
            {hasTransactions && card.series.length > 1 && <Sparkline values={card.series} />}
          </div>
        ))}
      </div>

      {!hasTransactions && <div className="accounting-empty-state">{t("dashboard.empty")}</div>}
      {hasTransactions && months.length > 0 && (
        <div className="accounting-report-section">
          <div className="accounting-chart-header">
            <h4>{t("dashboard.incomeExpenses")}</h4>
            <div className="accounting-chart-legend">
              <span className="accounting-tone-income"><i />{t("account.income")}</span>
              <span className="accounting-tone-expenses"><i />{t("account.expenses")}</span>
            </div>
          </div>
          <TrendChart dates={months} money={money} series={[income, expenses]} />
        </div>
      )}
      <div className="accounting-chart-pair">
        {hasTransactions && worth.length > 1 && (
          <div className="accounting-report-section">
            <h4>{t("dashboard.netWorthTrend")}</h4>
            <TrendChart dates={months} money={money} series={[worth]} />
          </div>
        )}
        {data.expenseBreakdown.length > 0 && (
          <div className="accounting-report-section">
            <h4>{t("dashboard.expenseBreakdown")}</h4>
            <DonutChart data={data.expenseBreakdown} decimals={decimals} unit={unit} />
          </div>
        )}
      </div>
    </div>
  );
}

function HouseholdDashboard({ ledger, dateFrom, dateTo, currency, decimals, dateFormat, comparison }: DashboardViewProps) {
  const data = React.useMemo(() => householdDashboard(ledger, dateFrom, dateTo, currency),
    [ledger, dateFrom, dateTo, currency]);
  const [selected, select] = React.useState("");
  const oldLedger = comparison?.ledger;
  const oldFrom = comparison?.period.start;
  const oldTo = comparison?.period.end;
  const old = React.useMemo(() => oldLedger && oldFrom && oldTo
    ? householdDashboard(oldLedger, oldFrom, oldTo, currency) : undefined, [oldLedger, oldFrom, oldTo, currency]);
  const category = data.categories.find(c => c.account === selected) ??
    data.categories.find(c => c.tagged) ?? data.categories[0];
  const account = category?.account;
  const tags = React.useMemo(() => account
    ? generateTagReport(ledger, dateFrom, dateTo, currency, "Expenses", account, true) : undefined,
  [ledger, dateFrom, dateTo, currency, account]);
  const unit = currencyLabel(currency);
  const money = (amount: number) => formatNum(amount, decimals) + " " + unit;
  const dates = data.trend.map(row => row.date);
  const reference = old && comparison ? {
    label: comparison.label, dates: old.trend.map(row => row.date),
    series: data.daily ? [old.trend.map(row => row.spent)] :
      [old.trend.map(row => row.income), old.trend.map(row => row.expenses)],
  } : undefined;
  const income = t("household.income");
  const spending = t("home.outflow");
  const cards = [
    { icon: "income", label: income, value: data.income, before: old?.income },
    { icon: "expenses", label: spending, value: data.expenses, before: old?.expenses },
    { icon: "wallet", label: t("home.balance"), value: data.balance, before: old?.balance },
    { icon: "profit", label: t("home.savings"), value: data.savingsRate, before: old?.savingsRate },
  ] as const;
  return <div className="accounting-dashboard accounting-household">
    <div className="accounting-dashboard-cards">
      {cards.map(({ icon, label, value, before }) => {
        const rate = icon === "profit";
        return <div key={icon} className={`accounting-dashboard-card accounting-tone-${icon}`}
          title={rate ? t("home.savingsHint") : undefined}>
          <div className="accounting-dashboard-label">
            <span className="accounting-symbol"><Icon name={icon} size={17} /></span>{label}
          </div>
          <div className={value !== null && value < 0 ? "accounting-value accounting-negative" : "accounting-value"}>
            {value === null ? "—" : <>{formatNum(value, rate ? 1 : decimals)} <small>{rate ? "%" : unit}</small></>}
          </div>
          {before !== undefined && <Delta value={value} old={before} money={money} rate={rate}
            label={comparison?.label ?? t("compare.old")} expense={icon === "expenses"} />}
        </div>;
      })}
    </div>
    {old && <SpendingChanges current={data} previous={old} decimals={decimals} currency={currency} />}
    {tags && account ? <div className="accounting-chart-pair accounting-spending">
      <section className="accounting-report-section">
        <div className="accounting-chart-header">
          <h4>{t("home.breakdown")}</h4>
          <small>{t(data.canDrawRing ? "home.pick" : "home.refunds")}</small>
        </div>
        <DonutChart data={data.categories} decimals={decimals} unit={unit} account={account} onSelect={select} />
      </section>
      <section className="accounting-report-section accounting-spending-tags">
        <div className="accounting-chart-header">
          <h4>{tFormat("home.tags", tAccount(account))}</h4>
          <strong>{money(tags.total)}</strong>
        </div>
        <TagRows key={account} report={tags} money={money} displayDate={dateFormatter(dateFormat ?? "yyyy-MM-dd")} />
        {tags.multiple && <small>{t("home.primary")}</small>}
      </section>
    </div> : <div className="accounting-empty-state">{t(data.active ? "home.noSpending" : "dashboard.empty")}</div>}
    <div className="accounting-chart-pair accounting-home-trends">
      {data.active && dates.length > 1 && <section className="accounting-report-section">
        <div className="accounting-chart-header">
          <h4>{t(data.daily ? "home.daily" : "home.monthly")}</h4>
          {reference && <small className="accounting-reference-label">{reference.label}</small>}
          {!data.daily && <div className="accounting-chart-legend">
            <span className="accounting-tone-income"><i />{income}</span>
            <span className="accounting-tone-expenses"><i />{spending}</span>
          </div>}
        </div>
        {data.daily
          ? <TrendChart dates={dates} reference={reference} series={[data.trend.map(r => r.spent)]} money={money}
            title={t("home.daily")} labels={[t("home.daily")]} extra={i => t("home.dailySpend") + " " + money(data.trend[i].expenses)} />
          : <TrendChart dates={dates} reference={reference} series={[data.trend.map(r => r.income), data.trend.map(r => r.expenses)]}
            money={money} title={t("home.monthly")} labels={[income, spending]}
            extra={i => t("home.balance") + " " + money(data.trend[i].balance)} />}
      </section>}
      {dates.length > 0 && <HouseholdTrend data={data} dates={dates} money={money} account={account} tags={tags}
        comparison={comparison} old={old} currency={currency} />}
    </div>
  </div>;
}

function HouseholdTrend({ data, dates, money, account, tags, comparison, old, currency }: {
  data: ReturnType<typeof householdDashboard>;
  dates: string[];
  money: (amount: number) => string;
  account?: string;
  tags?: ReturnType<typeof generateTagReport>;
  comparison?: DashboardViewProps["comparison"];
  old?: ReturnType<typeof householdDashboard>;
  currency: string;
}) {
  const [choice, setChoice] = React.useState("worth");
  const showPlot = data.active && dates.length > 1;
  const options = [{ id: "worth", label: t(showPlot ? "home.worth" : "dashboard.netWorth"), amount: data.worth }];
  if (account && tags && showPlot) {
    const label = (name: string) => tFormat(data.daily ? "home.categoryDaily" : "home.categoryMonthly", name);
    options.push({ id: "category", label: label(tAccount(account)), amount: tags.total });
    if (tags.rows.length > 1 || tags.rows[0]?.tag) {
      for (const row of tags.rows) {
        const name = row.tag ? "#" + row.tag : t("tags.untagged");
        options.push({ id: "#" + row.tag, label: label(tAccount(account) + " · " + name), amount: row.amount });
      }
    }
  }
  // When changing categories, retain a tag only if it exists in the new category.
  const selected = options.find(o => o.id === choice) ?? options[1] ?? options[0];
  const seriesFor = (rows: NonNullable<typeof tags>["rows"], keys: string[]) => spendingTrend(keys, data.daily,
    selected.id === "category" ? rows : rows.filter(row => "#" + row.tag === selected.id));
  const series = tags && selected.id !== "worth" ? seriesFor(tags.rows, dates) : undefined;
  let reference: Reference | undefined;
  if (old && comparison) {
    const keys = old.trend.map(r => r.date);
    const values = series && account ? seriesFor(generateTagReport(comparison.ledger, comparison.period.start,
      comparison.period.end, currency, "Expenses", account, true).rows, keys).map(row => row.value) : old.trend.map(r => r.worth);
    reference = { label: comparison.label, dates: keys, series: [values] };
  }
  return <section className="accounting-report-section">
    <div className="accounting-chart-header">
      {options.length === 1 ? <h4>{selected.label}</h4> :
        <select className="accounting-trend-picker" aria-label={t("home.series")} value={selected.id}
          onChange={e => setChoice(e.currentTarget.value)}>
          {options.map(o => <option value={o.id} key={o.id}>{o.label}</option>)}
        </select>}
      <strong title={series ? t("report.total") : t("home.worthHint")}>{money(selected.amount)}</strong>
    </div>
    {showPlot && <TrendChart dates={dates} reference={reference} series={[series ? series.map(r => r.value) : data.trend.map(r => r.worth)]}
      money={money} title={selected.label} labels={[series ? selected.label : t("dashboard.netWorth")]}
      extra={data.daily && series ? i => t("home.dailySpend") + " " + money(series[i].amount) : undefined} />}
  </section>;
}

function AreaGradient({ id }: { id: string }) {
  return (
    <defs>
      <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stopColor="currentColor" stopOpacity=".24" />
        <stop offset="100%" stopColor="currentColor" stopOpacity=".01" />
      </linearGradient>
    </defs>
  );
}

function Sparkline({ values }: { values: number[] }) {
  const id = React.useId();
  const min = Math.min(...values);
  const range = Math.max(...values) - min;
  const path = values.map((value, i) =>
    `${i ? "L" : "M"}${100 * i / (values.length - 1)},${range ? 29 - (value - min) / range * 24 : 18}`
  ).join("");
  return (
    <svg className="accounting-sparkline" viewBox="0 0 100 36" preserveAspectRatio="none" aria-hidden="true">
      <AreaGradient id={id} />
      <path d={`${path}V36H0Z`} fill={`url(#${id})`} />
      <path d={path} stroke="currentColor" strokeWidth="1.8" fill="none" strokeLinejoin="round"
        vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

interface Reference { label: string; dates: string[]; series: number[][] }

/** Scale the plot to the host pane without scaling axis text or pointer targets. */
function TrendChart({ dates, series, money, labels: supplied, title, extra, reference }: {
  reference?: Reference;
  title?: string;
  labels?: string[];
  extra?: (index: number) => string;
  dates: string[];
  series: [number[]] | [number[], number[]];
  money: (value: number) => string;
}) {
  const ref = React.useRef<HTMLDivElement>(null);
  const gradient = React.useId();
  const [width, setWidth] = React.useState(500);
  const [active, setActive] = React.useState<number | null>(null);
  React.useLayoutEffect(() => {
    const observer = new ResizeObserver(([entry]) => setWidth(Math.round(entry.contentRect.width)));
    observer.observe(ref.current!);
    return () => observer.disconnect();
  }, []);

  const line = series.length === 1;
  const daily = dates[0].length === 10;
  const labels = supplied ?? (line ? [t("dashboard.netWorth")] : [t("account.income"), t("account.expenses")]);
  const values = [...series.flat(), ...(reference?.series.flat() ?? [])];
  const min = Math.min(0, ...values);
  const max = Math.max(0, ...values);
  const rough = (max - min) / 4 || 1;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = ([1, 2, 2.5, 5, 10].find(n => n * power >= rough) ?? 10) * power;
  const low = Math.floor(min / step);
  const high = max === min ? 1 : Math.ceil(max / step);
  const ticks = Array.from({ length: high - low + 1 }, (_, i) => (low + i) * step);
  const left = Math.max(...ticks.map(n => compact(n).length)) * 7 + 12;
  const top = 12;
  const bottom = line ? 162 : width > 600 ? 210 : 178;
  const fullMonth = !daily && dates.length > 12;
  const right = fullMonth ? 26 : 18;
  const plot = Math.max(width - left - (line ? right : 4), 1);
  const slot = plot / (line ? dates.length - 1 : dates.length);
  const x = (i: number) => left + slot * (i + (line ? 0 : 0.5));
  const y = (v: number) => top + (bottom - top) * (high - v / step) / (high - low);
  const barWidth = Math.min(26, slot * 0.31);
  const gap = Math.min(4, slot * 0.09);
  const labelStep = Math.max(1, Math.ceil((fullMonth ? 54 : 36) / slot));
  const path = line ? series[0].map((v, i) => `${i ? "L" : "M"}${x(i)},${y(v)}`).join("") : "";
  function selectMonth(clientX: number, chart: SVGSVGElement) {
    const pos = clientX - chart.getBoundingClientRect().left;
    setActive(Math.min(dates.length - 1, Math.max(0, Math.round((pos - x(0)) / slot))));
  }
  const selected = active !== null && active < dates.length ? active : null;
  const description = selected === null ? "" : [
    dates[selected], ...series.map((s, i) => `${labels[i]} ${money(s[selected])}`),
    ...(extra ? [extra(selected)] : []),
    ...(reference?.dates[selected] ? [reference.dates[selected], ...reference.series.map((s, i) =>
      `${labels[i]} ${money(s[selected])}`)] : []),
  ].join("\n");

  return (
    <div className="accounting-chart-container" ref={ref}>
      <svg width="100%" height={bottom + 30} tabIndex={0} role="slider"
        aria-label={title ?? (line ? t("dashboard.netWorthTrend") : t("dashboard.incomeExpenses"))}
        aria-valuemin={1} aria-valuemax={dates.length} aria-valuenow={(selected ?? 0) + 1}
        aria-valuetext={description || dates[0]}
        onPointerMove={event => selectMonth(event.clientX, event.currentTarget)}
        onPointerLeave={() => setActive(null)}
        onFocus={() => setActive(selected ?? 0)} onBlur={() => setActive(null)}
        onKeyDown={event => {
          if (event.key === "ArrowLeft") setActive(Math.max(0, (selected ?? 0) - 1));
          else if (event.key === "ArrowRight") setActive(Math.min(dates.length - 1, (selected ?? 0) + 1));
          else if (event.key === "Escape") setActive(null);
          else return;
          event.preventDefault();
        }}
      >
        <AreaGradient id={gradient} />
        {ticks.map(tick => (
          <g key={tick}>
            <line x1={left} y1={y(tick)} x2={left + plot} y2={y(tick)}
              stroke="var(--ac-border)" strokeDasharray={tick === 0 ? undefined : "4 4"} />
            <text x={left - 10} y={y(tick) + 4} textAnchor="end">{compact(tick)}</text>
          </g>
        ))}
        {line && (
          <>
            <path d={`${path}V${y(0)}H${left}Z`} fill={`url(#${gradient})`} />
            <path d={path} stroke="currentColor" strokeWidth="2.5" strokeLinejoin="round" fill="none" />
          </>
        )}
        {dates.map((date, i) => (
          <g key={date}>
            {selected === i && <line x1={x(i)} x2={x(i)} y1={top} y2={bottom}
              stroke="var(--ac-muted)" strokeDasharray="3 3" />}
            {line ? (
              (slot > (daily ? 22 : 12) || selected === i || (daily && i === dates.length - 1)) &&
              <circle cx={x(i)} cy={y(series[0][i])} r={selected === i ? 5 : 3.6}
                fill="currentColor" stroke="var(--ac-surface)" strokeWidth={1.6} />
            ) : series.map((s, j) => (
              <rect key={j} x={x(i) + (j ? gap / 2 : -barWidth - gap / 2)}
                y={Math.min(y(s[i]), y(0))} width={barWidth} height={Math.abs(y(0) - y(s[i]))}
                rx={Math.min(barWidth / 3, 4)} fill={j ? "var(--ac-expenses)" : "var(--ac-income)"}
                opacity={selected === null || selected === i ? 1 : 0.48} />
            ))}
            {(dates.length - 1 - i) % labelStep === 0 && (
              <text x={Math.min(x(i), width - right)} y={bottom + 21} textAnchor="middle">
                {fullMonth ? date : tFormat(daily ? "home.day" : "dashboard.month", Number(date.slice(-2)))}
              </text>
            )}
          </g>
        ))}
        {reference?.series.map((points, index) => <path key={index} className="accounting-reference"
          d={points.slice(0, dates.length).map((v, i) => `${i ? "L" : "M"}${x(i)},${y(v)}`).join("")}
          fill="none" stroke={line ? "var(--ac-muted)" : index ? "var(--ac-warn)" : "var(--ac-good)"}
          strokeWidth="2" strokeDasharray="5 4" pointerEvents="none" />)}
      </svg>
      {selected !== null && (
        <div className="accounting-chart-tooltip" style={x(selected) > width / 2 ? { left: 8 } : { right: 8 }}>
          {description}
        </div>
      )}
    </div>
  );
}

const colors = ["#536ff0", "#18b6a0", "#ff9955", "#9875e9", "#ee7298", "#43afdf", "#d9ac42", "#7590b2"];

function DonutChart({ data, decimals, unit, account, onSelect }: {
  data: { account: string; amount: number; percentage: number | null }[];
  decimals: number;
  unit: string;
  account?: string;
  onSelect?: (account: string) => void;
}) {
  const [hover, setHover] = React.useState<number | null>(null);
  const Row = onSelect ? "button" : "div";
  const ring = data.every(d => d.percentage !== null);
  const total = data.reduce((sum, d) => sum + d.amount, 0);
  const selected = hover === null ? undefined : data[hover];
  let offset = 0;
  return (
    <div className="accounting-donut-container" onMouseLeave={() => setHover(null)}>
      {ring && <svg viewBox="0 0 140 140" className="accounting-donut-chart" aria-hidden="true" onMouseLeave={() => setHover(null)}>
        {data.map((d, i) => {
          if (!d.percentage) return null;
          const start = offset;
          offset += d.percentage;
          return (
            <circle key={d.account} cx="70" cy="70" r="58" pathLength="100" transform="rotate(-90 70 70)"
              fill="none" stroke={colors[i % colors.length]} strokeWidth={hover === i || (hover === null && d.account === account) ? 21 : 17}
              strokeDasharray={`${d.percentage} 100`} strokeDashoffset={-start}
              onClick={onSelect && (() => onSelect(d.account))}
              opacity={selected && hover !== i ? 0.4 : 1} onMouseEnter={() => setHover(i)}>
              <title>{tAccount(d.account)} {formatNum(d.amount, decimals)} {unit}</title>
            </circle>
          );
        })}
        <text x="70" y="64" textAnchor="middle">{selected ? `${selected.percentage?.toFixed(1)}%` : t("report.total")}</text>
        <text x="70" y="84" textAnchor="middle">{compact(selected?.amount ?? total)}</text>
      </svg>}
      <div className="accounting-donut-legend">
        {data.map((d, i) => (
          <Row key={d.account} className="accounting-donut-row" data-active={hover === i}
            type={onSelect ? "button" : undefined} aria-pressed={onSelect && d.account === account}
            onClick={onSelect && (() => onSelect(d.account))}
            onMouseEnter={() => setHover(i)} title={`${tAccount(d.account)} · ${formatNum(d.amount, decimals)} ${unit}`}>
            <i style={{ background: colors[i % colors.length] }} />
            <span>{tAccount(d.account)}</span>
            <strong>{formatNum(d.amount, decimals)}</strong>
            {d.percentage !== null && <small>{d.percentage.toFixed(1)}%</small>}
            {onSelect && <Icon name="right" size={13} />}
          </Row>
        ))}
      </div>
    </div>
  );
}

const compactFormats = {
  en: new Intl.NumberFormat("en", { notation: "compact", maximumSignificantDigits: 3 }),
  ja: new Intl.NumberFormat("ja", { notation: "compact", maximumSignificantDigits: 3 }),
};

function compact(value: number) {
  return compactFormats[getLanguage()].format(value);
}
