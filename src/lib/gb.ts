import { bcd, clamp, padded, rand32, same, u16be, u24be, w16be, w24be, wbcd } from "./bytes";
import { DATA, type GenData } from "./data";
import { family } from "./encounters";
import { newMon, SaveFile, type Box, type Feature, type Gender, type Loc, type Mon, type Pocket } from "./model";
import { decodeText, encodeText, GB, GB_JP, sanitize, type Charset } from "./text";
import type { GameEvents, RawBlock } from "./model";

interface Region { cs: Charset; name: number; perBox: number; nick: number; ot: number; lang: number }

const INTL: Region = { cs: GB, name: 11, perBox: 20, nick: 10, ot: 7, lang: 2 };
const JPN: Region = { cs: GB_JP, name: 6, perBox: 30, nick: 5, ot: 5, lang: 1 };

const listSize = (r: Region, size: number) => 1 + r.perBox + 1 + r.perBox * (size + r.name * 2);

const SPECIES_JP = `
  フシギダネ フシギソウ フシギバナ ヒトカゲ リザード リザードン ゼニガメ カメール カメックス キャタピー トランセル バタフリー ビードル コクーン スピアー ポッポ
  ピジョン ピジョット コラッタ ラッタ オニスズメ オニドリル アーボ アーボック ピカチュウ ライチュウ サンド サンドパン ニドラン♀ ニドリーナ ニドクイン ニドラン♂
  ニドリーノ ニドキング ピッピ ピクシー ロコン キュウコン プリン プクリン ズバット ゴルバット ナゾノクサ クサイハナ ラフレシア パラス パラセクト コンパン
  モルフォン ディグダ ダグトリオ ニャース ペルシアン コダック ゴルダック マンキー オコリザル ガーディ ウインディ ニョロモ ニョロゾ ニョロボン ケーシィ ユンゲラー
  フーディン ワンリキー ゴーリキー カイリキー マダツボミ ウツドン ウツボット メノクラゲ ドククラゲ イシツブテ ゴローン ゴローニャ ポニータ ギャロップ ヤドン ヤドラン
  コイル レアコイル カモネギ ドードー ドードリオ パウワウ ジュゴン ベトベター ベトベトン シェルダー パルシェン ゴース ゴースト ゲンガー イワーク スリープ
  スリーパー クラブ キングラー ビリリダマ マルマイン タマタマ ナッシー カラカラ ガラガラ サワムラー エビワラー ベロリンガ ドガース マタドガス サイホーン サイドン
  ラッキー モンジャラ ガルーラ タッツー シードラ トサキント アズマオウ ヒトデマン スターミー バリヤード ストライク ルージュラ エレブー ブーバー カイロス ケンタロス
  コイキング ギャラドス ラプラス メタモン イーブイ シャワーズ サンダース ブースター ポリゴン オムナイト オムスター カブト カブトプス プテラ カビゴン フリーザー
  サンダー ファイヤー ミニリュウ ハクリュー カイリュー ミュウツー ミュウ チコリータ ベイリーフ メガニウム ヒノアラシ マグマラシ バクフーン ワニノコ アリゲイツ オーダイル
  オタチ オオタチ ホーホー ヨルノズク レディバ レディアン イトマル アリアドス クロバット チョンチー ランターン ピチュー ピィ ププリン トゲピー トゲチック
  ネイティ ネイティオ メリープ モココ デンリュウ キレイハナ マリル マリルリ ウソッキー ニョロトノ ハネッコ ポポッコ ワタッコ エイパム ヒマナッツ キマワリ
  ヤンヤンマ ウパー ヌオー エーフィ ブラッキー ヤミカラス ヤドキング ムウマ アンノーン ソーナンス キリンリキ クヌギダマ フォレトス ノコッチ グライガー ハガネール
  ブルー グランブル ハリーセン ハッサム ツボツボ ヘラクロス ニューラ ヒメグマ リングマ マグマッグ マグカルゴ ウリムー イノムー サニーゴ テッポウオ オクタン
  デリバード マンタイン エアームド デルビル ヘルガー キングドラ ゴマゾウ ドンファン ポリゴン２ オドシシ ドーブル バルキー カポエラー ムチュール エレキッド ブビィ
  ミルタンク ハピナス ライコウ エンテイ スイクン ヨーギラス サナギラス バンギラス ルギア ホウオウ セレビィ
`.trim().split(/\s+/);

const TYPE_ID: Record<string, number> = {
  Normal: 0, Fighting: 1, Flying: 2, Poison: 3, Ground: 4, Rock: 5, Bug: 7, Ghost: 8,
  Fire: 20, Water: 21, Grass: 22, Electric: 23, Psychic: 24, Ice: 25, Dragon: 26,
};

function gbStat(base: number, dv: number, statExp: number, level: number, hp: boolean) {
  const e = Math.min(255, Math.ceil(Math.sqrt(statExp)));
  const core = Math.floor((((base + dv) * 2 + Math.floor(e / 4)) * level) / 100);
  return hp ? core + level + 10 : core + 5;
}

export function statsGB(d: GenData, m: Mon): number[] {
  const info = d.species[m.species];
  if (!info) return [0, 0, 0, 0, 0, 0];
  return info.s.map((base, i) => gbStat(base, m.ivs[i], m.evs[i], m.level, i === 0));
}

function fixDVs(m: Mon) {
  const [, atk, def, spe, spc] = m.ivs;
  m.ivs[0] = ((atk & 1) << 3) | ((def & 1) << 2) | ((spe & 1) << 1) | (spc & 1);
  m.ivs[5] = spc;
  m.evs[5] = m.evs[4];
}

