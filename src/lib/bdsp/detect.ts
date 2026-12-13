export const REVISIONS: Record<number, { size: number; label: string }> = {
  0x25: { size: 0xe9828, label: "1.0" },
  0x2c: { size: 0xedc20, label: "1.1" },
  0x32: { size: 0xeed8c, label: "1.2" },
  0x34: { size: 0xef0a4, label: "1.3" },
};

export function isBDSP(file: Uint8Array): boolean {
  if (file.length < 0xe9828) return false;
  const revision = (file[0] | (file[1] << 8) | (file[2] << 16) | (file[3] << 24)) >>> 0;
  return REVISIONS[revision]?.size === file.length;
}
