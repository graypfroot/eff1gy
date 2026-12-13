import { expForLevel, maxPP } from "./data";
import type { Mon, SaveFile } from "./model";

export interface Issue {
  text: string;
  severe: boolean;
}

export interface Learnsets {
  can(species: number, move: number): boolean;
}

const MAINLINE = new Set(["pk1", "pk2", "pk3", "pk4", "pk5", "pk6", "pk7", "pk8", "pk9"]);
const SKETCH = 166;
const SMEARGLE = 235;

const loaded = new Map<number, Promise<Learnsets | null>>();

export function loadLearnsets(save: SaveFile): Promise<Learnsets | null> {
  if (!MAINLINE.has(save.monExt)) return Promise.resolve(null);
  const gen = save.gen;
  let hit = loaded.get(gen);
  if (!hit) {
    hit = import(`../data/learn/gen${gen}.json`).then((mod: { default: { maxMove: number; sets: Record<string, string> } }) => {
      const { maxMove, sets } = mod.default;
      const cache = new Map<number, Uint8Array>();
      const bits = (species: number) => {
        let b = cache.get(species);
        if (!b) {
          const text = atob(sets[species] ?? "");
          b = Uint8Array.from(text, (c) => c.charCodeAt(0));
          cache.set(species, b);
        }
        return b;
      };
      return {
        can(species: number, move: number) {
          if (species === SMEARGLE || move > maxMove) return true;
          const b = bits(species);
          return b.length === 0 || ((b[move >> 3] >> (move & 7)) & 1) === 1;
        },
      };
    }).catch(() => null);
    loaded.set(gen, hit);
  }
  return hit;
}

export function check(save: SaveFile, m: Mon, learn?: Learnsets | null): Issue[] {
  const issues: Issue[] = [];
  const bad = (text: string) => issues.push({ text, severe: true });
  const odd = (text: string) => issues.push({ text, severe: false });
  if (m.bad) {
    bad("Data is unreadable");
    return issues;
  }
  const d = save.data;
  const info = save.info(m);
  if (!info) {
    bad("Species is not in this game");
    return issues;
  }
  const name = d.species[m.species]?.n ?? "This Pokémon";

  const forms = save.formOptions(m);
  if (forms.length && !forms.some(([v]) => v === m.form)) bad("Form does not exist for this species");

  if (m.level < 1 || m.level > 100) bad("Level is out of range");
  else {
    const floor = expForLevel(d, m.species, m.level);
    const next = m.level < 100 ? expForLevel(d, m.species, m.level + 1) : Infinity;
    if (m.exp < floor || m.exp >= next) bad("Experience does not match the level");
  }

  const known = m.moves.filter(Boolean);
  if (!known.length) bad("Has no moves");
  if (new Set(known).size !== known.length) bad("Knows the same move twice");
  if (m.moves.some((move, i) => move && m.moves.slice(0, i).includes(0))) odd("Empty move slot before a move");
  m.moves.forEach((move, i) => {
    if (!move) return;
    const data = d.moves[move];
    if (!data) return bad(`Move #${move} is not in this game`);
    if (m.ppUps[i] > 3) bad(`${data.n} has more than 3 PP Ups`);
    else if (m.pp[i] > maxPP(d, move, m.ppUps[i])) odd(`${data.n} has more PP than its maximum`);
    if (learn && !m.isEgg && move !== SKETCH && !learn.can(m.species, move)) bad(`${name} cannot learn ${data.n}`);
  });

  const gb = save.has("gbStats");
  if (m.ivs.some((v) => v > save.maxIv)) bad(gb ? "DV above 15" : "IV above 31");
  if (m.evs.some((v) => v > save.maxEv)) bad(gb ? "Stat experience above 65535" : `EV above ${save.maxEv}`);
  const total = m.evs.reduce((a, b) => a + b, 0);
  if (save.evLimit && total > save.evLimit) bad(`EV total ${total} is over ${save.evLimit}`);

  const abilities = save.abilityOptions(m);
  if (abilities.length && !abilities.some(([v]) => v === save.abilityValue(m))) bad("Ability does not belong to this species");

  if (save.gen >= 2) {
    const want = info.g === 255 ? "-" : info.g === 254 ? "F" : info.g === 0 ? "M" : null;
    if (want && save.gender(m) !== want) bad(want === "-" ? `${name} is genderless` : `${name} is always ${want === "F" ? "female" : "male"}`);
  }

  if (!m.otName) bad("Trainer name is empty");
  if (!m.nickname && !m.isEgg) odd("Nickname is empty");
  if (save.has("met") && !m.isEgg && m.metLevel > m.level) bad("Met at a higher level than it is now");
  if (save.has("item") && m.item && !d.items.has(m.item)) odd(`Held item #${m.item} is not a known item`);
  if (save.has("ball") && save.lists.balls.length && !save.lists.balls.some(([v]) => v === m.ball)) odd("Ball is not a known ball");
  return issues;
}
