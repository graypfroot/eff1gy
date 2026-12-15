import { createElement, Fragment, type ReactNode } from "react";
import { desktop } from "./desktop";
import { HTML_LANG, setTable, t, type UiLanguage } from "./lib/i18n";

export { resolve, UI_LANGUAGES, type UiLanguage } from "./lib/i18n";

const catalogs = import.meta.glob<Record<string, string>>("./locales/*.json", { import: "default" });

const MAIN_WORDS = ["Discard unsaved changes?", "Discard", "Cancel", "Save files", "All files", "Pokémon files", "Edit", "Open", "Open this save in Eff1gy?"];

export async function loadLanguage(code: Exclude<UiLanguage, "system">) {
  const load = catalogs[`./locales/${code}.json`];
  setTable(load ? await load() : {});
  document.documentElement.lang = HTML_LANG[code] ?? code;
  desktop?.setWords?.(Object.fromEntries(MAIN_WORDS.map((w) => [w, t(w)])));
}

export function tNodes(text: string, nodes: Record<string, ReactNode>): ReactNode[] {
  return t(text).split(/(\{\w+\})/).map((part, i) => {
    const key = /^\{(\w+)\}$/.exec(part)?.[1];
    return createElement(Fragment, { key: i }, key && key in nodes ? nodes[key] : part);
  });
}
