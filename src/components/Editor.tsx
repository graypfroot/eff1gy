import { useMemo, useState } from "react";
import { ItemIcon } from "./ItemIcon";
import { t } from "../lib/i18n";
import type { FieldSpec, Mon, Option, SaveFile } from "../lib";
import type { Issue } from "../lib/check";
import { eventCard } from "../lib/events";
import { NATURES, STAT_NAMES, TYPE_COLORS, expForLevel, maxPP, type GenData } from "../lib/data";
import { Icon } from "./Icon";
import { Sprite } from "./Sprite";
import { Check, Combo, Num, Seg, Tabs, Text } from "./controls";
import { daysOf, maxDays, pokerusState, setPokerus, strainOf, strains, type PokerusState } from "../lib/pokerus";

const TABS = ["Main", "Stats", "Moves", "Origin"] as const;
type Tab = (typeof TABS)[number];

const NATURE_STATS = ["Atk", "Def", "Spe", "SpA", "SpD"];
const NATURE_OPTIONS: Option[] = NATURES.map((n, i) => {
  const up = Math.floor(i / 5);
  const down = i % 5;
  return [i, up === down ? n : `${n}  +${NATURE_STATS[up]} -${NATURE_STATS[down]}`];
});

function ink(hex: string) {
  const n = parseInt(hex.slice(1), 16);
  const lum = 0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255);
  return lum > 150 ? "#17171b" : "#ffffff";
}

export function TypeBadge({ type }: { type: string }) {
  const color = TYPE_COLORS[type] ?? "#777";
  return <span className="type" style={{ background: color, color: ink(color) }}>{type}</span>;
}

function useLists(d: GenData) {
  return useMemo(() => {
    const byName = (a: Option, b: Option) => a[1].localeCompare(b[1]);
    const species = d.species.flatMap((s, i): Option[] => (s ? [[i, s.n]] : []));
    const moves: Option[] = [[0, t("None")], ...d.moves.flatMap((m, i): Option[] => (m ? [[i, m.n]] : [])).sort(byName)];
    const items: Option[] = [[0, t("None")], ...[...d.items].map(([id, n]): Option => [id, n]).sort(byName)];
    return { species, moves, items };
  }, [d]);
}

interface Props {
  save: SaveFile;
  mon: Mon | null;
  canDelete: boolean;
  canCreate: boolean;
  canPaste: boolean;
  issues: Issue[];
  checking?: boolean;
  onChange: () => void;
  onCreate: () => void;
  onPaste: () => void;
  onCopy: () => void;
  onDelete: () => void;
  onMakeLegal: () => void;
}

