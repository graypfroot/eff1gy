// what a pokemon learns by leveling up, per game
interface Raw {
  games: Record<string, Record<string, number> | string | number>;
  pool: string[];
}

export type LevelMove = [move: number, level: number];

export interface Levels {
  // level 0 means it learns it by evolving
  of(game: number | string, species: number, form?: number): LevelMove[];
}

let loading: Promise<Levels | null> | null = null;

export function loadLevels(): Promise<Levels | null> {
  return (loading ??= import("../data/learn/levels.json").then((mod) => {
    const raw = mod.default as unknown as Raw;
    const cache = new Map<number, LevelMove[]>();
    const list = (i: number) => {
      let l = cache.get(i);
      if (!l) {
        const b = Uint8Array.from(atob(raw.pool[i]), (c) => c.charCodeAt(0));
        l = [];
        for (let o = 0; o + 3 <= b.length; o += 3) l.push([b[o] | (b[o + 1] << 8), b[o + 2]]);
        cache.set(i, l);
      }
      return l;
    };
    return {
      of(game, species, form = 0) {
        let t = raw.games[game];
        if (typeof t === "number" || typeof t === "string") t = raw.games[t];
        const i = (t as Record<string, number> | undefined)?.[form ? `${species}-${form}` : species] ?? (t as Record<string, number> | undefined)?.[species];
        return i === undefined ? [] : list(i);
      },
    } satisfies Levels;
  }).catch(() => null));
}

// the last four it would have learned by now, oldest first, like a wild one has
export function movesAt(levels: Levels, game: number | string, species: number, form: number, level: number, knows: (move: number) => boolean = () => true) {
  const out: number[] = [];
  for (const [move, lv] of levels.of(game, species, form)) {
    if (lv > level || !knows(move)) continue;
    const had = out.indexOf(move);
    if (had >= 0) out.splice(had, 1);
    out.push(move);
  }
  return out.slice(-4);
}
