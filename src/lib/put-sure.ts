// nobody knows if the save landed. unsure is there so whoever asked can tell this apart from a plain no
export class Unsure extends Error {
  unsure = true;
}

const same = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((v, i) => v === b[i]);

// the console can finish writing and lose the connection before it says so. so a save that failed gets read back first
export async function putSure(put: () => Promise<unknown>, get: () => Promise<Uint8Array>, data: Uint8Array, waits = [500, 2000, 5000]) {
  try {
    await put();
    return true;
  } catch (e) {
    for (const wait of waits) {
      await new Promise((r) => setTimeout(r, wait));
      const now = await get().catch(() => null);
      if (!now) continue;
      if (same(now, data)) return true;
      throw e;
    }
    throw new Unsure("The connection dropped while saving, so it might have landed or not. Look in the game before you save again. The old save is in eff1gy/backups on the console's SD card");
  }
}
