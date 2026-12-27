import rawRaids from "../data/swsh-raids.json";
import { comesWith, densIn, family, giftMismatch, oneOff, wildThere, type Same } from "./encounters";
import type { Mon, SaveFile } from "./model";

// sword and shield make a wild or raid pokemon out of one seed: ec, pid, ivs and size all fall out of it in order.
// so the numbers either come from a seed or someone typed them in

// 64 bit math in two halves, bigint is way too slow for this
let ah = 0, al = 0, bh = 0, bl = 0;
const KH = 0x82a2b175, KL = 0x229d6a5b;

function start(hi: number, lo: number) {
  ah = hi; al = lo; bh = KH; bl = KL;
}

function next() {
  const out = (al + bl) >>> 0;
  const h = bh ^ ah, l = bl ^ al;
  const th = (ah << 24) | (al >>> 8), tl = (al << 24) | (ah >>> 8);
  ah = th ^ h ^ ((h << 16) | (l >>> 16));
  al = tl ^ l ^ (l << 16);
  bh = (l << 5) | (h >>> 27);
  bl = (h << 5) | (l >>> 27);
  return out;
}

function roll(n: number) {
  const mask = (1 << (32 - Math.clz32(n - 1))) - 1;
  for (;;) {
    const v = next() & mask;
    if (v < n) return v;
  }
}

// the save keeps speed in the middle, the game rolls it last
const ORDER = [0, 1, 2, 4, 5, 3];

// each guaranteed perfect one lands on a random stat first, the rest get rolled after
function rollIvs(perfect: number, out: number[]) {
  out.fill(-1);
  for (let k = 0; k < perfect; ) {
    const i = roll(6);
    if (out[ORDER[i]] < 0) { out[ORDER[i]] = 31; k++; }
  }
  for (const i of ORDER) if (out[i] < 0) out[i] = roll(32);
}

function sameIvs(perfect: number, ivs: number[]) {
  let done = 0;
  for (let k = 0; k < perfect; ) {
    const i = roll(6);
    if (done & (1 << i)) continue;
    if (ivs[ORDER[i]] !== 31) return false;
    done |= 1 << i;
    k++;
  }
  for (let i = 0; i < 6; i++) if (!(done & (1 << i)) && roll(32) !== ivs[ORDER[i]]) return false;
  return true;
}

const size = () => roll(129) + roll(128);
const fitsSize = (m: Mon) => size() === (m.x.height ?? 0) && size() === (m.x.weight ?? 0);
const sparkle = (m: Mon, pid = m.pid) => (m.tid ^ m.sid ^ (pid >>> 16) ^ pid) & 0xffff;
// one that would've been shiny for you but shouldn't be gets a single bit flipped
const samePid = (rolled: number, pid: number) => rolled === pid || (rolled ^ 0x10000000) >>> 0 === pid;

export function wildSeed(m: Mon) {
  const shiny = sparkle(m) < 16;
  for (let perfect = 0; perfect <= 4; perfect++) {
    start(0, (m.ec - KL) >>> 0);
    next();
    const pid = next();
    if (shiny ? (pid & 0xffff) !== (m.pid & 0xffff) : !samePid(pid, m.pid)) return false;
    if (sameIvs(perfect, m.ivs) && fitsSize(m)) return true;
  }
  return false;
}

// half of a raid's seed is right there in the ec. the other half gets worked back from the pid:
// two rolls in, every bit is just a xor of seed bits, so it's 32 equations and some leftovers to try
interface Solver { rows: Uint32Array; pivots: number[]; loose: Uint32Array }
let solver: Solver | null = null;

