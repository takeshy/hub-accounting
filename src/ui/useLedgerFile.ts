import * as React from "react";
import { parse } from "../core/parser";
import { refreshErrors } from "../core/ledger";
import { tFormat } from "../i18n";
import { findFile, type LedgerFiles } from "../store";
import type { LedgerData } from "../types";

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
