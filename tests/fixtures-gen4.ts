import { blankSlot, BOX_SIZE, codes4, crc16, putText, SAVE_SIZE, w16, w32, type Placed } from "./fixtures-ds";

export type Kind4 = "DP" | "Pt" | "HGSS";

export const LAYOUT4 = {
  DP: {
    general: 0xc100, storage: 0x121e0, storageAt: 0xc100, crcSkip: 0x14,
    trainer: 0x64, party: 0x98, bag: 0x624, mail: 0x4ec, battle: 0x6f8,
    boxAt: (b: number) => 4 + b * 30 * BOX_SIZE, currentBox: 0, boxNames: 0x11ee4, version: 0,
  },
  Pt: {
    general: 0xcf2c, storage: 0x121e4, storageAt: 0xcf2c, crcSkip: 0x14,
    trainer: 0x68, party: 0xa0, bag: 0x630, mail: 0x4ec, battle: 0x6f8,
    boxAt: (b: number) => 4 + b * 30 * BOX_SIZE, currentBox: 0, boxNames: 0x11ee4, version: 0,
  },
  HGSS: {
    general: 0xf628, storage: 0x12310, storageAt: 0xf700, crcSkip: 0x10,
    trainer: 0x64, party: 0x98, bag: 0x644, mail: 0x4f0, battle: 0x720,
    boxAt: (b: number) => b * 0x1000, currentBox: 0x12000, boxNames: 0x12008, version: 8,
  },
};

export const PARTITION = 0x40000;

export function sign4(block: Uint8Array, crcSkip: number, counter: number) {
  const n = block.length;
  w32(block, n - 0x14, counter);
  w32(block, n - 0x10, counter);
  w32(block, n - 0x0c, n);
  w32(block, n - 0x08, 0x20060623);
  w16(block, n - 0x02, crc16(block.subarray(0, n - crcSkip)));
}

export function blankGen4(kind: Kind4, placed: Placed = {}, newest: 0 | 1 = 1): Uint8Array {
  const L = LAYOUT4[kind];
  const file = new Uint8Array(SAVE_SIZE);
  for (let copy = 0; copy < 2; copy++) {
    const current = copy === newest;
    const g = file.subarray(copy * PARTITION, copy * PARTITION + L.general);
    const T = L.trainer;
    g.fill(0xff, T, T + 16);
    putText(g, T, codes4("ABC"));
    w16(g, T + 0x10, 12345);
    w16(g, T + 0x12, 54321);
    w32(g, T + 0x14, current ? 3000 : 1000);
    g[T + 0x19] = 2;
    g[T + 0x1c] = L.version;
    w16(g, T + 0x20, 50);
    w16(g, T + 0x22, 12);
    g[T + 0x24] = 34;
    g[T + 0x25] = 56;
    const party = current ? placed.party ?? [] : [];
    g[L.party - 4] = party.length;
    for (let i = 0; i < 6; i++) g.set(party[i] ?? blankSlot(236), L.party + i * 236);
    sign4(g, L.crcSkip, current ? 11 : 10);

    const st = file.subarray(copy * PARTITION + L.storageAt, copy * PARTITION + L.storageAt + L.storage);
    for (let b = 0; b < 18; b++) {
      for (let i = 0; i < 30; i++) st.set(blankSlot(), L.boxAt(b) + i * BOX_SIZE);
      putText(st, L.boxNames + b * 40, codes4(`BOX ${b + 1}`));
    }
    if (current) for (const [b, i, stored] of placed.boxes ?? []) st.set(stored, L.boxAt(b) + i * BOX_SIZE);
    sign4(st, L.crcSkip, current ? 11 : 10);
  }
  return file;
}