function readDVs(m: Mon, dv: number) {
  m.ivs = [0, (dv >> 12) & 15, (dv >> 8) & 15, (dv >> 4) & 15, dv & 15, 0];
  fixDVs(m);
}

const dv16 = (m: Mon) => ((m.ivs[1] & 15) << 12) | ((m.ivs[2] & 15) << 8) | ((m.ivs[3] & 15) << 4) | (m.ivs[4] & 15);

type Decode = (struct: Uint8Array, party: boolean, listSpecies: number) => Mon;
type Pack = (m: Mon, party: boolean) => { struct: Uint8Array; listSpecies: number };

function readList(d: Uint8Array, ofs: number, capacity: number, size: number, party: boolean, decode: Decode, r: Region,
  count = Math.min(capacity, d[ofs])): Mon[] {
  const structs = ofs + 1 + capacity + 1;
  const ots = structs + capacity * size;
  const nicks = ots + capacity * r.name;
  const out: Mon[] = [];
  for (let i = 0; i < count; i++) {
    const m = decode(d.slice(structs + i * size, structs + (i + 1) * size), party, d[ofs + 1 + i]);
    m.language = r.lang;
    m.rawOt = d.slice(ots + i * r.name, ots + (i + 1) * r.name);
    m.rawNick = d.slice(nicks + i * r.name, nicks + (i + 1) * r.name);
    if (!m.bad) {
      m.otName = decodeText(r.cs, m.rawOt, 0, r.name);
      m.nickname = decodeText(r.cs, m.rawNick, 0, r.name);
    }
    out.push(m);
  }
  return out;
}

function nameBytes(text: string, raw: Uint8Array | null, max: number, r: Region) {
  if (raw?.length === r.name && decodeText(r.cs, raw, 0, r.name) === text) return raw;
  return encodeText(r.cs, text, r.name, max);
}

function writeList(d: Uint8Array, ofs: number, capacity: number, size: number, party: boolean, mons: Mon[],
  pack: Pack, r: Region) {
  const structs = ofs + 1 + capacity + 1;
  const ots = structs + capacity * size;
  const nicks = ots + capacity * r.name;
  d[ofs] = mons.length;
  mons.forEach((m, i) => {
    const p = pack(m, party);
    d[ofs + 1 + i] = p.listSpecies;
    d.set(p.struct, structs + i * size);
    d.set(nameBytes(m.otName, m.rawOt, r.ot, r), ots + i * r.name);
    d.set(nameBytes(m.nickname, m.rawNick, r.nick, r), nicks + i * r.name);
  });
  d[ofs + 1 + mons.length] = 0xff;
}

function resize(raw: Uint8Array, size: number) {
  const out = new Uint8Array(size);
  out.set(raw.subarray(0, Math.min(size, raw.length)));
  return out;
}

function readPairs(d: Uint8Array, ofs: number, capacity: number) {
  const count = Math.min(capacity, d[ofs]);
  return Array.from({ length: capacity }, (_, i) =>
    i < count ? { item: d[ofs + 1 + i * 2], qty: d[ofs + 2 + i * 2] } : { item: 0, qty: 0 });
}

function writePairs(d: Uint8Array, ofs: number, slots: { item: number; qty: number }[]) {
  const filled = slots.filter((s) => s.item && s.qty);
  d[ofs] = filled.length;
  filled.forEach((s, i) => {
    d[ofs + 1 + i * 2] = s.item;
    d[ofs + 2 + i * 2] = s.qty;
  });
  d[ofs + 1 + filled.length * 2] = 0xff;
}

function monFile(m: Mon, size: number, pack: Pack, r: Region) {
  const out = new Uint8Array(3 + size + r.name * 2);
  writeList(out, 0, 1, size, true, [m], pack, r);
  return out;
}

function monFromFile(bytes: Uint8Array, size: number, decode: Decode, r: Region): Mon | null {
  if (bytes.length !== 3 + size + r.name * 2 || bytes[0] !== 1 || bytes[2] !== 0xff) return null;
  const m = readList(bytes, 0, 1, size, true, decode, r)[0];
  if (!m || m.bad) return null;
  m.dirty = true;
  return m;
}

function setBit(d: Uint8Array, ofs: number, bit: number) {
  d[ofs + (bit >> 3)] |= 1 << (bit & 7);
}

const listSame = (now: (Mon | null)[], then: (Mon | null)[]) =>
  now.length === then.length && now.every((m, i) => m === then[i] && !m?.dirty);

const compact = (slots: (Mon | null)[]) => slots.filter((m): m is Mon => m !== null);

function toSlots(mons: Mon[], perBox: number) {
  const slots: (Mon | null)[] = [...mons];
  while (slots.length < perBox) slots.push(null);
  return slots;
}

abstract class SaveGB extends SaveFile {
  nickLen = INTL.nick;
  otLen = INTL.ot;
  protected r = INTL;
  readonly maxMoney = 999999;
  readonly maxCoins = 9999;
  override readonly maxIv = 15;
  override readonly maxEv = 65535;
  override readonly evLimit = 0;
  protected file: Uint8Array;
  protected loadedParty: Mon[] = [];
  protected loadedBoxes: (Mon | null)[][] = [];
  protected loadedName = "";
  protected pending = new Map<number, number>();

