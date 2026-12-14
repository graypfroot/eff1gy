import { t } from "./i18n";
import type { Mon, SaveFile } from "./model";

export interface MemoryIssue {
  text: string;
  severe: boolean;
}

const stray = (m: Mon, who: "ot" | "ht") => !!(m.x[`${who}Intensity`] || m.x[`${who}Feeling`] || m.x[`${who}TextVar`]);

export function memoryIssues(_save: SaveFile, m: Mon): MemoryIssue[] {
  if (m.bad || m.isEgg || m.x.otMemory === undefined) return [];
  const out: MemoryIssue[] = [];
  if (!m.x.otMemory && stray(m, "ot")) out.push({ text: t("Its memory of its trainer is blank but still has details"), severe: true });
  if (!m.xs.htName && (m.x.htMemory || stray(m, "ht"))) out.push({ text: t("Has a memory of a handler it never had"), severe: true });
  else if (m.xs.htName && !m.x.htMemory && stray(m, "ht")) out.push({ text: t("Its memory of its handler is blank but still has details"), severe: true });
  return out;
}

export function fixMemories(save: SaveFile, m: Mon) {
  if (!memoryIssues(save, m).length) return;
  if (!m.x.otMemory) m.x.otIntensity = m.x.otFeeling = m.x.otTextVar = 0;
  if (!m.xs.htName || !m.x.htMemory) m.x.htMemory = m.x.htIntensity = m.x.htFeeling = m.x.htTextVar = 0;
}
