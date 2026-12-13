export const BLOCK_INFO = 0xb8600;

export function isLGPE(file: Uint8Array): boolean {
  if (file.length !== 0x100000) return false;
  const o = BLOCK_INFO + 0x10;
  if (file[o] !== 0x46 || file[o + 1] !== 0x45 || file[o + 2] !== 0x45 || file[o + 3] !== 0x42) return false;
  const id = BLOCK_INFO + 0x14 + 19 * 8 + 4;
  return (file[id] | (file[id + 1] << 8)) === 19;
}