  protected gbEvents(key: "red" | "yellow" | "gold" | "crystal", flagsAt: number, badges: [at: number, names: string[]][]) {
    return import("../data/gb-flags.json").then((mod): GameEvents => {
      const d = (mod.default as unknown as Record<string, { count: number; flags: [number, string][] }>)[key];
      const read = (o: number) => this.pending.get(o) ?? this.file[o];
      const BADGE = 0x10000;
      const pseudo = badges.flatMap(([at, names], g) => names.map((n, b) => ({ id: BADGE + g * 8 + b, name: `BADGE_${n}`, at, b })));
      const bit = (id: number) => {
        const p = pseudo.find((x) => x.id === id);
        return p ? { o: p.at, b: p.b } : { o: flagsAt + (id >> 3), b: id & 7 };
      };
      return {
        flags: [...pseudo.map(({ id, name }) => ({ id, name })), ...d.flags.map(([id, name]) => ({ id, name }))],
        vars: [],
        flag: (id) => ((read(bit(id).o) >> bit(id).b) & 1) === 1,
        setFlag: (id, on) => {
          const { o, b } = bit(id);
          this.pending.set(o, on ? read(o) | (1 << b) : read(o) & ~(1 << b) & 0xff);
        },
        getVar: () => 0,
        setVar: () => {},
      };
    });
  }

  override sideState(prev?: unknown) {
    const was = prev as Map<number, number> | undefined;
    const kept = was?.size === this.pending.size && [...this.pending].every(([o, v]) => was.get(o) === v);
    return kept ? was : new Map(this.pending);
  }

  override setSideState(state: unknown) {
    this.pending = new Map(state as Map<number, number>);
  }

  protected loadedPockets: string[] = [];

  constructor(file: Uint8Array) {
    super();
    this.file = file.slice();
  }

  protected setRegion(r: Region) {
    this.r = r;
    this.nickLen = r.nick;
    this.otLen = r.ot;
  }

  protected snapshot() {
    this.loadedParty = [...this.party];
    this.loadedBoxes = this.boxes.map((b) => [...b.slots]);
    this.loadedName = this.trainer.name;
    this.loadedPockets = this.pockets.map((p) => JSON.stringify(p.slots));
  }

  protected fresh(): Mon[] {
    const old = new Set<Mon | null>([...this.loadedParty, ...this.loadedBoxes.flat()]);
    return [...this.all()].map(([m]) => m).filter((m) => !m.bad && !m.isEgg && (m.dirty || !old.has(m)));
  }

  protected pocketChanged(i: number) {
    return JSON.stringify(this.pockets[i].slots) !== this.loadedPockets[i];
  }

  protected baseBlank(): Mon {
    const m = newMon();
    m.species = 1;
    m.language = this.r.lang;
    m.nickname = this.defaultName(1);
    m.otName = this.trainer.name;
    m.tid = this.trainer.tid;
    m.level = 5;
    m.exp = this.data.exp[this.data.species[1]!.x][5];
    const r = rand32();
    m.ivs = [0, r & 15, (r >> 4) & 15, (r >> 8) & 15, (r >> 12) & 15, 0];
    fixDVs(m);
    this.setMove(m, 0, 33);
    return m;
  }

  override set(loc: Loc, m: Mon | null) {
    if (m && m.language !== this.r.lang && !m.bad) {
      m.nickname = m.isEgg ? (this.r === JPN ? "タマゴ" : "EGG") : this.cleanText(m.nickname, this.nickLen) || this.defaultName(m.species);
      m.otName = this.cleanText(m.otName, this.otLen) || this.trainer.name;
      m.rawNick = m.rawOt = null;
      m.language = this.r.lang;
      m.dirty = true;
    }
    super.set(loc, m);
    if (loc.box >= 0) this.boxes[loc.box].slots = toSlots(compact(this.boxes[loc.box].slots), this.r.perBox);
  }

  override defaultName(species: number) {
    return this.r === JPN ? SPECIES_JP[species - 1] ?? "" : super.defaultName(species);
  }

  stats = (m: Mon) => statsGB(this.data, m);
  cleanText = (s: string, max: number) => sanitize(this.r.cs, s, max);

  override fixup(m: Mon) {
    fixDVs(m);
  }
}

const D1 = DATA[1];
const BOX1 = 33;
const PARTY1 = 44;

interface Offsets1 {
  r: Region; boxes: number;
  caught: number; seen: number; name: number; items: number; money: number; tid: number; pika: number; pcItems: number;
  boxIndex: number; coins: number; starter: number; time: number; party: number; box: number; sum: number;
}

const O1: Offsets1 = {
  r: INTL, boxes: 12, caught: 0x25a3, seen: 0x25b6,
  name: 0x2598, items: 0x25c9, money: 0x25f3, tid: 0x2605, pika: 0x271c, pcItems: 0x27e6,
  boxIndex: 0x284c, coins: 0x2850, starter: 0x29c3, time: 0x2ced, party: 0x2f2c, box: 0x30c0, sum: 0x3523,
};

const O1_JP: Offsets1 = {
  r: JPN, boxes: 8, caught: 0x259e, seen: 0x25b1,
  name: 0x2598, items: 0x25c4, money: 0x25ee, tid: 0x25fb, pika: 0x2712, pcItems: 0x27dc,
  boxIndex: 0x2842, coins: 0x2846, starter: 0x29b9, time: 0x2ca0, party: 0x2ed5, box: 0x302d, sum: 0x3594,
};

function bankOfs1(O: Offsets1, box: number) {
  const half = O.boxes / 2;
  const list = listSize(O.r, BOX1);
  return box < half ? 0x4000 + box * list : 0x6000 + (box - half) * list;
}