function solve(): Solver {
  if (solver) return solver;
  const cols: number[] = [];
  for (let i = 0; i < 32; i++) {
    ah = 1 << i; al = bh = bl = 0;
    next(); next();
    cols.push(((al & 0xffff) | (bl << 16)) >>> 0);
  }
  const left = Array.from({ length: 32 }, (_, r) => cols.reduce((v, c, i) => v | (((c >>> r) & 1) << i), 0) >>> 0);
  const right = Array.from({ length: 32 }, (_, r) => (1 << r) >>> 0);
  const pivots: number[] = [];
  for (let c = 0; c < 32; c++) {
    const at = pivots.length;
    const p = left.findIndex((v, k) => k >= at && (v >>> c) & 1);
    if (p < 0) continue;
    [left[at], left[p]] = [left[p], left[at]];
    [right[at], right[p]] = [right[p], right[at]];
    for (let k = 0; k < 32; k++) if (k !== at && (left[k] >>> c) & 1) { left[k] ^= left[at]; right[k] ^= right[at]; }
    pivots.push(c);
  }
  let loose = [0];
  for (let c = 0; c < 32; c++) {
    if (pivots.includes(c)) continue;
    const v = pivots.reduce((z, p, k) => z | (((left[k] >>> c) & 1) << p), 1 << c);
    loose = loose.concat(loose.map((x) => x ^ v));
  }
  return (solver = { rows: Uint32Array.from(right), pivots, loose: Uint32Array.from(loose) });
}

const odd = (v: number) => {
  v ^= v >>> 16; v ^= v >>> 8; v ^= v >>> 4;
  return (0x6996 >>> (v & 15)) & 1;
};

export function raidSeed(m: Mon) {
  const { rows, pivots, loose } = solve();
  const lo = (m.ec - KL) >>> 0;
  start(0, lo);
  next(); next();
  const baseA = al & 0xffff, baseB = bl & 0xffff;
  for (let x = 0; x < 0x10000; x++) {
    const v = (x ^ baseA) | ((((m.pid - x) & 0xffff) ^ baseB) << 16);
    let k = pivots.length;
    while (k < 32 && !odd(v & rows[k])) k++;
    if (k < 32) continue;
    let hi = 0;
    for (k = 0; k < pivots.length; k++) if (odd(v & rows[k])) hi |= 1 << pivots[k];
    for (const z of loose) {
      start(hi ^ z, lo);
      next(); next();
      if (samePid(next(), m.pid) && rest(m)) return true;
    }
  }
  return false;
}

function rest(m: Mon) {
  const from = [ah, al, bh, bl];
  for (let perfect = 1; perfect <= 5; perfect++) {
    [ah, al, bh, bl] = from;
    if (!sameIvs(perfect, m.ivs)) continue;
    const mid = [ah, al, bh, bl];
    // which of these get rolled depends on the den. toxtricity picks from a shorter list of natures
    for (const ability of [0, 2, 3]) for (const gender of [0, 253]) for (const nature of [25, 13, 12]) {
      [ah, al, bh, bl] = mid;
      if (ability) roll(ability);
      if (gender) roll(gender);
      roll(nature);
      if (fitsSize(m)) return true;
    }
  }
  return false;
}

const DEN = 162;
const MAX_LAIR = 244;
// gym missions, legendaries that wait for you and places where you only get gifts
const NOT_THERE = new Set([24, 66, 158, 196, 206, 220, 236, 238, 240, 242]);
// regigigas, spiritomb and keldeo wait for you too, and poipole is a gift that's met in the max lair
const NOT_THEM = new Set([442, 486, 647, 803, 804]);
// these roam around like any other wild one, but always with three perfect ivs
const THREE = new Set([144, 145, 146, 638, 639, 640]);

type Kind = "wild" | "raid" | "either";
function kindOf(save: SaveFile, m: Mon): Kind | null {
  if (save.monExt !== "pk8" || (m.originGame !== 44 && m.originGame !== 45)) return null;
  if (m.isEgg || m.bad || m.fateful || m.eggLocation || m.metLocation >= 30000) return null;
  if (NOT_THERE.has(m.metLocation) || NOT_THEM.has(m.species)) return null;
  if (m.metLocation === DEN || m.metLocation === MAX_LAIR) return "raid";
  if (THREE.has(m.species)) return "wild";
  return densIn(m.originGame).includes(m.metLocation) ? "either" : "wild";
}

// mesprit and cresselia run around in brilliant diamond and shining pearl, and their ec is the seed for everything else
const BIG = (1n << 64n) - 1n;
const mix = (x: bigint) => {
  x = ((x ^ (x >> 30n)) * 0xbf58476d1ce4e5b9n) & BIG;
  x = ((x ^ (x >> 27n)) * 0x94d049bb133111ebn) & BIG;
  return x ^ (x >> 31n);
};
const spin = (x: bigint, k: bigint) => ((x << k) | (x >> (64n - k))) & BIG;

