import { u16le, w16le } from "../bytes";

const MALE_PRIVATE = 0xe08e;
const FEMALE_PRIVATE = 0xe08f;
const MALE = 0x2642;
const FEMALE = 0x2640;
export const LANG_KOREAN = 8;

export function readText(d: Uint8Array, o: number, bytes: number) {
  let s = "";
  for (let i = 0; i + 1 < bytes; i += 2) {
    const c = u16le(d, o + i);
    if (c === 0) break;
    s += String.fromCharCode(c === MALE_PRIVATE ? MALE : c === FEMALE_PRIVATE ? FEMALE : c);
  }
  return s;
}

function isFullWidth(text: string) {
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    const page = c >> 12;
    if (page !== 0 && page !== 0xe && c !== MALE && c !== FEMALE) return true;
  }
  return false;
}

export function writeText(d: Uint8Array, o: number, bytes: number, text: string, maxChars: number, language = 0, clear = false) {
  const s = text.slice(0, Math.min(maxChars, bytes >> 1));
  if (clear) d.fill(0, o, o + bytes);
  const half = language === LANG_KOREAN || !isFullWidth(s);
  for (let i = 0; i < s.length; i++) {
    let c = s.charCodeAt(i);
    if (half) c = c === MALE ? MALE_PRIVATE : c === FEMALE ? FEMALE_PRIVATE : c;
    w16le(d, o + i * 2, c);
  }
  if (s.length * 2 < bytes) w16le(d, o + s.length * 2, 0);
}

export function sanitizeText(text: string, max: number) {
  let s = "";
  for (let i = 0; i < text.length && s.length < max; i++) {
    const c = text.charCodeAt(i);
    if (c < 0x20 || c === 0x7f || (c >= 0xd800 && c <= 0xdfff) || c === 0xffff) continue;
    s += text[i];
  }
  return s;
}
