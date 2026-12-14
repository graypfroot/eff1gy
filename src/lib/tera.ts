import { t } from "./i18n";
import type { Mon, SaveFile } from "./model";
import { family } from "./encounters";
import { TERA_NONE, TERA_STELLAR, TYPE_NAMES } from "./scblock/pkm";

const SV = [50, 51];
const TERAPAGOS = 1024;
const OGERPON = 1017;
const MASK = [11, 10, 9, 5];

const real = (t: number) => (t >= 0 && t < TYPE_NAMES.length) || t === TERA_STELLAR;

function ownTypes(save: SaveFile, m: Mon) {
  const out = new Set<number>();
  const add = (names?: string[]) => names?.forEach((n) => out.add(TYPE_NAMES.indexOf(n)));
  add(save.info(m)?.t);
  for (const sp of family(m.species)) add(save.data.species[sp]?.t);
  return out;
}

export interface TeraIssue {
  text: string;
  severe: boolean;
}

export function teraIssues(save: SaveFile, m: Mon): TeraIssue[] {
  if (m.bad || save.monExt !== "pk9" || m.x.teraOrig === undefined) return [];
  const orig = m.x.teraOrig;
  const over = m.x.teraOver ?? TERA_NONE;
  if (!real(orig) || !(real(over) || over === TERA_NONE)) return [{ text: t("Tera Type isn't a real type"), severe: true }];
  if (m.fateful) return [];
  if (m.species === TERAPAGOS) return orig === TERA_STELLAR ? [] : [{ text: t("Terapagos's Tera Type is always Stellar"), severe: true }];
  if (m.species === OGERPON) {
    const want = MASK[m.form % 4];
    return orig === want && (over === TERA_NONE || over === want) ? [] : [{ text: t("Ogerpon's Tera Type always matches its mask"), severe: true }];
  }
  const hatched = (m.eggLocation > 0 && m.eggLocation !== 0xffff) || m.eggDate.some(Boolean);
  const fromSv = SV.includes(m.originGame);
  if (m.isEgg || (fromSv && !hatched)) return [];
  if (orig === TERA_STELLAR || !ownTypes(save, m).has(orig)) {
    return [{ text: fromSv ? "Hatched Pokémon get one of their own types as their Tera Type" : "Pokémon brought in from other games get one of their own types as their Tera Type", severe: true }];
  }
  return [];
}

export function fixTera(save: SaveFile, m: Mon) {
  if (!teraIssues(save, m).length) return;
  const over = m.x.teraOver ?? TERA_NONE;
  if (!(real(over) || over === TERA_NONE)) m.x.teraOver = TERA_NONE;
  if (m.species === TERAPAGOS) m.x.teraOrig = TERA_STELLAR;
  else if (m.species === OGERPON) {
    m.x.teraOrig = MASK[m.form % 4];
    m.x.teraOver = TERA_NONE;
  } else m.x.teraOrig = Math.max(0, TYPE_NAMES.indexOf(save.info(m)?.t[0] ?? "Normal"));
}
