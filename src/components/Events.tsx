import { useLayoutEffect, useMemo, useRef, useState } from "react";
import type { GameEvents, GameTime, SaveFile } from "../lib";
import { t } from "../lib/i18n";
import { Check, Combo, Line, Num, Seg } from "./controls";
import { Icon } from "./Icon";

type Group = "all" | "badges" | "story" | "items" | "trainers" | "objects";
type Tab = "flags" | "vars" | "roamer" | "clock";
const ROW = 30;

const pretty = (name: string) => {
  const s = name.toLowerCase().replace(/_/g, " ");
  return s.charAt(0).toUpperCase() + s.slice(1);
};
const groupOf = (name: string): Group =>
  /^BADGE/.test(name) ? "badges" : /^(TRAINER_|BEAT_)/.test(name) ? "trainers" : /^(HIDDEN_)?ITEM_/.test(name) ? "items" : /^HIDE_/.test(name) ? "objects" : "story";

export function EventsPanel({ save, events, onChange }: { save: SaveFile; events: GameEvents; onChange: () => void }) {
  const tabs: Tab[] = ["flags", ...(events.vars.length ? (["vars"] as Tab[]) : []), ...(events.roamer ? (["roamer"] as Tab[]) : []), ...(events.clocks?.length ? (["clock"] as Tab[]) : [])];
  const [tab, setTab] = useState<Tab>("flags");
  const [, bump] = useState(0);
  const edited = () => {
    onChange();
    bump((x) => x + 1);
  };
  const labels: Record<Tab, string> = { flags: t("Flags"), vars: t("Variables"), roamer: t("Roamer"), clock: t("Clock") };

  return (
    <div className="events">
      <Seg<Tab> label={t("Events")} value={tab} onChange={setTab} options={tabs.map((id) => ({ id, label: labels[id] }))} />
      {tab === "flags" && <Flags events={events} onChange={edited} />}
      {tab === "vars" && <Vars events={events} onChange={edited} />}
      {tab === "roamer" && events.roamer && <RoamerEdit save={save} events={events} onChange={edited} />}
      {tab === "clock" && events.clocks && (
        <div className="ev-form">
          {events.clocks.map((c) => <Clock key={c.name} name={c.name} value={c.get()} onChange={(v) => { c.set(v); edited(); }} />)}
        </div>
      )}
    </div>
  );
}

