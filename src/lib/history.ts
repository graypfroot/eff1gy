import type { BagSlot, Mon, SaveFile, Trainer } from "./model";

interface Held {
  ref: Mon;
  copy: Mon;
}

interface Snapshot {
  party: Held[];
  boxes: { name: string; slots: (Held | null)[] }[];
  trainer: Trainer;
  pockets: BagSlot[][];
  currentBox: number;
  allClothes: boolean;
  side: unknown;
}

const LISTS = ["moves", "pp", "ppUps", "relearn", "ivs", "evs", "metDate", "eggDate"] as const;

function copyOf(m: Mon): Mon {
  const c = { ...m, x: { ...m.x }, xs: { ...m.xs } };
  for (const k of LISTS) c[k] = [...m[k]];
  return c;
}

function sameRecord(a: Record<string, unknown>, b: Record<string, unknown>) {
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((k) => a[k] === b[k]);
}

function sameMon(a: Mon, b: Mon) {
  for (const k of Object.keys(a) as (keyof Mon)[]) {
    const x = a[k];
    const y = b[k];
    if (x === y) continue;
    if (Array.isArray(x) && Array.isArray(y)) {
      if (x.length !== y.length || x.some((v, i) => v !== y[i])) return false;
    } else if (k === "x" || k === "xs") {
      if (!sameRecord(x as Record<string, unknown>, y as Record<string, unknown>)) return false;
    } else return false;
  }
  return true;
}

function take(save: SaveFile, prev?: Snapshot): Snapshot {
  const known = new Map<Mon, Mon>();
  if (prev) {
    for (const h of prev.party) known.set(h.ref, h.copy);
    for (const b of prev.boxes) for (const h of b.slots) if (h) known.set(h.ref, h.copy);
  }
  const hold = (m: Mon): Held => {
    const old = known.get(m);
    return { ref: m, copy: old && sameMon(old, m) ? old : copyOf(m) };
  };
  return {
    party: save.party.map(hold),
    boxes: save.boxes.map((b) => ({ name: b.name, slots: b.slots.map((m) => (m ? hold(m) : null)) })),
    trainer: { ...save.trainer },
    pockets: save.pockets.map((p) => p.slots.map((s) => ({ ...s }))),
    currentBox: save.currentBox,
    allClothes: save.allClothes,
    side: save.sideState(prev?.side),
  };
}

function restore(save: SaveFile, snap: Snapshot) {
  const revive = (h: Held) => Object.assign(h.ref, copyOf(h.copy));
  save.party = snap.party.map(revive);
  snap.boxes.forEach((b, i) => {
    save.boxes[i].name = b.name;
    save.boxes[i].slots = b.slots.map((h) => (h ? revive(h) : null));
  });
  Object.assign(save.trainer, snap.trainer);
  snap.pockets.forEach((slots, i) => save.pockets[i].slots.splice(0, save.pockets[i].slots.length, ...slots.map((s) => ({ ...s }))));
  save.currentBox = snap.currentBox;
  save.allClothes = snap.allClothes;
  save.setSideState(snap.side);
}

const LIMIT = 100;
const BURST_MS = 600;

export class History {
  private past: Snapshot[] = [];
  private future: Snapshot[] = [];
  private current: Snapshot;
  private last = 0;

  constructor(private save: SaveFile) {
    this.current = take(save);
  }

  record(now = Date.now()) {
    if (now - this.last > BURST_MS || !this.past.length) {
      this.past.push(this.current);
      if (this.past.length > LIMIT) this.past.shift();
    }
    this.current = take(this.save, this.current);
    this.future = [];
    this.last = now;
  }

  get canUndo() {
    return this.past.length > 0;
  }

  get canRedo() {
    return this.future.length > 0;
  }

  undo() {
    const snap = this.past.pop();
    if (!snap) return false;
    this.future.push(this.current);
    this.current = snap;
    this.last = 0;
    restore(this.save, snap);
    return true;
  }

  redo() {
    const snap = this.future.pop();
    if (!snap) return false;
    this.past.push(this.current);
    this.current = snap;
    this.last = 0;
    restore(this.save, snap);
    return true;
  }
}
