// nobody knows if the save landed. unsure is there so whoever asked can tell this apart from a plain no
export class Unsure extends Error {
  unsure = true;
}

const same = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((v, i) => v === b[i]);
const told = (e: unknown) => (e instanceof Error ? e.message : String(e));

// the console can finish writing and lose the connection before it says so. so a save that failed gets read back first.
// opened says if what's there now is still the save that was opened, when that's known
export async function putSure(put: () => Promise<unknown>, get: () => Promise<Uint8Array>, data: Uint8Array, waits = [500, 2000, 5000], opened?: (now: Uint8Array) => boolean) {
  try {
    await put();
    return true;
  } catch (e) {
    // the console turned it down before touching anything
    if (/nothing was written/i.test(told(e))) throw e;
    for (const wait of waits) {
      await new Promise((r) => setTimeout(r, wait));
      const now = await get().catch(() => null);
      if (!now) continue;
      if (same(now, data)) return true;
      if (!opened || opened(now)) throw e;
      throw new Error("Saving went wrong and the save on the console isn't the old one or yours anymore. Look for the old save in eff1gy/backups on the console's SD card");
    }
    throw new Unsure("The connection dropped while saving, so it might have landed or not. Look in the game before you save again. If it went wrong, look for the old save in eff1gy/backups on the console's SD card");
  }
}
