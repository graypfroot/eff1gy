import raw from "../../data/gen6.json";
import { loadData, type RawData } from "../data";
import type { SaveFile } from "../model";
import { restrict } from "../n3ds/data";
import { Save3DS, type Layout, type PocketDef } from "../n3ds/save";

export const DATA6 = loadData(6, raw as unknown as RawData);

const ORAS_MEGAS = new Set(["Sceptile", "Swampert", "Sableye", "Altaria", "Gallade", "Audino", "Sharpedo", "Slowbro",
  "Steelix", "Pidgeot", "Glalie", "Diancie", "Metagross", "Camerupt", "Lopunny", "Salamence", "Beedrill", "Rayquaza"]);

export const DATA_XY = restrict(DATA6, {
  maxSpecies: 721, maxMove: 617, maxItem: 717, maxAbility: 188,
  laterForm: (name) => name.endsWith("-Primal") || name === "Hoopa-Unbound" || (name.startsWith("Pikachu-") && name !== "Pikachu") ||
    (name.endsWith("-Mega") && ORAS_MEGAS.has(name.slice(0, -5))),
});

const BLOCKS_XY = [
  0x002c8, 0x00b88, 0x0002c, 0x00038, 0x00150, 0x00004, 0x00008, 0x001c0, 0x000be, 0x00024,
  0x02100, 0x00140, 0x00440, 0x00574, 0x04e28, 0x04e28, 0x04e28, 0x00170, 0x0061c, 0x00504,
  0x006a0, 0x00644, 0x00104, 0x00004, 0x00420, 0x00064, 0x003f0, 0x0070c, 0x00180, 0x00004,
  0x0000c, 0x00048, 0x00054, 0x00644, 0x005c8, 0x002f8, 0x01b40, 0x001f4, 0x001f0, 0x00216,
  0x00390, 0x01a90, 0x00308, 0x00618, 0x0025c, 0x00834, 0x00318, 0x007d0, 0x00c48, 0x00078,
  0x00200, 0x00c84, 0x00628, 0x34ad0, 0x0e058,
];
const BLOCKS_ORAS = [
  0x002c8, 0x00b90, 0x0002c, 0x00038, 0x00150, 0x00004, 0x00008, 0x001c0, 0x000be, 0x00024,
  0x02100, 0x00130, 0x00440, 0x00574, 0x04e28, 0x04e28, 0x04e28, 0x00170, 0x0061c, 0x00504,
  0x011cc, 0x00644, 0x00104, 0x00004, 0x00420, 0x00064, 0x003f0, 0x0070c, 0x00180, 0x00004,
  0x0000c, 0x00048, 0x00054, 0x00644, 0x005c8, 0x002f8, 0x01b40, 0x001f4, 0x003e0, 0x00216,
  0x00640, 0x01a90, 0x00400, 0x00618, 0x0025c, 0x00834, 0x00318, 0x007d0, 0x00c48, 0x00078,
  0x00200, 0x00c84, 0x00628, 0x00400, 0x07ad0, 0x078b0, 0x34ad0, 0x0e058,
];

const BERRIES = "149-212,686-688";
const ITEMS_XY = "1-16,55-94,99-110,112,116-119,135-136,213-215,217-327,492-500,537-564,571-573,576-577," +
  "580-590,639-640,644,646-650,652-685,699,704,710-711,715";
const MEDICINE_XY = "17-54,134,504,565-570,591,645,708-709";

const POCKETS_XY: PocketDef[] = [
  { name: "Items", ofs: 0x000, slots: 400, maxQty: 999, items: ITEMS_XY },
  { name: "Key Items", ofs: 0x640, slots: 96, maxQty: 1,
    items: "216,431,442,445-447,450,465-466,471,628-629,631-632,638,641-643,651,689,695-698,700-703,705,712-714" },
  { name: "TMs & HMs", ofs: 0x7c0, slots: 106, maxQty: 1, items: "328-424,618-620,690-694" },
  { name: "Medicine", ofs: 0x968, slots: 64, maxQty: 999, items: MEDICINE_XY },
  { name: "Berries", ofs: 0xa68, slots: 72, maxQty: 999, items: BERRIES },
];
const POCKETS_ORAS: PocketDef[] = [
  { name: "Items", ofs: 0x000, slots: 400, maxQty: 999,
    items: "1-16,55-64,68-94,99-110,112,116-119,135-136,213-215,217-327,492-500,534-535,537-564,571-573,576-577," +
      "580-590,639-640,644,646-650,652-685,699,704,710-711,715,752-764,767-770" },
  { name: "Key Items", ofs: 0x640, slots: 96, maxQty: 1,
    items: "216,445-447,457,465-466,471,474,503,628-629,631-632,638,697,718-722,724-736,738-744,751,765,771-772,774-775" },
  { name: "TMs & HMs", ofs: 0x7c0, slots: 108, maxQty: 1, items: "328-425,618-620,690-694,737" },
  { name: "Medicine", ofs: 0x970, slots: 64, maxQty: 999, items: `${MEDICINE_XY},65-67` },
  { name: "Berries", ofs: 0xa70, slots: 72, maxQty: 999, items: BERRIES },
];

const COMMON = {
  gen: 6 as const,
  boxCount: 31,
  items: 1,
  playTime: 6,
  misc: 11,
  boxNames: 12,
  status: 17,
  party: 18,
  money: 0x8,
  language: 0x2d,
  trainerName: 0x48,
  geo: [0x27, 0x26, 0x2c] as [number, number, number],
  currentBox: 0x43f,
};

const CLOTHES_XY = [
  "1-3,6,8-9,11,13-14,16-18,20-24,29,32-34,36-40,42,44,46-49,52,54-55,57-58,60,62,64-73,75-76,78-82,84,86-87,91-93," +
    "96-108,110-115,118-121",
  "2-7,9-11,13-17,19-23,25,27-30,32,34,40,43-50,52-53,55-70,72-77,79-80,82-83,85-94,96-97,99-100,103-104,107-123," +
    "125-134,136-139,141,144-145,147-168,171-176,178-185,187-202,204-221,224-227",
];

export const XY: Layout = {
  ...COMMON, size: 0x65600, blocks: BLOCKS_XY, boxes: 53, pockets: POCKETS_XY, data: DATA_XY, maxItem: 717,
  clothes: { block: 7, step: 1, items: CLOTHES_XY },
  game: "X / Y", titles: { 24: "X", 25: "Y" },
};

export const ORAS: Layout = {
  ...COMMON, size: 0x76000, blocks: BLOCKS_ORAS, boxes: 56, pockets: POCKETS_ORAS, data: DATA6, maxItem: 775,
  game: "Omega Ruby / Alpha Sapphire", titles: { 27: "Omega Ruby", 26: "Alpha Sapphire" },
};

export class SaveGen6 extends Save3DS {
  constructor(file: Uint8Array) {
    super(file, file.length === ORAS.size ? ORAS : XY);
  }
}

export function open(file: Uint8Array): SaveFile {
  return new SaveGen6(file);
}
