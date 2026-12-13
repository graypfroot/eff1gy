import { padded, u32le } from "../bytes";

export type Kind4 = "DP" | "Pt" | "HGSS";

export const SAVE_SIZE = 0x80000;
export const SAVE_SLACK = 0x200;
export const PARTITION = 0x40000;

export const GENERAL_SIZE: Record<Kind4, number> = { DP: 0xc100, Pt: 0xcf2c, HGSS: 0xf628 };

const MAGIC = [0x20060623, 0x20070903];

function hasGeneral(file: Uint8Array, base: number, size: number) {
  return u32le(file, base + size - 0x0c) === size && MAGIC.includes(u32le(file, base + size - 0x08));
}

export function kind4(file: Uint8Array): Kind4 | null {
  if ((file.length < SAVE_SIZE || file.length > SAVE_SIZE + SAVE_SLACK) && !padded(file, SAVE_SIZE)) return null;
  const kinds = Object.keys(GENERAL_SIZE) as Kind4[];
  for (const base of [PARTITION, 0]) {
    for (const kind of kinds) if (hasGeneral(file, base, GENERAL_SIZE[kind])) return kind;
  }
  return null;
}

export const isGen4 = (file: Uint8Array) => kind4(file) !== null;
