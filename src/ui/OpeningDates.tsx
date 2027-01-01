import * as React from "react";
import { t, tAccount, tFormat } from "../i18n";
import type { LedgerData, Transaction } from "../types";
import { earlyTransactions, fixOpeningDates, openingReview, type Period } from "../core/opening-dates";
import { openingAdvice, type AskModel } from "../ai/opening-dates";

interface Props {
  ledger: LedgerData;
  period: Period;
  edit: (txn: Transaction) => void;
  save: (ledger: LedgerData) => Promise<boolean>;
  ai?: { picker: React.ReactNode; ask?: AskModel };
}

export function OpeningDates(props: Props) {
  const entries = React.useMemo(() => earlyTransactions(props.ledger), [props.ledger]);
  return <>{entries.slice(0, 5).map(txn => <Review {...props} key={txn.id} txn={txn} />)}
    {entries.length > 5 && <small>{tFormat("diagnostics.more", entries.length - 5)}</small>}
  </>;
}

function Review({ ledger, period, txn, edit, save, ai }: Props & { txn: Transaction }) {
  const { rows, blocked } = openingReview(ledger, period, txn);
  const [advice, setAdvice] = React.useState<{ action: string; reason: string }>();
  const [error, setError] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [saving, setSaving] = React.useState(false);
  const request = React.useRef<AbortController | null>(null);
  React.useLayoutEffect(() => {
    setAdvice(undefined);
    setBusy(false);
    setError("");
    return () => {
      request.current?.abort();
      request.current = null;
    };
  }, [ledger, txn]);

  async function ask() {
    if (!ai?.ask || request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setAdvice(undefined);
    setError("");
    setBusy(true);
    try {
      const answer = await openingAdvice(ai.ask, rows, controller.signal);
      if (!controller.signal.aborted) setAdvice(answer);
    } catch {
      if (!controller.signal.aborted) setError(t("opening.failed"));
    } finally {
      if (!controller.signal.aborted) {
        request.current = null;
        setBusy(false);
      }
    }
  }

  async function apply() {
    const next = fixOpeningDates(ledger, period, txn);
    if (!next || saving || request.current) return;
    setSaving(true);
    try {
      await save(next);
    } finally { setSaving(false); }
  }

  return <section className="accounting-opening">
    <strong>{t("opening.title")}</strong>
    <b>{txn.date} · {txn.payee || txn.narration}</b>
    {rows.map(row => <div key={row.name}>{tAccount(row.name)} · {row.openDate}{!blocked && " → " + txn.date}</div>)}
    <span>{t(blocked ?? "opening.check")}</span>
    <div className="accounting-opening-actions">
      {!blocked && <button className="accounting-btn accounting-btn-primary accounting-btn-sm" type="button"
        disabled={busy || saving} onClick={() => void apply()}>{t("opening.accept")}</button>}
      {!txn.generatedPad && <button className="accounting-btn accounting-btn-sm" type="button"
        disabled={saving} onClick={() => edit(txn)}>{t("opening.edit")}</button>}
    </div>
    {ai && !blocked && <details>
      <summary>{t("opening.reviewAI")}</summary>
      <fieldset disabled={busy || saving}>
        {ai.picker}
        <small>{t("opening.privacy")}</small>
        <button className="accounting-btn accounting-btn-sm" type="button" disabled={!ai.ask} onClick={() => void ask()}>
          {t(busy ? "opening.loading" : "opening.ask")}
        </button>
        <div aria-live="polite">
          {advice && <><b>{t("opening." + advice.action)}</b><br />{advice.reason}</>}
          {error && <span role="alert">{error}</span>}
        </div>
      </fieldset>
    </details>}
  </section>;
}