export function Editor({ save, mon, canDelete, canCreate, canPaste, issues, checking = true, onChange, onCreate, onPaste, onCopy, onDelete, onMakeLegal }: Props) {
  const [tab, setTab] = useState<Tab>("Main");
  const d = save.data;
  const lists = useLists(d);

  if (!mon) {
    return (
      <div className="empty-ed">
        <div className="ghost-slot"><Icon name="plus" size={26} /></div>
        <div className="row">
          <button className="btn primary" disabled={!canCreate} onClick={onCreate}>{t("New Pokémon")}</button>
          {canPaste && <button className="btn" disabled={!canCreate} onClick={onPaste}>{t("Paste")}</button>}
        </div>
      </div>
    );
  }
  if (mon.bad) {
    return (
      <div className="empty-ed">
        <div className="ghost-slot"><Sprite species={0} bad /></div>
        <span>{t("Unreadable data")}</span>
        <button className="btn" disabled={!canDelete} onClick={onDelete}><Icon name="trash" size={15} />{t("Delete")}</button>
      </div>
    );
  }

  const m = mon;
  const info = save.info(m) ?? d.species[m.species]!;
  const edit = (fn: () => void) => {
    fn();
    m.dirty = true;
    save.fixup(m);
    onChange();
  };
  const gender = save.gender(m);
  const shiny = save.isShiny(m);
  const card = checking ? eventCard(save, m) : null;
  const nature = save.nature(m);
  const forms = save.formOptions(m);
  const abilities = save.abilityOptions(m);
  const floor = expForLevel(d, m.species, m.level);
  const next = m.level < 100 ? expForLevel(d, m.species, m.level + 1) : floor;
  const progress = next > floor ? Math.min(1, Math.max(0, (m.exp - floor) / (next - floor))) : 1;
  const extras = (t: FieldSpec["tab"]) => save.extraFields.filter((f) => f.tab === t);
  const moveIcon = (v: number) => <i className="dot-type" style={{ background: v ? TYPE_COLORS[d.moves[v]?.t ?? ""] ?? "#666" : "transparent" }} />;

  return (
    <>
      <div className="pkm-head">
        <div className="stage" style={{ "--tint": TYPE_COLORS[info.t[0]] } as React.CSSProperties}>
          <Sprite species={m.species} form={m.form ? info.n : undefined} shiny={shiny} egg={m.isEgg} />
          {shiny && <span className="shine"><Icon name="sparkle" size={16} /></span>}
        </div>
        <div className="pkm-id">
          <div className="pkm-name">
            <span>{m.isEgg ? t("Egg") : m.nickname || info.n}</span>
            {gender !== "-" && <span className={gender === "M" ? "male" : "female"}>{gender === "M" ? "♂" : "♀"}</span>}
          </div>
          <div className="pkm-sub">{info.n} · №{String(m.species).padStart(3, "0")} · {t("Lv. {level}", { level: m.level })}</div>
          <div className="types">
            {info.t.map((t) => <TypeBadge key={t} type={t} />)}
            {checking && <span className={"verdict " + (issues.some((i) => i.severe) ? "bad" : issues.length ? "odd" : "ok")}>
              <Icon name={issues.length ? "alert" : "check"} size={12} />
              {issues.length ? (issues.length === 1 ? t("1 problem") : t("{n} problems", { n: issues.length })) : t("Passes checks")}
            </span>}
            {card && <span className="verdict event" title={card.title}><Icon name="flag" size={11} />{t("Event: {event}", { event: card.title })}</span>}
          </div>
          <div className="exp"><div className="bar"><i style={{ width: `${progress * 100}%` }} /></div></div>
        </div>
        <div className="head-actions">
          <button className="btn ghost icon sm" title={t("Copy")} onClick={onCopy}><Icon name="copy" size={15} /></button>
          <button className="btn ghost icon sm" title={t("Delete")} disabled={!canDelete} onClick={onDelete}><Icon name="trash" size={15} /></button>
        </div>
      </div>
      {issues.length > 0 && (
        <div className={"issues" + (issues.some((i) => i.severe) ? "" : " mild")}>
          {issues.map((i) => (
            <div key={i.text} className={i.severe ? "sev" : ""}><Icon name="alert" size={14} />{i.text}</div>
          ))}
          {issues.some((i) => i.severe) && (
            <button className="btn sm make-legal" onClick={onMakeLegal}><Icon name="wand" size={13} />{t("Make legal")}</button>
          )}
        </div>
      )}
      <Tabs tabs={[...TABS]} value={tab} onChange={setTab} />

      <div className="scroll">
        {tab === "Main" && (
          <div className="form">
            <label>{t("Species")}</label>
            <Combo value={m.species} options={lists.species} icon={(v) => <img src={`./sprites/${v}.png`} alt="" loading="lazy" />}
              onChange={(v) => edit(() => save.setSpecies(m, v))} />
            {forms.length > 1 && (
              <>
                <label>{t("Form")}</label>
                <Combo value={m.form} options={forms} onChange={(v) => edit(() => (m.form = v))} />
              </>
            )}
            <label>{t("Nickname")}</label>
            <div className="row">
              <Text value={m.nickname} max={save.nickLen} clean={save.cleanText}
                onChange={(s) => edit(() => { m.nickname = s; m.isNicknamed = s !== save.defaultName(m.species, m.language) && s !== info.n; })} />
            </div>
            <label>{t("Level")}</label>
            <div className="row">
              <Num value={m.level} min={1} max={100} onChange={(v) => edit(() => save.setLevel(m, v))} />
              <span className="aside">EXP</span>
              <Num value={m.exp} max={expForLevel(d, m.species, 100)} onChange={(v) => edit(() => save.setExp(m, v))} />
            </div>
            {nature >= 0 && (
              <>
                <label>{t("Nature")}</label>
                <Combo value={nature} options={NATURE_OPTIONS} onChange={(v) => edit(() => save.setNature(m, v))} />
              </>
            )}
            {save.has("statNature") && (
              <>
                <label>{t("Stat nature")}</label>
                <Combo value={m.statNature} options={NATURE_OPTIONS} onChange={(v) => edit(() => (m.statNature = v))} />
              </>
            )}
            {abilities.length > 0 && (
              <>
                <label>{t("Ability")}</label>
                <Combo value={save.abilityValue(m)} options={abilities} disabled={abilities.length < 2}
                  onChange={(v) => edit(() => save.setAbility(m, v))} />
              </>
            )}
            {save.has("item") && (
              <>
                <label>{t("Held item")}</label>
                <Combo value={m.item} options={lists.items} icon={(v) => <ItemIcon name={save.data.items.get(v)} />} onChange={(v) => edit(() => (m.item = v))} />
              </>
            )}
            {save.has("friendship") && (
              <>
                <label>{t("Friendship")}</label>
                <Num value={m.friendship} max={255} onChange={(v) => edit(() => (m.friendship = v))} />
              </>
            )}
            {save.gen >= 2 && (
              <>
                <label>{t("Gender")}</label>
                <div className="row">
                  {save.canSetGender(m) ? (
                    <Seg value={gender} onChange={(g) => edit(() => save.setGender(m, g))}
                      options={[{ id: "M", label: <span className="male">♂</span> }, { id: "F", label: <span className="female">♀</span> }]} />
                  ) : (
                    <span className="aside">{gender === "M" ? t("♂ Male") : gender === "F" ? t("♀ Female") : t("Genderless")}</span>
                  )}
                  <span style={{ flex: 1 }} />
                  <button className={"btn" + (shiny ? " on" : "")} onClick={() => edit(() => save.setShiny(m, !shiny))}>
                    <Icon name="sparkle" size={15} />{t("Shiny")}</button>
                </div>
              </>
            )}
            {extras("Main").map((f) => <Extra key={f.key} spec={f} m={m} edit={edit} save={save} />)}
            {(save.has("pid") || save.has("ec")) && <div className="section">{t("Identity")}</div>}
            {save.has("pid") && (
              <>
                <label>PID</label>
                <Num hex value={m.pid} max={0xffffffff} onChange={(v) => edit(() => (m.pid = v >>> 0))} />
              </>
            )}
            {save.has("ec") && (
              <>
                <label>{t("Encryption")}</label>
                <Num hex value={m.ec} max={0xffffffff} onChange={(v) => edit(() => (m.ec = v >>> 0))} />
              </>
            )}
          </div>
        )}

        {tab === "Stats" && <Stats save={save} m={m} edit={edit} extras={extras("Stats")} />}

        {tab === "Moves" && (
          <div className="move-grid">
            <span className="h">{t("Move")}</span><span className="h">PP</span><span className="h">{t("PP Up")}</span>
            {[0, 1, 2, 3].map((i) => (
              <MoveRow key={i} save={save} m={m} i={i} options={lists.moves} icon={moveIcon} edit={edit} />
            ))}
            {save.has("relearn") && (
              <>
                <div className="section" style={{ gridColumn: "1 / -1" }}>{t("Relearn moves")}</div>
                {[0, 1, 2, 3].map((i) => (
                  <div key={i} style={{ gridColumn: "1 / -1" }}>
                    <Combo value={m.relearn[i]} options={lists.moves} icon={moveIcon} onChange={(v) => edit(() => (m.relearn[i] = v))} />
                  </div>
                ))}
              </>
            )}
            {extras("Moves").length > 0 && (
              <div className="form" style={{ gridColumn: "1 / -1", padding: 0 }}>
                {extras("Moves").map((f) => <Extra key={f.key} spec={f} m={m} edit={edit} save={save} />)}
              </div>
            )}
          </div>
        )}

        {tab === "Origin" && (
          <div className="form">
            <label>{t("Trainer")}</label>
            <div className="row">
              <Text value={m.otName} max={save.otLen} clean={save.cleanText} onChange={(s) => edit(() => (m.otName = s))} />
              {save.has("otGender") && (
                <Seg value={m.otGender ? "F" : "M"} onChange={(g) => edit(() => (m.otGender = g === "F" ? 1 : 0))}
                  options={[{ id: "M", label: <span className="male">♂</span> }, { id: "F", label: <span className="female">♀</span> }]} />
              )}
            </div>
            <label>ID</label>
            <div className="row">
              <Num value={m.tid} max={65535} onChange={(v) => edit(() => (m.tid = v))} />
              {save.has("sid") && (
                <>
                  <span className="aside">{t("Secret")}</span>
                  <Num value={m.sid} max={65535} onChange={(v) => edit(() => (m.sid = v))} />
                </>
              )}
            </div>
            {save.has("origin") && save.lists.games.length > 0 && (
              <>
                <label>{t("Game")}</label>
                <Combo value={m.originGame} options={save.lists.games} onChange={(v) => edit(() => (m.originGame = v))} />
              </>
            )}
            {save.has("met") && (
              <>
                <label>{t("Met at")}</label>
                {save.lists.locations.length ? (
                  <Combo value={m.metLocation} options={save.lists.locations} onChange={(v) => edit(() => (m.metLocation = v))} />
                ) : (
                  <Num value={m.metLocation} max={65535} onChange={(v) => edit(() => (m.metLocation = v))} />
                )}
                <label>{t("Met level")}</label>
                <Num value={m.metLevel} max={100} onChange={(v) => edit(() => (m.metLevel = v))} />
              </>
            )}
            {save.has("metDate") && (
              <>
                <label>{t("Met date")}</label>
                <DateField value={m.metDate} onChange={(v) => edit(() => (m.metDate = v))} />
              </>
            )}
            {save.has("eggMet") && (
              <>
                <label>{t("Egg from")}</label>
                {save.lists.locations.length ? (
                  <Combo value={m.eggLocation} options={[[0, t("None")], ...save.lists.locations.filter(([v]) => v !== 0)]}
                    onChange={(v) => edit(() => (m.eggLocation = v))} />
                ) : (
                  <Num value={m.eggLocation} max={65535} onChange={(v) => edit(() => (m.eggLocation = v))} />
                )}
                {save.has("metDate") && (
                  <>
                    <label>{t("Egg date")}</label>
                    <DateField value={m.eggDate} onChange={(v) => edit(() => (m.eggDate = v))} />
                  </>
                )}
              </>
            )}
            {save.has("ball") && save.lists.balls.length > 0 && (
              <>
                <label>{t("Ball")}</label>
                <Combo value={m.ball} options={save.lists.balls} onChange={(v) => edit(() => (m.ball = v))} />
              </>
            )}
            {save.has("language") && save.lists.languages.length > 0 && (
              <>
                <label>{t("Language")}</label>
                <Combo value={m.language} options={save.lists.languages} onChange={(v) => edit(() => (m.language = v))} />
              </>
            )}
            {save.has("pokerus") && (
              <>
                <label>{t("Pokérus")}</label>
                <PokerusField save={save} m={m} edit={edit} />
              </>
            )}
            {save.has("fateful") && (
              <>
                <label />
                <Check value={m.fateful} onChange={(v) => edit(() => (m.fateful = v))}>{t("Fateful encounter")}</Check>
              </>
            )}
            {extras("OT").map((f) => <Extra key={f.key} spec={f} m={m} edit={edit} save={save} />)}
            {save.has("ribbons") && (
              <>
                <label>{t("Ribbons")}</label>
                <div className="ribbons">
                  {m.ribbons.length ? m.ribbons.map((r) => <span key={r}>{r}</span>) : <span className="none">{t("None")}</span>}
                </div>
              </>
            )}
          </div>
        )}
      </div>
    </>
  );
}

