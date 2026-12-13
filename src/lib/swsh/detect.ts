import { KEY, probe } from "../scblock/detect";

export function isSwSh(file: Uint8Array): boolean {
  const p = probe(file);
  return !!p && p.sizes.has(KEY.party8) && p.sizes.has(KEY.box);
}
