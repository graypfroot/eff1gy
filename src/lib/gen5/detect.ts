import { padded, u16le } from "../bytes";
import { crc16ccitt } from "../hash";

export type Kind5 = "BW" | "B2W2";

const SAVE_SIZE = 0x80000;
const SAVE_SLACK = 0x200;

export const CHECKSUM_TABLE: Record<Kind5, { at: number; length: number }> = {
  BW: { at: 0x23f00, length: 0x8c },
  B2W2: { at: 0x25f00, length: 0x94 },
};

export function kind5(file: Uint8Array): Kind5 | null {
  if ((file.length < SAVE_SIZE || file.length > SAVE_SIZE + SAVE_SLACK) && !padded(file, SAVE_SIZE)) return null;
  for (const kind of ["BW", "B2W2"] as Kind5[]) {
    const { at, length } = CHECKSUM_TABLE[kind];
    if (crc16ccitt(file.subarray(at, at + length)) === u16le(file, at + length + 0x0e)) return kind;
  }
  return null;
}

export const isGen5 = (file: Uint8Array) => kind5(file) !== null;
