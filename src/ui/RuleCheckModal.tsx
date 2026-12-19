import * as React from "react";
import { getLanguage, t } from "../i18n";
import { archiveUrl, ontology, taxInstaller } from "../jp-tax";
import {
  findOntologyDocuments, ontologyCandidates, readRuleBook, sourceFile, suggested,
  type RuleHost, type WorkspaceFile,
} from "../ontology";
import { useLanguage } from "./useLanguage";
import { Icon } from "./Icon";
import type { Schema } from "onto-ts";
import type { AccountingSettings } from "../types";
import { initialRuleAnswers, JP_TAX_PREFIX, outsideTaxPeriod, percentToBasisPoints, taxSubjects, type TaxSubject, type RuleEntry } from "../core/rule-entry";
import { localDate } from "../format";
import {
  checkRules,
  conceptLabel,
  ruleForm,
  type Answer,
  type Judgement,
  type RuleAnswers,
  type RuleField,
  type RuleForm,
} from "../core/rule-check";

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
      <p>GitHub の jp-tax-okf から定義と出典を取得し、ワークスペースの <code>jp-tax-okf/</code> に保存します。帳簿は送信しません。編集済みのファイルがあれば更新を中止します。</p>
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
      const matches = taxOnly || reload ? all.filter(f => f.name === ontology) : all;
      setFiles(all);
      if ((taxOnly || reload) && matches.length > 1) throw new Error("jp-tax-okf/ontology.md が複数見つかりました。");
      if (matches.length === 1 && suggested(matches[0].name)) {
        const loaded = await readRuleBook(api.drive, matches[0], lang);
        if (active) setBook(loaded);
      }
    }).catch(reason => { if (active) fail(reason); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [api.drive, taxOnly, lang, reload]);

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
        <RuleCheck {...book} entry={entry} profile={profile} openSource={resource => void openSource(resource).catch(fail)} />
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

const STATUS: Record<Judgement["status"], [string, string]> = {
  entailed: ["Applies", "該当"],
  refuted: ["Does not apply", "非該当"],
  unknown: ["Undecided", "未確定"],
};

function fieldKey(field: RuleField) {
  return field.group ? `${field.group}/${field.property}` : field.property;
}

function Sources({ citations, openSource }: {
  citations: Judgement["citations"]; openSource: (resource: string) => void;
}) {
  if (!citations.length) return null;
  const links = citations.map(c => c.resource
    ? <a key={c.id} href="#" onClick={e => { e.preventDefault(); openSource(c.resource!); }}>{c.title ?? c.id}</a>
    : <span key={c.id}>{c.title ?? c.id}</span>);
  return links.length === 1
    ? <div className="accounting-rule-sources">{label("Sources: ", "根拠：")}{links}</div>
    : <details className="accounting-rule-sources">
      <summary>{label(`Sources (${links.length})`, `出典（${links.length}件）`)}</summary>
      <ul>{links.map((link, i) => <li key={citations[i].id}>{link}</li>)}</ul>
    </details>;
}

function FieldInput({ field, value, missing, onChange, percent }: {
  percent?: boolean;
  field: RuleField;
  value: Answer | undefined;
  missing: boolean;
  onChange: (value: Answer | undefined) => void;
}) {
  const id = React.useId();
  const className = missing ? "accounting-rule-missing" : undefined;
  const [invalid, setInvalid] = React.useState(false);
  let input: React.ReactNode;
  if (percent) {
    input = <>
      <input id={id} className={className} type="number" min="0" max="100" step="0.01"
        defaultValue={typeof value === "number" ? String(value / 100) : ""} placeholder="50"
        aria-invalid={invalid} onInput={e => {
          const text = e.currentTarget.value;
          const share = percentToBasisPoints(text);
          setInvalid(e.currentTarget.validity.badInput || (text !== "" && share === undefined));
          onChange(share);
        }} />
      {invalid && <small className="accounting-rule-needed" role="alert">
        {label("Enter 0–100 with up to two decimal places.", "0～100 の範囲で小数第2位まで入力してください。")}
      </small>}
    </>;
  } else if (field.type === "boolean") {
    input = (
      <select id={id} className={className} value={value === undefined ? "" : String(value)}
        onChange={e => onChange(e.currentTarget.value === "" ? undefined : e.currentTarget.value === "true")}>
        <option value="">{label("Not answered", "未回答")}</option>
        <option value="true">{label("Yes", "はい")}</option>
        <option value="false">{label("No", "いいえ")}</option>
      </select>
    );
  } else if (field.type === "integer") {
    input = (
      <>
        <input id={id} className={className} type="number" step={1} defaultValue={value === undefined ? "" : String(value)}
          aria-invalid={invalid} onInput={e => {
            const text = e.currentTarget.value.trim();
            const n = Number(text);
            const valid = /^[+-]?\d+(?:\.0+)?$/.test(text) && Number.isSafeInteger(n);
            setInvalid(e.currentTarget.validity.badInput || (text !== "" && !valid));
            onChange(valid ? n : undefined);
          }} />
        {invalid && <small className="accounting-rule-needed" role="alert">
          {label("Enter a whole number within the supported range.", "入力可能な範囲の整数を指定してください。")}
        </small>}
      </>
    );
  } else {
    input = (
      <input id={id} className={className} type={field.type === "date" ? "date" : "text"} value={value === undefined ? "" : String(value)}
        onChange={e => onChange(e.currentTarget.value === "" ? undefined : e.currentTarget.value)} />
    );
  }
  return (
    <div className="accounting-form">
      <label htmlFor={id}>{field.label}{missing && <span className="accounting-rule-needed">{label(" (needed)", "（判定に必要）")}</span>}</label>
      {input}
    </div>
  );
}

function RuleCheck({ schema, subjects, openSource, entry, review, profile }: {
  subjects: string[];
  profile?: AccountingSettings["taxProfile"];
  schema: Schema; openSource: (resource: string) => void; entry?: RuleEntry; review?: string;
}) {
  const lang = getLanguage();
  const jp = schema.prefix === JP_TAX_PREFIX;
  const [concept, setConcept] = React.useState(jp && entry?.subject && subjects.includes(entry.subject) ? entry.subject : subjects[0]);
  const [showAll, setShowAll] = React.useState(false);
  const form: RuleForm = React.useMemo(() => ruleForm(schema, concept, lang), [schema, concept, lang]);
  const [bySubject, setBySubject] = React.useState(() => new Map<string, RuleAnswers>());
  const answers = React.useMemo(() => bySubject.get(concept) ?? initialRuleAnswers(schema, concept, entry, profile),
    [bySubject, schema, concept, entry, profile]);

  const outcome = React.useMemo((): { results: Judgement[] } | { error: string } => {
    try {
      return { results: checkRules(schema, form, answers, lang) };
    } catch (error) {
      return { error: error instanceof Error ? error.message : String(error) };
    }
  }, [schema, form, answers, lang]);

  const results = "results" in outcome ? outcome.results : [];
  const outside = results.filter(r => outsideTaxPeriod(schema, r.concept, answers));
  const active = results.filter(r => !outside.includes(r));
  const missing = new Set(active.flatMap(r => r.missing));
  const fields = form.fields.map(f => jp && !f.group && f.property === "business_share_bp" && f.type === "integer"
    ? { ...f, label: label("Business use (%)", "業務に必要な割合（%）"), percent: true }
    : { ...f, percent: false });
  const fieldLabel = new Map(fields.map(f => [fieldKey(f), f.label]));

  const setAnswer = (field: RuleField, value: Answer | undefined) => {
    const next = field.group
      ? { ...answers, related: { ...answers.related, [field.group]: { ...answers.related[field.group], [field.property]: value } } }
      : { ...answers, values: { ...answers.values, [field.property]: value } };
    setBySubject(prev => new Map(prev).set(concept, next));
  };
  const own = fields.filter(f => !f.group);
  const relevant = own.filter(f => !jp || !results.length || missing.has(f.property)
    || answers.values[f.property] !== undefined || ["tax_year", "acquired_on", "business_share_bp"].includes(f.property));
  const hidden = own.length - relevant.length;
  return (
    <div className="accounting-rule-check">
      {review && review <= localDate() && <p className="accounting-rule-needed" role="alert">
        {label(`Review date reached (${review}). Check for a newer edition before using these rules.`,
          `見直し日（${review}）を迎えています。利用前に配布元で改訂の有無を確認してください。`)}
      </p>}
      {subjects.length > 1 && (
        <div className="accounting-form">
          <label htmlFor="accounting-rule-subject">{label("What to check", "判定する対象")}</label>
          <select id="accounting-rule-subject" value={concept} onChange={e => {
            const next = e.currentTarget.value;
            setConcept(next);
            setShowAll(false);
          }}>
            {subjects.map(name => <option key={name} value={name}>{jp && lang.startsWith("ja") && Object.prototype.hasOwnProperty.call(taxSubjects, name) ? taxSubjects[name as TaxSubject] : conceptLabel(schema, name, lang)}</option>)}
          </select>
        </div>
      )}
      {schema.prefix === JP_TAX_PREFIX && <div className="accounting-rule-note">
        {label("Sample rules without professional review. Check the applicable period and sources.",
          "専門家未確認の見本です。適用期間と出典を確認してください。")}
        {(entry || profile) && (concept === "Asset" || concept === "BlueReturn") && label(
          " Check the suggested values. Changes here leave the entry unchanged.",
          "初期値は候補です。判定欄で修正しても仕訳は変わりません。")}
      </div>}
      {own.length > 0 && <fieldset key={concept} className="accounting-rule-fields">
        <legend>{form.conceptLabel}</legend>
        {(showAll ? own : relevant).map(field => (
          <FieldInput percent={field.percent} key={fieldKey(field)} field={field} value={answers.values[field.property]} missing={missing.has(fieldKey(field))}
            onChange={value => setAnswer(field, value)} />
        ))}
        {hidden > 0 && <button type="button" className="accounting-link" aria-expanded={showAll} onClick={() => setShowAll(!showAll)}>
          {showAll ? label("Hide extra questions", "不要な質問を折りたたむ") : label(`Show other questions (${hidden})`, `今の判定に不要な質問を表示（${hidden}件）`)}
        </button>}
      </fieldset>}
      {form.groups.map(group => (
        <fieldset key={concept + "/" + group.property} className="accounting-rule-fields">
          <legend>{group.label}{group.conceptLabel && `（${group.conceptLabel}）`}</legend>
          {form.fields.filter(f => f.group === group.property).map(field => (
            <FieldInput key={fieldKey(field)} field={field} value={answers.related[group.property]?.[field.property]}
              missing={missing.has(fieldKey(field))} onChange={value => setAnswer(field, value)} />
          ))}
        </fieldset>
      ))}
      {"error" in outcome
        ? <div className="accounting-rule-error">{outcome.error}</div>
        : (
          <ul className="accounting-rule-results" aria-live="polite">
            {active.map(result => (
              <li key={result.concept} className={`accounting-rule-result accounting-rule-${result.status}`}>
                <div className="accounting-rule-head">
                  <span className="accounting-rule-status">{label(...STATUS[result.status])}</span>
                  <span className="accounting-rule-label">{result.label}</span>
                </div>
                {result.status === "unknown" && result.missing.length > 0 && (
                  <div className="accounting-rule-note">
                    {label("Needed: ", "判定に必要な項目：")}{result.missing.map(key => fieldLabel.get(key) ?? key).join(label(", ", "、"))}
                  </div>
                )}
                {result.status === "unknown" && result.otherNeeds.length > 0 && (
                  <div className="accounting-rule-note">{result.otherNeeds.join(" ")}</div>
                )}
                <Sources citations={result.citations} openSource={openSource} />
                <details>
                  <summary>{label("Reasoning", "判定の根拠")}</summary>
                  <pre className="accounting-rule-explanation">{result.explanation}</pre>
                </details>
              </li>
            ))}
          </ul>
        )}
      {outside.length > 0 && <details className="accounting-rule-period">
        <summary>{label(`Outside the selected period (${outside.length})`, `対象期間外（${outside.length}件）`)}</summary>
        <ul>{outside.map(r => <li key={r.concept}>{r.label}<Sources citations={r.citations} openSource={openSource} /></li>)}</ul>
      </details>}
      <p className="accounting-rule-disclaimer">
        {jp ? label(
          "The result follows the ontology's rules only. Check the cited provisions and consult a professional before filing.",
          "結果はオントロジーの規則に沿った判定です。申告に使う前に、根拠の条文を確かめ、専門家に相談してください。",
        ) : label(
          "Results use the selected rules and your answers. Closing this window discards your answers.",
          "選んだルールと回答に基づく判定です。この画面を閉じると回答は破棄されます。",
        )}
      </p>
    </div>
  );
}
