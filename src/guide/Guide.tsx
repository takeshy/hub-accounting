import * as React from "react";
import { chapters } from "./chapters";
import { useLanguage } from "../ui/useLanguage";
import { t } from "../i18n";
import { Icon } from "../ui/Icon";

export function Guide() {
  const dialog = React.useRef<HTMLDialogElement>(null);
  const [index, select] = React.useState(0);
  const [zoom, setZoom] = React.useState(false);
  const topics = chapters[useLanguage()];
  const { title, image, text } = topics[index];
  return <>
    <button className="accounting-link" onClick={() => dialog.current?.showModal()} title={t("guide.open")}>
      <Icon name="help" />{t("guide.button")}
    </button>
    <dialog className="accounting-guide" ref={dialog} aria-label={t("guide.title")}
      onClose={() => setZoom(false)}
      onCancel={event => { if (zoom) { event.preventDefault(); setZoom(false); } }}>
      <div className="accounting-dialog-header">
        <h3>Accounting · {t("guide.title")}</h3>
        <button className="accounting-icon-btn" aria-label={t("close")}
          onClick={() => zoom ? setZoom(false) : dialog.current?.close()}>×</button>
      </div>
      {zoom ? <button className="accounting-guide-zoom" onClick={() => setZoom(false)}>
        <img src={image} alt={title} />
      </button> : <>
        <div className="accounting-guide-body">
          <nav aria-label={t("guide.contents")}>
            {topics.map((topic, i) => <button key={i} aria-current={i === index ? "page" : undefined}
              onClick={() => select(i)}>{String(i + 1).padStart(2, "0")}　{topic.title}</button>)}
          </nav>
          <section key={index}>
            <h3>{title}</h3>
            <p>{text}</p>
            <button className="accounting-guide-preview" onClick={() => setZoom(true)}>
              <img src={image} alt={title} />
              <span><Icon name="zoom" />{t("guide.zoom")}</span>
            </button>
          </section>
        </div>
        <div className="accounting-dialog-footer">
          <button className="accounting-btn" disabled={!index} onClick={() => select(index - 1)}>{t("guide.back")}</button>
          {index + 1} / {topics.length}
          <button className="accounting-btn accounting-btn-primary" disabled={index + 1 === topics.length}
            onClick={() => select(index + 1)}>{t("guide.next")}</button>
        </div>
      </>}
    </dialog>
  </>;
}
