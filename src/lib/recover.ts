import { restore2 } from "./gb";
import { rebuild3 } from "./gen3";
import { repair4 } from "./gen4";
import { reseal5 } from "./gen5";
import { t } from "./i18n";
import { openSave } from "./index";
import type { SaveFile } from "./model";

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

function repairs(bytes: Uint8Array) {
  const out: { bytes: Uint8Array; notes: RecoveryNote[] }[] = [{ bytes, notes: [] }];
  const g3 = rebuild3(bytes);
  if (g3) {
    const notes: RecoveryNote[] = [];
    if (g3.mixed) notes.push({ kind: "fixed", text: t("Rebuilt the save from the best copy of each section") });
    if (g3.sums) notes.push({ kind: "fixed", text: t("Fixed {n} section checksums", { n: g3.sums }) });
    out.push({ bytes: g3.file, notes });
  }
  const g4 = repair4(bytes);
  if (g4) out.push({ bytes: g4.file, notes: g4.fixed.map((b) => ({ kind: "fixed" as const, text: t("Used the backup copy of the {block}", { block: t(b) }) })) });
  const g5 = reseal5(bytes);
  if (g5) out.push({ bytes: g5, notes: [{ kind: "fixed", text: t("Fixed the save's checksum table") }] });
  const g2 = restore2(bytes);
  if (g2) out.push({ bytes: g2, notes: [{ kind: "fixed", text: t("Restored the main data from the backup copy") }] });
  return out;
}

const score = (s: SaveFile, bytes: Uint8Array) =>
  s.checks.filter((c) => !c.ok).length * 100 + [...s.all()].filter(([m]) => m.bad).length + (SIZES.some((size) => bytes.length < size && size - bytes.length <= SLACK) ? 0.5 : 0);

export async function recover(file: Uint8Array, name: string): Promise<Recovered> {
  let best: { save: SaveFile; notes: RecoveryNote[]; score: number } | null = null;
  let lastError = "";
  for (const v of variants(file)) {
    for (const r of repairs(v.bytes)) {
      try {
        const save = await openSave(r.bytes, name);
        const sc = score(save, r.bytes);
        if (!best || sc < best.score) best = { save, notes: [...v.notes, ...r.notes], score: sc };
      } catch (e) {
        lastError = e instanceof Error ? e.message : String(e);
      }
    }
  }
  if (!best) return { save: null, bytes: null, notes: [{ kind: "lost", text: lastError || t("Couldn't find a Pokémon save in this file") }] };

  const { save } = best;
  const notes = [...best.notes];
  let salvaged = 0;
  let unreadable = 0;
  for (const [m, loc] of save.all()) {
    if (!m.bad) continue;
    const fixed = save.salvage(m);
    if (fixed) {
      save.set(loc, fixed);
      salvaged++;
    } else unreadable++;
  }
  if (salvaged) notes.push({ kind: "fixed", text: t("Recovered {n} Pokémon that wouldn't read", { n: salvaged }) });

  const badChecks = save.checks.filter((c) => !c.ok).length;
  const bytes = save.export();
  const final = await openSave(bytes, name);
  const fixedChecks = badChecks - final.checks.filter((c) => !c.ok).length;
  if (fixedChecks > 0) notes.push({ kind: "fixed", text: t("Fixed {n} checksums", { n: fixedChecks }) });
  if (unreadable) notes.push({ kind: "lost", text: t("{n} Pokémon still couldn't be read, they're left as they were", { n: unreadable }) });
  if (!notes.length) notes.push({ kind: "info", text: t("Nothing was wrong with this save") });
  return { save: final, bytes, notes };
}