function sum8(d: Uint8Array, from: number, to: number) {
  let s = 0;
  for (let i = from; i < to; i++) s = (s + d[i]) & 0xff;
  return ~s & 0xff;
}

const decode1: Decode = (raw, party) => {
  const m = newMon();
  m.raw = raw;
  m.rawParty = party;
  m.dirty = false;
  const species = D1.toNational.get(raw[0]);
  if (!species) {
    m.bad = true;
    return m;
  }
  m.species = species;
  m.level = clamp(party ? raw[0x21] : raw[3], 1, 100);
  m.status = raw[4];
  for (let i = 0; i < 4; i++) {
    m.moves[i] = raw[8 + i];
    m.pp[i] = raw[0x1d + i] & 0x3f;
    m.ppUps[i] = raw[0x1d + i] >> 6;
  }
  m.tid = u16be(raw, 0xc);
  m.exp = u24be(raw, 0xe);
  for (let i = 0; i < 5; i++) m.evs[i] = u16be(raw, 0x11 + i * 2);
  readDVs(m, u16be(raw, 0x1b));
  const hp = u16be(raw, 1);
  m.hp = hp === statsGB(D1, m)[0] ? -1 : hp;
  return m;
};

const pack1: Pack = (m, party) => {
  const size = party ? PARTY1 : BOX1;
  if (m.raw && m.bad) return { struct: resize(m.raw, size), listSpecies: m.raw[0] };
  const internal = D1.toInternal.get(m.species) ?? 0;
  if (m.raw && !m.dirty && m.rawParty === party) return { struct: m.raw, listSpecies: internal };

  const out = new Uint8Array(size);
  if (m.raw) out.set(m.raw.subarray(0, BOX1));
  const info = D1.species[m.species]!;
  if (!m.raw || m.raw[0] !== internal) {
    out[5] = TYPE_ID[info.t[0]] ?? 0;
    out[6] = TYPE_ID[info.t[1] ?? info.t[0]] ?? 0;
    // it keeps the catch rate of what it was when it got caught
    // a cocoon was most likely caught as one, it would know more moves otherwise
    out[7] = m.species === 11 || m.species === 14 ? info.c : D1.species[family(m.species).filter((sp) => sp <= 151).at(-1)!]?.c ?? info.c;
  }
  const s = statsGB(D1, m);
  out[0] = internal;
  w16be(out, 1, m.hp < 0 ? s[0] : Math.min(m.hp, s[0]));
  out[3] = m.level;
  out[4] = m.status;
  for (let i = 0; i < 4; i++) {
    out[8 + i] = m.moves[i];
    out[0x1d + i] = (m.pp[i] & 0x3f) | ((m.ppUps[i] & 3) << 6);
  }
  w16be(out, 0xc, m.tid);
  w24be(out, 0xe, m.exp);
  for (let i = 0; i < 5; i++) w16be(out, 0x11 + i * 2, m.evs[i]);
  w16be(out, 0x1b, dv16(m));
  if (party) {
    out[0x21] = m.level;
    for (let i = 0; i < 5; i++) w16be(out, 0x22 + i * 2, s[i]);
  }
  return { struct: out, listSpecies: internal };
};

const listOk = (d: Uint8Array, ofs: number, max: number) => d[ofs] <= max && d[ofs + 1 + d[ofs]] === 0xff;

// a broken box list still holds pokemon, so keep whatever the count or the end marker points at
function boxCount(d: Uint8Array, ofs: number, max: number) {
  const end = d.subarray(ofs + 1, ofs + 2 + max).indexOf(0xff);
  const n = Math.max(d[ofs] <= max ? d[ofs] : -1, end);
  return n < 0 ? max : n;
}

const gbSize = (file: Uint8Array) => (file.length >= 0x8000 && file.length <= 0x8000 + 0x40) || padded(file, 0x8000);

const offsets1 = (file: Uint8Array) =>
  [O1_JP, O1].find((O) => listOk(file, O.party, 6) && listOk(file, O.box, O.r.perBox)) ?? null;

export const isGen1 = (file: Uint8Array) => gbSize(file) && offsets1(file) !== null;

export class SaveGen1 extends SaveGB {
  readonly gen = 1;
  readonly data = D1;
  readonly boxNameLen = 0;
  readonly features: ReadonlySet<Feature> = new Set<Feature>(["coins", "gbStats"]);
  override readonly monExt = "pk1";
  readonly game: string;
  private O: Offsets1;
  private initialized: boolean;

  constructor(file: Uint8Array) {
    super(file);
    const d = this.file;
    const O = offsets1(d) ?? O1;
    const r = O.r;
    this.O = O;
    this.setRegion(r);
    const yellow = d[O.starter] !== 0 ? d[O.starter] === 0x54 : d[O.pika] !== 0;
    this.game = (yellow ? "Yellow" : r === JPN ? "Red / Green / Blue" : "Red / Blue") + (r === JPN ? " (JP)" : "");
    this.checks = [{ name: "Main", ok: d[O.sum] === sum8(d, O.name, O.sum) }];
    this.trainer = {
      name: decodeText(r.cs, d, O.name, r.name), tid: u16be(d, O.tid), sid: 0, gender: 0,
      money: bcd(d, O.money, 3), coins: bcd(d, O.coins, 2),
      hours: d[O.time], minutes: d[O.time + 2], seconds: d[O.time + 3],
    };
    this.party = readList(d, O.party, 6, PARTY1, true, decode1, r);
    this.currentBox = clamp(d[O.boxIndex] & 0x7f, 0, O.boxes - 1);
    this.initialized = (d[O.boxIndex] & 0x80) !== 0;
    for (let b = 0; b < O.boxes; b++) {
      const ofs = b === this.currentBox ? O.box : this.initialized ? bankOfs1(O, b) : -1;
      const n = ofs >= 0 ? boxCount(d, ofs, r.perBox) : 0;
      if (n && !listOk(d, ofs, r.perBox)) this.checks.push({ name: `Box ${b + 1}`, ok: false });
      this.boxes.push({ name: `Box ${b + 1}`, slots: toSlots(n ? readList(d, ofs, r.perBox, BOX1, false, decode1, r, n) : [], r.perBox) });
    }
    const items = [...D1.items.keys()].sort((a, b) => a - b);
    this.pockets = [
      { name: "Items", maxQty: 99, items, slots: readPairs(d, O.items, 20) },
      { name: "PC", maxQty: 99, items, slots: readPairs(d, O.pcItems, 50) },
    ];
    this.snapshot();
  }

