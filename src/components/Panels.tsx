import { useMemo, useState } from "react";
import type { Option, SaveFile } from "../lib";
import { Icon } from "./Icon";
import { Combo, Num, Seg, Text } from "./controls";

interface Props {
  save: SaveFile;
  onChange: () => void;
}

export function TrainerPanel({ save, onChange }: Props) {
  const t = save.trainer;
  const set = (fn: () => void) => {
    fn();
    onChange();
  };
  const failed = save.checks.filter((c) => !c.ok);
  return (
    <div className="scroll">
      <div className="panel">
        <div className="block">
          <h3>Trainer</h3>
          <div className="kv">
            <label>Name</label>
            <div className="row">
              <Text value={t.name} max={save.otLen} clean={save.cleanText} onChange={(s) => set(() => (t.name = s))} />
              {save.has("trainerGender") && (
                <Seg value={t.gender ? "F" : "M"} onChange={(g) => set(() => (t.gender = g === "F" ? 1 : 0))}
                  options={[{ id: "M", label: <span className="male">♂</span> }, { id: "F", label: <span className="female">♀</span> }]} />
              )}
            </div>
            <label>ID</label>
            <div className="row">
              <Num value={t.tid} max={65535} onChange={(v) => set(() => (t.tid = v))} />
              {save.has("sid") && (
                <>
                  <span className="aside">Secret</span>
                  <Num value={t.sid} max={65535} onChange={(v) => set(() => (t.sid = v))} />
                </>
              )}
            </div>
            <label>Money</label>
            <Num value={Math.min(t.money, save.maxMoney)} max={save.maxMoney} onChange={(v) => set(() => (t.money = v))} />
            {save.has("coins") && (
              <>
                <label>Coins</label>
                <Num value={Math.min(t.coins, save.maxCoins)} max={save.maxCoins} onChange={(v) => set(() => (t.coins = v))} />
              </>
            )}
            <label>Play time</label>
            <div className="row">
              <Num value={t.hours} max={save.gen === 1 ? 255 : 999} onChange={(v) => set(() => (t.hours = v))} />
              <span className="aside">h</span>
              <Num value={t.minutes} max={59} onChange={(v) => set(() => (t.minutes = v))} />
              <span className="aside">m</span>
              <Num value={t.seconds} max={59} onChange={(v) => set(() => (t.seconds = v))} />
              <span className="aside">s</span>
            </div>
          </div>
        </div>
        <div className="block">
          <h3>Save file</h3>
          <div className="kv">
            <label>Game</label><span className="value">{save.game}</span>
            <label>File</label><span className="value">{save.fileName}</span>
            <label>Integrity</label>
            <span className="value" style={{ color: failed.length ? "var(--bad)" : "var(--good)" }}>
              {failed.length ? `Checksum mismatch: ${failed.map((c) => c.name).join(", ")}` : `${save.checks.length} of ${save.checks.length} checksums valid`}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}

export function BagPanel({ save, onChange }: Props) {
  const [index, setIndex] = useState(0);
  const pocket = save.pockets[Math.min(index, save.pockets.length - 1)];
  const options = useMemo(
    (): Option[] => (pocket ? pocket.items.map((id): Option => [id, save.data.items.get(id) ?? `#${id}`]).sort((a, b) => a[1].localeCompare(b[1])) : []),
    [pocket, save],
  );
  if (!pocket) return <div className="empty-ed">No bag data</div>;

  const firstFree = pocket.slots.findIndex((s) => !s.item);
  const rows = pocket.fixed ? pocket.slots.map((_, i) => i)
    : pocket.slots.map((_, i) => i).filter((i) => pocket.slots[i].item !== 0 || i === firstFree);
  return (
    <div className="bag">
      <div className="pockets">
        {save.pockets.map((p, i) => {
          const used = p.slots.filter((s) => (p.fixed ? s.qty : s.item)).length;
          return (
            <button key={p.name} className={"pocket" + (p === pocket ? " on" : "")} onClick={() => setIndex(i)}>
              <span>{p.name}</span><small>{used}{p.fixed ? "" : ` / ${p.slots.length}`}</small>
            </button>
          );
        })}
      </div>
      <div className="items">
        {rows.map((i) => {
          const s = pocket.slots[i];
          return (
            <div className="item-row" key={`${pocket.name}-${i}`}>
              {pocket.fixed ? (
                <span className="fixed">{pocket.labels?.[i] ?? save.data.items.get(s.item) ?? `#${s.item}`}</span>
              ) : (
                <Combo value={s.item} options={s.item ? options : [[0, "Add item…"], ...options]}
                  onChange={(v) => { s.item = v; s.qty = v ? Math.max(1, s.qty) : 0; onChange(); }} />
              )}
              {pocket.noQty ? <span /> : (
                <Num value={s.qty} max={pocket.labels?.[i]?.startsWith("HM") ? 1 : pocket.maxQty} disabled={!pocket.fixed && !s.item} onChange={(v) => { s.qty = v; onChange(); }} />
              )}
              {!pocket.fixed && s.item ? (
                <button className="btn ghost icon sm" title="Remove" onClick={() => { s.item = 0; s.qty = 0; onChange(); }}><Icon name="x" size={14} /></button>
              ) : <span />}
            </div>
          );
        })}
      </div>
    </div>
  );
}
