const fs = require("node:fs/promises");
const path = require("node:path");

const SAVE_EXT = /\.(sav|dsv|srm)$/i;
const ROM_EXT = /\.(gba|gbc|gb|nds|dsi|zip|7z)$/i;
const SWITCH_FILES = ["main", "SaveData.bin", "savedata.bin"];
const MIN = 0x2000;
const MAX = 64 * 1024 * 1024;

async function dirs(dir) {
  try {
    return (await fs.readdir(dir, { withFileTypes: true })).filter((d) => d.isDirectory()).map((d) => path.join(dir, d.name));
  } catch {
    return [];
  }
}

async function files(dir) {
  try {
    return (await fs.readdir(dir, { withFileTypes: true })).filter((d) => d.isFile()).map((d) => path.join(dir, d.name));
  } catch {
    return [];
  }
}

async function text(file) {
  try {
    const s = await fs.stat(file);
    return s.isFile() && s.size < 2 << 20 ? await fs.readFile(file, "utf8") : "";
  } catch {
    return "";
  }
}

async function exists(dir) {
  try {
    return (await fs.stat(dir)).isDirectory();
  } catch {
    return false;
  }
}

function places({ platform, home, appData }) {
  const win = platform === "win32";
  const mac = platform === "darwin";
  const support = path.join(home, "Library", "Application Support");
  const config = win ? appData : mac ? support : path.join(home, ".config");
  const data = win ? appData : mac ? support : path.join(home, ".local", "share");
  const flatpak = (id, sub) => path.join(home, ".var", "app", id, sub);
  return {
    citra: [
      ["Azahar", path.join(data, win || mac ? "Azahar" : "azahar-emu")],
      ["Azahar", flatpak("org.azahar_emu.Azahar", "data/azahar-emu")],
      ["Lime3DS", path.join(data, win || mac ? "Lime3DS" : "lime3ds-emu")],
      ["Citra", path.join(data, win || mac ? "Citra" : "citra-emu")],
      ["Citra", flatpak("org.citra_emu.citra", "data/citra-emu")],
    ],
    yuzu: ["yuzu", "suyu", "sudachi", "citron", "eden", "torzu"].map((n) => [n[0].toUpperCase() + n.slice(1), path.join(data, n)]),
    ryujinx: [["Ryujinx", path.join(win || mac ? data : config, "Ryujinx")]],
    configs: [
      ["mGBA", path.join(config, win || mac ? "mGBA" : "mgba")],
      ["melonDS", mac ? path.join(home, "Library", "Preferences", "melonDS") : path.join(config, "melonDS")],
      ["DeSmuME", path.join(config, win ? "DeSmuME" : mac ? "DeSmuME" : "desmume")],
      ["RetroArch", path.join(config, win || mac ? "RetroArch" : "retroarch")],
    ],
    folders: [
      ["DeSmuME", path.join(support, "DeSmuME", "Battery")],
      ["RetroArch", path.join(config, win || mac ? "RetroArch" : "retroarch", "saves")],
      ...(win ? [["RetroArch", "C:\\RetroArch-Win64\\saves"]] : []),
    ],
  };
}

const PATHS = /[A-Za-z]:[\\/][^"'\r\n=,;|<>?*\t]+|(?<![\w:])\/[^"'\r\n=,;|<>?*\t]+/g;

function pathsIn(body) {
  return [...body.replace(/\\\\/g, "\\").matchAll(PATHS)].map((m) => m[0].trim().replace(/[\\/]+$/, ""));
}

// mgba, melonds and desmume all keep saves next to the rom unless you tell them otherwise, so dig the rom and save folders out of their config files
async function fromConfig(name, dir, add) {
  for (const f of await files(dir)) {
    if (!/\.(ini|toml|cfg|conf)$/i.test(f)) continue;
    for (const p of pathsIn(await text(f))) {
      if (ROM_EXT.test(p)) {
        const base = p.replace(ROM_EXT, "");
        for (const ext of [".sav", ".dsv", ".srm"]) await add(name, base + ext);
        await add(name, p + ".sav");
      } else if (await exists(p)) {
        for (const s of await files(p)) if (SAVE_EXT.test(s)) await add(name, s);
      }
    }
  }
}

async function walk(dir, depth, add, name) {
  for (const f of await files(dir)) if (SAVE_EXT.test(f) || SWITCH_FILES.includes(path.basename(f))) await add(name, f);
  if (depth > 0) for (const d of await dirs(dir)) await walk(d, depth - 1, add, name);
}

async function findSaves({ platform = process.platform, home, appData = "", extra = [] }) {
  const found = new Map();
  const add = async (emulator, raw) => {
    const file = path.resolve(raw);
    if (found.has(file) || found.size > 400) return;
    try {
      const s = await fs.stat(file);
      if (s.isFile() && s.size >= MIN && s.size <= MAX) found.set(file, { path: file, emulator, mtime: s.mtimeMs, size: s.size });
    } catch {}
  };
  const where = places({ platform, home, appData });

  for (const [name, root] of where.citra) {
    for (const id0 of await dirs(path.join(root, "sdmc", "Nintendo 3DS")))
      for (const id1 of await dirs(id0))
        for (const title of await dirs(path.join(id1, "title", "00040000")))
          await add(name, path.join(title, "data", "00000001", "main"));
  }
  for (const [name, root] of where.yuzu) {
    for (const user of await dirs(path.join(root, "nand", "user", "save", "0000000000000000")))
      for (const title of await dirs(user))
        for (const f of await files(title)) if (SWITCH_FILES.includes(path.basename(f))) await add(name, f);
  }
  for (const [name, root] of where.ryujinx) {
    for (const slot of await dirs(path.join(root, "bis", "user", "save")))
      for (const f of await files(path.join(slot, "0"))) if (SWITCH_FILES.includes(path.basename(f))) await add(name, f);
  }
  for (const [name, dir] of where.configs) await fromConfig(name, dir, add);
  for (const [name, dir] of where.folders) for (const f of await files(dir)) if (SAVE_EXT.test(f)) await add(name, f);
  for (const dir of extra) await walk(dir, 3, add, "");

  return [...found.values()].sort((a, b) => b.mtime - a.mtime);
}

module.exports = { findSaves, pathsIn };