  export(): Uint8Array {
    const { O, r } = this;
    const d = this.file.slice();
    for (const [o, v] of this.pending) d[o] = v;
    const t = this.trainer;
    if (t.name !== this.loadedName) d.set(encodeText(r.cs, t.name, r.name, r.ot), O.name);
    w16be(d, O.tid, t.tid);
    wbcd(d, O.money, 3, t.money);
    wbcd(d, O.coins, 2, t.coins);
    d[O.time] = Math.min(255, t.hours);
    d[O.time + 2] = t.minutes;
    d[O.time + 3] = t.seconds;
    if (this.pocketChanged(0)) writePairs(d, O.items, this.pockets[0].slots);
    if (this.pocketChanged(1)) writePairs(d, O.pcItems, this.pockets[1].slots);

    for (const m of this.fresh()) {
      setBit(d, O.caught, m.species - 1);
      setBit(d, O.seen, m.species - 1);
    }
    if (!listSame(this.party, this.loadedParty)) writeList(d, O.party, 6, PARTY1, true, this.party, pack1, r);

    const changed = this.boxes.map((b, i) => !listSame(b.slots, this.loadedBoxes[i]));
    const cur = this.currentBox;
    const others = changed.some((c, i) => c && i !== cur);
    const init = this.initialized || others;
    let banks = false;
    this.boxes.forEach((box, b) => {
      const mons = compact(box.slots);
      if (b === cur && changed[b]) writeList(d, O.box, r.perBox, BOX1, false, mons, pack1, r);
      if (init && (changed[b] || !this.initialized)) {
        writeList(d, bankOfs1(O, b), r.perBox, BOX1, false, mons, pack1, r);
        banks = true;
      }
    });
    d[O.boxIndex] = (init ? 0x80 : 0) | cur;
    return this.seal(d, banks);
  }

  private seal(d: Uint8Array, banks: boolean) {
    const { O, r } = this;
    if (banks) {
      const list = listSize(r, BOX1);
      const half = O.boxes / 2;
      for (const base of [0x4000, 0x6000]) {
        const end = base + list * half;
        d[end] = sum8(d, base, end);
        if (r === INTL) for (let i = 0; i < half; i++) d[end + 1 + i] = sum8(d, base + i * list, base + (i + 1) * list);
      }
    }
    d[O.sum] = sum8(d, O.name, O.sum);
    return d;
  }

  private raw: Uint8Array | null = null;

  override rawBlocks(): RawBlock[] {
    return [{ id: "save", label: "Save data", kind: "SRAM", data: (this.raw ??= this.file.slice()) }];
  }

  override packRaw() {
    const d = (this.raw ?? this.file).slice();
    return this.seal(d, !same(d.subarray(0x4000, 0x8000), this.file.subarray(0x4000, 0x8000)));
  }

  override hasEvents() {
    return true;
  }

  override events() {
    const jp = this.r === JPN;
    return this.gbEvents(/Yellow/.test(this.game) ? "yellow" : "red", jp ? 0x29e9 : 0x29f3,
      [[this.O.money + (jp ? 10 : 15), ["BOULDER", "CASCADE", "THUNDER", "RAINBOW", "SOUL", "MARSH", "VOLCANO", "EARTH"]]]);
  }

  override exportMon(m: Mon) {
    return m.bad ? null : monFile(m, PARTY1, pack1, this.r);
  }

  override importMon(bytes: Uint8Array) {
    return monFromFile(bytes, PARTY1, decode1, this.r);
  }

  blank = () => this.baseBlank();
  gender = (): Gender => "-";
  isShiny = () => false;
  setShiny() {}
}

const D2 = DATA[2];
const BOX2 = 32;
const PARTY2 = 48;
const EGG = 0xfd;

interface Offsets2 {
  game: string; r: Region; boxes: number; split: number;
  caught: number; seen: number;
  time: number; money: number; boxIndex: number; boxNames: number; party: number; box: number;
  gender: number; sumEnd: number; sum1: number; sum2: number;
  tmhm: number; items: number; key: number; balls: number; pc: number;
  backup: [from: number, to: number, dest: number][];
}

const GS: Offsets2 = {
  game: "Gold / Silver", r: INTL, boxes: 14, split: 7, caught: 0x2a4c, seen: 0x2a6c,
  time: 0x2053, money: 0x23db, boxIndex: 0x2724, boxNames: 0x2727, party: 0x288a, box: 0x2d6c,
  gender: -1, sumEnd: 0x2d68, sum1: 0x2d69, sum2: 0x7e6d,
  tmhm: 0x23e6, items: 0x241f, key: 0x2449, balls: 0x2464, pc: 0x247e,
  backup: [[0x2009, 0x222f, 0x15c7], [0x222f, 0x23d9, 0x3d96], [0x23d9, 0x2856, 0x0c6b],
    [0x2856, 0x288a, 0x7e39], [0x288a, 0x2d69, 0x10e8]],
};

