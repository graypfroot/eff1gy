export interface Charset {
  terminator: number;
  end?: number;
  decode: Map<number, string>;
  encode: Map<string, number>;
}

function build(terminator: number, entries: [number, string][], end?: number): Charset {
  const decode = new Map(entries);
  const encode = new Map<string, number>();
  for (const [code, ch] of entries) if (!encode.has(ch)) encode.set(ch, code);
  return { terminator, end, decode, encode };
}

function run(start: number, chars: string): [number, string][] {
  return [...chars].map((c, i) => [start + i, c]);
}

export const GB = build(0x50, [
  [0x7f, " "],
  ...run(0x80, "ABCDEFGHIJKLMNOPQRSTUVWXYZ():;[]"),
  ...run(0xa0, "abcdefghijklmnopqrstuvwxyz"),
  ...run(0xc0, "ÄÖÜäöü"),
  [0xe0, "'"],
  [0xe1, "ᴾ"],
  [0xe2, "ᴹ"],
  [0xe3, "-"],
  [0xe6, "?"],
  [0xe7, "!"],
  [0xe8, "."],
  [0xef, "♂"],
  [0xf1, "×"],
  [0xf3, "/"],
  [0xf4, ","],
  [0xf5, "♀"],
  ...run(0xf6, "0123456789"),
], 0x00);

export const GB_JP = build(0x50, [
  ...run(0x05, "ガギグゲゴザジズゼゾダヂヅデド"),
  ...run(0x19, "バビブボ"),
  ...run(0x26, "がぎぐげござじずぜぞだぢづでど"),
  ...run(0x3a, "ばびぶベぼ"),
  ...run(0x40, "パピプポぱぴぷペぽ"),
  ...run(0x6e, "ぃぅ「」『』・⋯ぁぇぉ"),
  [0x7f, "　"],
  ...run(0x80, "アイウエオカキクケコサシスセソタチツテトナニヌネノハヒフホマミムメモヤユヨラルレロワヲンッャュョィ"),
  ...run(0xb1, "あいうえおかきくけこさしすせそたちつてとなにぬねのはひふヘほまみむめもやゆよらリるれろわをんっゃゅょー"),
  ...run(0xe4, "ﾟﾞ？！。ァゥェ"),
  [0xef, "♂"],
  ...run(0xf0, "円×．／ォ♀０１２３４５６７８９"),
], 0x00);
for (const [alias, ch] of [["べ", "ベ"], ["ぺ", "ペ"], ["へ", "ヘ"], ["り", "リ"], [" ", "　"], ["¥", "円"], ["…", "⋯"],
  ...[..."?!./0123456789"].map((c) => [c, String.fromCharCode(c.charCodeAt(0) + 0xfee0)])]) {
  GB_JP.encode.set(alias, GB_JP.encode.get(ch)!);
}

export const GBA = build(0xff, [
  [0x00, " "],
  ...run(0x01, "ÀÁÂÇÈÉÊËÌ"),
  ...run(0x0b, "ÎÏÒÓÔŒÙÚÛÑßàá"),
  ...run(0x19, "çèéêëì"),
  ...run(0x20, "îïòóôœùúûñºª"),
  [0x2d, "&"],
  [0x2e, "+"],
  [0x35, "="],
  [0x36, ";"],
  [0x51, "¿"],
  [0x52, "¡"],
  [0x5a, "Í"],
  [0x5b, "%"],
  [0x5c, "("],
  [0x5d, ")"],
  [0x68, "â"],
  [0x6f, "í"],
  ...run(0xa1, "0123456789"),
  [0xab, "!"],
  [0xac, "?"],
  [0xad, "."],
  [0xae, "-"],
  [0xb0, "…"],
  [0xb1, "“"],
  [0xb2, "”"],
  [0xb3, "‘"],
  [0xb4, "'"],
  [0xb5, "♂"],
  [0xb6, "♀"],
  [0xb8, ","],
  [0xba, "/"],
  ...run(0xbb, "ABCDEFGHIJKLMNOPQRSTUVWXYZ"),
  ...run(0xd5, "abcdefghijklmnopqrstuvwxyz"),
  [0xf0, ":"],
  ...run(0xf1, "ÄÖÜäöü"),
]);

const KANA = "あいうえおかきくけこさしすせそたちつてとなにぬねのはひふへほまみむめもやゆよらりるれろわをんぁぃぅぇぉゃゅょがぎぐげござじずぜぞだぢづでどばびぶべぼぱぴぷぺぽっ";
const toKatakana = (s: string) => [...s].map((c) => String.fromCharCode(c.charCodeAt(0) + 0x60)).join("");

export const GBA_JP = build(0xff, [
  [0x00, "　"],
  ...run(0x01, KANA),
  ...run(0x51, toKatakana(KANA)),
  ...run(0xa1, "０１２３４５６７８９！？。ー・‥『』「」♂♀円．×／"),
  ...run(0xbb, "ＡＢＣＤＥＦＧＨＩＪＫＬＭＮＯＰＱＲＳＴＵＶＷＸＹＺ"),
  ...run(0xd5, "ａｂｃｄｅｆｇｈｉｊｋｌｍｎｏｐｑｒｓｔｕｖｗｘｙｚ►："),
  ...run(0xf1, "ÄÖÜäöü"),
]);
for (const [code, ch] of GBA_JP.decode) {
  const half = ch.charCodeAt(0) >= 0xff01 && ch.charCodeAt(0) <= 0xff5e ? String.fromCharCode(ch.charCodeAt(0) - 0xfee0) : ch === "　" ? " " : "";
  if (half && !GBA_JP.encode.has(half)) GBA_JP.encode.set(half, code);
}

export function decodeText(cs: Charset, d: Uint8Array, o: number, len: number) {
  let s = "";
  for (let i = 0; i < len; i++) {
    const b = d[o + i];
    if (b === cs.terminator || b === cs.end) break;
    s += cs.decode.get(b) ?? "?";
  }
  return s;
}

export function encodeText(cs: Charset, text: string, len: number, maxChars = len) {
  const out = new Uint8Array(len).fill(cs.terminator);
  let n = 0;
  for (const ch of text) {
    if (n >= maxChars) break;
    const code = cs.encode.get(ch) ?? cs.encode.get(ch === "’" ? "'" : "");
    if (code !== undefined) out[n++] = code;
  }
  return out;
}

export function sanitize(cs: Charset, text: string, maxChars: number) {
  let s = "";
  for (const ch of text) {
    if ([...s].length >= maxChars) break;
    if (cs.encode.has(ch)) s += ch;
  }
  return s;
}
