const SIZE_XY = 0x65600;
const SIZE_ORAS = 0x76000;

export function isGen6(file: Uint8Array): boolean {
  const n = file.length;
  if (n !== SIZE_XY && n !== SIZE_ORAS) return false;
  const o = n - 0x1f0;
  return file[o] === 0x46 && file[o + 1] === 0x45 && file[o + 2] === 0x45 && file[o + 3] === 0x42;
}