type Edit = (fn: () => void) => void;

function Stats({ save, m, edit, extras }: { save: SaveFile; m: Mon; edit: Edit; extras: FieldSpec[] }) {
  const info = save.info(m)!;
  const stats = save.stats(m);
  const gb = save.has("gbStats");
  const rows = gb ? [0, 1, 2, 3, 4] : [0, 1, 2, 3, 4, 5];
  const n = save.has("statNature") ? m.statNature : save.nature(m);
  const up = n >= 0 && Math.floor(n / 5) !== n % 5 ? Math.floor(n / 5) + 1 : -1;
  const down = n >= 0 && Math.floor(n / 5) !== n % 5 ? (n % 5) + 1 : -1;
  const evTotal = m.evs.reduce((a, b) => a + b, 0);
  const label = (i: number) => (gb && i === 4 ? (save.gen === 1 ? "Spc" : "Sp") : STAT_NAMES[i]);
  return (
    <div className="stat-grid">
      <span /><span className="h">{t("Base")}</span><span className="h">{gb ? "DV" : "IV"}</span>
      <span className="h">{gb ? "Stat Exp" : "EV"}</span><span className="h">{t("Stat")}</span>
      {rows.map((i) => {
        const base = info.s[i];
        return (
          <Row key={i}>
            <span className={"stat-name" + (i === up ? " up" : i === down ? " down" : "")}>{label(i)}</span>
            <div className="base">
              <span className="n">{gb && save.gen === 2 && i === 4 ? `${info.s[4]}` : base}</span>
              <div className="bar"><i style={{ width: `${Math.min(100, (base / 180) * 100)}%`, background: `hsl(${Math.min(150, base * 0.95)} 62% 55%)` }} /></div>
            </div>
            <Num value={m.ivs[i]} max={save.maxIv} disabled={gb && i === 0} onChange={(v) => edit(() => (m.ivs[i] = v))} />
            <Num value={m.evs[i]} max={save.maxEv} onChange={(v) => edit(() => (m.evs[i] = v))} />
            <span className="total">{gb && save.gen === 2 && i === 4 ? `${stats[4]}/${stats[5]}` : stats[i]}</span>
          </Row>
        );
      })}
      <div className="stat-foot">
        <button className="btn sm" onClick={() => edit(() => rows.forEach((i) => (m.ivs[i] = save.maxIv)))}>{gb ? t("Max DVs") : t("Max IVs")}</button>
        <button className="btn sm" onClick={() => edit(() => rows.forEach((i) => (m.evs[i] = 0)))}>{gb ? t("Clear Stat Exp") : t("Clear EVs")}</button>
        {gb && <button className="btn sm" onClick={() => edit(() => rows.forEach((i) => (m.evs[i] = save.maxEv)))}>{t("Max Stat Exp")}</button>}
        <span className="grow" />
        {save.evLimit > 0 && <span className={evTotal > save.evLimit ? "over" : ""}>{evTotal} / {save.evLimit}</span>}
      </div>
      {extras.length > 0 && (
        <div className="form" style={{ gridColumn: "1 / -1", padding: 0 }}>
          {extras.map((f) => <Extra key={f.key} spec={f} m={m} edit={edit} save={save} />)}
        </div>
      )}
    </div>
  );
}