const CRYSTAL: Offsets2 = {
  game: "Crystal", r: INTL, boxes: 14, split: 7, caught: 0x2a27, seen: 0x2a47,
  time: 0x2052, money: 0x23dc, boxIndex: 0x2700, boxNames: 0x2703, party: 0x2865, box: 0x2d10,
  gender: 0x3e3d, sumEnd: 0x2b82, sum1: 0x2d0d, sum2: 0x1f0d,
  tmhm: 0x23e7, items: 0x2420, key: 0x244a, balls: 0x2465, pc: 0x247f,
  backup: [[0x2009, 0x2009 + 0xb7a, 0x1209]],
};

const GS_JP: Offsets2 = {
  game: "Gold / Silver (JP)", r: JPN, boxes: 9, split: 6, caught: 0x29ce, seen: 0x29ee,
  time: 0x2034, money: 0x23bc, boxIndex: 0x2705, boxNames: 0x2708, party: 0x283e, box: 0x2d10,
  gender: -1, sumEnd: 0x2c8b, sum1: 0x2d0d, sum2: 0x7f0d,
  tmhm: 0x23c7, items: 0x2400, key: 0x242a, balls: 0x2445, pc: 0x245f,
  backup: [[0x2009, 0x2009 + 0xc83, 0x7209]],
};

const CRYSTAL_JP: Offsets2 = {
  game: "Crystal (JP)", r: JPN, boxes: 9, split: 6, caught: 0x29aa, seen: 0x29ca,
  time: 0x2034, money: 0x23be, boxIndex: 0x26e2, boxNames: 0x26e5, party: 0x281a, box: 0x2d10,
  gender: 0x8000, sumEnd: 0x2ae2, sum1: 0x2d0d, sum2: 0x7f0d,
  tmhm: 0x23c9, items: 0x2402, key: 0x242c, balls: 0x2447, pc: 0x2461,
  backup: [[0x2009, 0x2009 + 0xada, 0x7209]],
};

const TID2 = 0x2009;
const NAME2 = 0x200b;
const BALLS2 = new Set([1, 2, 4, 5, 157, 159, 160, 161, 164, 165, 166, 177]);
const KEYS2 = new Set([7, 54, 55, 58, 59, 61, 66, 67, 68, 69, 70, 71, 115, 116, 127, 128, 129, 130, 133, 134, 175, 178]);

function bankOfs2(O: Offsets2, box: number) {
  const stride = listSize(O.r, BOX2) + 2;
  return box < O.split ? 0x4000 + box * stride : 0x6000 + (box - O.split) * stride;
}

function sum16(d: Uint8Array, from: number, to: number) {
  let s = 0;
  for (let i = from; i <= to; i++) s = (s + d[i]) & 0xffff;
  return s;
}

const decode2: Decode = (raw, party, listSpecies) => {
  const m = newMon();
  m.raw = raw;
  m.rawParty = party;
  m.dirty = false;
  if (raw[0] < 1 || raw[0] > D2.maxSpecies) {
    m.bad = true;
    return m;
  }
  m.species = raw[0];
  m.isEgg = listSpecies === EGG;
  m.item = raw[1];
  for (let i = 0; i < 4; i++) {
    m.moves[i] = raw[2 + i];
    m.pp[i] = raw[0x17 + i] & 0x3f;
    m.ppUps[i] = raw[0x17 + i] >> 6;
  }
  m.tid = u16be(raw, 6);
  m.exp = u24be(raw, 8);
  for (let i = 0; i < 5; i++) m.evs[i] = u16be(raw, 0xb + i * 2);
  readDVs(m, u16be(raw, 0x15));
  m.friendship = raw[0x1b];
  m.pokerus = raw[0x1c];
  m.metLevel = raw[0x1d] & 0x3f;
  if (raw[0x1d] >> 6) m.x.metTime = raw[0x1d] >> 6;
  m.metLocation = raw[0x1e] & 0x7f;
  m.otGender = raw[0x1e] >> 7;
  m.level = clamp(raw[0x1f], 1, 100);
  if (party) {
    m.status = raw[0x20];
    const hp = u16be(raw, 0x22);
    m.hp = hp === u16be(raw, 0x24) ? -1 : hp;
  }
  return m;
};

const pack2: Pack = (m, party) => {
  const size = party ? PARTY2 : BOX2;
  if (m.raw && m.bad) return { struct: resize(m.raw, size), listSpecies: m.raw[0] };
  const listSpecies = m.isEgg ? EGG : m.species;
  if (m.raw && !m.dirty && m.rawParty === party) return { struct: m.raw, listSpecies };

  const out = new Uint8Array(size);
  if (m.raw) out.set(m.raw.subarray(0, BOX2));
  out[0] = m.species;
  out[1] = m.item;
  for (let i = 0; i < 4; i++) {
    out[2 + i] = m.moves[i];
    out[0x17 + i] = (m.pp[i] & 0x3f) | ((m.ppUps[i] & 3) << 6);
  }
  w16be(out, 6, m.tid);
  w24be(out, 8, m.exp);
  for (let i = 0; i < 5; i++) w16be(out, 0xb + i * 2, m.evs[i]);
  w16be(out, 0x15, dv16(m));
  out[0x1b] = m.friendship;
  out[0x1c] = m.pokerus;
  out[0x1d] = ((m.x.metTime ?? 0) & 3) << 6 | (m.metLevel & 0x3f);
  out[0x1e] = ((m.otGender & 1) << 7) | (m.metLocation & 0x7f);
  out[0x1f] = m.level;
  if (party) {
    const s = statsGB(D2, m);
    out[0x20] = m.status;
    out[0x21] = m.raw && m.rawParty ? m.raw[0x21] : 0;
    w16be(out, 0x22, m.hp < 0 ? s[0] : Math.min(m.hp, s[0]));
    for (let i = 0; i < 6; i++) w16be(out, 0x24 + i * 2, s[i]);
  }
  return { struct: out, listSpecies };
};

