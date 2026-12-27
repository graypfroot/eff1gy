import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, describe, expect, it } from "vitest";
import { RUNTIME_KEYS } from "./i18n-keys";

interface Opened { path: string; name: string; data: Uint8Array; version: string }
interface Files {
  readSave(file: string, opts?: { save?: boolean }): Promise<Opened>;
  backup(file: string, keep?: number): Promise<boolean>;
  writeSave(file: string, data: Buffer, keep?: number, opts?: { as?: "save" | "saveAs" | "export"; expect?: string; current?: string }): Promise<string>;
  watch(file: string | null, opts?: { interval?: number; settle?: number; gap?: number; tries?: number }): Promise<boolean>;
  stopWatching(): void;
  busy(): boolean;
  idle(): Promise<void>;
}

const req = createRequire(import.meta.url);
const { createFiles, CHANGED, NO_BACKUP, OVER_A_SAVE, NOT_WRITTEN, STRANDED } = req("../electron/files.cjs") as {
  createFiles(o: { backupDir: () => string; send?: (channel: string, payload: unknown) => void }): Files;
  CHANGED: string;
  NO_BACKUP: string;
  OVER_A_SAVE: string;
  NOT_WRITTEN: string;
  STRANDED: string;
};
const fsp = req("node:fs/promises") as Record<string, (...a: unknown[]) => Promise<unknown>>;

const root = mkdtempSync(join(tmpdir(), "eff1gy-files-"));
afterAll(() => rmSync(root, { recursive: true, force: true }));

const real = { ...fsp };
afterEach(() => Object.assign(fsp, real));

let n = 0;
function setup() {
  const dir = join(root, `case${n++}`);
  const backups = join(dir, "backups");
  const sent: [string, { path: string; data?: Uint8Array; reason?: string }][] = [];
  const files = createFiles({ backupDir: () => backups, send: (c, p) => sent.push([c, p as never]) });
  const save = join(dir, "game.sav");
  req("node:fs").mkdirSync(dir, { recursive: true });
  writeFileSync(save, Buffer.alloc(64, 1));
  const kept = () => (existsSync(backups) ? readdirSync(backups).sort() : []);
  const keptBytes = () => kept().filter((f) => f.endsWith(".bak")).map((f) => readFileSync(join(backups, f)));
  return { dir, backups, files, save, kept, keptBytes, sent };
}

const edit = Buffer.alloc(64, 2);
const game = Buffer.alloc(64, 3);

