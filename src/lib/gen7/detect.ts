const SIZE_SM = 0x6be00;
const SIZE_USUM = 0x6cc00;

export function isGen7(file: Uint8Array): boolean {
  const n = file.length;
  if (n !== SIZE_SM && n !== SIZE_USUM) return false;
  const o = n - 0x1f0;
  return file[o] === 0x46 && file[o + 1] === 0x45 && file[o + 2] === 0x45 && file[o + 3] === 0x42;
}
