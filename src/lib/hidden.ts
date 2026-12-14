import { t } from "./i18n";
import raw from "../data/hidden.json";
import type { Mon, SaveFile } from "./model";
import { originGen } from "./check";
import { family } from "./encounters";

const DATA = raw as { unreleased: Record<string, number[]>; maleOnly: Record<string, number[]> };

function hasHidden(save: SaveFile, m: Mon) {
  if (save.gen === 5) return !!m.x.hiddenAbility;
  if (save.gen === 6 || save.gen === 7) return m.abilityNum === 4;
  return false;
}

export interface HiddenIssue {
  text: string;
  severe: boolean;
}

export function hiddenIssues(save: SaveFile, m: Mon): HiddenIssue[] {
  if (m.bad || save.gen < 5 || save.gen > 7 || !save.abilityOptions(m).length || !hasHidden(save, m)) return [];
  const info = save.info(m);
  if (!info) return [];
  const name = save.data.species[m.species]?.n ?? "This Pokémon";
  const og = originGen(m.originGame);
  if (og === 3 || og === 4) return [{ text: t("Pokémon from Gen 3 and 4 games never have their hidden ability"), severe: true }];
  const hidden = save.gen === 5 ? (info as { h?: number }).h : info.ai?.[2];
  if (!hidden) return [];
  const fam = family(m.species);
  if (og < 5 || og > 7 || m.fateful) return [];
  if (fam.every((s) => DATA.unreleased[og]?.includes(s))) {
    return [{ text: t("{name}'s hidden ability wasn't out yet in Gen {gen}", { name, gen: og }), severe: true }];
  }
  if (og === 5 && save.gender(m) === "F" && fam.every((s) => DATA.maleOnly[5]?.includes(s))) {
    return [{ text: t("In Gen 5, {name} could only have its hidden ability as a male", { name }), severe: true }];
  }
  return [];
}

export function fixHidden(save: SaveFile, m: Mon) {
  if (!hiddenIssues(save, m).some((i) => i.severe)) return;
  const ai = save.info(m)?.ai ?? [];
  const og = originGen(m.originGame);
  const shift = og === 5 ? 16 : 0;
  const slot = og >= 3 && og <= 5 ? (m.pid >>> shift) & 1 : 0;
  if (save.gen === 5) {
    const want = ai[slot] ?? ai[0];
    if (want) save.setAbility(m, want);
  } else {
    save.setAbility(m, ai[1] !== undefined && ai[1] !== ai[0] ? 1 << slot : 1);
  }
}
