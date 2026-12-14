import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";

const { findSaves } = createRequire(import.meta.url)("../electron/emulators.cjs") as {
  findSaves(o: { platform: string; home: string; appData?: string; extra?: string[] }): Promise<{ path: string; emulator: string }[]>;
};

const root = mkdtempSync(join(tmpdir(), "eff1gy-emu-"));
const appData = join(root, "AppData", "Roaming");
const put = (p: string, size = 0x10000) => {
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(p, Buffer.alloc(size));
  return p;
};
const id = "0123456789abcdef0123456789abcdef";

const citra = put(join(appData, "Azahar", "sdmc", "Nintendo 3DS", id, id, "title", "00040000", "001b5000", "data", "00000001", "main"));
const eden = put(join(appData, "eden", "nand", "user", "save", "0000000000000000", id, "0100A3D008C5C000", "main"));
const bdsp = put(join(appData, "eden", "nand", "user", "save", "0000000000000000", id, "0100000011D90000", "SaveData.bin"));
const ryu = put(join(appData, "Ryujinx", "bis", "user", "save", "0000000000000001", "0", "main"));
put(join(appData, "Ryujinx", "bis", "user", "save", "0000000000000002", "0", "main"), 16);
const roms = join(root, "roms");
const emerald = put(join(roms, "emerald.sav"), 0x20000);
put(join(appData, "mGBA", "qt.ini"), 0);
writeFileSync(join(appData, "mGBA", "qt.ini"), `[General]\nmru=${roms.replace(/\\/g, "/")}/emerald.gba, ${roms.replace(/\\/g, "/")}/gone.gba\n`);
const nds = join(root, "nds saves");
const black = put(join(nds, "Pokemon Black.sav"), 0x80000);
mkdirSync(join(appData, "melonDS"), { recursive: true });
writeFileSync(join(appData, "melonDS", "melonDS.toml"), `[Instance0]\nSaveFilePath = "${nds.replace(/\\/g, "\\\\")}"\n`);
const mine = put(join(root, "my stuff", "gba", "nested", "firered.sav"), 0x20000);

afterAll(() => rmSync(root, { recursive: true, force: true }));

describe("finding emulator saves", () => {
  it("finds 3DS, Switch and GBA/DS saves from emulator folders and configs", async () => {
    const found = await findSaves({ platform: "win32", home: root, appData, extra: [join(root, "my stuff")] });
    const by = new Map(found.map((f) => [f.path, f.emulator]));
    expect(by.get(citra)).toBe("Azahar");
    expect(by.get(eden)).toBe("Eden");
    expect(by.get(bdsp)).toBe("Eden");
    expect(by.get(ryu)).toBe("Ryujinx");
    expect(by.get(emerald)).toBe("mGBA");
    expect(by.get(black)).toBe("melonDS");
    expect(by.get(mine)).toBe("");
    expect(found).toHaveLength(7);
  });
});
