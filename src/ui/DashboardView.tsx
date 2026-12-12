import * as React from "react";
import { getLanguage, t, tAccount, tFormat } from "../i18n";
import { formatNum, currencyLabel } from "../format";
import { LedgerData } from "../types";
import { ExpenseCategory, generateDashboardData } from "../core/reports";
import { Icon } from "./Icon";

interface DashboardViewProps {
  ledger: LedgerData;
  dateFrom: string;
  dateTo: string;
  currency: string;
  decimals: number;
}

export function DashboardView({ ledger, dateFrom, dateTo, currency, decimals }: DashboardViewProps) {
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
          <MonthlyChart months={months} money={money} series={[income, expenses]} />
        </div>
      )}
      <div className="accounting-chart-pair">
        {hasTransactions && worth.length > 1 && (
          <div className="accounting-report-section">
            <h4>{t("dashboard.netWorthTrend")}</h4>
            <MonthlyChart months={months} money={money} series={[worth]} />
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

/** Scale the plot to the host pane without scaling axis text or pointer targets. */
function MonthlyChart({ months, series, money }: {
  months: string[];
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
  const labels = line ? [t("dashboard.netWorth")] : [t("account.income"), t("account.expenses")];
  const values = series.flat();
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
  const right = months.length > 12 ? 26 : 18;
  const plot = Math.max(width - left - (line ? right : 4), 1);
  const slot = plot / (line ? months.length - 1 : months.length);
  const x = (i: number) => left + slot * (i + (line ? 0 : 0.5));
  const y = (v: number) => top + (bottom - top) * (high - v / step) / (high - low);
  const barWidth = Math.min(26, slot * 0.31);
  const gap = Math.min(4, slot * 0.09);
  const labelStep = Math.max(1, Math.ceil((months.length > 12 ? 54 : 36) / slot));
  const path = line ? series[0].map((v, i) => `${i ? "L" : "M"}${x(i)},${y(v)}`).join("") : "";
  const selected = active !== null && active < months.length ? active : null;
  const description = selected === null ? "" : [
    months[selected], ...series.map((s, i) => `${labels[i]} ${money(s[selected])}`),
  ].join("\n");

  return (
    <div className="accounting-chart-container" ref={ref}>
      <svg width="100%" height={bottom + 30} tabIndex={0} role="slider"
        aria-label={line ? t("dashboard.netWorthTrend") : t("dashboard.incomeExpenses")}
        aria-valuemin={1} aria-valuemax={months.length} aria-valuenow={(selected ?? 0) + 1}
        aria-valuetext={description || months[0]}
        onPointerMove={event => {
          const pos = event.clientX - event.currentTarget.getBoundingClientRect().left;
          setActive(Math.min(months.length - 1, Math.max(0, Math.round((pos - x(0)) / slot))));
        }}
        onPointerLeave={() => setActive(null)}
        onFocus={() => setActive(selected ?? 0)} onBlur={() => setActive(null)}
        onKeyDown={event => {
          if (event.key === "ArrowLeft") setActive(Math.max(0, (selected ?? 0) - 1));
          else if (event.key === "ArrowRight") setActive(Math.min(months.length - 1, (selected ?? 0) + 1));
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
            <path d={`${path}V${bottom}H${left}Z`} fill={`url(#${gradient})`} />
            <path d={path} stroke="currentColor" strokeWidth="2.5" strokeLinejoin="round" fill="none" />
          </>
        )}
        {months.map((month, i) => (
          <g key={month}>
            {selected === i && <line x1={x(i)} x2={x(i)} y1={top} y2={bottom}
              stroke="var(--ac-muted)" strokeDasharray="3 3" />}
            {line ? (
              (slot > 12 || selected === i) &&
              <circle cx={x(i)} cy={y(series[0][i])} r={selected === i ? 5 : 3.6}
                fill="currentColor" stroke="var(--ac-surface)" strokeWidth={1.6} />
            ) : series.map((s, j) => (
              <rect key={j} x={x(i) + (j ? gap / 2 : -barWidth - gap / 2)}
                y={Math.min(y(s[i]), y(0))} width={barWidth} height={Math.abs(y(0) - y(s[i]))}
                rx={Math.min(barWidth / 3, 4)} fill={j ? "var(--ac-expenses)" : "var(--ac-income)"}
                opacity={selected === null || selected === i ? 1 : 0.48} />
            ))}
            {(months.length - 1 - i) % labelStep === 0 && (
              <text x={Math.min(x(i), width - right)} y={bottom + 21} textAnchor="middle">
                {months.length > 12 ? month : tFormat("dashboard.month", Number(month.slice(5)))}
              </text>
            )}
          </g>
        ))}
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

function DonutChart({ data, decimals, unit }: { data: ExpenseCategory[]; decimals: number; unit: string }) {
  const [hover, setHover] = React.useState<number | null>(null);
  const total = data.reduce((sum, d) => sum + d.amount, 0);
  const selected = hover === null ? undefined : data[hover];
  let offset = 0;
  return (
    <div className="accounting-donut-container" onMouseLeave={() => setHover(null)}>
      <svg viewBox="0 0 140 140" className="accounting-donut-chart" aria-hidden="true" onMouseLeave={() => setHover(null)}>
        {data.map((d, i) => {
          const start = offset;
          offset += d.percentage;
          return (
            <circle key={d.account} cx="70" cy="70" r="58" pathLength="100" transform="rotate(-90 70 70)"
              fill="none" stroke={colors[i % colors.length]} strokeWidth={hover === i ? 21 : 17}
              strokeDasharray={`${d.percentage} 100`} strokeDashoffset={-start}
              opacity={selected && hover !== i ? 0.4 : 1} onMouseEnter={() => setHover(i)}>
              <title>{tAccount(d.account)} {formatNum(d.amount, decimals)} {unit}</title>
            </circle>
          );
        })}
        <text x="70" y="64" textAnchor="middle">{selected ? `${selected.percentage.toFixed(1)}%` : t("report.total")}</text>
        <text x="70" y="84" textAnchor="middle">{compact(selected?.amount ?? total)}</text>
      </svg>
      <div className="accounting-donut-legend">
        {data.map((d, i) => (
          <div key={d.account} className="accounting-donut-row" data-active={hover === i}
            onMouseEnter={() => setHover(i)} title={`${tAccount(d.account)} · ${formatNum(d.amount, decimals)} ${unit}`}>
            <i style={{ background: colors[i % colors.length] }} />
            <span>{tAccount(d.account)}</span>
            <strong>{formatNum(d.amount, decimals)}</strong>
            <small>{d.percentage.toFixed(1)}%</small>
          </div>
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
