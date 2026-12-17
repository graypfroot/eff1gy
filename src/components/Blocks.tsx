import { useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { RawBlock, SaveFile } from "../lib";
import { t } from "../lib/i18n";
import { Icon } from "./Icon";
import { Seg } from "./controls";

const ROW = 22;
const COLS = 16;
const hex = (n: number, w = 2) => n.toString(16).toUpperCase().padStart(w, "0");
const size = (n: number) => (n >= 1024 ? `${(n / 1024).toFixed(n >= 10240 ? 0 : 1)} KB` : `${n} B`);

interface Props {
  save: SaveFile;
  onEdit: () => void;
  onExport: (b: RawBlock) => void;
  onImport: (b: RawBlock) => void;
}

export function BlocksPanel({ save, onEdit, onExport, onImport }: Props) {
  const blocks = useMemo(() => save.rawBlocks(), [save]);
  const [sel, setSel] = useState(0);
  const [filter, setFilter] = useState("");
  const [, bump] = useState(0);
  const q = filter.trim().toLowerCase();
  const shown = blocks.map((b, i) => [b, i] as const).filter(([b]) => !q || t(b.label).toLowerCase().includes(q) || b.id.includes(q) || b.kind.toLowerCase().includes(q));
  const b = blocks[sel];
  const edited = () => {
    onEdit();
    bump((x) => x + 1);
  };

  return (
    <div className="blocks">
      <div className="block-list">
        <div className="block-search">
          <Icon name="search" size={14} />
          <input className="field" placeholder={t("Filter blocks")} aria-label={t("Filter blocks")} value={filter} spellCheck={false} onChange={(e) => setFilter(e.target.value)} />
        </div>
        <div className="block-rows">
          {shown.map(([x, i]) => (
            <button key={x.id} aria-pressed={i === sel} className={"block-row" + (i === sel ? " on" : "")} onClick={() => setSel(i)}>
              <b>{t(x.label)}</b>
              <small>{x.flag !== undefined ? (x.flag ? t("On") : t("Off")) : `${x.kind} · ${size(x.data.length)}`}</small>
            </button>
          ))}
        </div>
      </div>
      {b && (
        <div className="block-view">
          <div className="block-head">
            <div>
              <h3>{t(b.label)}</h3>
              <small>{b.id === b.label ? b.kind : `${b.id.toUpperCase()} · ${b.kind}`} · {size(b.data.length)}</small>
            </div>
            <span className="grow" />
            {b.data.length > 0 && (
              <>
                <button className="btn sm" onClick={() => onImport(b)}><Icon name="folder" size={14} />{t("Import…")}</button>
                <button className="btn sm" onClick={() => onExport(b)}><Icon name="copy" size={14} />{t("Export…")}</button>
              </>
            )}
          </div>
          {b.flag !== undefined ? (
            <div className="block-flag">
              <Seg label={t(b.label)} value={b.flag ? "on" : "off"} onChange={(v) => { save.setRawFlag(b.id, v === "on"); b.flag = v === "on"; edited(); }}
                options={[{ id: "off", label: t("Off") }, { id: "on", label: t("On") }]} />
            </div>
          ) : b.data.length ? (
            <HexEditor key={b.id} data={b.data} onEdit={edited} />
          ) : null}
        </div>
      )}
    </div>
  );
}

function HexEditor({ data, onEdit }: { data: Uint8Array; onEdit: () => void }) {
  const at = useId();
  const box = useRef<HTMLDivElement>(null);
  const [top, setTop] = useState(0);
  const [height, setHeight] = useState(480);
  const [cur, setCur] = useState(0);
  const [nib, setNib] = useState<number | null>(null);
  const orig = useMemo(() => data.slice(), [data]);
  const [, bump] = useState(0);

  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setHeight(el.clientHeight));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const rows = Math.ceil(data.length / COLS);
  const first = Math.max(0, Math.floor(top / ROW) - 2);
  const last = Math.min(rows, first + Math.ceil(height / ROW) + 4);
  const page = Math.max(1, Math.floor(height / ROW) - 1) * COLS;

  const write = (i: number, v: number) => {
    data[i] = v & 0xff;
    onEdit();
    bump((x) => x + 1);
  };
  const go = (i: number) => {
    const n = Math.max(0, Math.min(data.length - 1, i));
    setCur(n);
    setNib(null);
    const el = box.current;
    if (!el) return;
    const y = Math.floor(n / COLS) * ROW;
    if (y < el.scrollTop) el.scrollTop = y;
    else if (y + ROW > el.scrollTop + el.clientHeight) el.scrollTop = y + ROW - el.clientHeight;
  };
  const keys = (e: React.KeyboardEvent) => {
    const k = e.key;
    const digit = /^[0-9a-f]$/i.test(k) ? parseInt(k, 16) : -1;
    if (digit >= 0 && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      if (nib === null) {
        write(cur, (digit << 4) | (data[cur] & 0xf));
        setNib(digit);
      } else {
        write(cur, (nib << 4) | digit);
        go(cur + 1);
      }
      return;
    }
    const step: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -COLS, ArrowDown: COLS, PageUp: -page, PageDown: page };
    if (k in step) go(cur + step[k]);
    else if (k === "Home") go(e.ctrlKey ? 0 : cur - (cur % COLS));
    else if (k === "End") go(e.ctrlKey ? data.length - 1 : cur - (cur % COLS) + COLS - 1);
    else return;
    e.preventDefault();
  };

  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const fits = (n: number) => cur + n <= data.length;
  const fields: [string, number, () => number | string, (v: number) => void][] = [
    ["u8", 1, () => view.getUint8(cur), (v) => view.setUint8(cur, v)],
    ["i8", 1, () => view.getInt8(cur), (v) => view.setInt8(cur, v)],
    ["u16", 2, () => view.getUint16(cur, true), (v) => view.setUint16(cur, v, true)],
    ["i16", 2, () => view.getInt16(cur, true), (v) => view.setInt16(cur, v, true)],
    ["u32", 4, () => view.getUint32(cur, true), (v) => view.setUint32(cur, v, true)],
    ["i32", 4, () => view.getInt32(cur, true), (v) => view.setInt32(cur, v, true)],
    ["f32", 4, () => +view.getFloat32(cur, true).toPrecision(7), (v) => view.setFloat32(cur, v, true)],
  ];

  return (
    <div className="hexwrap">
      <span className="sr" id={at} aria-live="polite">{`0x${hex(cur, 4)}: ${hex(data[cur])}`}</span>
      <div className="hex" ref={box} tabIndex={0} role="application" aria-label={t("Hex editor")} aria-describedby={at} onScroll={(e) => setTop(e.currentTarget.scrollTop)} onKeyDown={keys}>
        <div style={{ height: rows * ROW, position: "relative" }} aria-hidden>
          {Array.from({ length: last - first }, (_, k) => {
            const r = first + k;
            const start = r * COLS;
            const bytes = Array.from({ length: Math.min(COLS, data.length - start) }, (_, c) => start + c);
            return (
              <div key={r} className="hex-row" style={{ top: r * ROW }}>
                <span className="hex-off">{hex(start, 6)}</span>
                <span className="hex-bytes">
                  {bytes.map((i) => (
                    <span key={i} className={"hb" + (i === cur ? " cur" : "") + (data[i] !== orig[i] ? " changed" : "") + (data[i] === 0 ? " zero" : "")}
                      onMouseDown={(e) => { e.preventDefault(); box.current?.focus(); go(i); }}>{hex(data[i])}</span>
                  ))}
                </span>
                <span className="hex-asc">
                  {bytes.map((i) => <span key={i} className={i === cur ? "cur" : ""}>{data[i] >= 32 && data[i] < 127 ? String.fromCharCode(data[i]) : "."}</span>)}
                </span>
              </div>
            );
          })}
        </div>
      </div>
      <div className="hex-inspect">
        <label>
          <span>{t("Offset")}</span>
          <input className="field" key={`o${cur}`} defaultValue={`0x${hex(cur, 4)}`} spellCheck={false}
            onKeyDown={(e) => { if (e.key === "Enter") { const v = parseInt(e.currentTarget.value.replace(/^0x/i, ""), 16); if (!Number.isNaN(v)) go(v); } }} />
        </label>
        {fields.map(([name, n, get, set]) => (
          <label key={name}>
            <span>{name}</span>
            <input className="field" key={`${name}${cur}${data[cur]}${fits(n) ? get() : ""}`} disabled={!fits(n)} defaultValue={fits(n) ? String(get()) : ""} spellCheck={false}
              onKeyDown={(e) => {
                if (e.key !== "Enter") return;
                const v = Number(e.currentTarget.value);
                if (Number.isNaN(v)) return;
                set(v);
                onEdit();
                bump((x) => x + 1);
              }} />
          </label>
        ))}
      </div>
    </div>
  );
}