function rollRoamer(ec: number) {
  let a = mix((BigInt(ec) + 0x9e3779b97f4a7c15n) & BIG), b = mix((BigInt(ec) + 0x3c6ef372fe94f82an) & BIG);
  const roll = () => {
    const out = Number(((a + b) & BIG) >> 32n);
    b ^= a;
    a = spin(a, 24n) ^ b ^ ((b << 16n) & BIG);
    b = spin(b, 37n);
    return out;
  };
  roll();
  const pid = roll();
  const ivs = [-1, -1, -1, -1, -1, -1];
  for (let k = 0; k < 3; ) {
    const i = ORDER[roll() % 6];
    if (ivs[i] < 0) { ivs[i] = 31; k++; }
  }
  for (const i of ORDER) if (ivs[i] < 0) ivs[i] = roll() % 32;
  const slot = roll() % 2;
  const rest = [roll(), roll(), roll(), roll(), roll()];
  const big = (k: number) => [(rest[k] % 129) + (rest[k + 1] % 128), (rest[k + 2] % 129) + (rest[k + 3] % 128)];
  // a lead with synchronize picks the nature, and then that roll never happens
  return { pid, ivs, slot, nature: rest[0] % 25, size: big(1), synced: big(0) };
}

const isRoamer = (save: SaveFile, m: Mon) => save.monExt === "pb8" && (m.originGame === 48 || m.originGame === 49) && (m.species === 481 || m.species === 488) && !m.isEgg && !m.bad && !m.fateful && m.metLocation < 30000;

function roamerFits(m: Mon) {
  const r = rollRoamer(m.ec);
  const same = ([h, w]: number[]) => h === m.x.height && w === m.x.weight;
  return (r.pid & 0xffff) === (m.pid & 0xffff) && r.ivs.every((v, i) => v === m.ivs[i]) && (same(r.size) || same(r.synced));
}

function fixRoamer(save: SaveFile, m: Mon, keep: number[] | null) {
  const goal = keep && [...keep], shiny = sparkle(m) < 16, nature = save.nature(m), slot = m.abilityNum === 2 ? 1 : 0;
  let low = Infinity;
  for (let i = 0; i < 40_000 && low > 0; i++) {
    const ec = random();
    const r = rollRoamer(ec);
    if (r.slot !== slot || r.nature !== nature) continue;
    const far = goal ? r.ivs.reduce((n, v, k) => n + Math.abs(v - goal[k]), 0) : 0;
    if (far >= low || (!shiny && sparkle(m, r.pid) < 16)) continue;
    low = far;
    m.ec = ec;
    m.pid = shiny ? (((m.tid ^ m.sid ^ r.pid) << 16) | (r.pid & 0xffff)) >>> 0 : r.pid;
    m.ivs = r.ivs;
    [m.x.height, m.x.weight] = r.size;
  }
}

// gifts and one-offs in z-a come from a seed too. the ones with a few perfect ivs roll them and then get others anyway
const FEMALE: Record<number, number> = { 31: 12, 63: 25, 127: 50, 191: 75, 223: 88 };
function fixGift(save: SaveFile, m: Mon, w: Same, fixedSize: boolean, keep: number[] | null) {
  const ratio = save.info(m)?.g ?? 255, share = w.x === undefined ? FEMALE[ratio] : undefined;
  const nature = save.nature(m), girl = save.gender(m) === "F", shiny = sparkle(m) < 16 && w.s !== 0;
  if (w.a === undefined && m.abilityNum > 2) {
    m.abilityNum = 1;
    m.ability = save.info(m)?.ai?.[0] ?? m.ability;
  }
  const ivs = [0, 0, 0, 0, 0, 0];
  let low = Infinity;
  for (let i = 0; i < 2_000_000 && low > 0; i++) {
    start(random(), random());
    const ec = next(), id = next();
    let pid = next();
    if (((id ^ (id >>> 16) ^ pid ^ (pid >>> 16)) & 0xffff) < 16) continue;
    if (shiny) pid = (((m.tid ^ m.sid ^ pid ^ 1) << 16) | (pid & 0xffff)) >>> 0;
    else if (sparkle(m, pid) < 16) continue;
    if (!w.iv) rollIvs(w.p ?? 0, ivs);
    if (w.a === undefined && 1 << roll(2) !== m.abilityNum) continue;
    if (share !== undefined && roll(100) < share !== girl) continue;
    if (w.n === undefined && roll(25) !== nature) continue;
    const far = !keep || w.iv || w.p ? 0 : ivs.reduce((n, v, k) => n + Math.abs(v - keep[k]), 0);
    if (far >= low) continue;
    low = far;
    m.ec = ec;
    m.pid = pid;
    if (!w.iv && !w.p) m.ivs = [...ivs];
    if (!fixedSize) m.x.scale = size();
  }
}