describe("desktop saving", () => {
  it("saves over the file with a backup and leaves nothing else behind", async () => {
    const { dir, files, save, keptBytes } = setup();
    const opened = await files.readSave(save);
    expect(opened.data).toEqual(new Uint8Array(Buffer.alloc(64, 1)));
    await files.writeSave(save, edit, 30);
    await files.writeSave(save, Buffer.alloc(64, 4), 30);
    expect(readFileSync(save)).toEqual(Buffer.alloc(64, 4));
    expect(keptBytes()).toEqual([Buffer.alloc(64, 1), edit]);
    expect(readdirSync(dir).sort()).toEqual(["backups", "game.sav"]);
  });

  it("won't replace a save the game wrote between the backup and the rename", async () => {
    const { dir, files, save, keptBytes } = setup();
    await files.readSave(save);
    fsp.writeFile = async (to: unknown, ...rest: unknown[]) => {
      if (String(to).endsWith(".eff1gy-tmp")) writeFileSync(save, game);
      return real.writeFile(to, ...rest);
    };
    await expect(files.writeSave(save, edit, 30)).rejects.toThrow(CHANGED);
    expect(readFileSync(save)).toEqual(game);
    expect(keptBytes()).toEqual([Buffer.alloc(64, 1)]);
    expect(readdirSync(dir).sort()).toEqual(["backups", "game.sav"]);
  });

  it("keeps the game's save when it lands right before the new file goes in", async () => {
    const { dir, files, save, keptBytes } = setup();
    await files.readSave(save);
    fsp.link = async (from: unknown, to: unknown) => {
      writeFileSync(save, game);
      return real.link(from, to);
    };
    await expect(files.writeSave(save, edit, 30)).rejects.toThrow(CHANGED);
    expect(readFileSync(save)).toEqual(game);
    expect(keptBytes()).toEqual([Buffer.alloc(64, 1)]);
    expect(readdirSync(dir).sort()).toEqual(["backups", "game.sav"]);
  });

  it("keeps what an emulator still writing to the old file put there", async () => {
    const { dir, files, save, keptBytes } = setup();
    await files.readSave(save);
    fsp.rename = async (from: unknown, to: unknown) => {
      await real.rename(from, to);
      if (String(to).endsWith(".eff1gy-old")) writeFileSync(String(to), game);
    };
    await expect(files.writeSave(save, edit, 0)).rejects.toThrow(CHANGED);
    expect(readFileSync(save)).toEqual(game);
    expect(keptBytes()).toEqual([]);
    expect(readdirSync(dir).sort()).toEqual(["game.sav"]);
  });

  it("keeps the old save when the new file doesn't read back right", async () => {
    const { dir, files, save } = setup();
    await files.readSave(save);
    fsp.writeFile = async (to: unknown, data: unknown, ...rest: unknown[]) =>
      real.writeFile(to, String(to).endsWith(".eff1gy-tmp") ? (data as Buffer).subarray(0, 3) : data, ...rest);
    await expect(files.writeSave(save, edit, 0)).rejects.toThrow(NOT_WRITTEN);
    expect(readFileSync(save)).toEqual(Buffer.alloc(64, 1));
    expect(readdirSync(dir).sort()).toEqual(["game.sav"]);
  });

  it("puts a save back where it belongs if saving died halfway", async () => {
    const { dir, files, save } = setup();
    writeFileSync(`${save}.123-abc.eff1gy-old`, game);
    rmSync(save);
    const opened = await files.readSave(save);
    expect(Buffer.from(opened.data)).toEqual(game);
    expect(readdirSync(dir).sort()).toEqual(["game.sav"]);
  });

  it("says where the old save is when it can't be put back", async () => {
    const { dir, files, save } = setup();
    await files.readSave(save);
    fsp.link = async () => { throw Object.assign(new Error("nope"), { code: "EIO" }); };
    fsp.rename = async (from: unknown, to: unknown) => {
      if (String(from).endsWith(".eff1gy-old")) throw Object.assign(new Error("locked"), { code: "EPERM" });
      if (String(from).endsWith(".eff1gy-tmp")) throw Object.assign(new Error("nope"), { code: "EIO" });
      return real.rename(from, to);
    };
    await expect(files.writeSave(save, edit, 0)).rejects.toThrow(STRANDED);
    const left = readdirSync(dir).filter((f) => f.endsWith(".eff1gy-old"));
    expect(left.length).toBe(1);
    expect(readFileSync(join(dir, left[0]))).toEqual(Buffer.alloc(64, 1));
    Object.assign(fsp, real);
    expect(Buffer.from((await files.readSave(save)).data)).toEqual(Buffer.alloc(64, 1));
  });

  it("won't overwrite a save the game changed after it was opened", async () => {
    const { files, save } = setup();
    const opened = await files.readSave(save);
    writeFileSync(save, game);
    await expect(files.writeSave(save, edit, 0)).rejects.toThrow(CHANGED);
    await expect(files.writeSave(save, edit, 0, { expect: opened.version })).rejects.toThrow(CHANGED);
    expect(readFileSync(save)).toEqual(game);
    const again = await files.readSave(save);
    const written = await files.writeSave(save, edit, 0, { expect: again.version });
    expect(readFileSync(save)).toEqual(edit);
    await files.writeSave(save, Buffer.alloc(64, 5), 0, { expect: written });
    expect(readFileSync(save)).toEqual(Buffer.alloc(64, 5));
  });

  it("stops the save when the backup can't be made", async () => {
    const { files, save, backups, kept } = setup();
    await files.readSave(save);
    fsp.writeFile = async (to: unknown, ...rest: unknown[]) => {
      if (String(to).startsWith(backups)) throw Object.assign(new Error("gone"), { code: "ENOENT" });
      return real.writeFile(to, ...rest);
    };
    await expect(files.writeSave(save, edit, 30)).rejects.toThrow(NO_BACKUP);
    expect(readFileSync(save)).toEqual(Buffer.alloc(64, 1));

    fsp.writeFile = async (to: unknown, data: unknown, ...rest: unknown[]) => {
      if (String(to).startsWith(backups)) {
        await real.writeFile(to, (data as Buffer).subarray(0, 10), ...rest);
        throw Object.assign(new Error("full"), { code: "ENOSPC" });
      }
      return real.writeFile(to, data, ...rest);
    };
    await expect(files.writeSave(save, edit, 30)).rejects.toThrow(NO_BACKUP);
    await expect(files.backup(save, 30)).rejects.toThrow(NO_BACKUP);
    expect(readFileSync(save)).toEqual(Buffer.alloc(64, 1));
    expect(kept()).toEqual([]);
  });

  it("only skips the backup for a file that isn't there yet", async () => {
    const { dir, files, kept } = setup();
    const fresh = join(dir, "new.sav");
    await files.writeSave(fresh, edit, 30);
    expect(readFileSync(fresh)).toEqual(edit);
    expect(kept()).toEqual([]);
  });

  it("reopening an edited save keeps the backup from before the edit", async () => {
    const { files, save, keptBytes } = setup();
    await files.readSave(save);
    await files.backup(save, 1);
    await files.writeSave(save, edit, 1);
    await files.readSave(save);
    await files.backup(save, 1);
    expect(keptBytes()).toContainEqual(Buffer.alloc(64, 1));
    await files.backup(save, 1);
    expect(keptBytes().length).toBe(2);
  });

  it("exports can't replace a save, and back up anything else they replace", async () => {
    const { dir, files, save, keptBytes } = setup();
    await files.readSave(save);
    const mon = Buffer.alloc(8, 9);
    await expect(files.writeSave(save, mon, 0, { as: "export" })).rejects.toThrow(OVER_A_SAVE);
    const dropped = join(dir, "dropped.sav");
    writeFileSync(dropped, game);
    await expect(files.writeSave(dropped, mon, 0, { as: "export", current: dropped })).rejects.toThrow(OVER_A_SAVE);
    expect(readFileSync(save)).toEqual(Buffer.alloc(64, 1));
    expect(readFileSync(dropped)).toEqual(game);

    const old = join(dir, "025.pb7");
    writeFileSync(old, Buffer.alloc(8, 7));
    await files.writeSave(old, mon, 0, { as: "export", current: save });
    expect(readFileSync(old)).toEqual(mon);
    expect(keptBytes()).toEqual([Buffer.alloc(8, 7)]);
  });

  it("says what went wrong in words that get translated", () => {
    expect(RUNTIME_KEYS).toEqual(expect.arrayContaining([CHANGED, NO_BACKUP, OVER_A_SAVE, NOT_WRITTEN]));
  });

  it("closing can wait for a save that's still being written", async () => {
    const { files, save } = setup();
    await files.readSave(save);
    const going = files.writeSave(save, edit, 30);
    expect(files.busy()).toBe(true);
    await files.idle();
    expect(files.busy()).toBe(false);
    await going;
    expect(readFileSync(save)).toEqual(edit);
  });
});

