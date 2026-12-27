import { restore2 } from "./gb";
import { rebuild3 } from "./gen3";
import { repair4 } from "./gen4";
import { reseal5 } from "./gen5";
import { t } from "./i18n";
import { openSave } from "./index";
import type { Mon, SaveFile } from "./model";

export interface RecoveryNote {
  kind: "fixed" | "lost" | "info";
  text: string;
}

export interface Recovered {
  save: SaveFile | null;
  bytes: Uint8Array | null;
  notes: RecoveryNote[];
}

const SIZES = [0x8000, 0x10000, 0x20000, 0x40000, 0x80000, 0x65600, 0x6be00, 0x6cc00, 0x76000];
const SLACK = 0x2000;

function variants(file: Uint8Array) {
  const out: { bytes: Uint8Array; notes: RecoveryNote[] }[] = [{ bytes: file, notes: [] }];
  const tail = new TextDecoder("latin1").decode(file.subarray(Math.max(0, file.length - 0x200)));
  const snip = tail.indexOf("|<--Snip");
  if (snip >= 0) {
    const cut = file.length - Math.min(0x200, file.length) + snip;
    out.push({ bytes: file.slice(0, cut), notes: [{ kind: "fixed", text: t("Removed an emulator footer") }] });
  }
  for (const size of SIZES) {
    if (file.length > size && file.length - size <= SLACK) {
      out.push({ bytes: file.slice(0, size), notes: [{ kind: "fixed", text: t("Cut off {n} extra bytes at the end", { n: file.length - size }) }] });
    } else if (file.length < size && size - file.length <= SLACK) {
      const padded = new Uint8Array(size).fill(0xff);
      padded.set(file);
      out.push({ bytes: padded, notes: [{ kind: "fixed", text: t("The file was {n} bytes short, so the end was filled in", { n: size - file.length }) }] });
    }
  }
  return out;
}

const OLDER = "Some of it is from an older save, so recent progress may be missing";

// forced counts checksums a repair rewrote without having a good copy to go by
function repairs(bytes: Uint8Array) {
  const out: { bytes: Uint8Array; notes: RecoveryNote[]; forced: number }[] = [{ bytes, notes: [], forced: 0 }];
  const g3 = rebuild3(bytes);
  if (g3) {
    const notes: RecoveryNote[] = [];
    if (g3.mixed) notes.push({ kind: "fixed", text: t("Rebuilt the save from the best copy of each section") });
    if (g3.sums) notes.push({ kind: "fixed", text: t("Fixed {n} section checksums", { n: g3.sums }) });
    if (g3.older) notes.push({ kind: "lost", text: t(OLDER) });
    out.push({ bytes: g3.file, notes, forced: g3.sums });
  }
  const g4 = repair4(bytes);
  if (g4) {
    const notes: RecoveryNote[] = g4.fixed.map((b) => ({ kind: "fixed", text: t("Used the backup copy of the {block}", { block: t(b) }) }));
    out.push({ bytes: g4.file, notes: [...notes, { kind: "lost", text: t(OLDER) }], forced: 0 });
  }
  const g5 = reseal5(bytes);
  if (g5) out.push({ bytes: g5.file, notes: [{ kind: "fixed", text: t("Fixed the save's checksum table") }], forced: g5.sums });
  const g2 = restore2(bytes);
  if (g2) out.push({ bytes: g2, notes: [{ kind: "fixed", text: t("Restored the main data from the backup copy") }], forced: 0 });
  return out;
}

const shortPad = (bytes: Uint8Array) => SIZES.some((size) => bytes.length < size && size - bytes.length <= SLACK);

interface Candidate {
  save: SaveFile;
  notes: RecoveryNote[];
  before: number;
  forced: number;
  failed: number;
  good: number;
  bad: number;
  padded: boolean;
}

// a copy that was already intact beats one that only passes because its checksum got rewritten
const broke = (c: Candidate) => c.before + c.forced;
const better = (a: Candidate, b: Candidate) =>
  a.failed !== b.failed ? a.failed < b.failed : broke(a) !== broke(b) ? broke(a) < broke(b) : a.good !== b.good ? a.good > b.good : a.bad !== b.bad ? a.bad < b.bad : !a.padded && b.padded;

// salvaging forces the checksum, so random junk can pass as a pokemon. only keep ones that look real
function plausible(save: SaveFile, m: Mon) {
  const d = save.data;
  const text = /[\u0000-\u001f\ufffd]/;
  return !!d.species[m.species] && m.level >= 1 && m.level <= 100 && m.moves.every((mv) => !mv || !!d.moves[mv]) &&
    (!m.item || !d.items.size || d.items.has(m.item)) && !text.test(m.nickname) && !text.test(m.otName);
}

export async function recover(file: Uint8Array, name: string): Promise<Recovered> {
  let best: Candidate | null = null;
  let firstError = "";
  for (const v of variants(file)) {
    for (const r of repairs(v.bytes)) {
      try {
        const opened = await openSave(r.bytes, name);
        const save = await openSave(opened.reseal(), name);
        const mons = [...save.all()].map(([m]) => m);
        const c: Candidate = {
          save,
          notes: [...v.notes, ...r.notes],
          before: opened.checks.filter((x) => !x.ok).length,
          forced: r.forced,
          failed: save.checks.filter((x) => !x.ok).length,
          good: mons.filter((m) => !m.bad).length,
          bad: mons.filter((m) => m.bad).length,
          padded: shortPad(r.bytes),
        };
        if (!best || better(c, best)) best = c;
      } catch (e) {
        firstError ||= e instanceof Error ? e.message : String(e);
      }
    }
  }
  if (!best) return { save: null, bytes: null, notes: [{ kind: "lost", text: firstError || t("Couldn't find a Pokémon save in this file") }] };

  const { save } = best;
  const notes = [...best.notes];
  let salvaged = 0;
  let unreadable = 0;
  for (const [m, loc] of save.all()) {
    if (!m.bad) continue;
    const fixed = save.salvage(m);
    if (fixed && plausible(save, fixed)) {
      save.set(loc, fixed);
      salvaged++;
    } else unreadable++;
  }
  if (salvaged) notes.push({ kind: "fixed", text: t("Recovered {n} Pokémon that wouldn't read", { n: salvaged }) });

  const bytes = save.export();
  const final = await openSave(bytes, name);
  const still = final.checks.filter((c) => !c.ok).length;
  if (best.before > still) notes.push({ kind: "fixed", text: t("Fixed {n} checksums", { n: best.before - still }) });
  if (still) notes.push({ kind: "lost", text: t("{n} checksums still don't match", { n: still }) });
  if (unreadable) notes.push({ kind: "lost", text: t("{n} Pokémon still couldn't be read, they're left as they were", { n: unreadable }) });
  if (!notes.length) notes.push({ kind: "info", text: t("Nothing was wrong with this save") });
  return { save: final, bytes, notes };
}