// tera raids only need 32 bits, so the ec gives away the whole seed
const CRYSTAL = 30024;
const isTera = (save: SaveFile, m: Mon) =>
  save.monExt === "pk9" && (m.originGame === 50 || m.originGame === 51) && m.metLocation === CRYSTAL && !m.eggLocation && !m.isEgg && !m.bad && !m.fateful;

function teraFits(m: Mon) {
  const shiny = sparkle(m) < 16;
  for (let perfect = 0; perfect < 6; perfect++) {
    start(0, (m.ec - KL) >>> 0);
    next(); next();
    const pid = next();
    if (shiny ? (pid & 0xffff) !== (m.pid & 0xffff) : !samePid(pid, m.pid)) return false;
    // the unrivaled ones are all 31s without any rolls
    if (m.ivs.filter((v) => v === 31).length >= 5 || sameIvs(perfect, m.ivs)) return true;
  }
  return false;
}

function fixTera(save: SaveFile, m: Mon, w: Same, fixedSize: boolean) {
  const nature = save.nature(m), ivs = [0, 0, 0, 0, 0, 0];
  for (let i = 0; i < 100_000; i++) {
    start(0, random());
    const ec = next(), id = next(), pid = next();
    if (((id ^ (id >>> 16) ^ pid ^ (pid >>> 16)) & 0xffff) < 16 || sparkle(m, pid) < 16) continue;
    if (!w.iv) rollIvs(w.p ?? 0, ivs);
    if (w.n === undefined && roll(25) !== nature) continue;
    m.ec = ec;
    m.pid = pid;
    m.ivs = w.iv ? [...w.iv] : [...ivs];
    m.x.height = size();
    m.x.weight = size();
    if (!fixedSize) m.x.scale = size();
    return;
  }
}

export function seedIssue(save: SaveFile, m: Mon) {
  if (giftMismatch(save, m)) return true;
  if (isTera(save, m)) return !teraFits(m);
  if (isRoamer(save, m)) return !roamerFits(m);
  const kind = kindOf(save, m);
  if (!kind) return false;
  const shiny = sparkle(m) < 16;
  // the game swaps out half the pid of a shiny raid, so there's nothing left to work back from
  if (shiny && kind !== "wild") return false;
  // gifts come in a plain ball, and so do the ones that join your camp for the curry
  if (kind !== "raid" && m.ball === 4 && !THREE.has(m.species)) return false;
  if (kind !== "raid" && wildSeed(m)) return false;
  return kind === "wild" || !raidSeed(m);
}

// [form, ability, gender, perfect ivs, stars], straight from the dens. ability 2 is always hidden, 3 is never, 4 is anything
type Raid = [form: number, ability: number, gender: number, perfect: number, stars: number];
const RAIDS = rawRaids as unknown as Record<string, Record<string, Raid[]>>;
const STARS = [15, 25, 35, 45, 55];
const random = () => Math.floor(Math.random() * 0x100000000);