const Row = ({ children }: { children: React.ReactNode }) => <>{children}</>;

interface MoveProps {
  save: SaveFile;
  m: Mon;
  i: number;
  options: Option[];
  icon: (v: number) => React.ReactNode;
  edit: Edit;
}

function MoveRow({ save, m, i, options, icon, edit }: MoveProps) {
  const has = m.moves[i] !== 0;
  return (
    <>
      <Combo value={m.moves[i]} options={options} icon={icon} onChange={(v) => edit(() => save.setMove(m, i, v))} />
      <Num value={m.pp[i]} max={Math.max(m.pp[i], maxPP(save.data, m.moves[i], m.ppUps[i]))} disabled={!has} onChange={(v) => edit(() => (m.pp[i] = v))} />
      <div className="ups">
        {[1, 2, 3].map((n) => (
          <button key={n} className={m.ppUps[i] >= n ? "on" : ""} disabled={!has}
            onClick={() => edit(() => save.setPPUps(m, i, m.ppUps[i] === n ? n - 1 : n))}><i /></button>
        ))}
      </div>
    </>
  );
}

function DateField({ value, onChange }: { value: number[]; onChange: (v: number[]) => void }) {
  const [y, mo, d] = value;
  const text = y || mo || d ? `${String(y < 100 ? 2000 + y : y).padStart(4, "0")}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}` : "";
  return (
    <input className="field" type="date" value={text} min="2000-01-01" max="2099-12-31"
      onChange={(e) => {
        const [yy, mm, dd] = e.target.value.split("-").map(Number);
        onChange(e.target.value ? [yy, mm, dd] : [0, 0, 0]);
      }} />
  );
}

