import { u16le, w16le } from "../bytes";
import { CHARS4 } from "./chars4";

const TERMINATOR = 0xffff;

export interface TextCodec {
  readonly pad: number;
  read(d: Uint8Array, o: number, bytes: number): string;
  write(d: Uint8Array, o: number, bytes: number, text: string, maxChars: number, fill?: number): void;
  clean(text: string, maxChars: number): string;
}

const DECODE4 = new Map<number, string>();
const ENCODE4 = new Map<string, number>();
for (const [first, chars] of CHARS4) {
  [...chars].forEach((ch, i) => {
    DECODE4.set(first + i, ch);
    if (!ENCODE4.has(ch)) ENCODE4.set(ch, first + i);
  });
}
const WIDE4: Record<string, number> = { "♂": 0x0ee, "♀": 0x0ef };
const HALF4: Record<string, number> = { "♂": 0x1bb, "♀": 0x1bc };
const HALF5: Record<string, number> = { "♂": 0x246d, "♀": 0x246e };

const normalize = (ch: string) => (ch === "’" ? "'" : ch);

const isWide = (text: string) => /[　-ヿ＀-￯]/.test(text);

function clean(text: string, maxChars: number) {
  let s = "";
  let n = 0;
  for (const raw of text) {
    if (n >= maxChars) break;
    const ch = normalize(raw);
    if (ENCODE4.has(ch)) { s += ch; n++; }
  }
  return s;
}

function writeCodes(d: Uint8Array, o: number, bytes: number, codes: number[], maxChars: number, fill?: number) {
  const room = bytes >> 1;
  if (fill !== undefined) for (let i = 0; i < room; i++) w16le(d, o + i * 2, fill);
  const n = Math.min(codes.length, maxChars, room);
  for (let i = 0; i < n; i++) w16le(d, o + i * 2, codes[i]);
  if (n < room) w16le(d, o + n * 2, TERMINATOR);
}

export const TEXT4: TextCodec = {
  pad: TERMINATOR,
  read(d, o, bytes) {
    let s = "";
    for (let i = 0; i + 1 < bytes; i += 2) {
      const code = u16le(d, o + i);
      if (code === TERMINATOR || code === 0) break;
      s += DECODE4.get(code) ?? "?";
    }
    return s;
  },
  write(d, o, bytes, text, maxChars, fill) {
    const gender = isWide(text) ? WIDE4 : HALF4;
    const codes: number[] = [];
    for (const raw of text) {
      const ch = normalize(raw);
      const code = gender[ch] ?? ENCODE4.get(ch);
      if (code !== undefined) codes.push(code);
    }
    writeCodes(d, o, bytes, codes, maxChars, fill);
  },
  clean,
};

export const TEXT5: TextCodec = {
  pad: 0,
  read(d, o, bytes) {
    let s = "";
    for (let i = 0; i + 1 < bytes; i += 2) {
      const code = u16le(d, o + i);
      if (code === TERMINATOR || code === 0) break;
      s += code === HALF5["♂"] ? "♂" : code === HALF5["♀"] ? "♀" : String.fromCharCode(code);
    }
    return s;
  },
  write(d, o, bytes, text, maxChars, fill) {
    const wide = isWide(text);
    const codes: number[] = [];
    for (const raw of text) {
      const ch = normalize(raw);
      if (ch.length === 1) codes.push((!wide && HALF5[ch]) || ch.charCodeAt(0));
    }
    writeCodes(d, o, bytes, codes, maxChars, fill);
  },
  clean,
};