describe("desktop watcher", () => {
  const until = async (ok: () => boolean) => {
    for (let i = 0; i < 200 && !ok(); i++) await new Promise((r) => setTimeout(r, 20));
  };
  const quick = { interval: 20, settle: 20, gap: 20, tries: 3 };
  const started = () => new Promise((r) => setTimeout(r, 150));

  it("waits until the game is done writing before passing the save on", async () => {
    const { files, save, sent } = setup();
    await files.watch(save, quick);
    await started();
    let half = true;
    fsp.readFile = async (from: unknown, ...rest: unknown[]) => {
      const data = (await real.readFile(from, ...rest)) as Buffer;
      if (from !== save || !half) return data;
      half = false;
      return data.subarray(0, 3);
    };
    writeFileSync(save, Buffer.alloc(128, 6));
    await until(() => sent.length > 0);
    files.stopWatching();
    expect(sent.map(([c]) => c)).toEqual(["file:changed"]);
    expect(sent[0][1].data).toEqual(new Uint8Array(Buffer.alloc(128, 6)));
  });

  it("says so when the changed save can't be read", async () => {
    const { files, save, sent } = setup();
    await files.watch(save, quick);
    await started();
    fsp.readFile = async (from: unknown, ...rest: unknown[]) => {
      if (from === save) throw Object.assign(new Error("busy"), { code: "EBUSY" });
      return real.readFile(from, ...rest);
    };
    writeFileSync(save, Buffer.alloc(100, 6));
    await until(() => sent.length > 0);
    files.stopWatching();
    expect(sent).toEqual([["file:unreadable", { path: save, name: "game.sav", reason: "EBUSY" }]]);
  });
});
