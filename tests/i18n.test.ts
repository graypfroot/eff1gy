import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { resolve, setTable, t } from "../src/lib/i18n";
import { sourceKeys } from "./i18n-keys";

const keys = sourceKeys();
const codes = readdirSync("src/locales").filter((f) => f.endsWith(".json")).map((f) => f.slice(0, -5));
const holes = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(",");

describe("translations", () => {
  it("has every language", () => {
    expect(codes.sort()).toEqual(["da", "es", "fi", "is", "ja", "ko", "nb", "pt", "sv", "zh"]);
  });

  for (const code of codes) {
    const table = JSON.parse(readFileSync(`src/locales/${code}.json`, "utf8")) as Record<string, string>;
    it(`${code} covers every string`, () => {
      expect(keys.filter((k) => !table[k])).toEqual([]);
    });
    it(`${code} has nothing left over`, () => {
      expect(Object.keys(table).filter((k) => !keys.includes(k))).toEqual([]);
    });
    it(`${code} keeps every {placeholder}`, () => {
      expect(Object.entries(table).filter(([k, v]) => holes(k) !== holes(v)).map(([k]) => k)).toEqual([]);
    });
  }

  it("falls back to English and fills placeholders", () => {
    setTable({ "Box {n}": "Boks {n}" });
    expect(t("Box {n}", { n: 3 })).toBe("Boks 3");
    expect(t("Version {version}", { version: "1.0" })).toBe("Version 1.0");
    setTable({});
  });

  it("picks the language from the computer", () => {
    expect(resolve("system", ["nn-NO"])).toBe("nb");
    expect(resolve("system", ["no"])).toBe("nb");
    expect(resolve("system", ["sv-FI", "fi"])).toBe("sv");
    expect(resolve("system", ["de-DE", "is-IS"])).toBe("is");
    expect(resolve("system", ["de-DE"])).toBe("en");
    expect(resolve("da", ["fi"])).toBe("da");
    expect(resolve("system", ["pt-PT"])).toBe("pt");
    expect(resolve("system", ["zh-CN"])).toBe("zh");
    expect(resolve("system", ["ja-JP"])).toBe("ja");
    expect(resolve("system", ["es-419"])).toBe("es");
  });
});
