import * as React from "react";
import { showError, type LedgerFiles } from "../store";
import { formats, receiptExtension, type Attachment } from "../receipts";
import { t } from "../i18n";
import { Icon } from "./Icon";

interface Props {
  drive: LedgerFiles;
  moveDefault: boolean | undefined;
  rememberMove: (move: boolean) => void;
  value: Attachment;
  onChange: (value: Attachment) => void;
  disabled: boolean;
}

export function AttachmentField({ drive, value, onChange, disabled, moveDefault, rememberMove }: Props) {
  const input = React.useRef<HTMLInputElement>(null);
  const [picking, setPicking] = React.useState(false);

  const picked = typeof value !== "string" && "move" in value ? value : undefined;

  function upload(element: HTMLInputElement) {
    const file = element.files?.[0];
    element.value = "";
    if (!file || disabled) return;
    try {
      receiptExtension(file);
      onChange(file);
    } catch (error) { showError(error); }
  }

  return <div className="accounting-attachment" role="group" aria-label={t("txn.document")}>
    <span>{t("txn.document")}</span>
    {value && <div className="accounting-receipt">
      <div>
        <strong>{typeof value === "string" ? value : "move" in value ? value.path : value.name}</strong>
        {!picked && <small>{t(typeof value === "string" ? "attachment.link" : "receipt.save")}</small>}
      </div>
      <button type="button" className="accounting-link" disabled={disabled}
        onClick={() => onChange("")}>{t("attachment.remove")}</button>
    </div>}
    {picked && (!drive.moveFile ? <small>{t("attachment.unavailable")}</small> : <label>
      <input type="checkbox" checked={picked.move} disabled={disabled} onChange={e => {
        const move = e.currentTarget.checked;
        onChange({ ...picked, move });
        rememberMove(move);
      }} />
      {" "}{t("attachment.move")}
    </label>)}
    <div className="accounting-actions">
      <button type="button" className="accounting-btn accounting-btn-sm" disabled={disabled || moveDefault === undefined}
        onClick={() => setPicking(true)}>
        <Icon name="search" />{t("attachment.pick")}
      </button>
      <button type="button" className="accounting-btn accounting-btn-sm" disabled={disabled}
        onClick={() => input.current?.click()}>
        <Icon name="upload" />{t("attachment.upload")}
      </button>
      <input type="file" hidden ref={input} disabled={disabled} accept={[...formats.keys()].join(",")}
        onChange={e => upload(e.currentTarget)} />
    </div>
    <small>{t("attachment.types")}</small>
    {picking && <WorkspacePicker drive={drive} close={() => setPicking(false)} choose={file =>
      onChange({ path: file.name, source: file.id, move: !!drive.moveFile && !!moveDefault })} />}
  </div>;
}

type WorkspaceFile = { id: string; name: string };

function WorkspacePicker({ drive, choose, close }: {
  drive: LedgerFiles;
  choose: (file: WorkspaceFile) => void;
  close: () => void;
}) {
  const dialog = React.useRef<HTMLDialogElement>(null);
  const [paths, setPaths] = React.useState<WorkspaceFile[]>();
  const [query, setQuery] = React.useState("");
  const [limit, setLimit] = React.useState(50);

  React.useEffect(() => {
    const modal = dialog.current!;
    modal.showModal();
    modal.querySelector("input")?.focus();
    let active = true;
    // Web search includes nested folders. Desktop lists the workspace inventory.
    const files = drive.searchFiles ? drive.searchFiles("") : drive.listFiles();
    void files.then(items => {
      if (active) setPaths(items.filter(file => !/\.(beancount|bean|ledger)$/i.test(file.name))
        .sort((a, b) => a.name.localeCompare(b.name)));
    }).catch(error => {
      if (!active) return;
      showError(error);
      modal.close();
    });
    return () => { active = false; modal.close(); };
  }, [drive]);

  const needle = query.trim().toLowerCase();
  const matches = paths?.filter(file => file.name.toLowerCase().includes(needle));
  function select(file: WorkspaceFile) {
    choose(file);
    dialog.current?.close();
  }

  return <dialog className="accounting-file-picker" ref={dialog} aria-label={t("attachment.pick")}
    onClose={e => { if (!e.currentTarget.open) close(); }}>
    <div className="accounting-dialog-header">
      <h3>{t("attachment.pick")}</h3>
      <button type="button" className="accounting-icon-btn" aria-label={t("close")}
        onClick={() => dialog.current?.close()}>×</button>
    </div>
    <div className="accounting-dialog-body">
      <input type="search" aria-label={t("attachment.search")} placeholder={t("attachment.search")}
        value={query} onChange={e => { setQuery(e.currentTarget.value); setLimit(50); }}
        onKeyDown={e => {
          if (e.key === "Enter" && !e.nativeEvent.isComposing && matches?.length === 1) select(matches[0]);
        }} />
      <div className="accounting-file-list">
        {!matches ? <p>{t("file.loading")}</p> : !matches.length ? <p>{t("attachment.empty")}</p> :
          matches.slice(0, limit).map(file =>
            <button type="button" key={file.id} onClick={() => select(file)}>{file.name}</button>)}
        {matches && matches.length > limit && <button type="button" className="accounting-link"
          onClick={() => setLimit(limit + 50)}>{t("attachment.more")}</button>}
      </div>
    </div>
  </dialog>;
}
