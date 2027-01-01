import * as React from "react";
import { getLanguage, t } from "../i18n";
import { archiveUrl, ontology, taxInstaller } from "../jp-tax";
import {
  findOntologyDocuments, ontologyCandidates, readRuleBook, sourceFile, suggested,
  type RuleHost, type WorkspaceFile,
} from "../ontology";
import { useLanguage } from "./useLanguage";
import { Icon } from "./Icon";
import { h, render } from "preact";
import { OntologyForm } from "obsidian-ontology-form";
import type { AccountingSettings } from "../types";
import { initialRuleAnswers, JP_TAX_PREFIX, taxTopics, taxNotePaths, taxSubjects, type TaxSubject, type RuleEntry } from "../core/rule-entry";
import { localDate } from "../format";
import { formAnswers } from "../core/rule-check";

const label = (en: string, ja: string) => getLanguage().startsWith("ja") ? ja : en;

interface RuleToolsProps {
  api: RuleHost;
  profile?: AccountingSettings["taxProfile"];
  entry?: RuleEntry;
  suggestion?: TaxSubject;
  fiscalYear?: number;
  disabled?: boolean;
  manage?: boolean;
}

export function RuleTools({ api, profile, entry, suggestion, fiscalYear, disabled, manage }: RuleToolsProps) {
  const japanese = useLanguage() === "ja";
  const [request, setRequest] = React.useState<{ taxOnly: boolean; entry?: RuleEntry }>();
  const checkTax = (subject?: TaxSubject) => setRequest({
    taxOnly: true, entry: subject ? { ...entry, subject, year: fiscalYear } : entry,
  });
  return <>
    <div className="accounting-actions accounting-rule-links">
      {japanese && suggestion && <button type="button" className="accounting-btn accounting-btn-sm" disabled={disabled}
        onClick={() => checkTax(suggestion)}>{taxSubjects[suggestion]}を確認</button>}
      <button type="button" className="accounting-link" disabled={disabled}
        onClick={() => setRequest({ taxOnly: false, entry })}>
        <Icon name="check" />{label("Check rules", "ルールで判定")}
      </button>
      {japanese && entry && <button type="button" className="accounting-link" disabled={disabled}
        onClick={() => checkTax()}>税務判定</button>}
      {japanese && manage && <button type="button" className="accounting-link" disabled={disabled}
        onClick={() => checkTax("BlueReturn")}>{taxSubjects.BlueReturn}</button>}
    </div>
    {japanese && manage && <JpTaxPanel api={api} onCheck={() => checkTax()} />}
    {request && <RuleCheckModal api={api} profile={profile} {...request} close={() => setRequest(undefined)} />}
  </>;
}

function JpTaxPanel({ api, onCheck }: { api: RuleHost; onCheck: () => void }) {
  const installer = taxInstaller(api);
  const { installed, record, pending, message, error, chooseArchive } = React.useSyncExternalStore(installer.subscribe, installer.snapshot);
  React.useEffect(() => { void installer.refresh(); }, [installer]);
  const version = record?.tag.replace(/^ontology-/, "");
  return <section className="accounting-jp-tax" aria-label="個人事業の税務ルール">
    <div className="accounting-panel-header">
      <strong>個人事業の税務ルール</strong>
      <span>{version ?? (installed ? "手動で配置済み" : installed === false ? "未導入" : "")}</span>
    </div>
    <p>{installed ? `最終確認日 ${record?.checkedAt ?? "未確認"}` : "取り込むと、仕訳から必要経費や家事按分を確認できます。"}</p>
    <div className="accounting-actions">
      {installed && <button type="button" className="accounting-btn accounting-btn-primary" disabled={pending}
        onClick={onCheck}>税務判定</button>}
      <button type="button" className="accounting-btn" disabled={pending} onClick={() => void installer.update()}>
        {pending ? "確認中…" : installed ? "更新を確認" : "税務ルールを取り込む"}
      </button>
    </div>
    <details>
      <summary>{installed ? "確認時に最新版を適用します" : "GitHub から取得する内容"} · 専門家未確認の見本</summary>
      <p>GitHub の jp-tax-okf から定義と出典を取得し、ワークスペースの <code>Knowledge/jp-tax-okf/</code> に保存します。帳簿は送信しません。編集済みのファイルがあれば更新を中止します。</p>
    </details>
    <div role="status" className={error ? "is-error" : ""}>{pending ? "配布版と手元のファイルを確認しています…" : message}</div>
    {error && chooseArchive && <div className="accounting-form">
      <a href={archiveUrl} target="_blank" rel="noopener noreferrer">最新版の ZIP をダウンロード</a>
      <label>最新版の ZIP を選択して取り込む
        <input type="file" accept=".zip" onChange={e => {
          const file = e.currentTarget.files?.[0];
          if (file) void installer.update(file);
        }} />
      </label>
    </div>}
  </section>;
}

