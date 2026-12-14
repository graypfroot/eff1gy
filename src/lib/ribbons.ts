import type { Mon, SaveFile } from "./model";

const CONTEST = ["Cool", "Beauty", "Cute", "Smart", "Tough"];
const HOENN_RANKS = ["", " Super", " Hyper", " Master"];
const SINNOH_RANKS = ["", " Great", " Ultra", " Master"];

export const HOENN_CONTEST = CONTEST.flatMap((c) => HOENN_RANKS.map((r) => `Hoenn ${c}${r}`));
export const SINNOH_CONTEST = CONTEST.flatMap((c) => SINNOH_RANKS.map((r) => `Sinnoh ${c}${r}`));

export const GEN3_OTHER = [
  "Hoenn Champion", "Winning", "Victory", "Artist", "Effort", "Battle Champion", "Regional Champion", "National Champion",
  "Country", "National", "Earth", "World",
];

export const DS_SINNOH = [
  "Sinnoh Champion", "Ability", "Great Ability", "Double Ability", "Multi Ability", "Pair Ability", "World Ability",
  "Alert", "Shock", "Downcast", "Careless", "Relax", "Snooze", "Smile", "Gorgeous", "Royal", "Gorgeous Royal",
  "Footprint", "Record", "Event", "Legend", "Birthday", "Special", "Souvenir", "Wishing", "World Champion", "Classic", "Premier",
];
export const DS_HOENN = [...HOENN_CONTEST, ...GEN3_OTHER];

export function readBits(word: number, names: string[]) {
  return names.filter((_, i) => ((word >>> i) & 1) === 1);
}

export function writeBits(word: number, names: string[], have: string[]) {
  let out = word >>> 0;
  names.forEach((name, i) => {
    out = have.includes(name) ? out | (1 << i) : out & ~(1 << i);
  });
  return out >>> 0;
}

export function readGen3(word: number) {
  const out: string[] = [];
  CONTEST.forEach((c, i) => {
    const rank = (word >>> (i * 3)) & 7;
    for (let r = 0; r < Math.min(rank, 4); r++) out.push(`Hoenn ${c}${HOENN_RANKS[r]}`);
  });
  return [...out, ...readBits(word >>> 15, GEN3_OTHER)];
}

export function writeGen3(word: number, have: string[]) {
  let out = word >>> 0;
  CONTEST.forEach((c, i) => {
    let rank = 0;
    while (rank < 4 && have.includes(`Hoenn ${c}${HOENN_RANKS[rank]}`)) rank++;
    out = (out & ~(7 << (i * 3))) | (rank << (i * 3));
  });
  const rest = writeBits(out >>> 15, GEN3_OTHER, have);
  return ((out & 0x7fff) | (rest << 15)) >>> 0;
}

interface Rule {
  gens?: number[];
  event?: boolean;
  colosseum?: boolean;
}

const ALL_GENS = [3, 4, 5, 6, 7, 8, 9];
const RULES: Record<string, Rule> = {};
for (const r of HOENN_CONTEST) RULES[r] = { gens: [3] };
for (const r of SINNOH_CONTEST) RULES[r] = { gens: [4] };
for (const r of ["Hoenn Champion", "Winning", "Victory", "Artist", "Earth"]) RULES[r] = { gens: [3] };
for (const r of DS_SINNOH.slice(0, 18)) RULES[r] = { gens: [4] };
RULES["Legend"] = { gens: [4] };
RULES["Effort"] = { gens: ALL_GENS };
RULES["National"] = { colosseum: true };
for (const r of [
  "Battle Champion", "Regional Champion", "National Champion", "Country", "World", "Record", "Event", "Birthday", "Special",
  "Souvenir", "Wishing", "World Champion", "Classic", "Premier",
]) RULES[r] = { event: true };

function originGen(game: number) {
  if ((game >= 1 && game <= 5) || game === 15) return 3;
  if (game === 7 || game === 8 || (game >= 10 && game <= 12)) return 4;
  if (game >= 20 && game <= 23) return 5;
  return 0;
}

export interface RibbonIssue {
  ribbon: string;
  text: string;
  severe: boolean;
}

export function ribbonIssues(save: SaveFile, m: Mon): RibbonIssue[] {
  if (!save.has("ribbons") || !m.ribbons.length || m.isEgg) return [];
  const out: RibbonIssue[] = [];
  const og = originGen(m.originGame) || 3;
  const reachable = (gens: number[]) => gens.some((g) => g >= og && g <= save.gen);
  for (const ribbon of m.ribbons) {
    const rule = RULES[ribbon];
    if (!rule) continue;
    if (rule.event && !m.fateful) {
      out.push({ ribbon, text: `${ribbon} Ribbon only came with event Pokémon`, severe: og >= 4 });
    } else if (rule.colosseum && m.originGame !== 15 && !m.fateful) {
      out.push({ ribbon, text: `${ribbon} Ribbon only goes to purified Shadow Pokémon`, severe: og >= 4 });
    } else if (rule.gens && !reachable(rule.gens)) {
      out.push({ ribbon, text: `${ribbon} Ribbon can't be earned in any game this Pokémon has been in`, severe: true });
    }
  }
  if (save.gen >= 4) {
    for (const [region, ranks] of [["Hoenn", HOENN_RANKS], ["Sinnoh", SINNOH_RANKS]] as const) {
      for (const c of CONTEST) {
        const names = ranks.map((r) => `${region} ${c}${r}`);
        const has = names.map((n) => m.ribbons.includes(n));
        const top = has.lastIndexOf(true);
        if (top > 0 && has.slice(0, top).includes(false)) {
          out.push({ ribbon: names[top], text: `${region} ${c} contest ribbons skip a rank`, severe: true });
        }
      }
    }
  }
  return out;
}

export function fixRibbons(save: SaveFile, m: Mon) {
  const bad = ribbonIssues(save, m).filter((i) => i.severe);
  if (!bad.length) return;
  const drop = new Set(bad.map((i) => i.ribbon));
  let keep = m.ribbons.filter((r) => !drop.has(r));
  for (const [region, ranks] of [["Hoenn", HOENN_RANKS], ["Sinnoh", SINNOH_RANKS]] as const) {
    for (const c of CONTEST) {
      const names = ranks.map((r) => `${region} ${c}${r}`);
      const first = names.findIndex((n) => !keep.includes(n));
      if (first >= 0) keep = keep.filter((r) => !names.slice(first).includes(r));
    }
  }
  m.ribbons = keep;
}
