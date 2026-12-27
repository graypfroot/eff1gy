const path = require("node:path");
const fs = require("node:fs/promises");
const { createHash } = require("node:crypto");
const { watchFile, unwatchFile } = require("node:fs");

const MAX_FILE = 64 * 1024 * 1024;
const KEEP_BACKUPS = 30;

const CHANGED = "Another program changed this file since Eff1gy read it";
const NO_BACKUP = "Couldn't make a backup, so the file wasn't touched";
const OVER_A_SAVE = "Can't export over a save, pick another file";
const NOT_WRITTEN = "The new file didn't read back right, so the old one was kept";
const STRANDED = "Saving stopped halfway. The old save is here:";

const keepOf = (keep) => (Number.isInteger(keep) && keep > 0 ? Math.min(keep, 500) : KEEP_BACKUPS);
const versionOf = (data) => createHash("sha256").update(data).digest("hex");
const keyOf = (file) => {
  const where = path.resolve(file);
  return process.platform === "win32" || process.platform === "darwin" ? where.toLowerCase() : where;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const rand = () => `${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

async function readOrNull(file) {
  try {
    return await fs.readFile(file);
  } catch (e) {
    if (e.code === "ENOENT") return null;
    throw e;
  }
}

async function taken(file) {
  try {
    await fs.lstat(file);
    return true;
  } catch (e) {
    if (e.code === "ENOENT") return false;
    throw e;
  }
}

// every 3ds and switch save is called main, so the folder it lives in goes into the name
const backupPrefix = (file) => {
  const where = path.resolve(file);
  const id = createHash("sha1").update(process.platform === "win32" ? where.toLowerCase() : where).digest("hex").slice(0, 8);
  return `${path.basename(file)}.${id}.`;
};

async function readStable(file, { gap = 200, tries = 5 } = {}) {
  let reason = "unreadable";
  for (let i = 0; i < tries; i++) {
    if (i) await sleep(gap);
    try {
      const a = await fs.readFile(file);
      await sleep(gap);
      const b = await fs.readFile(file);
      if (!b.length) reason = "empty";
      else if (b.length > MAX_FILE) return { reason: "too big" };
      else if (a.equals(b)) return { data: b };
      else reason = "still changing";
    } catch (e) {
      reason = e.code || "unreadable";
    }
  }
  return { reason };
}

function createFiles({ backupDir, send = () => {} }) {
  const seen = new Map();
  const saves = new Set();
  const copying = new Map();
  const writing = new Map();
  let watching = null;

  const isSave = (file, current) => saves.has(keyOf(file)) || (!!current && keyOf(current) === keyOf(file));
  const markSave = (file) => saves.add(keyOf(file));
  const saw = (file, data) => {
    const version = versionOf(data);
    seen.set(keyOf(file), version);
    return version;
  };

  async function readSave(file, { save = true } = {}) {
    await unstrand(file);
    const stat = await fs.stat(file);
    if (stat.size > MAX_FILE) throw new Error("File is too large to be a save");
    const data = await fs.readFile(file);
    const version = saw(file, data);
    if (save) markSave(file);
    return { path: file, name: path.basename(file), data: new Uint8Array(data), version };
  }

  function keepCopy(prefix, data, keep, opts = {}) {
    const run = (copying.get(prefix) ?? Promise.resolve()).catch(() => {}).then(() => copyNow(prefix, data, keep, opts));
    copying.set(prefix, run);
    run.catch(() => {}).finally(() => copying.get(prefix) === run && copying.delete(prefix));
    return run;
  }

  // numbered so a clock going backwards cant make the newest copy look like the oldest
  async function copyNow(prefix, data, keep, { skipIfSame = false, spare = false }) {
    const dir = backupDir();
    await fs.mkdir(dir, { recursive: true });
    const mine = [];
    for (const f of await fs.readdir(dir)) {
      if (!f.startsWith(prefix) || !f.endsWith(".bak")) continue;
      const rest = f.slice(prefix.length);
      const n = /^(\d{6,})\.\d{4}-\d\d-\d\dT[\d-]+\.bak$/.exec(rest);
      if (n) mine.push({ f, n: Number(n[1]) });
      else if (/^\d{4}-\d\d-\d\dT[\d-]+\.bak$/.test(rest)) mine.push({ f, n: -1 });
    }
    mine.sort((a, b) => a.n - b.n || (a.f < b.f ? -1 : 1));
    if (skipIfSame && mine.length && (await fs.readFile(path.join(dir, mine[mine.length - 1].f))).equals(data)) return false;
    const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 23);
    const tmp = path.join(dir, `${prefix}${rand()}.tmp`);
    try {
      await fs.writeFile(tmp, data, { flag: "wx" });
      if (!(await fs.readFile(tmp)).equals(data)) throw new Error("backup didn't read back right");
      let n = mine.length ? Math.max(0, mine[mine.length - 1].n + 1) : 0;
      while (await taken(path.join(dir, `${prefix}${String(n).padStart(6, "0")}.${stamp}.bak`))) n++;
      const f = `${prefix}${String(n).padStart(6, "0")}.${stamp}.bak`;
      await fs.rename(tmp, path.join(dir, f));
      mine.push({ f, n });
    } catch (e) {
      await fs.rm(tmp, { force: true }).catch(() => {});
      throw e;
    }
    const limit = spare ? Math.max(keep, 2) : keep;
    for (const old of mine.slice(0, Math.max(0, mine.length - limit))) await fs.rm(path.join(dir, old.f), { force: true }).catch(() => {});
    return true;
  }

  async function backup(file, keep = KEEP_BACKUPS) {
    const data = await readOrNull(file);
    if (!data) return false;
    markSave(file);
    try {
      return await keepCopy(backupPrefix(file), data, keepOf(keep), { skipIfSame: true, spare: true });
    } catch {
      throw new Error(NO_BACKUP);
    }
  }

  function writeSave(file, data, keepBackup, opts = {}) {
    const key = keyOf(file);
    const run = (writing.get(key) ?? Promise.resolve()).catch(() => {}).then(() => writeNow(file, data, keepBackup, opts));
    writing.set(key, run);
    run.catch(() => {}).finally(() => writing.get(key) === run && writing.delete(key));
    return run;
  }

  async function writeNow(file, data, keepBackup, { as = "save", expect, current } = {}) {
    if (as === "export" && isSave(file, current)) throw new Error(OVER_A_SAVE);
    const before = await readOrNull(file);
    const want = as === "save" ? (typeof expect === "string" ? expect : seen.get(keyOf(file))) : undefined;
    if (want && (!before || versionOf(before) !== want)) throw new Error(CHANGED);
    const keep = as === "export" ? keepOf(keepBackup) : keepBackup ? keepOf(keepBackup) : 0;
    if (keep && before) {
      try {
        await keepCopy(backupPrefix(file), before, keep, { skipIfSame: true });
      } catch {
        throw new Error(NO_BACKUP);
      }
    }
    const tmp = `${file}.${rand()}.eff1gy-tmp`;
    const aside = `${file}.${rand()}.eff1gy-old`;
    let moved = false;
    let placed = false;
    try {
      await fs.writeFile(tmp, data);
      if (!(await fs.readFile(tmp)).equals(data)) throw new Error(NOT_WRITTEN);
      if (before) {
        await fs.rename(file, aside);
        moved = true;
        if (!(await fs.readFile(aside)).equals(before)) throw new Error(CHANGED);
      }
      if (watching?.file === file) watching.last = Buffer.from(data);
      await settle(tmp, file);
      placed = true;
    } catch (e) {
      await fs.rm(tmp, { force: true }).catch(() => {});
      if (moved && !placed) await putBack(file, aside);
      throw e;
    }
    if (moved) await letGo(file, aside, before);
    if (as !== "export") markSave(file);
    return saw(file, data);
  }

  async function settle(tmp, file) {
    try {
      await fs.link(tmp, file);
    } catch (e) {
      if (e.code === "EEXIST") throw new Error(CHANGED);
      if (await taken(file)) throw new Error(CHANGED);
      await fs.rename(tmp, file);
      return;
    }
    await fs.rm(tmp, { force: true }).catch(() => {});
  }

  async function putBack(file, aside) {
    if (!(await taken(file))) {
      try {
        await fs.rename(aside, file);
      } catch {
        throw new Error(`${STRANDED} ${aside}`);
      }
      return;
    }
    await letGo(file, aside, null);
  }

  async function unstrand(file) {
    if (await taken(file)) return;
    const dir = path.dirname(file);
    const start = `${path.basename(file)}.`;
    const left = [];
    for (const f of await fs.readdir(dir).catch(() => [])) {
      if (!f.startsWith(start) || !f.endsWith(".eff1gy-old")) continue;
      const st = await fs.stat(path.join(dir, f)).catch(() => null);
      if (st?.isFile()) left.push({ f, at: st.mtimeMs });
    }
    if (!left.length) return;
    left.sort((a, b) => b.at - a.at);
    await fs.rename(path.join(dir, left[0].f), file);
  }

  async function letGo(file, aside, before) {
    const was = await readOrNull(aside);
    if (was && !(before && was.equals(before))) await keepCopy(backupPrefix(file), was, KEEP_BACKUPS, { skipIfSame: true }).catch(() => {});
    if (!was || (before && was.equals(before)) || (await hasCopy(file, was))) await fs.rm(aside, { force: true }).catch(() => {});
  }

  async function hasCopy(file, data) {
    const dir = backupDir();
    const prefix = backupPrefix(file);
    for (const f of await fs.readdir(dir).catch(() => [])) {
      if (f.startsWith(prefix) && f.endsWith(".bak") && (await fs.readFile(path.join(dir, f)).catch(() => null))?.equals(data)) return true;
    }
    return false;
  }

  const busy = () => writing.size > 0 || copying.size > 0;
  const idle = async () => {
    while (busy()) await Promise.allSettled([...writing.values(), ...copying.values()]);
  };

  function stopWatching() {
    if (!watching) return;
    unwatchFile(watching.file, watching.listener);
    clearTimeout(watching.timer);
    watching = null;
  }

  async function watch(file, { interval = 1000, settle = 800, gap, tries } = {}) {
    stopWatching();
    if (!file) return false;
    markSave(file);
    const w = { file, last: await fs.readFile(file).catch(() => null), timer: null, run: Promise.resolve() };
    const check = async () => {
      if (watching !== w) return;
      const r = await readStable(file, { gap, tries });
      if (watching !== w) return;
      const name = path.basename(file);
      if (!r.data) return send("file:unreadable", { path: file, name, reason: r.reason });
      if (w.last && r.data.equals(w.last)) return;
      w.last = r.data;
      send("file:changed", { path: file, name, data: new Uint8Array(r.data), version: saw(file, r.data) });
    };
    w.listener = (now, before) => {
      if (now.mtimeMs === before.mtimeMs && now.size === before.size) return;
      clearTimeout(w.timer);
      w.timer = setTimeout(() => (w.run = w.run.then(check, check)), settle);
    };
    watching = w;
    watchFile(file, { interval }, w.listener);
    return true;
  }

  return { readSave, keepCopy, backup, writeSave, watch, stopWatching, busy, idle };
}

module.exports = { createFiles, readStable, keepOf, keyOf, backupPrefix, versionOf, MAX_FILE, KEEP_BACKUPS, CHANGED, NO_BACKUP, OVER_A_SAVE, NOT_WRITTEN, STRANDED };
