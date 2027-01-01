import * as React from "react";
import { collectLinks, collectTags } from "../core/completion";
import { markerCompletion } from "../core/tags";
import { foodLabels } from "../core/posting-tags";
import { getLanguage, t } from "../i18n";
import { useBook } from "../store";

interface Props {
  value: string;
  onChange: (value: string) => void;
  food: boolean;
  scoped?: boolean;
}

export function MarkerField({ value, onChange, food, scoped }: Props) {
  const { ledger } = useBook();
  const input = React.useRef<HTMLInputElement>(null);
  const [cursor, setCursor] = React.useState<{ value: string; caret: number } | null>(null);
  const [active, setActive] = React.useState(-1);
  const [open, setOpen] = React.useState(true);
  const japanese = getLanguage() === "ja";
  const tags = React.useMemo(() => {
    const past = collectTags(ledger).map(c => c.label);
    const common = foodLabels(japanese);
    if (scoped) return past.filter(name => !common.some(tag => tag === name));
    if (!food) return past;
    return [...new Set([...common, ...past])];
  }, [ledger, food, japanese, scoped]);
  const links = React.useMemo(() => collectLinks(ledger).map(c => c.label), [ledger]);
  const { options, insert } = markerCompletion(value, cursor?.value === value ? cursor.caret : null, tags, links);

  function update(element: HTMLInputElement) {
    setOpen(true);
    setCursor({ value: element.value, caret: element.selectionStart ?? element.value.length });
    setActive(-1);
  }

  function choose(marker: string) {
    const next = insert(marker);
    onChange(next.value);
    input.current?.focus();
    setCursor(next);
    setActive(-1);
    window.requestAnimationFrame(() => input.current?.setSelectionRange(next.caret, next.caret));
  }

  function keyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.nativeEvent.isComposing || e.key === "Process") return;
    if (e.key === "Escape") {
      setOpen(false);
      setActive(-1);
    } else if (options.length && (e.key === "ArrowUp" || e.key === "ArrowDown")) {
      e.preventDefault();
      setOpen(true);
      setActive(e.key === "ArrowUp" ? (active <= 0 ? options.length - 1 : active - 1) : (active + 1) % options.length);
    } else if (open && options[active] && e.key === "Enter") {
      e.preventDefault();
      choose(options[active]);
    }
  }

  // Keep the suggestion row in place when clicking another control, including Save.
  return <div className="accounting-markers">
    <label>{t(scoped ? "receipt.allTags" : "txn.markers")}
      <input ref={input} type="text" value={value} autoComplete="off"
        placeholder={scoped ? (japanese ? "#家族" : "#family") : (japanese ? "#外食 #家族" : "#dining-out #family")}
        onChange={e => { onChange(e.currentTarget.value); update(e.currentTarget); }}
        onFocus={e => update(e.currentTarget)} onClick={e => update(e.currentTarget)} onBlur={() => setActive(-1)}
        onKeyDown={keyDown} onKeyUp={e => {
          if (["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) update(e.currentTarget);
        }} />
    </label>
    {open && !!options.length && <div className="accounting-txn-tags">
      {options.map((marker, index) => <button key={marker} type="button" className="accounting-tag"
        data-active={active === index} onMouseDown={e => e.preventDefault()} onClick={() => choose(marker)}>
        {marker}
      </button>)}
    </div>}
  </div>;
}