const offsets2 = (file: Uint8Array) =>
  [GS, CRYSTAL, GS_JP, CRYSTAL_JP].find((O) => listOk(file, O.party, 6) && listOk(file, O.box, O.r.perBox)) ?? null;

export const isGen2 = (file: Uint8Array) => {
  const O = offsets2(file);
  return !!O && (gbSize(file) || (O.r === JPN && file.length === 0x10000));
};

export class SaveGen2 extends SaveGB {
  readonly gen = 2;
  readonly data = D2;
  readonly boxNameLen = 8;
  readonly game: string;
  readonly features: ReadonlySet<Feature>;
  override readonly monExt = "pk2";
  private O: Offsets2;
  private genderOfs: number;
  private loadedBoxNames: string[];

  constructor(file: Uint8Array) {
    super(file);
    const d = this.file;
    const O = offsets2(d);
    if (!O) throw new Error("Not a Generation 2 save");
    const r = O.r;
    this.O = O;
    this.setRegion(r);
    this.game = O.game;
    this.genderOfs = O.gender >= 0 && O.gender < d.length ? O.gender : -1;
    const features: Feature[] = ["item", "friendship", "pokerus", "coins", "gbStats", "egg"];
    if (this.genderOfs >= 0) features.push("trainerGender");
    // only crystal writes down where and when something was caught
    if (/Crystal/.test(O.game)) {
      features.push("met");
      this.lists = { ...this.lists, locations: [...D2.locations].sort((a, b) => a[0] - b[0]) };
    }
    this.features = new Set(features);
    const sum = sum16(d, TID2, O.sumEnd);
    const stored = (o: number) => d[o] | (d[o + 1] << 8);
    this.checks = [{ name: "Main", ok: stored(O.sum1) === sum }];
    this.trainer = {
      name: decodeText(r.cs, d, NAME2, r.name), tid: u16be(d, TID2), sid: 0,
      gender: this.genderOfs >= 0 ? d[this.genderOfs] & 1 : 0,
      money: u24be(d, O.money), coins: u16be(d, O.money + 7),
      hours: u16be(d, O.time), minutes: d[O.time + 2], seconds: d[O.time + 3],
    };
    this.party = readList(d, O.party, 6, PARTY2, true, decode2, r);
    this.currentBox = clamp(d[O.boxIndex] & 0xf, 0, O.boxes - 1);
    for (let b = 0; b < O.boxes; b++) {
      const ofs = bankOfs2(O, b);
      const n = boxCount(d, ofs, r.perBox);
      if (n && !listOk(d, ofs, r.perBox)) this.checks.push({ name: `Box ${b + 1}`, ok: false });
      const mons = n ? readList(d, ofs, r.perBox, BOX2, false, decode2, r, n) : [];
      this.boxes.push({ name: decodeText(r.cs, d, O.boxNames + b * 9, 8), slots: toSlots(mons, r.perBox) } as Box);
    }
    this.loadedBoxNames = this.boxes.map((b) => b.name);

    const named = [...D2.items.keys()].sort((a, b) => a - b);
    const tm = named.filter((id) => id >= 191);
    const labels = [
      ...Array.from({ length: 50 }, (_, i) => `TM${String(i + 1).padStart(2, "0")}`),
      ...Array.from({ length: 7 }, (_, i) => `HM0${i + 1}`),
    ];
    const keyCount = Math.min(25, d[O.key]);
    this.pockets = [
      { name: "Items", maxQty: 99, slots: readPairs(d, O.items, 20),
        items: named.filter((id) => !BALLS2.has(id) && !KEYS2.has(id) && !tm.includes(id)) },
      { name: "Key Items", maxQty: 1, noQty: true, items: named.filter((id) => KEYS2.has(id)),
        slots: Array.from({ length: 25 }, (_, i) => (i < keyCount ? { item: d[O.key + 1 + i], qty: 1 } : { item: 0, qty: 0 })) },
      { name: "Balls", maxQty: 99, slots: readPairs(d, O.balls, 12), items: named.filter((id) => BALLS2.has(id)) },
      { name: "TMs & HMs", maxQty: 99, fixed: true, labels, items: [],
        slots: labels.map((_, i) => ({ item: i + 1, qty: d[O.tmhm + i] })) },
      { name: "PC", maxQty: 99, slots: readPairs(d, O.pc, 50), items: named.filter((id) => !tm.includes(id)) },
    ] satisfies Pocket[];
    this.snapshot();
  }