// a new seed, as close as it gets to the ivs it had (or the ones someone asked for). null means any will do
export function fixSeed(save: SaveFile, m: Mon, keep: number[] | null = m.ivs, looks = 1_200_000) {
  if (isRoamer(save, m)) return fixRoamer(save, m, keep);
  if (save.monExt === "pa9") {
    const w = oneOff(m);
    if (!w?.g) return;
    comesWith(save, m, w);
    fixGift(save, m, w, m.x.scale === 128, keep && [...keep]);
    return;
  }
  if (isTera(save, m)) {
    const w = oneOff(m);
    if (w?.r) fixTera(save, m, w, m.x.scale === 128);
    return;
  }
  const kind = kindOf(save, m);
  if (!kind) return;
  const raids = family(m.species).flatMap((sp) => (RAIDS[m.originGame]?.[sp] ?? []).map((r) => ({ sp, r })));
  if (kind !== "raid" && m.ball === 4 && !THREE.has(m.species) && !wildThere(m) && !(kind === "either" && raids.length)) return;
  const goal = keep && [...keep];
  const weight = m.evs.map((v) => (v >= 100 ? 3 : 1));
  const far = (ivs: number[]) => (goal ? ivs.reduce((n, v, i) => n + Math.abs(v - goal[i]) * weight[i], 0) : 0);
  const shiny = sparkle(m) < 16;
  const ivs = [0, 0, 0, 0, 0, 0];
  let best: { ec: number; pid: number; ivs: number[]; height: number; weight: number } | null = null;
  let low = Infinity;
  const keepBest = (ec: number, pid: number) => {
    const n = far(ivs);
    if (n >= low) return;
    low = n;
    best = { ec, pid, ivs: [...ivs], height: size(), weight: size() };
  };

  if (kind === "wild" || (kind === "either" && wildThere(m))) {
    for (let i = 0; i < looks && low > 0; i++) {
      start(0, random());
      const ec = next();
      let pid = next();
      if (shiny) pid = (((m.tid ^ m.sid ^ pid) << 16) | (pid & 0xffff)) >>> 0;
      else if (sparkle(m, pid) < 16) continue;
      rollIvs(THREE.has(m.species) ? 3 : 0, ivs);
      keepBest(ec, pid);
    }
  } else {
    const lair = m.metLocation === MAX_LAIR;
    const star = STARS.filter((v) => v <= m.metLevel).length - 1;
    const rows = lair ? [] : raids;
    let slot = m.abilityNum === 4 ? 2 : m.abilityNum === 2 ? 1 : 0;
    const able = ({ r }: { r: Raid }) => (r[1] === 2) === (slot === 2) || r[1] === 4;
    const there = rows.filter(({ sp, r }) => star >= 0 && (r[4] >> star) & 1 && (sp !== m.species || r[0] === m.form));
    // if it's in a den like this, that's the one it was, even if it only comes with its hidden ability
    const own = there.filter((x) => x.sp === m.species);
    if (own.length && !own.some(able)) {
      slot = own[0].r[1] === 2 ? 2 : 0;
      m.abilityNum = 1 << slot;
      m.ability = save.info(m)?.ai?.[slot] ?? m.ability;
    }
    const { sp, r } = own.find(able) ?? there.find(able) ?? there[0] ?? { sp: m.species, r: [m.form, slot === 2 ? 4 : 3, 0, 4, 31] as Raid };
    const hidden = r[1];
    if (sp === 849) return;
    const ratio = save.data.species[sp]?.g ?? 255;
    const picks = !r[2] && ratio > 0 && ratio < 254;
    const gender = save.gender(m);
    const nature = save.nature(m);
    for (let i = 0; i < looks && low > 0; i++) {
      start(random(), random());
      const ec = next();
      const id = next();
      let pid = next();
      if (((id ^ (id >>> 16) ^ pid ^ (pid >>> 16)) & 0xffff) < 16) continue;
      if (shiny) pid = (((m.tid ^ m.sid ^ pid ^ 1) << 16) | (pid & 0xffff)) >>> 0;
      else if (sparkle(m, pid) < 16) continue;
      rollIvs(r[3], ivs);
      // the max lair decides the ability somewhere else
      const got = lair ? slot : hidden === 4 ? roll(3) : hidden === 3 ? roll(2) : 2;
      if (got !== slot && there.some(able)) continue;
      if (picks && (roll(253) + 1 < ratio ? "F" : "M") !== gender) continue;
      if (roll(25) !== nature) continue;
      keepBest(ec, pid);
    }
  }
  if (!best) return;
  const won = best as { ec: number; pid: number; ivs: number[]; height: number; weight: number };
  m.ec = won.ec;
  m.pid = won.pid;
  m.ivs = won.ivs;
  m.x.height = won.height;
  m.x.weight = won.weight;
}
