import { describe, expect, it } from "vitest";
import { openSave } from "../src/lib";
import { BUILDERS } from "./all-fixtures";

const open = (k: string) => openSave(BUILDERS[k](), "a.sav");
const GAMES = ["swsh", "pla", "sv", "za"];

const GEN2 = ["PRZ Cure Berry", "Mint Berry", "PSN Cure Berry", "Ice Berry", "Burnt Berry", "Mystery Berry", "Berry", "Bitter Berry",
  "Miracle Berry", "Gold Berry", "Polkadot Bow", "Pink Bow", "Stick", "Mail"];

describe.each(GAMES)("item names in %s", (game) => {
  it("has no gen 2 names", async () => {
    const names = new Set((await open(game)).data.items.values());
    expect(GEN2.filter((n) => names.has(n))).toEqual([]);
  });

  it("calls the old items what ultra sun does", async () => {
    const old = (await open("usum")).data.items;
    const now = (await open(game)).data.items;
    const off = [...old].filter(([id, n]) => now.has(id) && now.get(id) !== n).map(([id, n]) => `${id} ${n} / ${now.get(id)}`);
    expect(off).toEqual([]);
    expect([149, 155, 158, 251, 259].map((id) => now.get(id))).toEqual(["Cheri Berry", "Oran Berry", "Sitrus Berry", "Silk Scarf", "Leek"]);
  });

  it("names everything the bag can hold", async () => {
    const s = await open(game);
    const blank = s.pockets.flatMap((p) => p.items).filter((id) => !s.data.items.get(id));
    // sources disagree on which tm 2160 is in z-a
    expect(blank).toEqual(game === "za" ? [2160] : []);
  });
});

it("lines the dlc names up with their ids", async () => {
  const sv = (await open("sv")).data.items;
  expect([2417, 2420, 2437, 2484, 2521, 2522, 2546, 2547, 2549, 2552, 2557].map((id) => sv.get(id))).toEqual(["Simple Chairs", "Whimsical Chairs",
    "Pink Chairs", "Oddish Leaf", "Duraludon Tarnish", "Articuno Treat", "Spectrier Treat", "Indigo Disk", "Stellar Tera Shard", "Blueberry Chairs", "Briar’s Book"]);
  for (const id of [2314, 2319, 2324, 2330]) expect(sv.get(id)).toBe(sv.get(id - 1));
  const za = (await open("za")).data.items;
  expect([2558, 2618, 2619, 2651, 2683, 2684].map((id) => za.get(id))).toEqual(["Seed of Mastery", "Mega Shard", "Colorful Screw",
    "Hyper Cheri Berry", "Hyper Roseli Berry", "Canari Bread"]);
});
