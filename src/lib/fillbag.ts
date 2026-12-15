import type { Pocket, SaveFile } from "./model";
import { ids } from "./scblock/items";

const APRICORN_BALLS = "492-500";
const GEMS = "548-563,715";
const PLATES = "298-313";

// every one of these is a real id in the game, you just never get to hold it
const NEVER: Record<string, string> = {
  pk1: "8",
  pk2: "177",
  pk3: "5,175",
  pk4: "16,499-500",
  pk5: `5,16,${APRICORN_BALLS},576`,
  pk6: `5,16,${APRICORN_BALLS},576,${GEMS}`,
  pk7: `5,16,103,137,164,166-167,175-183,215,499-500,576,${GEMS}`,
  pk8: `16,${PLATES},500,1291-1578`,
  pb8: `5,16,175-183,${APRICORN_BALLS},576,849,851`,
  pa8: "1785",
  pk9: "16,500,1230,1785,2419-2437,2548,2551-2552",
  pa9: "16",
};

const STORY: Record<string, string> = {
  pk1: "5-6,31,41-43,45,48,63-64,69-74,76-78,196-200",
  pk2: "7,54-55,58-59,61,66-71,115-116,127-130,133-134,175,178",
  pb7: "113,115,121-128,442,632,651,773,872-878",
};

const MEGA_STONES = "656-685,752-764,767-770";
const ONE: Record<string, string> = {
  pk3: "339-346",
  pk4: "420-427",
  pk6: `534-535,${MEGA_STONES}`,
  pk7: `534-535,${MEGA_STONES}`,
  pb7: `${MEGA_STONES},885-896`,
  pk8: "328-419,618-620,690-693,1103-1104,1230",
  pk9: "1103-1104,1777-1779,2311,2313-2327,2329-2333,2348-2384,2395-2400,2406-2408,2417-2418",
  pa9: "534-535",
};

const lists = (table: Record<string, string>) =>
  new Map(Object.entries(table).map(([ext, list]) => [ext, new Set(ids(list))]));
const never = lists(NEVER);
const story = lists(STORY);
const one = lists(ONE);

export interface Fill {
  slots: Pocket["slots"];
  added: number;
  set: number;
  lowered: number;
  left: number;
}

export function fillable(save: SaveFile, pocket: Pocket): number[] {
  if (pocket.name === "Key Items" || pocket.name === "Recipes") return [];
  const ext = save.monExt;
  const pc3 = ext === "pk3" && pocket.name === "PC";
  return pocket.items.filter((id) => !never.get(ext)?.has(id) && !story.get(ext)?.has(id) && !save.lacks(id) &&
    !(pc3 && ((id >= 259 && id <= 288) || id >= 339)));
}

export function fillPocket(save: SaveFile, pocket: Pocket, qty: number): Fill {
  const want = Math.max(1, Math.min(qty, pocket.maxQty));
  const out: Fill = { slots: pocket.slots.map((s) => ({ ...s })), added: 0, set: 0, lowered: 0, left: 0 };
  const put = (s: Pocket["slots"][number], single: boolean) => {
    if (s.qty === want || (single && s.qty)) return;
    if (!s.qty) out.added++;
    else out.set++;
    if (s.qty > want) out.lowered++;
    s.qty = single ? 1 : want;
  };

  if (pocket.fixed) {
    out.slots.forEach((s, i) => put(s, !!pocket.labels?.[i]?.startsWith("HM")));
    return out;
  }

  const items = fillable(save, pocket);
  const list = new Set(items);
  const singles = one.get(save.monExt);
  for (const s of out.slots) if (!s.qty) s.item = 0;
  for (const s of out.slots) if (list.has(s.item)) put(s, !!singles?.has(s.item));
  const held = new Set(out.slots.map((s) => s.item));
  const free = out.slots.filter((s) => !s.item);
  for (const item of items) {
    if (held.has(item)) continue;
    const s = free.shift();
    if (!s) {
      out.left++;
      continue;
    }
    s.item = item;
    s.qty = 0;
    put(s, !!singles?.has(item));
  }
  return out;
}
