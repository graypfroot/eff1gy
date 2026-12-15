export type Vars = Record<string, string | number>;

let table: Record<string, string> = {};

export function setTable(next: Record<string, string>) {
  table = next;
}

export function t(text: string, vars?: Vars): string {
  const out = table[text] || text;
  return vars ? out.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m)) : out;
}

export function said(e: unknown): string {
  const raw = e instanceof Error ? e.message : String(e);
  const msg = raw.replace(/^Error invoking remote method '[^']+': (Error: )?/, "");
  const reply = /^The console said: (.*)$/s.exec(msg);
  if (reply) return t("The console said: {reply}", { reply: t(reply[1]) });
  const mgba = /^mGBA said: (.*)$/s.exec(msg);
  return mgba ? t("mGBA said: {reply}", { reply: t(mgba[1]) }) : t(msg);
}

export type UiLanguage = "system" | "en" | "nb" | "da" | "is" | "sv" | "fi" | "es" | "zh" | "ja" | "ko" | "pt";

export const UI_LANGUAGES: { id: UiLanguage; name: string }[] = [
  { id: "system", name: "System" },
  { id: "en", name: "English" },
  { id: "nb", name: "Norsk" },
  { id: "da", name: "Dansk" },
  { id: "is", name: "Íslenska" },
  { id: "sv", name: "Svenska" },
  { id: "fi", name: "Suomi" },
  { id: "es", name: "Español" },
  { id: "zh", name: "简体中文" },
  { id: "ja", name: "日本語" },
  { id: "ko", name: "한국어" },
  { id: "pt", name: "Português" },
];

export const HTML_LANG: Record<string, string> = { nb: "nb", zh: "zh-Hans", pt: "pt-BR" };

export function resolve(pick: UiLanguage, prefs: readonly string[] = navigator.languages ?? [navigator.language]): Exclude<UiLanguage, "system"> {
  if (pick !== "system") return pick;
  for (const tag of prefs) {
    const base = tag.toLowerCase().split("-")[0];
    if (base === "nb" || base === "nn" || base === "no") return "nb";
    const found = UI_LANGUAGES.find((l) => l.id !== "system" && l.id === base);
    if (found) return found.id as Exclude<UiLanguage, "system">;
  }
  return "en";
}
