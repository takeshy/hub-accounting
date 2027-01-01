import * as React from "react";
import { removeTransaction } from "../core/ledger";
import { getTxnMeta } from "../core/metadata";
import { householdPath, mirrorId } from "../core/shared-expense";
import { formatNum } from "../format";
import { t, tAccount, tFormat } from "../i18n";
import { displayDate, saveLedger, showError, useBook } from "../store";
import type { Transaction } from "../types";
import { Icon } from "./Icon";

export async function deleteTransaction(store: ReturnType<typeof useBook>, txn: Transaction): Promise<boolean> {
  if (txn.generatedPad || mirrorId(txn) || !store.ledger.transactions.includes(txn)) return false;
  const linked = householdPath(txn);
  // Describe the saved transaction, even when the form has unsaved changes.
  const message = [
    linked ? tFormat("split.delete", store.fileName, linked) : tFormat("txn.deleteConfirm", store.fileName),
    "",
    [displayDate(txn.date), txn.payee, txn.narration].filter(Boolean).join(" · "),
    ...txn.postings.map(p => p.amount === null ? tAccount(p.account) :
      `${tAccount(p.account)}   ${p.exactAmount ?? formatNum(p.amount, store.settings.decimalPlaces)} ${p.currency}`),
  ];
  if (getTxnMeta(txn.metadata, "document")) message.push("", t("txn.keepAttachment"));
  if (!confirm(message.join("\n"))) return false;
  await saveLedger(store.ledger, removeTransaction(store.ledger, txn.id), linked ? { before: txn } : undefined);
  return true;
}

export function DeleteTransaction({ txn, editor }: {
  txn: Transaction;
  editor?: { saving: boolean; setSaving(value: boolean): void };
}) {
  const store = useBook();
  const [busy, setBusy] = React.useState(false);
  async function remove() {
    setBusy(true);
    editor?.setSaving(true);
    try {
      await deleteTransaction(store, txn);
    } finally {
      setBusy(false);
      editor?.setSaving(false);
    }
  }
  return <button type="button" className={`accounting-btn-danger ${editor ? "accounting-link" : "accounting-icon-btn"}`}
    aria-label={t("txn.delete")} title={t("txn.delete")}
    disabled={busy || editor?.saving || txn.generatedPad || !!mirrorId(txn)}
    onClick={() => void remove().catch(showError)}>
    <Icon name="delete" />{editor && t("delete")}
  </button>;
}
