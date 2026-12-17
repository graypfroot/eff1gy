import { t } from "./i18n";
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
  "Footprint", "Record", "Event", "Legend", "World Champion", "Birthday", "Special", "Souvenir", "Wishing", "Classic", "Premier",
];
export const DS_HOENN = [...HOENN_CONTEST, ...GEN3_OTHER];

const MARKS = [
  "Lunchtime", "Sleepy-Time", "Dusk", "Dawn", "Cloudy", "Rainy", "Stormy", "Snowy", "Blizzard", "Dry", "Sandstorm", "Misty",
  "Destiny", "Fishing", "Curry", "Uncommon", "Rare", "Rowdy", "Absent-Minded", "Jittery", "Excited", "Charismatic", "Calmness",
  "Intense", "Zoned-Out", "Joyful", "Angry", "Smiley", "Teary", "Upbeat", "Peeved", "Intellectual", "Ferocious", "Crafty",
  "Scowling", "Kindly", "Flustered", "Pumped-Up", "Zero Energy", "Prideful", "Unsure", "Humble", "Thorny", "Vigor", "Slump",
].map((n) => `${n} Mark`);

export const MODERN = [
  "Kalos Champion", "Hoenn Champion", "Sinnoh Champion", "Best Friends", "Training", "Skillful Battler", "Expert Battler", "Effort",
  "Alert", "Shock", "Downcast", "Careless", "Relax", "Snooze", "Smile", "Gorgeous",
  "Royal", "Gorgeous Royal", "Artist", "Footprint", "Record", "Legend", "Country", "National",
  "Earth", "World", "Classic", "Premier", "Event", "Birthday", "Special", "Souvenir",
  "Wishing", "Battle Champion", "Regional Champion", "National Champion", "World Champion", "Contest Memory", "Battle Memory",
  "Hoenn Champion (ORAS)", "Contest Star", "Coolness Master", "Beauty Master", "Cuteness Master", "Cleverness Master",
  "Toughness Master", "Alola Champion", "Battle Royal Master", "Battle Tree Great", "Battle Tree Master", "Galar Champion",
  "Tower Master", "Master Rank", ...MARKS, "Hisui", "Twinkling Star", "Paldea Champion", "Jumbo Mark", "Mini Mark",
  "Itemfinder Mark", "Partner Mark", "Gourmand Mark", "Once-in-a-Lifetime", "Alpha Mark", "Mightiest Mark", "Titan Mark", "Partner",
];
const MEMORY = new Set(["Contest Memory", "Battle Memory"]);

export function readModern(d: Uint8Array, a: number, b: number, count: number, counts: number) {
  const out: string[] = [];
  for (let i = 0; i < count; i++) {
    const at = i < 64 ? a + (i >> 3) : b + ((i - 64) >> 3);
    if ((d[at] >> (i & 7)) & 1) out.push(MODERN[i]);
  }
  if (d[counts] && !out.includes("Contest Memory")) out.push("Contest Memory");
  if (d[counts + 1] && !out.includes("Battle Memory")) out.push("Battle Memory");
  return out;
}

export function writeModern(d: Uint8Array, a: number, b: number, count: number, counts: number, have: string[]) {
  for (let i = 0; i < count; i++) {
    const at = i < 64 ? a + (i >> 3) : b + ((i - 64) >> 3);
    const name = MODERN[i];
    if (!have.includes(name)) d[at] &= ~(1 << (i & 7));
    else if (!MEMORY.has(name)) d[at] |= 1 << (i & 7);
  }
  if (!have.includes("Contest Memory")) d[counts] = 0;
  if (!have.includes("Battle Memory")) d[counts + 1] = 0;
}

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
  mark?: boolean;
}

const ALL_GENS = [3, 4, 5, 6, 7, 8, 9];
const RULES: Record<string, Rule> = {};
for (const r of HOENN_CONTEST) RULES[r] = { gens: [3] };
for (const r of SINNOH_CONTEST) RULES[r] = { gens: [4] };
for (const r of ["Hoenn Champion", "Winning", "Victory", "Artist", "Earth"]) RULES[r] = { gens: [3] };
for (const r of DS_SINNOH.slice(0, 18)) RULES[r] = { gens: [4] };
RULES["Legend"] = { gens: [4] };
RULES["Sinnoh Champion"] = { gens: [4, 8, 9] };
for (const r of DS_SINNOH.slice(7, 18)) RULES[r] = { gens: [4, 6, 7, 8, 9] };
RULES["Artist"] = { gens: [3, 6, 8, 9] };
for (const r of ["Kalos Champion", "Training", "Skillful Battler", "Expert Battler", "Hoenn Champion (ORAS)"]) RULES[r] = { gens: [6] };
for (const r of ["Contest Star", "Coolness Master", "Beauty Master", "Cuteness Master", "Cleverness Master", "Toughness Master"]) RULES[r] = { gens: [6, 8, 9] };
for (const r of ["Alola Champion", "Battle Royal Master", "Battle Tree Great", "Battle Tree Master"]) RULES[r] = { gens: [7] };
for (const r of ["Galar Champion", "Tower Master"]) RULES[r] = { gens: [8, 9] };
RULES["Master Rank"] = { gens: [8, 9] };
RULES["Best Friends"] = { gens: [6, 7, 8, 9] };
for (const r of ["Contest Memory", "Battle Memory"]) RULES[r] = { gens: [3, 4] };
for (const r of MARKS) RULES[r] = { mark: true };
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
  if (game >= 24 && game <= 27) return 6;
  if ((game >= 30 && game <= 33) || (game >= 35 && game <= 43)) return 7;
  if (game === 34 || (game >= 44 && game <= 49)) return 8;
  if (game >= 50 && game <= 52) return 9;
  return 0;
}

const MARK_GAMES = new Set([44, 45, 50, 51]);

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
    // the starters and legendaries bank handed out have a classic ribbon without being marked as events
    if (rule.event && !m.fateful && m.metLocation !== 30011) {
      out.push({ ribbon, text: t("{ribbon} Ribbon only came with event Pokémon", { ribbon }), severe: og >= 4 && save.gen <= 5 });
    } else if (rule.mark && !MARK_GAMES.has(m.originGame)) {
      out.push({ ribbon, text: t("{ribbon} only goes to Pokémon caught in Sword, Shield, Scarlet or Violet", { ribbon }), severe: true });
    } else if (rule.colosseum && m.originGame !== 15 && !m.fateful) {
      out.push({ ribbon, text: t("{ribbon} Ribbon only goes to purified Shadow Pokémon", { ribbon }), severe: og >= 4 });
    } else if (rule.gens && !reachable(rule.gens)) {
      out.push({ ribbon, text: t("{ribbon} Ribbon can't be earned in any game this Pokémon has been in", { ribbon }), severe: true });
    }
  }
  if (save.gen >= 4) {
    for (const [region, ranks] of [["Hoenn", HOENN_RANKS], ["Sinnoh", SINNOH_RANKS]] as const) {
      for (const c of CONTEST) {
        const names = ranks.map((r) => `${region} ${c}${r}`);
        const has = names.map((n) => m.ribbons.includes(n));
        const top = has.lastIndexOf(true);
        if (top > 0 && has.slice(0, top).includes(false)) {
          out.push({ ribbon: names[top], text: t("{region} {contest} contest ribbons skip a rank", { region, contest: c }), severe: true });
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