type Book = Awaited<ReturnType<typeof readRuleBook>>;
type ModalProps = Pick<RuleToolsProps, "api" | "profile" | "entry"> & { taxOnly: boolean; close: () => void };

function RuleCheckModal({ api, entry, profile, taxOnly, close }: ModalProps) {
  const dialog = React.useRef<HTMLDialogElement>(null);
  const lang = useLanguage();
  const [files, setFiles] = React.useState<WorkspaceFile[]>([]);
  const [book, setBook] = React.useState<Book>();
  const [error, setError] = React.useState("");
  const [loading, setLoading] = React.useState(true);
  const [reload, setReload] = React.useState(0);
  const title = book?.schema.title ?? label("Check rules with an OKF ontology", "OKF のルールで判定");
  const fail = (reason: unknown) => setError(reason instanceof Error ? reason.message : String(reason));

  React.useEffect(() => {
    const modal = dialog.current!;
    modal.showModal();
    return () => modal.close();
  }, []);

  React.useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");
    void ontologyCandidates(api.drive).then(async all => {
      if (!active) return;
      const target = taxNotePaths[entry?.subject ?? "Asset"];
      const path = all.some(f => f.name === target) ? target : ontology;
      const matches = taxOnly || reload ? all.filter(f => f.name === path) : all;
      setFiles(all);
      if ((taxOnly || reload) && matches.length > 1) throw new Error("同名の判定ノートが複数見つかりました。");
      if (matches.length === 1 && suggested(matches[0].name)) {
        const loaded = await readRuleBook(api.drive, matches[0], lang);
        if (active) setBook(loaded);
      }
    }).catch(reason => { if (active) fail(reason); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [api.drive, taxOnly, lang, reload, entry?.subject]);

  function choose(file: WorkspaceFile) {
    setError("");
    setLoading(true);
    void readRuleBook(api.drive, file, lang).then(setBook).catch(fail).finally(() => setLoading(false));
  }

  async function openSource(resource: string) {
    if (!book) return;
    const source = await sourceFile(api.drive, book.file.name, resource);
    if (!source || !api.selectFile) throw new Error(label(
      "Source not found. Keep the sources folder alongside ontology.md.",
      "出典が見つかりません。ontology.md と同じ場所に sources フォルダも展開してください。"));
    if (!dialog.current?.open) return;
    api.selectFile(source.id, source.name, source.mimeType);
    dialog.current.close();
  }

  return <dialog className="accounting-dialog accounting-rule-modal" ref={dialog} aria-label={title}
    onClose={e => { if (!e.currentTarget.open) close(); }}>
    <div className="accounting-dialog-header">
      <h3>{title}</h3>
      <button type="button" className="accounting-icon-btn" aria-label={t("close")}
        onClick={() => dialog.current?.close()}>×</button>
    </div>
    <div className="accounting-dialog-body">
      {error && <p role="alert" className="accounting-rule-error">{error}</p>}
      {loading ? <p>{t("file.loading")}</p> : book ? <>
        <div className="accounting-path">
          {book.file.name}
          {!taxOnly && files.length > 1 && <button type="button" className="accounting-link"
            onClick={() => { setBook(undefined); setError(""); }}>{label("Change file", "ファイルを変更")}</button>}
        </div>
        <RuleCheck book={book} files={files} api={api} onBook={setBook} entry={entry} profile={profile} openSource={resource => void openSource(resource).catch(fail)} />
      </> : <>
        {!taxOnly && <OntologyPicker api={api} files={files} choose={choose} />}
        {lang === "ja" && (taxOnly || !files.some(f => suggested(f.name))) && <>
          {taxOnly && !error && <p>初回は税務ルールを取り込み、続けて「税務判定」を押してください。</p>}
          <JpTaxPanel api={api} onCheck={() => setReload(n => n + 1)} />
        </>}
      </>}
    </div>
  </dialog>;
}

function OntologyPicker({ api, files, choose }: {
  api: RuleHost; files: WorkspaceFile[]; choose: (file: WorkspaceFile) => void;
}) {
  const [query, setQuery] = React.useState("");
  const [limit, setLimit] = React.useState(50);
  const [scan, setScan] = React.useState(false);
  const [found, setFound] = React.useState<WorkspaceFile[]>();
  React.useEffect(() => {
    if (!scan) return;
    const controller = new AbortController();
    void findOntologyDocuments(api.drive, files, controller.signal).then(matches => {
      if (!controller.signal.aborted) setFound(matches);
    });
    return () => controller.abort();
  }, [api.drive, files, scan]);
  const matches = (scan ? found : files)?.filter(f => f.name.toLowerCase().includes(query.trim().toLowerCase()));
  return <>
    <p>{label("Choose a .jsonld file, a JSON definition or a Markdown note with a jsonld block.",
      ".jsonld ファイル、JSON の定義、または jsonld ブロックを含む Markdown ノートを選んでください。")}</p>
    <div className="accounting-form">
      <input type="search" aria-label={t("attachment.search")} placeholder={t("attachment.search")}
        value={query} onChange={e => { setQuery(e.currentTarget.value); setLimit(50); }}
        onKeyDown={e => { if (e.key === "Enter" && !e.nativeEvent.isComposing && matches?.length === 1) choose(matches[0]); }} />
      <label><input type="checkbox" checked={scan} onChange={e => setScan(e.currentTarget.checked)} />
        {label("Scan Markdown notes for type: Ontology and include known ontology paths",
          "Markdown ノートを読み込み、type: Ontology と標準のファイル名に絞る")}
      </label>
    </div>
    <div className="accounting-file-list">
      {!matches ? <p>{t("file.loading")}</p> : !matches.length ? <p>{t("attachment.empty")}</p> :
        matches.slice(0, limit).map(file =>
          <button type="button" key={file.id} onClick={() => choose(file)}>{file.name}</button>)}
      {matches && matches.length > limit && <button type="button" className="accounting-link"
        onClick={() => setLimit(limit + 50)}>{t("attachment.more")}</button>}
    </div>
  </>;
}

// The shared form uses Preact. Keep its tree independent of the host React instance.
function RuleCheck({ book, files, api, entry, profile, openSource, onBook }:
  Pick<RuleToolsProps, "api" | "entry" | "profile"> & {
    book: Book; files: WorkspaceFile[]; openSource(resource: string): void; onBook(book: Book): void;
  }) {
  const container = React.useRef<HTMLDivElement>(null);
  const lang = useLanguage();
  const { schema, file, review } = book;
  const jp = schema.prefix === JP_TAX_PREFIX;
  React.useLayoutEffect(() => {
    const node = container.current!;
    return () => render(null, node);
  }, []);
  React.useLayoutEffect(() => {
    const topic = jp && taxTopics.find(name => taxNotePaths[name] === file.name);
    render(h(OntologyForm, {
      schema, lang, openSource,
      initialSubject: jp ? entry?.subject : undefined,
      subjectLabel: name => jp && Object.prototype.hasOwnProperty.call(taxSubjects, name)
        ? taxSubjects[name as TaxSubject] : undefined,
      initialAnswers: name => formAnswers(initialRuleAnswers(schema, name, entry, profile)),
      bundle: topic ? {
        topic, subjects: taxTopics.filter(name => files.some(f => f.name === taxNotePaths[name])),
        async switchTo(name) {
          const candidates = files.filter(f => f.name === taxNotePaths[name as TaxSubject]);
          if (candidates.length !== 1) throw new Error(label("Check the rule file.", "判定ノートを確認してください。"));
          const next = await readRuleBook(api.drive, candidates[0], lang);
          if (next.schema.prefix !== JP_TAX_PREFIX || !next.subjects.includes(name)) {
            throw new Error(label("Unexpected rule definition.", "判定ノートの内容を確認してください。"));
          }
          if (container.current) onBook(next);
        },
      } : undefined,
      notice: name => jp && h("div", { className: "onto-form-note" },
        label("Sample rules without professional review. Verify the period and sources. Answers do not change the entry.",
          "専門家未確認の見本です。適用期間と出典を確認してください。判定欄の変更は仕訳に反映されません。"),
        name === "Asset" && schema.properties.get("method")?.range === "AssetMethod" &&
          h("div", {}, label("Choose a method to check its conditions.",
            "処理方法は任意です。少額資産等、一括償却、中小特例、通常償却のいずれかを選べます。"))),
    }), container.current!);
  });
  return <div className="accounting-rule-check">
    {review && review <= localDate() && <p role="alert">{label(
      `Review date reached (${review}). Check for a newer edition.`, `見直し日（${review}）を迎えています。改訂の有無を確認してください。`)}</p>}
    <div ref={container} />
  </div>;
}
