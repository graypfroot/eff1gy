import raw from "../../data/gen7.json";
import { loadData, type RawData } from "../data";
import type { SaveFile } from "../model";
import { restrict } from "../n3ds/data";
import { Save3DS, type Layout, type PocketDef } from "../n3ds/save";

export const DATA7 = loadData(7, raw as unknown as RawData);

export const DATA_SM = restrict(DATA7, {
  maxSpecies: 802, maxMove: 719, maxItem: 920, maxAbility: 232,
  laterForm: (name) => name.endsWith("-Totem") || name.endsWith("-Dusk") || name === "Pikachu-Partner" ||
    (name.startsWith("Necrozma-") && name !== "Necrozma"),
});

const BLOCKS_SM = [
  0x00de0, 0x0007c, 0x00014, 0x000c0, 0x0061c, 0x00e00, 0x00f78, 0x00228, 0x00104, 0x00200,
  0x00020, 0x00004, 0x00058, 0x005e6, 0x36600, 0x0572c, 0x00008, 0x01080, 0x01a08, 0x06408,
  0x06408, 0x03998, 0x00100, 0x00100, 0x10528, 0x00204, 0x00b60, 0x03f50, 0x00358, 0x00728,
  0x00200, 0x00718, 0x001fc, 0x00200, 0x00120, 0x001c8, 0x00200,
];
const BLOCKS_USUM = [
  0x00e28, 0x0007c, 0x00014, 0x000c0, 0x0061c, 0x00e00, 0x00f78, 0x00228, 0x0030c, 0x001fc,
  0x0004c, 0x00004, 0x00058, 0x005e6, 0x36600, 0x0572c, 0x00008, 0x01218, 0x01a08, 0x06408,
  0x06408, 0x03998, 0x00100, 0x00100, 0x10528, 0x00204, 0x00b60, 0x03f50, 0x00358, 0x00728,
  0x00200, 0x00718, 0x001fc, 0x00200, 0x00120, 0x001c8, 0x00200, 0x0039c, 0x00400,
];

const ITEMS = "1-16,55-64,68-94,99-112,116-119,135-137,213-215,217-327,492-499,534-535,537-564,571-573,576-577," +
  "580-590,639-640,644,646-650,656-685,699,704,710-711,715,752-764,767-770,795-796,844,846,849,851,853-856," +
  "879-884,904-920";
const MEDICINE = "17-54,65-67,134,504,565-570,591,645,708-709,852";
const TMS = "328-419,618-620,690-694";
const BERRIES = "149-212,686-688";
const KEY = "216,465-466,628-629,631-632,638,705-706,765,773,797,841-843,845,847,850,857-858,860";
const Z_CRYSTALS = "807-835";

const POCKETS_SM: PocketDef[] = [
  { name: "Items", ofs: 0x000, slots: 430, maxQty: 999, items: ITEMS },
  { name: "Medicine", ofs: 0xb48, slots: 64, maxQty: 999, items: MEDICINE },
  { name: "TMs", ofs: 0x998, slots: 108, maxQty: 1, items: TMS },
  { name: "Berries", ofs: 0xc48, slots: 72, maxQty: 999, items: BERRIES },
  { name: "Key Items", ofs: 0x6b8, slots: 184, maxQty: 1, items: KEY },
  { name: "Z-Crystals", ofs: 0xd68, slots: 30, maxQty: 1, items: Z_CRYSTALS },
];
const POCKETS_USUM: PocketDef[] = [
  { name: "Items", ofs: 0x000, slots: 427, maxQty: 999, items: ITEMS },
  { name: "Medicine", ofs: 0xb74, slots: 60, maxQty: 999, items: MEDICINE },
  { name: "TMs", ofs: 0x9c4, slots: 108, maxQty: 1, items: TMS },
  { name: "Berries", ofs: 0xc64, slots: 67, maxQty: 999, items: BERRIES },
  { name: "Key Items", ofs: 0x6ac, slots: 198, maxQty: 1, items: `${KEY},440,933-948` },
  { name: "Z-Crystals", ofs: 0xd70, slots: 35, maxQty: 1, items: `${Z_CRYSTALS},927-932` },
  { name: "Roto Powers", ofs: 0xdfc, slots: 11, maxQty: 999, items: "949-959" },
];

const COMMON = {
  gen: 7 as const,
  boxCount: 32,
  items: 0,
  status: 3,
  party: 4,
  misc: 9,
  boxNames: 13,
  boxes: 14,
  playTime: 16,
  money: 0x4,
  language: 0x35,
  trainerName: 0x38,
  geo: [0x2f, 0x2e, 0x34] as [number, number, number],
  currentBox: 0x5e3,
  teams: 0x4c4,
};

const CLOTHES_SM = "0-5,11-33,193-212,245-267,292-310,335-368,393-403,428-440,465-475,500,644-667,692-719,744-748," +
  "948-960,1106-1120,1145-1166,1191-1195,1303-1315,1340-1351,1376-1387";

export const SM: Layout = {
  ...COMMON, size: 0x6be00, blocks: BLOCKS_SM, pockets: POCKETS_SM, data: DATA_SM, maxItem: 920,
  signature: { block: 36, ofs: 0x100, table: 0x140 },
  clothes: { block: 18, step: 8, items: [CLOTHES_SM, null] },
  game: "Sun / Moon", titles: { 30: "Sun", 31: "Moon" },
};

export const USUM: Layout = {
  ...COMMON, size: 0x6cc00, blocks: BLOCKS_USUM, pockets: POCKETS_USUM, data: DATA7, maxItem: 959,
  signature: { block: 36, ofs: 0x100, table: 0x150 },
  game: "Ultra Sun / Ultra Moon", titles: { 32: "Ultra Sun", 33: "Ultra Moon" },
};

export class SaveGen7 extends Save3DS {
  constructor(file: Uint8Array) {
    super(file, file.length === USUM.size ? USUM : SM);
  }
}

export function open(file: Uint8Array): SaveFile {
  return new SaveGen7(file);
}
