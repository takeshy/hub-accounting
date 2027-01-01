import * as React from "react";
import { parse } from "../core/parser";
import { isHousehold, refreshErrors } from "../core/ledger";
import { t, tFormat } from "../i18n";
import { findFile, useBook, type LedgerFiles } from "../store";
import type { LedgerData } from "../types";
import { periodSource, type Period } from "../core/period-comparison";

interface Result {
  path: string;
  ledger?: LedgerData;
  error?: string;
}

/** Pick an adjacent year without switching the active ledger or its entry target. */
export function usePeriodLedger(period?: Period): Result {
  const { ledger, drive, fileName: path, settings } = useBook();
  const source = period ? periodSource(path, ledger, period, settings.fiscalYearStartMonth) : path;
  const result = useLedgerFile(drive, source === path ? "" : source);
  if (source === path) return { path, ledger };
  if (!result?.ledger) return { path: source, error: result?.error };
  if (isHousehold(ledger) !== isHousehold(result.ledger)) return { path: source, error: t("compare.bookMismatch") };
  const unit = result.ledger.options.operating_currency;
  if (unit && unit !== settings.defaultCurrency) return { path: source, error: t("report.currencyMismatch") };
  return result;
}

/** Read another year or a dashboard ledger without changing the active save target. */
export function useLedgerFile(drive: LedgerFiles, path: string, revision = 0) {
  const [state, setState] = React.useState<{ path: string; ledger?: LedgerData; error?: string }>();
  React.useEffect(() => {
    if (!path) return;
    let request = 0;
    async function update() {
      const id = ++request;
      try {
        const file = await findFile(drive, path);
        if (!file) throw new Error();
        const text = await drive.readFile(file.id);
        if (id === request) setState({ path, ledger: refreshErrors(parse(text)) });
      } catch {
        if (id === request) setState({ path, error: tFormat("report.missing", path) });
      }
    }
    void update();
    window.addEventListener("focus", update);
    return () => {
      request++;
      window.removeEventListener("focus", update);
    };
  }, [drive, path, revision]);
  return state?.path === path ? state : undefined;
}
