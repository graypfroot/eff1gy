import { t } from "./i18n";
import type { Mon, SaveFile } from "./model";
import { family, oneOff } from "./encounters";

const BW = [20, 21], B2W2 = [22, 23], XY = [24, 25], ORAS = [26, 27], ALOLA = [30, 31, 32, 33];
const SWSH = [44, 45], BDSP = [48, 49], PLA = [47], SV = [50, 51], ZA = [52];
const DREAM_WORLD = 75;
const DREAM_RADAR = 30015;

interface Lock {
  species: number;
  games: number[];
  levels?: number[];
  form?: number;
  place?: number;
}

const lock = (list: number[], games: number[], extra: Omit<Lock, "species" | "games"> = {}): Lock[] =>
  list.map((species) => ({ species, games, ...extra }));

// took forever to pin these down, every site disagrees on half of them lol
const LOCKS: Lock[] = [
  ...lock([494], BW, { levels: [15] }),
  ...lock([643, 644], BW, { levels: [50] }),
  ...lock([643, 644], B2W2, { levels: [70] }),
  ...lock([716, 717], XY, { levels: [50] }),
  ...lock([718, 150], XY, { levels: [70] }),
  ...lock([144, 145, 146], XY, { levels: [70], place: 146 }),
  ...lock([382, 383], ORAS, { levels: [45] }),
  ...lock([384], ORAS, { levels: [70] }),
  ...lock([386], ORAS, { levels: [80] }),
  ...lock([785, 786, 787, 788], ALOLA, { levels: [60] }),
  ...lock([789], ALOLA, { levels: [5] }),
  ...lock([791, 792], ALOLA, { levels: [55, 60] }),
  ...lock([800], ALOLA, { levels: [75, 65] }),
  ...lock([718], ALOLA, { levels: [30, 50] }),
  ...lock([888, 889], SWSH, { levels: [70] }),
  ...lock([890], SWSH, { levels: [60] }),
  ...lock([891], SWSH, { levels: [10] }),
  ...lock([898], SWSH, { levels: [80] }),
  ...lock([896, 897], SWSH, { levels: [75] }),
  ...lock([789], SWSH, { levels: [5] }),
  ...lock([803], SWSH, { levels: [20] }),
  ...lock([647], SWSH, { levels: [65] }),
  ...lock([144, 145, 146], SWSH, { form: 1 }),
  ...lock([151, 385], BDSP),
  ...lock([480, 481, 482, 483, 484, 485, 486, 487, 488, 490, 491, 492, 493, 641, 642, 645, 905], PLA),
  ...lock([1001, 1002, 1003, 1004, 1007, 1008, 1009, 1010, 1014, 1015, 1016, 1017, 1020, 1021, 1022, 1023, 1024, 1025], SV),
  ...lock([901], SV, { form: 1 }),
  ...lock([144, 145, 146, 243, 244, 245, 249, 250, 380, 381, 382, 383, 384, 638, 639, 640, 643, 644, 646, 791, 792, 800, 896, 897, 648], SV, { levels: [70] }),
  ...lock([891], SV, { levels: [30] }),
  ...lock([150, 716, 717, 720, 801, 802, 382, 383, 384, 485, 491, 647, 648, 649], ZA),
];

interface Gift {
  species?: number[];
  games?: number[];
  levels?: number[];
  places?: number[];
  form?: number;
  label?: RegExp;
}

const GIFTS: Gift[] = [
  { species: [570], games: BW, levels: [10], places: [8] },
  { species: [571], games: BW, levels: [25], places: [72] },
  { species: [133], games: B2W2, levels: [10], places: [8] },
  { species: [585], games: B2W2, levels: [30], places: [19, 94] },
  { species: [570], games: B2W2, levels: [25], places: [10, 77] },
  { species: [25], games: ORAS, label: /Rock-Star|Belle|Pop-Star|PhD|Libre|Cosplay/ },
  { games: [32, 33], label: /Totem/ },
  { species: [25, 133], games: [42, 43], label: /Partner/ },
  { species: [4, 810, 813, 816], games: SWSH, places: [6] },
  { species: [79], games: SWSH, form: 1, places: [14] },
  { species: [1, 7, 137], games: SWSH, places: [196] },
  { species: [58], games: SV, form: 1, places: [134] },
  { species: [670], label: /Eternal/ },
];

export function shinyIssue(save: SaveFile, m: Mon) {
  if (m.isEgg || m.bad || m.fateful || !save.isShiny(m)) return null;
  if (m.eggLocation > 0 && m.eggLocation !== 0xffff) return null;
  const name = save.data.species[m.species]?.n ?? "This Pokémon";
  const game = save.lists.games.find(([v]) => v === m.originGame)?.[1] ?? "its game";
  if ([...BW, ...B2W2].includes(m.originGame) && (m.metLocation === DREAM_WORLD || m.metLocation === DREAM_RADAR)) {
    return { text: m.metLocation === DREAM_WORLD ? t("Pokémon from the Dream World are never shiny") : t("Pokémon from the Dream Radar are never shiny"), severe: true };
  }
  const fam = family(m.species);
  const hit = LOCKS.find((l) =>
    fam.includes(l.species) &&
    l.games.includes(m.originGame) &&
    (!l.levels || l.levels.includes(m.metLevel)) &&
    (l.form === undefined || m.form === l.form) &&
    (l.place === undefined || m.metLocation === l.place));
  const formName = save.formOptions(m).find(([v]) => v === m.form)?.[1] ?? "";
  const gift = !hit && GIFTS.find((g) =>
    (!g.species || g.species.some((sp) => fam.includes(sp))) &&
    (!g.games || g.games.includes(m.originGame)) &&
    (!g.levels || g.levels.includes(m.metLevel)) &&
    (!g.places || g.places.includes(m.metLocation)) &&
    (g.form === undefined || m.form === g.form) &&
    (!g.label || g.label.test(formName)));
  if (!hit && !gift && !(m.originGame === 52 && oneOff(m)?.s === 0)) return null;
  return { text: t("{name} from this encounter in {game} can't be shiny", { name, game }), severe: true };
}

export function fixShiny(save: SaveFile, m: Mon) {
  if (shinyIssue(save, m)) save.setShiny(m, false);
}