function Flags({ events, onChange }: { events: GameEvents; onChange: () => void }) {
  const [q, setQ] = useState("");
  const [group, setGroup] = useState<Group>("all");
  const [onlySet, setOnlySet] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const [top, setTop] = useState(0);
  const [height, setHeight] = useState(400);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setHeight(el.clientHeight));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const all = useMemo(() => events.flags.map((f) => ({ ...f, label: pretty(f.name), group: groupOf(f.name) })), [events]);
  const needle = q.trim().toLowerCase();
  const shown = all.filter((f) => (group === "all" || f.group === group) && (!onlySet || events.flag(f.id)) &&
    (!needle || f.label.toLowerCase().includes(needle) || f.id.toString(16) === needle.replace(/^0x/, "")));
  const first = Math.max(0, Math.floor(top / ROW) - 4);
  const last = Math.min(shown.length, first + Math.ceil(height / ROW) + 8);
  const groups: { id: Group; label: string }[] = [
    { id: "all", label: t("All") }, { id: "story", label: t("Story") }, { id: "badges", label: t("Badges") },
    { id: "items", label: t("Items") }, { id: "trainers", label: t("Trainers") }, { id: "objects", label: t("Map objects") },
  ];

  return (
    <div className="ev-flags">
      <div className="ev-tools">
        <div className="block-search">
          <Icon name="search" size={14} />
          <input className="field" placeholder={t("Search")} aria-label={t("Search")} value={q} spellCheck={false} onChange={(e) => setQ(e.target.value)} />
        </div>
        <Seg<Group> label={t("Flags")} value={group} onChange={setGroup} options={groups} />
        <Check value={onlySet} onChange={setOnlySet}>{t("Only set ones")}</Check>
        <span className="ev-count">{shown.filter((f) => events.flag(f.id)).length} / {shown.length}</span>
      </div>
      <div className="ev-list" ref={box} role="group" aria-label={t("Flags")} onScroll={(e) => setTop(e.currentTarget.scrollTop)}>
        <div style={{ height: shown.length * ROW, position: "relative" }}>
          {shown.slice(first, last).map((f, k) => (
            <div key={f.id} className="ev-row" style={{ top: (first + k) * ROW }}>
              <Check value={events.flag(f.id)} onChange={(v) => { events.setFlag(f.id, v); onChange(); }}><span className="ev-name">{f.label}</span></Check>
              {f.id < 0x10000 && <small>0x{f.id.toString(16).toUpperCase()}</small>}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function Vars({ events, onChange }: { events: GameEvents; onChange: () => void }) {
  const [q, setQ] = useState("");
  const needle = q.trim().toLowerCase();
  const shown = events.vars.filter((v) => !needle || pretty(v.name).toLowerCase().includes(needle));
  return (
    <div className="ev-flags">
      <div className="ev-tools">
        <div className="block-search">
          <Icon name="search" size={14} />
          <input className="field" placeholder={t("Search")} aria-label={t("Search")} value={q} spellCheck={false} onChange={(e) => setQ(e.target.value)} />
        </div>
      </div>
      <div className="ev-list static">
        {shown.map((v) => (
          <div key={v.id} className="ev-row var">
            <span className="ev-name">{pretty(v.name)}</span>
            <Num label={pretty(v.name)} className="narrow" value={events.getVar(v.id)} max={65535} onChange={(n) => { events.setVar(v.id, n); onChange(); }} />
          </div>
        ))}
      </div>
    </div>
  );
}

function RoamerEdit({ save, events, onChange }: { save: SaveFile; events: GameEvents; onChange: () => void }) {
  const r = events.roamer!.get();
  const set = (patch: Partial<typeof r>) => {
    events.roamer!.set({ ...r, ...patch });
    onChange();
  };
  const species = useMemo(() => save.data.species.flatMap((s, i): [number, string][] => (s && i ? [[i, s.n]] : [])).sort((a, b) => a[1].localeCompare(b[1])), [save]);
  return (
    <div className="ev-form">
      <Line label={t("Species")}>
        <Combo value={r.species} options={species} icon={(v) => <img src={`./sprites/${v}.png`} alt="" loading="lazy" />} onChange={(v) => set({ species: v })} />
      </Line>
      <Line label={t("Level")}>
        <Num value={r.level} min={1} max={100} onChange={(v) => set({ level: v })} />
      </Line>
      <Line label="HP">
        <Num value={r.hp} max={65535} onChange={(v) => set({ hp: v })} />
      </Line>
      <span />
      <div className="ev-checks">
        <Check value={r.active} onChange={(v) => set({ active: v })}>{t("Roaming")}</Check>
        <Check value={r.shiny} onChange={(v) => set({ shiny: v })}>{t("Shiny")}</Check>
      </div>
    </div>
  );
}

function Clock({ name, value, onChange }: { name: string; value: GameTime; onChange: (v: GameTime) => void }) {
  const part = (k: keyof GameTime, label: string, min: number, max: number) => (
    <span className="ev-time">
      <Num label={`${t(name)} ${label}`} className="narrow" value={value[k]} min={min} max={max} onChange={(n) => onChange({ ...value, [k]: n })} />
      <small>{label}</small>
    </span>
  );
  return (
    <Line label={t(name)}>
      <div className="ev-clock">
        {part("days", t("Days"), -32768, 32767)}
        {part("hours", t("Hours"), -23, 23)}
        {part("minutes", t("Minutes"), -59, 59)}
        {part("seconds", t("Seconds"), -59, 59)}
      </div>
    </Line>
  );
}
