import type { Mon, SaveFile } from "./model";
import { setPokerus, type PokerusState } from "./pokerus";

export interface BatchOps {
  maxIvs?: boolean;
  clearEvs?: boolean;
  level?: number;
  friendship?: number;
  shiny?: boolean;
  maxPP?: boolean;
  removeItems?: boolean;
  claim?: boolean;
  pokerus?: PokerusState;
}

export function applyBatch(save: SaveFile, mons: Mon[], ops: BatchOps): number {
  let count = 0;
  const rows = save.has("gbStats") ? [1, 2, 3, 4] : [0, 1, 2, 3, 4, 5];
  for (const m of mons) {
    if (m.bad || m.isEgg) continue;
    const before = JSON.stringify([m.ivs, m.evs, m.level, m.friendship, m.pid, m.pp, m.ppUps, m.item, m.otName, m.tid, m.sid, save.isShiny(m), m.pokerus, m.otGender]);
    if (ops.maxIvs) rows.forEach((i) => (m.ivs[i] = save.maxIv));
    if (ops.clearEvs) m.evs = [0, 0, 0, 0, 0, 0];
    save.fixup(m);
    if (ops.level !== undefined) save.setLevel(m, ops.level);
    if (ops.friendship !== undefined && save.has("friendship")) m.friendship = ops.friendship;
    if (ops.shiny !== undefined && save.gen >= 2 && save.isShiny(m) !== ops.shiny) save.setShiny(m, ops.shiny);
    if (ops.maxPP) m.moves.forEach((move, i) => move && save.setPPUps(m, i, 3));
    if (ops.removeItems && save.has("item")) m.item = 0;
    if (ops.pokerus && save.has("pokerus")) setPokerus(save, m, ops.pokerus);
    if (ops.claim) {
      m.otName = save.trainer.name;
      m.tid = save.trainer.tid;
      if (save.has("sid")) m.sid = save.trainer.sid;
      if (save.has("otGender")) m.otGender = save.trainer.gender;
      const was = JSON.parse(before)[11] as boolean;
      if (ops.shiny === undefined && save.gen >= 3 && save.isShiny(m) !== was) save.setShiny(m, was);
    }
    save.fixup(m);
    const after = JSON.stringify([m.ivs, m.evs, m.level, m.friendship, m.pid, m.pp, m.ppUps, m.item, m.otName, m.tid, m.sid, save.isShiny(m), m.pokerus, m.otGender]);
    if (after !== before) {
      m.dirty = true;
      count++;
    }
  }
  return count;
}
