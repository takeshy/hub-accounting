import * as React from "react";
import { findFile, type LedgerFiles } from "../store";
import { t } from "../i18n";
import { readReceiptFile, receiptExtension, receiptMime, type Attachment } from "../receipts";

type TransferEvent = Pick<Event, "preventDefault" | "stopPropagation">;
type FileDrag = TransferEvent & Pick<DragEvent, "dataTransfer">;
type FilePaste = TransferEvent & Pick<ClipboardEvent, "clipboardData">;

/** Ignore text-only pastes and drags so they still reach the editor. */
export function receiptEvents(attach: (file: File) => void, error: (error: Error) => void, disabled: boolean) {
  function receive(event: TransferEvent, data: DataTransfer | null) {
    if (!data?.files.length) return;
    event.preventDefault();
    event.stopPropagation();
    if (disabled) return;
    if (data.files.length !== 1) return error(new Error(t("receipt.one")));
    try {
      const file = data.files[0];
      receiptExtension(file);
      attach(file);
    } catch (err) { error(err instanceof Error ? err : new Error(t("receipt.missing"))); }
  }
  return {
    onDragOver(e: FileDrag) {
      if (e.dataTransfer?.types.includes("Files")) {
        e.preventDefault();
        e.stopPropagation();
      }
    },
    onDrop: (e: FileDrag) => receive(e, e.dataTransfer),
    onPaste: (e: FilePaste) => receive(e, e.clipboardData),
  };
}

export function ReceiptPreview({ drive, value }: { drive: LedgerFiles; value: Attachment }) {
  const [url, setUrl] = React.useState("");
  const [failed, setFailed] = React.useState(false);
  const dialog = React.useRef<HTMLDialogElement>(null);
  React.useLayoutEffect(() => {
    let cancelled = false;
    let blob = "";
    setUrl("");
    setFailed(false);
    if (!value) return;
    async function load() {
      let image: File;
      if (typeof value === "string" || "move" in value) {
        const path = typeof value === "string" ? value : value.path;
        if (!receiptMime(path)?.startsWith("image/")) return;
        const id = typeof value === "string" ? (await findFile(drive, path))?.id : value.source;
        if (cancelled) return;
        if (!id) throw new Error(t("receipt.missing"));
        image = await readReceiptFile(drive, id, path);
      } else {
        if (!value.type.startsWith("image/")) return;
        image = value;
      }
      if (!cancelled) {
        blob = URL.createObjectURL(image);
        setUrl(blob);
      }
    }
    void load().catch(() => { if (!cancelled) setFailed(true); });
    return () => {
      cancelled = true;
      if (blob) URL.revokeObjectURL(blob);
    };
  }, [drive, value]);

  if (failed) return <small role="status">{t("receipt.unsupportedPreview")}</small>;
  if (!url) return null;
  return <>
    <button type="button" className="accounting-preview" aria-haspopup="dialog"
      aria-label={t("receipt.preview")} title={t("receipt.preview")} onClick={() => dialog.current?.showModal()}>
      <img src={url} alt={t("txn.document")} onError={() => setFailed(true)} />
    </button>
    <dialog ref={dialog} className="accounting-preview-dialog" aria-label={t("txn.document")}
      onClick={e => { if (e.target === e.currentTarget) dialog.current?.close(); }}>
      <button type="button" className="accounting-btn" onClick={() => dialog.current?.close()}>{t("receipt.previewClose")}</button>
      <img src={url} alt={t("txn.document")} />
    </dialog>
  </>;
}
