import { useMemo, useState } from "react";
import { ItemIcon } from "./ItemIcon";
import { fillable, fillPocket } from "../lib/fillbag";
import { t } from "../lib/i18n";
import type { Option, Pocket, SaveFile } from "../lib";
import { Icon } from "./Icon";
import { Combo, Num, Seg, Text } from "./controls";

interface Props {
  save: SaveFile;
  onChange: () => void;
}

export function TrainerPanel({ save, onChange }: Props) {
  const tr = save.trainer;
  const set = (fn: () => void) => {
    fn();
    onChange();
  };
  const failed = save.checks.filter((c) => !c.ok);
  return (
    <div className="scroll">
      <div className="panel">
        <div className="block">
          <h3>{t("Trainer")}</h3>
          <div className="kv">
            <label>{t("Name")}</label>
            <div className="row">
              <Text value={tr.name} max={save.otLen} clean={save.cleanText} onChange={(s) => set(() => (tr.name = s))} />
              {save.has("trainerGender") && (
                <Seg value={tr.gender ? "F" : "M"} onChange={(g) => set(() => (tr.gender = g === "F" ? 1 : 0))}
                  options={[{ id: "M", label: <span className="male">♂</span> }, { id: "F", label: <span className="female">♀</span> }]} />
              )}
            </div>
            <label>ID</label>
            <div className="row">
              <Num value={tr.tid} max={65535} onChange={(v) => set(() => (tr.tid = v))} />
              {save.has("sid") && (
                <>
                  <span className="aside">{t("Secret")}</span>
                  <Num value={tr.sid} max={65535} onChange={(v) => set(() => (tr.sid = v))} />
                </>
              )}
            </div>
            <label>{t("Money")}</label>
            <Num value={Math.min(tr.money, save.maxMoney)} max={save.maxMoney} onChange={(v) => set(() => (tr.money = v))} />
            {save.has("coins") && (
              <>
                <label>{t("Coins")}</label>
                <Num value={Math.min(tr.coins, save.maxCoins)} max={save.maxCoins} onChange={(v) => set(() => (tr.coins = v))} />
              </>
            )}
            <label>{t("Play time")}</label>
            <div className="row">
              <Num value={tr.hours} max={save.gen === 1 ? 255 : 999} onChange={(v) => set(() => (tr.hours = v))} />
              <span className="aside">h</span>
              <Num value={tr.minutes} max={59} onChange={(v) => set(() => (tr.minutes = v))} />
              <span className="aside">m</span>
              <Num value={tr.seconds} max={59} onChange={(v) => set(() => (tr.seconds = v))} />
              <span className="aside">s</span>
            </div>
          </div>
        </div>
        <div className="block">
          <h3>{t("Save file")}</h3>
          <div className="kv">
            <label>{t("Game")}</label><span className="value">{save.game}</span>
            <label>{t("File")}</label><span className="value">{save.fileName}</span>
            <label>{t("Integrity")}</label>
            <span className="value" style={{ color: failed.length ? "var(--bad)" : "var(--good)" }}>
              {failed.length ? t("Checksum mismatch: {names}", { names: failed.map((c) => c.name).join(", ") }) : t("{n} of {total} checksums valid", { n: save.checks.length, total: save.checks.length })}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}

function AddAll({ save, pocket, onChange, toast }: Props & { pocket: Pocket; toast: (s: string) => void }) {
  const [wanted, setWanted] = useState(999);
  const max = pocket.maxQty;
  const qty = Math.min(wanted, max);
  if (!pocket.fixed && !fillable(save, pocket).length) return null;
  const fill = fillPocket(save, pocket, qty);
  const presets = max > 99 ? [100, 500, 999] : [10, 50, 99];
  const notes = [
    fill.lowered > 0 && t("{n} go down to {qty}", { n: fill.lowered, qty }),
    fill.left > 0 && t("{n} don't fit", { n: fill.left }),
  ].filter(Boolean);
  const run = () => {
    pocket.slots.splice(0, pocket.slots.length, ...fill.slots);
    onChange();
    toast([
      fill.added > 0 && t("Added {n} items", { n: fill.added }),
      fill.set > 0 && t("Set {n} items to {qty}", { n: fill.set, qty }),
      fill.left > 0 && t("{n} don't fit", { n: fill.left }),
    ].filter(Boolean).join(" · "));
  };
  return (
    <div className="add-all">
      {max > 1 && (
        <>
          <Seg value={String(qty)} onChange={(v) => setWanted(+v)} options={presets.map((n) => ({ id: String(n), label: n }))} />
          <Num key={max} value={qty} min={1} max={max} onChange={setWanted} />
        </>
      )}
      <button className="btn" disabled={!fill.added && !fill.set} onClick={run}>{t("Add All")}</button>
      {notes.length > 0 && <span className="aside">{notes.join(" · ")}</span>}
    </div>
  );
}

export function BagPanel({ save, onChange, toast }: Props & { toast: (s: string) => void }) {
  const [index, setIndex] = useState(0);
  const pocket = save.pockets[Math.min(index, save.pockets.length - 1)];
  const options = useMemo(
    (): Option[] => (pocket ? pocket.items.map((id): Option => [id, save.data.items.get(id) ?? `#${id}`]).sort((a, b) => a[1].localeCompare(b[1])) : []),
    [pocket, save],
  );
  if (!pocket) return <div className="empty-ed">{t("No bag data")}</div>;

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
              <span>{t(p.name)}</span><small>{used}{p.fixed ? "" : ` / ${p.slots.length}`}</small>
            </button>
          );
        })}
      </div>
      <div className="items">
        <AddAll save={save} pocket={pocket} onChange={onChange} toast={toast} />
        {rows.map((i) => {
          const s = pocket.slots[i];
          return (
            <div className="item-row" key={`${pocket.name}-${i}`}>
              {pocket.fixed ? (
                <span className="fixed">{pocket.labels?.[i] ?? save.data.items.get(s.item) ?? `#${s.item}`}</span>
              ) : (
                <Combo value={s.item} options={s.item ? options : [[0, t("Add item…")], ...options]} icon={(v) => <ItemIcon name={save.data.items.get(v)} />}
                  onChange={(v) => { s.item = v; s.qty = v ? Math.max(1, s.qty) : 0; onChange(); }} />
              )}
              {pocket.noQty ? <span /> : (
                <Num value={s.qty} max={pocket.labels?.[i]?.startsWith("HM") ? 1 : pocket.maxQty} disabled={!pocket.fixed && !s.item} onChange={(v) => { s.qty = v; onChange(); }} />
              )}
              {!pocket.fixed && s.item ? (
                <button className="btn ghost icon sm" title={t("Remove")} onClick={() => { s.item = 0; s.qty = 0; onChange(); }}><Icon name="x" size={14} /></button>
              ) : <span />}
            </div>
          );
        })}
      </div>
    </div>
  );
}
