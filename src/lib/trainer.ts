import { t } from "./i18n";
import type { Mon, SaveFile } from "./model";

export interface TrainerIssue {
  text: string;
  severe: boolean;
}

function mine(save: SaveFile, m: Mon) {
  const t = save.trainer;
  return m.otName === t.name && m.tid === t.tid && m.sid === t.sid;
}

export function trainerIssues(save: SaveFile, m: Mon): TrainerIssue[] {
  if (m.bad || m.isEgg || save.gen < 3 || !save.has("otGender")) return [];
  const out: TrainerIssue[] = [];
  if (mine(save, m) && m.otGender !== save.trainer.gender) {
    out.push({ text: t("Your own Pokémon should have your trainer gender"), severe: true });
  }
  return out;
}

export function fixTrainer(save: SaveFile, m: Mon) {
  if (!trainerIssues(save, m).length) return;
  if (mine(save, m)) m.otGender = save.trainer.gender;
}
