import GEN1_LEVELS from "../data/gen1-levels.json";
import type { Learnsets } from "./check";
import { caughtEvolved, evolvedAt, family, localForm } from "./encounters";
import { t } from "./i18n";
import type { Mon, SaveFile } from "./model";

// small things the games always write the same way, so anything else came from a tool.
// every rule here was held up against tens of thousands of real pokemon and never caught one of them
export interface Leftover {
  text: string;
  fix: () => void;
}

// toxel turns into the loud one with these natures and the quiet one with the rest
export const AMPED = new Set([0, 2, 3, 4, 6, 8, 9, 11, 13, 14, 19, 22, 24]);
const MAX_LAIR = 244;
// nothing feels like this about being met, hatched or traded for
const NO_FEELING = new Set([1, 10, 12, 13, 16, 17, 19, 20, 21, 22]);
const hatched = (m: Mon) => m.eggLocation > 0 && m.eggLocation !== 0xffff;

export function leftovers(save: SaveFile, m: Mon, learn?: Learnsets | null): Leftover[] {
  if (m.bad || m.isEgg) return [];
  const out: Leftover[] = [];
  const own = (a: number, b: number) => m.originGame >= a && m.originGame <= b;

  // the catch rate byte still says it was caught in gen 1. one from gen 2 keeps its held item there instead
  const lowest = save.gen === 1 ? GEN1_LEVELS[m.species] ?? 0 : 0;
  if (m.level < lowest && m.raw && m.exp > 0 && family(m.species).some((sp) => save.data.species[sp]?.c === m.raw![7])) {
    out.push({ text: t("{name} can't be lower than level {level} in Gen 1", { name: save.data.species[m.species]?.n ?? "", level: lowest }), fix: () => save.setLevel(m, lowest) });
  }

  const evo = evolvedAt(save, m);
  if (m.level < evo.level) {
    out.push({ text: t("{name} only evolves at level {level}", { name: evo.species === m.species ? save.data.species[family(m.species)[1]]?.n ?? "" : save.data.species[family(evo.species)[1]]?.n ?? "", level: evo.level }), fix: () => save.setLevel(m, evo.level) });
  }

  const local = localForm(save, m);
  if (local !== null) {
    out.push({ text: t("{name} from this game always has its regional form", { name: save.data.species[m.species]?.n ?? "" }), fix: () => { m.form = local; save.fixup(m); } });
  }

  if (save.gen === 3 && brokenRoamer(m) && (m.ivs[1] > 7 || m.ivs.slice(2).some(Boolean))) {
    out.push({ text: t("Roaming Pokémon in this game always have almost no IVs, but this one has them"), fix: () => breakRoamer(m) });
  }

  if (save.gen === 2) {
    if (m.metLevel > 0 && !m.metLocation) {
      out.push({ text: t("Has a met level but nowhere it was met"), fix: () => { m.metLevel = 0; m.x.metTime = 0; } });
    } else if (m.metLevel > 1 && m.metLocation && !m.x.metTime) {
      out.push({ text: t("Doesn't say what time of day it was met, and Crystal always does"), fix: () => { m.x.metTime = 2; } });
    }
  }

  if (save.monExt === "pk6" || save.monExt === "pk7") {
    if (m.x.memoryBits) {
      out.push({ text: t("Its Contest or Battle Memory Ribbon is stored in a way the games never do"), fix: () => { m.x.memoryBits = 0; } });
    }
    if (m.x.otMemory >= 1 && m.x.otMemory <= 3 && NO_FEELING.has(m.x.otFeeling)) {
      out.push({ text: t("Its memory of its trainer has a feeling that never goes with it"), fix: () => { m.x.otFeeling = 0; } });
    }
    // an egg remembers the moves it got from its parents, that's the only way it can have them
    if (hatched(m) && learn && own(24, 33)) {
      const gens = m.originGame <= 27 ? [6] : [7];
      const late = m.moves.filter((mv) => mv && !m.relearn.includes(mv) && learn.eggOnly(m.species, mv, gens) && !(save.gen === 7 && gens[0] === 6));
      for (const mv of late) {
        out.push({
          text: t("{name} only gets {move} from breeding, but it didn't hatch with it", { name: save.data.species[m.species]?.n ?? "", move: save.data.moves[mv]?.n ?? mv }),
          fix: () => {
            const at = m.relearn.indexOf(0);
            if (at >= 0) m.relearn[at] = mv;
          },
        });
      }
    }
  }

  if (m.species === 849 && (m.form === 0) !== AMPED.has(save.nature(m)) && m.form < 2) {
    out.push({ text: t("Its nature would have given it the other form"), fix: () => { m.form = 1 - m.form; save.fixup(m); } });
  }

  if (save.monExt === "pk8" && own(44, 45)) {
    if (m.x.battleVersion) {
      out.push({ text: t("Is marked as made ready for battle, but only Pokémon from older games need that"), fix: () => { m.x.battleVersion = 0; } });
    }
    const kind = (m.tid ^ m.sid ^ (m.pid >>> 16) ^ (m.pid & 0xffff)) & 0xffff;
    if (m.metLocation === MAX_LAIR && kind < 16 && kind !== 1 && !hatched(m)) {
      out.push({ text: t("Shinies from the Max Lair always have the same kind of sparkle, and this one's is different"), fix: () => { m.pid = ((((m.tid ^ m.sid ^ (m.pid & 0xffff) ^ 1) << 16) | (m.pid & 0xffff)) >>> 0); } });
    }
  }
  return out;
}

// ruby, sapphire, firered and leafgreen only remember the first 8 bits of a roamer's ivs, the rest turns into 0
export const brokenRoamer = (m: Mon) => !m.fateful && ((m.originGame <= 2 && m.metLevel === 40 && (m.species === 380 || m.species === 381)) ||
  ((m.originGame === 4 || m.originGame === 5) && m.metLevel === 50 && m.species >= 243 && m.species <= 245));
export function breakRoamer(m: Mon) {
  m.ivs = [m.ivs[0], m.ivs[1] & 7, 0, 0, 0, 0];
}

// wormadam is always a girl, but what it evolved from could have been either and that's still in its pid
export function wrongTwin(save: SaveFile, m: Mon) {
  const g = save.info(m)?.g ?? 255;
  const root = save.data.species[family(m.species).at(-1)!]?.g ?? g;
  if ((g !== 0 && g !== 254) || root <= 0 || root >= 254 || caughtEvolved(m)) return false;
  return ((m.pid & 0xff) >= root) !== (g === 0);
}
