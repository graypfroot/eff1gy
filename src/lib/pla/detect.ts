import { KEY, probe } from "../scblock/detect";

export function isPLA(file: Uint8Array): boolean {
  const p = probe(file);
  return !!p && p.sizes.has(KEY.boxLA) && p.sizes.has(KEY.party8);
}
