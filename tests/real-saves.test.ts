import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { FORMATS, openSave, PARTY, type Loc, type Mon, type SaveFile } from "../src/lib";
import { check, loadLearnsets } from "../src/lib/check";

const root = process.env.EFF1GY_SAVES ?? "";
const SKIP = /\.(zip|rar|7z|txt|md|png|jpe?g|gif|pdf|html?|url|ini|err|tsv|json|xml|pk\d|pb\d|pa\d|wc\d|pgf|pgt|pcd|exe|dll|lnk|db)$|__MACOSX|(^|[\\/])\.|desktop\.ini/i;
const SAVE_SIZES = new Set([0x8000, 0x8010, 0x8030, 0x802c, 0x10000, 0x20000, 0x20010, 0x80000, 0x8007a, 0x100000, 0x65600, 0x76000, 0x6be00, 0x6cc00]);

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    if (SKIP.test(n)) return [];
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}

const files = root ? walk(root).filter((f) => statSync(f).size >= 0x2000 && statSync(f).size <= 8 << 20) : [];

interface Row {
  file: string;
  size: number;
  game: string;
  problems: string[];
  mons: number;
  severe: number;
  emptyParty?: boolean;
  bad?: number;
  oddNames?: number;
}

const rows: Row[] = [];
const unknown: { file: string; size: number }[] = [];

const odd = (s: string) => /[\u0000-\u001f�]/.test(s) || (s.length > 1 && [...s].filter((c) => c === "?").length > s.length / 2);

function sig(m: Mon) {
  return JSON.stringify([m.species, m.form, m.nickname, m.otName, m.tid, m.level, m.moves, m.ivs, m.evs, m.pid, m.isEgg, m.item]);
}

function where(l: Loc) {
  return l.box === PARTY ? `party ${l.index + 1}` : `box ${l.box + 1} slot ${l.index + 1}`;
}

function firstDiff(a: Uint8Array, b: Uint8Array) {
  if (a.length !== b.length) return `length ${a.length} vs ${b.length}`;
  let n = 0;
  let first = -1;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) { n++; if (first < 0) first = i; }
  return n ? `${n} bytes differ, first at 0x${first.toString(16)}` : "";
}

async function inspect(data: Uint8Array, save: SaveFile, row: Row) {
  const p = row.problems;
  if (!save.checksOk) p.push(`checksums: ${save.checks.filter((c) => !c.ok).map((c) => c.name).join(", ")}`);

  const out = save.export();
  const diff = firstDiff(data, out);
  if (diff) p.push(`unchanged export differs: ${diff}`);

  if ((save.trainer.tid || save.party.length) && (!save.trainer.name || odd(save.trainer.name))) p.push(`trainer name looks wrong: ${JSON.stringify(save.trainer.name)}`);
  row.emptyParty = !save.party.length;

  const learn = await loadLearnsets(save);
  const mons = [...save.all()];
  row.mons = mons.length;
  const bad: string[] = [];
  const names: string[] = [];
  for (const [m, l] of mons) {
    if (m.bad) { bad.push(where(l)); continue; }
    if (!save.data.species[m.species]) p.push(`${where(l)} unknown species ${m.species}`);
    if (m.level < 1 || m.level > 100) p.push(`${where(l)} level ${m.level}`);
    if ((!m.isEgg && (!m.nickname || odd(m.nickname))) || odd(m.otName)) names.push(`${where(l)} ${JSON.stringify(m.nickname)}/${JSON.stringify(m.otName)}`);
    try {
      if (check(save, m, learn).some((i) => i.severe)) row.severe++;
    } catch (e) {
      p.push(`${where(l)} legality check threw: ${(e as Error).message}`);
    }
  }

  row.bad = bad.length;
  row.oddNames = names.length;
  if (mons.length > 5 && bad.length === mons.length) p.push(`${bad.length} of ${mons.length} mons are bad: ${bad.slice(0, 5).join(", ")}`);
  if (names.length >= 3 && names.length > mons.length / 10) p.push(`${names.length} of ${mons.length} names look garbled: ${names.slice(0, 5).join(", ")}`);

  let roundTrips = 0;
  for (const [m, l] of mons) {
    if (m.bad || roundTrips >= 40) continue;
    const bytes = save.exportMon(m);
    if (!bytes) break;
    roundTrips++;
    const back = save.importMon(bytes, `x.${save.monExt}`);
    if (!back) { p.push(`${where(l)} import of exported mon failed`); continue; }
    if (sig(back) !== sig(m)) p.push(`${where(l)} mon file round trip changed it: ${sig(m)} -> ${sig(back)}`);
  }

  const target = mons.find(([m, l]) => !m.bad && !m.isEgg && l.box !== PARTY) ?? mons.find(([m]) => !m.bad && !m.isEgg);
  if (target) {
    const [m, l] = target;
    const before = new Map(mons.filter(([x]) => x !== m && !x.bad).map(([x, xl]) => [`${xl.box}:${xl.index}`, sig(x)]));
    const level = m.level === 100 ? 99 : m.level + 1;
    const iv = (m.ivs[1] + 1) % (save.maxIv + 1);
    save.setLevel(m, level);
    m.ivs[1] = iv;
    m.dirty = true;
    save.fixup(m);
    const edited = save.export();
    const again = await openSave(edited, "edited.sav");
    if (!again.checksOk) p.push(`after edit checksums: ${again.checks.filter((c) => !c.ok).map((c) => c.name).join(", ")}`);
    const got = again.get(l);
    if (!got) p.push(`after edit ${where(l)} is empty`);
    else {
      if (got.level !== level) p.push(`after edit level ${got.level}, wanted ${level}`);
      if (got.ivs[1] !== iv) p.push(`after edit IV ${got.ivs[1]}, wanted ${iv}`);
    }
    for (const [x, xl] of again.all()) {
      const was = before.get(`${xl.box}:${xl.index}`);
      if (was && was !== sig(x)) { p.push(`edit changed another mon at ${where(xl)}`); break; }
    }
  }
}

