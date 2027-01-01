import type { openingReview } from "../core/opening-dates";
import { getLanguage, t } from "../i18n";

export type AskModel = (system: string, input: string, signal: AbortSignal) => Promise<string>;

export async function openingAdvice(ask: AskModel, rows: ReturnType<typeof openingReview>["rows"], signal: AbortSignal) {
  const system = [
    "Help a bookkeeper resolve transactions dated before their accounts opened.",
    "Choose first_use to move opening dates to transactionDate if the opening dates look like defaults (many accounts opened together).",
    "Choose verify if dates look intentional or uncertain. Never assume the real bank opening or payment date.",
    "Explain in two short sentences what to verify against the original receipt or statement before applying.",
    "Do not suggest changing amounts or invent facts. Reply only as JSON: {\"action\":\"first_use\" or \"verify\",\"reason\":\"...\"}.",
    "Write the reason in " + (getLanguage() === "ja" ? "Japanese." : "English."),
  ].join("\n");
  // No account identifiers, ledger text, merchant, amount, or receipt.
  const input = JSON.stringify(rows.map(({ type, openDate, transactionDate, sameDateCount }) =>
    ({ type, openDate, transactionDate, sameDateCount })));
  signal.throwIfAborted();
  try {
    const raw = await ask(system, input, signal);
    signal.throwIfAborted();
    if (typeof raw === "string" && raw.length <= 4096) {
      const data: unknown = JSON.parse(raw.trim().replace(/^```(?:json)?\s*([\s\S]*?)\s*```$/i, "$1"));
      if (data && typeof data === "object" && "action" in data && "reason" in data &&
          (data.action === "first_use" || data.action === "verify") && typeof data.reason === "string"
          && data.reason.trim() && data.reason.length <= 500) {
        return { action: data.action, reason: data.reason.trim() };
      }
    }
  } catch {
    signal.throwIfAborted();
  }
  throw new Error(t("opening.failed"));
}