function Extra({ spec, m, edit, save }: { spec: FieldSpec; m: Mon; edit: Edit; save: SaveFile }) {
  if (spec.kind === "bool") {
    return (
      <>
        <label />
        <Check value={!!m.x[spec.key]} onChange={(v) => edit(() => (m.x[spec.key] = v ? 1 : 0))}>{t(spec.label, spec.vars)}</Check>
      </>
    );
  }
  return (
    <>
      <label>{t(spec.label, spec.vars)}</label>
      {spec.kind === "num" && <Num value={m.x[spec.key] ?? 0} max={spec.max ?? 255} onChange={(v) => edit(() => (m.x[spec.key] = v))} />}
      {spec.kind === "pick" && <Combo value={m.x[spec.key] ?? 0} options={(spec.options ?? []).map(([v, n]): Option => [v, TYPE_COLORS[n] ? n : t(n)])} onChange={(v) => edit(() => (m.x[spec.key] = v))} />}
      {spec.kind === "text" && (
        <Text value={m.xs[spec.key] ?? ""} max={spec.maxLen ?? save.otLen} clean={save.cleanText} onChange={(s) => edit(() => (m.xs[spec.key] = s))} />
      )}
    </>
  );
}

function PokerusField({ save, m, edit }: { save: SaveFile; m: Mon; edit: (fn: () => void) => void }) {
  const state = pokerusState(m.pokerus);
  const strain = strainOf(m.pokerus);
  const list = strains(save, m);
  const strainOpts: Option[] = (list.includes(strain) ? list : [strain, ...list]).map((s) => [s, t("Strain {n}", { n: s })]);
  const most = Math.max(maxDays(strain), daysOf(m.pokerus));
  const dayOpts: Option[] = Array.from({ length: most }, (_, i) => [i + 1, i ? t("{n} days left", { n: i + 1 }) : t("1 day left")]);
  return (
    <>
      <Seg<PokerusState> value={state} onChange={(v) => edit(() => setPokerus(save, m, v))}
        options={[{ id: "none", label: t("None") }, { id: "infected", label: t("Infected") }, { id: "cured", label: t("Cured") }]} />
      {state !== "none" && (
        <>
          <label />
          <div className="row">
            <Combo value={strain} options={strainOpts} onChange={(v) => edit(() => setPokerus(save, m, state, v, daysOf(m.pokerus)))} />
            {state === "infected" && <Combo value={daysOf(m.pokerus)} options={dayOpts} onChange={(v) => edit(() => (m.pokerus = (strain << 4) | v))} />}
          </div>
        </>
      )}
    </>
  );
}
