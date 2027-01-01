import * as React from "react";
import type { DecisionModel, DecisionsAPI, Classification, DecisionClient, DecisionLine } from "../ai/decisions";
import { t, tAccount, tFormat } from "../i18n";
import { isHousehold } from "../core/ledger";
import { useBook } from "../store";

export function useDecisionModels(api?: DecisionsAPI) {
  const [models, setModels] = React.useState<DecisionModel[]>([]);
  React.useEffect(() => {
    let active = true;
    setModels([]);
    void api?.listModels().then(items => { if (active) setModels(items); }).catch(() => {});
    return () => { active = false; };
  }, [api]);
  return models;
}

// Discard pending work on close, on edits or when the selected service changes.
export function useClassification(client: DecisionClient | undefined, inputKey: string) {
  const { ledger, settings } = useBook();
  const active = React.useRef<AbortController | undefined>(undefined);
  const [pending, setPending] = React.useState(false);
  const [message, setMessage] = React.useState("");
  React.useLayoutEffect(() => {
    setPending(false);
    setMessage("");
    return () => {
      active.current?.abort();
      active.current = undefined;
    };
  }, [client, inputKey, ledger, settings.defaultCurrency]);
  async function run(lines: DecisionLine[], apply: (answers: (Classification | undefined)[]) => void) {
    if (!client || !lines.length || active.current) return;
    const request = new AbortController();
    active.current = request;
    setPending(true);
    setMessage("");
    try {
      const answers = await client.classify({
        accounts: ledger.accounts, household: isHousehold(ledger), currency: settings.defaultCurrency,
      }, lines, request.signal);
      if (!request.signal.aborted) {
        apply(answers);
        if (!answers.some(Boolean)) setMessage(t("decision.unclear"));
      }
    } catch (error) {
      if (!request.signal.aborted) setMessage(error instanceof Error ? error.message : t("decision.failed"));
    } finally {
      if (active.current === request) {
        active.current = undefined;
        setPending(false);
      }
    }
  }
  return { run, pending, message };
}

export function DecisionSuggestion({ client, line, apply, allowTag }: {
  client: DecisionClient; line: DecisionLine; apply: (choice: Classification) => void; allowTag: boolean;
}) {
  const key = JSON.stringify(line);
  const { run, pending, message } = useClassification(client, key);
  const [choice, setChoice] = React.useState<Classification>();
  React.useLayoutEffect(() => setChoice(undefined), [key, client]);
  const tag = allowTag ? choice?.tag : undefined;
  return <div className="accounting-decision">
    <small>{tFormat(choice ? "decision.from" : "decision.manual", client.label)}</small>
    {choice ? <div className="accounting-actions">
      <button type="button" className="accounting-btn accounting-btn-sm" onClick={() => {
        apply({ ...choice, tag });
        setChoice(undefined);
      }}>{tFormat("decision.apply", tAccount(choice.account) + (tag ? " #" + tag : ""))}</button>
      <button type="button" className="accounting-link" onClick={() => setChoice(undefined)}>{t("cancel")}</button>
    </div> : <button type="button" className="accounting-btn accounting-btn-sm" disabled={pending}
      onClick={() => void run([line], ([answer]) => setChoice(answer))}>
      {t(pending ? "decision.busy" : "decision.suggest")}
    </button>}
    {message && <small role="status">{message}</small>}
  </div>;
}
