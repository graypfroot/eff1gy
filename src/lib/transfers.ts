import { t } from "./i18n";
import type { Mon, SaveFile } from "./model";
import { originGen } from "./check";

const PAL_PARK = 55;
// gen 6 labels 30001 as link trade npc but its poke transfer, dont trust the label
const POKE_TRANSFER = 30001;

export interface TransferIssue {
  text: string;
  severe: boolean;
}

function wantedPlace(save: SaveFile, m: Mon) {
  const og = originGen(m.originGame);
  if (og === 3 && save.gen === 4) return PAL_PARK;
  if ((og === 3 || og === 4) && save.gen >= 5 && !m.fateful) return POKE_TRANSFER;
  return null;
}

export function transferIssues(save: SaveFile, m: Mon): TransferIssue[] {
  if (m.isEgg || m.bad || !save.has("met")) return [];
  const out: TransferIssue[] = [];
  const og = originGen(m.originGame);
  const want = wantedPlace(save, m);
  if (want !== null && m.metLocation !== want) {
    out.push({
      text: want === PAL_PARK
        ? t("Gen 3 Pokémon come over through Pal Park, but this one wasn't met there")
        : t("Gen {gen} Pokémon come over through Poké Transfer, but this one wasn't met there", { gen: og }),
      severe: true,
    });
  }
  if (og >= 3 && og <= 5 && save.gen >= 6 && m.ec !== m.pid) {
    out.push({ text: t("Transferred Gen 3-5 Pokémon keep their PID as their encryption constant, but this one doesn't"), severe: true });
  }
  return out;
}

export function fixTransfers(save: SaveFile, m: Mon) {
  if (m.isEgg || m.bad || !save.has("met")) return;
  const want = wantedPlace(save, m);
  if (want !== null) m.metLocation = want;
  const og = originGen(m.originGame);
  if (og >= 3 && og <= 5 && save.gen >= 6) m.ec = m.pid;
}
