import { KEY, probe } from "../scblock/detect";

const BOX_BYTES_ZA = 32 * 30 * 0x198;

export function isSV(file: Uint8Array): boolean {
  const p = probe(file);
  if (!p || !p.sizes.has(KEY.party9) || !p.sizes.has(KEY.box)) return false;
  return !p.sizes.has(KEY.dexZA) && p.sizes.get(KEY.box) !== BOX_BYTES_ZA;
}
