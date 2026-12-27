import { useSyncExternalStore } from "react";
import type { UiLanguage } from "./lib/i18n";
import { stash } from "./stash";

export type Theme = "dark" | "light" | "system";
export type BoxSize = "compact" | "normal" | "large";
export type Font = "normal" | "clear" | "dyslexic";

export interface Settings {
  backups: boolean | null;
  keepBackups: number;
  liveReload: boolean;
  restartReminder: boolean;
  confirmSave: boolean;
  legality: boolean;
  seriousOnly: boolean;
  flagDots: boolean;
  fixShiny: boolean;
  fixBall: boolean;
  fixTrainer: boolean;
  language: UiLanguage;
  theme: Theme;
  boxSize: BoxSize;
  slotMarks: boolean;
  zoom: number;
  font: Font;
  contrast: boolean;
  still: boolean;
  stay: boolean;
  emuList: boolean;
  autoUpdate: boolean;
  newLevel: number;
  newBall: number;
  newLanguage: number;
}

export const DEFAULTS: Settings = {
  backups: null,
  keepBackups: 30,
  liveReload: true,
  restartReminder: true,
  confirmSave: false,
  legality: true,
  seriousOnly: false,
  flagDots: true,
  fixShiny: true,
  fixBall: true,
  fixTrainer: true,
  language: "system",
  theme: "dark",
  boxSize: "normal",
  slotMarks: true,
  zoom: 100,
  font: "normal",
  contrast: false,
  still: false,
  stay: false,
  emuList: true,
  autoUpdate: true,
  newLevel: 0,
  newBall: 0,
  newLanguage: 0,
};

const KEY = "settings";
const FORGET = [KEY, "autoBackup", "recent", "emuFolders", "noticesSeen"];

function read(): Settings {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Partial<Settings>;
    const old = localStorage.getItem("autoBackup");
    const carried = saved.backups === undefined && old !== null ? { backups: old === "1" } : {};
    return { ...DEFAULTS, ...carried, ...saved };
  } catch {
    return { ...DEFAULTS };
  }
}

let current = read();
const listeners = new Set<() => void>();
const tell = () => listeners.forEach((fn) => fn());

export const getSettings = () => current;

export function setSettings(patch: Partial<Settings>) {
  current = { ...current, ...patch };
  stash(KEY, JSON.stringify(current));
  tell();
}

export function resetEverything() {
  for (const k of FORGET) localStorage.removeItem(k);
  current = { ...DEFAULTS };
  tell();
}

export function useSettings() {
  return useSyncExternalStore((fn) => {
    listeners.add(fn);
    return () => listeners.delete(fn);
  }, () => current);
}