describe.runIf(root)("real saves", () => {
  it.each(files.map((f) => [relative(root, f), f]))("%s", async (_name, file) => {
    const data = new Uint8Array(readFileSync(file));
    const hits = FORMATS.filter((f) => f.test(data));
    if (!hits.length) {
      unknown.push({ file: relative(root, file), size: data.length });
      return;
    }
    const row: Row = { file: relative(root, file), size: data.length, game: hits.map((h) => h.games).join(" + "), problems: [], mons: 0, severe: 0 };
    rows.push(row);
    if (hits.length > 1) row.problems.push(`matched ${hits.length} formats`);
    let save: SaveFile;
    try {
      save = await openSave(data, file);
    } catch (e) {
      row.problems.push(`open threw: ${(e as Error).stack?.split("\n").slice(0, 3).join(" | ")}`);
      expect(row.problems).toEqual([]);
      return;
    }
    row.game = save.game;
    try {
      await inspect(data, save, row);
    } catch (e) {
      row.problems.push(`threw: ${(e as Error).stack?.split("\n").slice(0, 3).join(" | ")}`);
    }
    expect(row.problems.slice(0, 12)).toEqual([]);
  });

  afterAll(() => {
    const games = new Map<string, Row[]>();
    for (const r of rows) games.set(r.game, [...(games.get(r.game) ?? []), r]);
    const lines = [...games.entries()].sort().map(([g, rs]) => {
      const ok = rs.filter((r) => !r.problems.length).length;
      const mons = rs.reduce((a, r) => a + r.mons, 0);
      const severe = rs.reduce((a, r) => a + r.severe, 0);
      const empty = rs.filter((r) => r.emptyParty).length;
      const bad = rs.reduce((a, r) => a + (r.bad ?? 0), 0);
      const garbled = rs.reduce((a, r) => a + (r.oddNames ?? 0), 0);
      return `${g.padEnd(40)} ${String(rs.length).padStart(4)} files  ${String(ok).padStart(4)} ok  ${String(mons).padStart(6)} mons  ${String(severe).padStart(5)} flagged  ${String(empty).padStart(4)} no party  ${String(bad).padStart(4)} bad  ${String(garbled).padStart(4)} odd names`;
    });
    const missed = unknown.filter((u) => SAVE_SIZES.has(u.size) || u.size > 0x80000);
    console.log(["", ...lines, "", `unrecognized: ${unknown.length} (${missed.length} save-sized)`, ...missed.map((u) => `  ${u.size.toString(16)} ${u.file}`)].join("\n"));
    if (process.env.EFF1GY_REPORT) writeFileSync(process.env.EFF1GY_REPORT, JSON.stringify({ rows, unknown }, null, 1));
  });
});