  export(): Uint8Array {
    const { O, r } = this;
    const d = this.file.slice();
    for (const [o, v] of this.pending) d[o] = v;
    const t = this.trainer;
    if (t.name !== this.loadedName) d.set(encodeText(r.cs, t.name, r.name, r.ot), NAME2);
    w16be(d, TID2, t.tid);
    w24be(d, O.money, t.money);
    w16be(d, O.money + 7, t.coins);
    w16be(d, O.time, t.hours);
    d[O.time + 2] = t.minutes;
    d[O.time + 3] = t.seconds;
    if (this.genderOfs >= 0) d[this.genderOfs] = (d[this.genderOfs] & 0xfe) | (t.gender & 1);

    const [items, key, balls, tmhm, pc] = this.pockets;
    if (this.pocketChanged(0)) writePairs(d, O.items, items.slots);
    if (this.pocketChanged(1)) {
      const filled = key.slots.filter((s) => s.item);
      d[O.key] = filled.length;
      filled.forEach((s, i) => (d[O.key + 1 + i] = s.item));
      d[O.key + 1 + filled.length] = 0xff;
    }
    if (this.pocketChanged(2)) writePairs(d, O.balls, balls.slots);
    if (this.pocketChanged(3)) tmhm.slots.forEach((s, i) => (d[O.tmhm + i] = i < 50 ? s.qty : Math.min(1, s.qty)));
    if (this.pocketChanged(4)) writePairs(d, O.pc, pc.slots);

    for (const m of this.fresh()) {
      setBit(d, O.caught, m.species - 1);
      setBit(d, O.seen, m.species - 1);
    }
    if (!listSame(this.party, this.loadedParty)) writeList(d, O.party, 6, PARTY2, true, this.party, pack2, r);
    d[O.boxIndex] = (d[O.boxIndex] & 0xf0) | this.currentBox;
    this.boxes.forEach((box, b) => {
      if (box.name !== this.loadedBoxNames[b]) d.set(encodeText(r.cs, box.name, 9, 8), O.boxNames + b * 9);
      if (listSame(box.slots, this.loadedBoxes[b])) return;
      const mons = compact(box.slots);
      writeList(d, bankOfs2(O, b), r.perBox, BOX2, false, mons, pack2, r);
      if (b === this.currentBox) writeList(d, O.box, r.perBox, BOX2, false, mons, pack2, r);
    });

    return this.seal(d);
  }

  override reseal() {
    return this.seal(this.file.slice(), true);
  }

  private seal(d: Uint8Array, force = false) {
    const { O } = this;
    if (force || !same(d.subarray(TID2, O.sum1), this.file.subarray(TID2, O.sum1))) {
      const sum = sum16(d, TID2, O.sumEnd);
      for (const o of [O.sum1, O.sum2]) {
        d[o] = sum & 0xff;
        d[o + 1] = sum >> 8;
      }
      for (const [from, to, dest] of O.backup) d.copyWithin(dest, from, to);
    }
    return d;
  }

  private raw: Uint8Array | null = null;

  override rawBlocks(): RawBlock[] {
    return [{ id: "save", label: "Save data", kind: "SRAM", data: (this.raw ??= this.file.slice()) }];
  }

  override packRaw() {
    return this.seal((this.raw ?? this.file).slice());
  }

  override hasEvents() {
    return this.O.r !== JPN;
  }

  override events() {
    const crystal = /Crystal/.test(this.O.game);
    return this.gbEvents(crystal ? "crystal" : "gold", crystal ? 0x2600 : 0x261f, [
      [this.O.money + 9, ["ZEPHYR", "HIVE", "PLAIN", "FOG", "MINERAL", "STORM", "GLACIER", "RISING"]],
      [this.O.money + 10, ["BOULDER", "CASCADE", "THUNDER", "RAINBOW", "SOUL", "MARSH", "VOLCANO", "EARTH"]],
    ]);
  }

  override exportMon(m: Mon) {
    return m.bad ? null : monFile(m, PARTY2, pack2, this.r);
  }

  override importMon(bytes: Uint8Array) {
    return monFromFile(bytes, PARTY2, decode2, this.r);
  }

  blank = () => {
    const m = this.baseBlank();
    m.friendship = 70;
    return m;
  };

  gender = (m: Mon): Gender => {
    const t = D2.species[m.species]?.g ?? 255;
    if (t === 255) return "-";
    if (t === 254) return "F";
    if (t === 0) return "M";
    return m.ivs[1] > t >> 4 ? "M" : "F";
  };

  isShiny = (m: Mon) => m.ivs[2] === 10 && m.ivs[3] === 10 && m.ivs[4] === 10 && (m.ivs[1] & 2) !== 0;

  setShiny(m: Mon, shiny: boolean) {
    if (shiny) {
      m.ivs[1] |= 2;
      m.ivs[2] = m.ivs[3] = m.ivs[4] = 10;
    } else if (this.isShiny(m)) {
      m.ivs[1] &= ~2;
    }
    fixDVs(m);
    m.dirty = true;
  }
}

export function restore2(file: Uint8Array): Uint8Array | null {
  if (file.length < 0x8000) return null;
  for (const O of [GS, CRYSTAL, GS_JP, CRYSTAL_JP]) {
    const stored = (o: number, d: Uint8Array) => d[o] | (d[o + 1] << 8);
    if (sum16(file, TID2, O.sumEnd) === stored(O.sum1, file)) continue;
    const out = file.slice();
    for (const [from, to, dest] of O.backup) out.copyWithin(from, dest, dest + (to - from));
    const sum = sum16(out, TID2, O.sumEnd);
    if (sum !== stored(O.sum2, out)) continue;
    out[O.sum1] = sum & 0xff;
    out[O.sum1 + 1] = sum >> 8;
    if (isGen2(out)) return out;
  }
  return null;
}
