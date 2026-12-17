const { app, BrowserWindow, dialog, ipcMain, net, shell, nativeTheme, Menu } = require("electron");
const path = require("node:path");
const fs = require("node:fs/promises");
const { official } = require("./official.cjs");
const { findSaves } = require("./emulators.cjs");
const link = require("./link.cjs");
const { install } = require("./install.cjs");
const { createGrants } = require("./grants.cjs");
const { watchFile, unwatchFile } = require("node:fs");
const { createHash } = require("node:crypto");

const DEV = process.argv.includes("--dev");
const DEV_URL = "http://localhost:5188";
const MAX_FILE = 64 * 1024 * 1024;
const KEEP_BACKUPS = 30;
const MAC = process.platform === "darwin";
const RELEASES = "https://github.com/graypfroot/eff1gy/releases/latest/download/Eff1gy-mac.dmg";

let win = null;
let dirty = false;
let closing = false;
let pending = null;
let booted = false;
let words = {};
const say = (s) => words[s] || s;

const backupDir = () => path.join(app.getPath("userData"), "backups");

function fileFromArgs(argv) {
  return argv.slice(app.isPackaged ? 1 : 2).find((a) => !a.startsWith("-") && path.isAbsolute(a)) ?? null;
}

let grants = null;
const allowed = () => (grants ??= createGrants(path.join(app.getPath("userData"), "granted.json")));
const NOT_PICKED = "Eff1gy can only open files you picked";
const mustBePicked = (file) => {
  if (!allowed().hasFile(file)) throw new Error(NOT_PICKED);
  return String(file);
};

// eff1gy arca opens saves here through eff1gy://open?file=..., and nothing opens without asking first
const urlFromArgs = (argv) => argv.find((a) => /^eff1gy:\/\//i.test(String(a))) ?? null;
let pendingUrl = null;
async function openFromUrl(url) {
  let file = null;
  try {
    const u = new URL(url);
    if (u.hostname === "open") file = u.searchParams.get("file");
  } catch {}
  if (!file || !path.isAbsolute(file)) return;
  try {
    const st = await fs.stat(file);
    if (!st.isFile() || st.size > MAX_FILE) return;
  } catch {
    return;
  }
  const r = await dialog.showMessageBox(win, { type: "question", buttons: [say("Open"), say("Cancel")], defaultId: 0, cancelId: 1, message: say("Open this save in Eff1gy?"), detail: file });
  if (r.response === 0) send("file:opened", await openPicked(file));
}

const arcaInbox = () => path.join(app.getPath("appData"), "Eff1gy Arca", "inbox");

async function openPicked(file) {
  allowed().file(file);
  return readSave(file);
}

async function readSave(file) {
  const stat = await fs.stat(file);
  if (stat.size > MAX_FILE) throw new Error("File is too large to be a save");
  return { path: file, name: path.basename(file), data: new Uint8Array(await fs.readFile(file)) };
}

const keepOf = (keep) => (Number.isInteger(keep) && keep > 0 ? Math.min(keep, 500) : KEEP_BACKUPS);

const copying = new Map();

function keepCopy(prefix, data, keep, skipIfSame = false) {
  const run = (copying.get(prefix) ?? Promise.resolve()).catch(() => {}).then(() => copyNow(prefix, data, keep, skipIfSame));
  copying.set(prefix, run);
  run.catch(() => {}).finally(() => copying.get(prefix) === run && copying.delete(prefix));
  return run;
}

// numbered so a clock going backwards cant make the newest copy look like the oldest
async function copyNow(prefix, data, keep, skipIfSame) {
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
  let n = mine.length ? Math.max(0, mine[mine.length - 1].n + 1) : 0;
  for (;;) {
    const f = `${prefix}${String(n).padStart(6, "0")}.${stamp}.bak`;
    try {
      await fs.writeFile(path.join(dir, f), data, { flag: "wx" });
      mine.push({ f, n });
      break;
    } catch (e) {
      if (e.code !== "EEXIST") throw e;
      n++;
    }
  }
  for (const old of mine.slice(0, Math.max(0, mine.length - keep))) await fs.rm(path.join(dir, old.f), { force: true });
  return true;
}

// every 3ds and switch save is called main, so the folder it lives in goes into the name
const backupPrefix = (file) => {
  const where = path.resolve(file);
  const id = createHash("sha1").update(process.platform === "win32" ? where.toLowerCase() : where).digest("hex").slice(0, 8);
  return `${path.basename(file)}.${id}.`;
};

async function backup(file, keep = KEEP_BACKUPS) {
  try {
    return await keepCopy(backupPrefix(file), await fs.readFile(file), keepOf(keep), true);
  } catch (e) {
    if (e.code !== "ENOENT") throw e;
    return false;
  }
}

let watching = null;

function stopWatching() {
  if (!watching) return;
  unwatchFile(watching.file, watching.listener);
  clearTimeout(watching.timer);
  watching = null;
}

async function watch(file) {
  stopWatching();
  if (!file) return false;
  const w = { file, last: await fs.readFile(file).catch(() => null), timer: null };
  const check = async () => {
    if (watching !== w) return;
    const data = await fs.readFile(file).catch(() => null);
    if (watching !== w || !data?.length || (w.last && data.equals(w.last))) return;
    w.last = data;
    send("file:changed", { path: file, name: path.basename(file), data: new Uint8Array(data) });
  };
  w.listener = (now, before) => {
    if (now.mtimeMs === before.mtimeMs && now.size === before.size) return;
    clearTimeout(w.timer);
    w.timer = setTimeout(check, 800);
  };
  watching = w;
  watchFile(file, { interval: 1000 }, w.listener);
  return true;
}

const writing = new Map();

function writeSave(file, data, keepBackup) {
  const key = path.resolve(file);
  const run = (writing.get(key) ?? Promise.resolve()).catch(() => {}).then(() => writeNow(file, data, keepBackup));
  writing.set(key, run);
  run.catch(() => {}).finally(() => writing.get(key) === run && writing.delete(key));
  return run;
}

async function writeNow(file, data, keepBackup) {
  if (watching?.file === file) watching.last = Buffer.from(data);
  if (keepBackup) await backup(file, keepOf(keepBackup));
  const tmp = `${file}.${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.eff1gy-tmp`;
  try {
    await fs.writeFile(tmp, data);
    await fs.rename(tmp, file);
  } catch (e) {
    await fs.rm(tmp, { force: true }).catch(() => {});
    throw e;
  }
}

function send(channel, payload) {
  if (win && !win.isDestroyed()) win.webContents.send(channel, payload);
}

function createWindow() {
  win = new BrowserWindow({
    width: 1240,
    height: 800,
    minWidth: 1000,
    minHeight: 640,
    show: false,
    backgroundColor: nativeTheme.shouldUseDarkColors ? "#17171b" : "#f3f3f6",
    title: "Eff1gy",
    icon: path.join(__dirname, "..", "build", "icon.png"),
    titleBarStyle: "hidden",
    titleBarOverlay: { color: "#00000000", symbolColor: nativeTheme.shouldUseDarkColors ? "#d0d0d8" : "#3a3a44", height: 40 },
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      sandbox: true,
      spellcheck: false,
    },
  });

  win.once("ready-to-show", () => win.show());
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\//.test(url)) shell.openExternal(url);
    return { action: "deny" };
  });
  win.webContents.on("will-navigate", (e) => e.preventDefault());
  win.on("close", (e) => {
    if (!dirty || closing) return;
    const choice = dialog.showMessageBoxSync(win, {
      type: "warning",
      message: say("Discard unsaved changes?"),
      buttons: [say("Discard"), say("Cancel")],
      defaultId: 1,
      cancelId: 1,
      noLink: true,
    });
    if (choice === 1) e.preventDefault();
    else closing = true;
  });
  win.on("closed", () => (win = null));

  if (DEV) win.loadURL(DEV_URL);
  else win.loadFile(path.join(__dirname, "..", "dist", "index.html"));
}

let updater = null;
let status = { state: "idle" };
let autoUpdate = null;
let every = null;
let check = () => {};

function setAuto(on) {
  autoUpdate = on;
  if (!updater) return;
  updater.autoDownload = on && !MAC;
  updater.autoInstallOnAppQuit = on && (process.platform !== "linux" || !!process.env.APPIMAGE);
  clearInterval(every);
  every = null;
  if (!on) return;
  check();
  every = setInterval(check, 4 * 60 * 60 * 1000);
}

function setStatus(next) {
  status = next;
  send("update", status);
}

function setupUpdater() {
  if (!app.isPackaged) return;
  try {
    updater = require("electron-updater").autoUpdater;
  } catch {
    return;
  }
  updater.autoDownload = false;
  updater.autoInstallOnAppQuit = false;
  updater.on("checking-for-update", () => status.state !== "ready" && setStatus({ state: "checking" }));
  updater.on("update-available", (i) => {
    if (status.state === "ready") return;
    setStatus(updater.autoDownload ? { state: "downloading", version: i.version, percent: 0 } : { state: "available", version: i.version });
  });
  updater.on("download-progress", (p) => setStatus({ state: "downloading", version: status.version, percent: Math.round(p.percent) }));
  updater.on("update-not-available", () => setStatus({ state: "current" }));
  updater.on("update-downloaded", (i) => setStatus({ state: "ready", version: i.version }));
  updater.on("error", (e) => setStatus({ state: "error", message: String(e?.message ?? e).split("\n")[0] }));
  check = () => status.state !== "ready" && updater.checkForUpdates().catch(() => {});
  if (autoUpdate !== null) setAuto(autoUpdate);
}

ipcMain.handle("file:open", async () => {
  const r = await dialog.showOpenDialog(win, {
    properties: ["openFile"],
    filters: [
      { name: say("Save files"), extensions: ["sav", "dsv", "srm", "dat", "bin", "gci", "main", "bak", "*"] },
      { name: say("All files"), extensions: ["*"] },
    ],
  });
  return r.canceled || !r.filePaths[0] ? null : openPicked(r.filePaths[0]);
});
ipcMain.handle("file:read", (_e, file) => readSave(mustBePicked(file)));
ipcMain.on("file:dropped", (e, file) => {
  if (typeof file === "string" && file && path.isAbsolute(file)) allowed().file(file);
  e.returnValue = true;
});
ipcMain.handle("file:initial", async () => {
  booted = true;
  const url = pendingUrl ?? urlFromArgs(process.argv);
  pendingUrl = null;
  if (url) setTimeout(() => void openFromUrl(url).catch(() => {}), 400);
  const file = pending ?? fileFromArgs(process.argv);
  pending = null;
  return file ? openPicked(file).catch(() => null) : null;
});
ipcMain.handle("file:backup", (_e, file, keep) => backup(mustBePicked(file), keepOf(keep)));
ipcMain.handle("file:write", async (_e, file, data, keepBackup) => {
  await writeSave(mustBePicked(file), Buffer.from(data), keepBackup ? keepOf(keepBackup) : 0);
  return true;
});
ipcMain.handle("file:saveAs", async (_e, name, data, ext, keepBackup) => {
  const filters = ext ? [{ name: `.${ext}`, extensions: [ext] }, { name: say("All files"), extensions: ["*"] }] : [];
  const r = await dialog.showSaveDialog(win, { defaultPath: String(name), filters });
  if (r.canceled || !r.filePath) return null;
  allowed().file(r.filePath);
  await writeSave(r.filePath, Buffer.from(data), keepBackup ? keepOf(keepBackup) : 0);
  return { path: r.filePath, name: path.basename(r.filePath) };
});
ipcMain.handle("file:pick", async (_e, exts) => {
  const r = await dialog.showOpenDialog(win, {
    properties: ["openFile"],
    filters: [{ name: say("Pokémon files"), extensions: exts?.length ? exts : ["*"] }, { name: say("All files"), extensions: ["*"] }],
  });
  return r.canceled || !r.filePaths[0] ? null : openPicked(r.filePaths[0]);
});
ipcMain.handle("file:watch", (_e, file) => watch(file ? mustBePicked(file) : null));
ipcMain.handle("emu:scan", async (_e, extra) => {
  const dirs = Array.isArray(extra) ? extra.map(String).filter((d) => allowed().hasDir(d)) : [];
  const found = await findSaves({ home: app.getPath("home"), appData: app.getPath("appData"), extra: dirs });
  for (const f of found) allowed().file(f.path);
  return found;
});
ipcMain.handle("arca:there", () => require("node:fs").existsSync(path.dirname(arcaInbox())));
ipcMain.handle("arca:send", async (_e, text) => {
  if (typeof text !== "string" || text.length > 64 * 1024) throw new Error("That Pokémon could not be read");
  JSON.parse(text);
  await fs.mkdir(arcaInbox(), { recursive: true });
  const name = `${Date.now()}-${require("node:crypto").randomBytes(4).toString("hex")}.json`;
  await fs.writeFile(path.join(arcaInbox(), `${name}.tmp`), text);
  await fs.rename(path.join(arcaInbox(), `${name}.tmp`), path.join(arcaInbox(), name));
  return true;
});
const PLUGIN_MAX = 2 * 1024 * 1024;
const pluginDir = () => path.join(app.getPath("userData"), "plugins");
const pluginName = (id) => typeof id === "string" && /^[\w .()-]{1,80}\.js$/.test(id) && path.basename(id) === id;

ipcMain.handle("plugins:list", async () => {
  const dir = pluginDir();
  await fs.mkdir(dir, { recursive: true });
  const out = [];
  for (const id of (await fs.readdir(dir)).filter(pluginName).sort()) {
    const file = path.join(dir, id);
    if ((await fs.stat(file)).size > PLUGIN_MAX) continue;
    out.push({ id, code: await fs.readFile(file, "utf8") });
  }
  return out;
});
ipcMain.handle("plugins:add", async () => {
  const r = await dialog.showOpenDialog(win, { properties: ["openFile"], filters: [{ name: "JavaScript", extensions: ["js"] }] });
  const src = r.canceled ? null : r.filePaths[0];
  if (!src) return null;
  if ((await fs.stat(src)).size > PLUGIN_MAX) throw new Error("That plugin is too big");
  const id = path.basename(src).replace(/\.js$/i, ".js").replace(/[^\w .()-]/g, "_").slice(-80);
  if (!pluginName(id)) throw new Error("Plugins have to be .js files");
  const code = await fs.readFile(src, "utf8");
  await fs.mkdir(pluginDir(), { recursive: true });
  await fs.writeFile(path.join(pluginDir(), id), code);
  return { id, code };
});
ipcMain.handle("plugins:remove", async (_e, id) => {
  if (!pluginName(id)) return false;
  await fs.rm(path.join(pluginDir(), id), { force: true });
  return true;
});

ipcMain.handle("emu:folder", async () => {
  const r = await dialog.showOpenDialog(win, { properties: ["openDirectory"] });
  if (r.canceled || !r.filePaths[0]) return null;
  allowed().dir(r.filePaths[0]);
  return r.filePaths[0];
});
ipcMain.handle("link:find", (_e, hosts) => link.find({ hosts: Array.isArray(hosts) ? hosts.map(String) : [] }));
let installing = null;
ipcMain.handle("link:install", async (e, hosts, typed) => {
  installing?.abort();
  const mine = (installing = new AbortController());
  const tell = (s) => mine.signal.aborted || e.sender.isDestroyed() || e.sender.send("link:installing", s);
  try {
    const done = await install({ hosts: Array.isArray(hosts) ? hosts.map(String).slice(0, 8) : [], typed: String(typed ?? ""), get: (url, o) => net.fetch(url, o), signal: mine.signal, tell });
    return { ok: true, ...done };
  } catch (err) {
    return { ok: false, why: err.why ?? "lost" };
  } finally {
    if (installing === mine) installing = null;
  }
});
ipcMain.handle("link:stopInstall", () => installing?.abort());
ipcMain.handle("link:list", (_e, host, port, code) => link.list(String(host), Number(port), String(code ?? "")));
ipcMain.handle("link:get", async (_e, host, port, id, media, code) =>
  new Uint8Array(await link.get(String(host), Number(port), String(id), Number(media), String(code ?? ""))));
ipcMain.handle("link:put", (_e, host, port, id, media, data, code) =>
  link.put(String(host), Number(port), String(id), Number(media), Buffer.from(data), String(code ?? "")));
ipcMain.handle("link:game", (_e, host, port, code) => link.game(String(host), Number(port), String(code ?? "")));
ipcMain.handle("link:scan", (_e, host, port, stride, end, min, code) => link.scan(String(host), Number(port), stride, end, min, String(code ?? "")));
ipcMain.handle("link:read", async (_e, host, port, at, size, code) => new Uint8Array(await link.read(String(host), Number(port), at, size, String(code ?? ""))));
ipcMain.handle("link:write", (_e, host, port, at, data, code) => link.write(String(host), Number(port), at, Buffer.from(data), String(code ?? "")));
ipcMain.handle("mgba:hello", () => link.mgbaHello());
ipcMain.handle("mgba:read", async (_e, at, size) => new Uint8Array(await link.mgbaRead(at, size)));
ipcMain.handle("mgba:swap", (_e, at, before, after) => link.mgbaSwap(at, Buffer.from(before), Buffer.from(after)));
ipcMain.handle("link:keep", async (_e, name, data) => {
  const safe = String(name).replace(/[^A-Za-z0-9 _-]/g, "").trim().slice(0, 40) || "console";
  return keepCopy(`${safe}.link.`, Buffer.from(data), KEEP_BACKUPS);
});
ipcMain.handle("app:info", () => ({ version: app.getVersion(), platform: process.platform, packaged: app.isPackaged }));
let stamp = null;
ipcMain.handle("app:official", () => (stamp ??= app.isPackaged ? official(path.join(__dirname, ".."), app.getVersion()) : Promise.resolve(true)));
ipcMain.handle("backups:open", async () => {
  await fs.mkdir(backupDir(), { recursive: true });
  return shell.openPath(backupDir());
});
ipcMain.handle("update:check", async () => {
  if (!updater) {
    setStatus({ state: "unavailable" });
    return status;
  }
  if (["ready", "downloading", "available"].includes(status.state)) return status;
  setStatus({ state: "checking" });
  updater.checkForUpdates().catch((e) => setStatus({ state: "error", message: String(e?.message ?? e).split("\n")[0] }));
  return status;
});
ipcMain.handle("update:state", () => status);
ipcMain.handle("update:install", () => {
  if (!updater) return false;
  if (MAC) {
    shell.openExternal(RELEASES);
    return true;
  }
  if (status.state === "available") {
    setStatus({ state: "downloading", version: status.version, percent: 0 });
    updater.downloadUpdate().catch((e) => setStatus({ state: "error", message: String(e?.message ?? e).split("\n")[0] }));
    return true;
  }
  closing = true;
  updater.quitAndInstall(true, true);
  return true;
});
ipcMain.on("dirty", (_e, value) => (dirty = !!value));
ipcMain.on("update:auto", (_e, on) => setAuto(!!on));
ipcMain.on("theme", (_e, theme) => {
  if (!["system", "light", "dark"].includes(theme)) return;
  nativeTheme.themeSource = theme;
  if (win && !MAC) {
    win.setTitleBarOverlay({ color: "#00000000", symbolColor: nativeTheme.shouldUseDarkColors ? "#d0d0d8" : "#3a3a44", height: 40 });
  }
});
ipcMain.on("quit", () => win?.close());
ipcMain.on("reload", () => win?.webContents.reload());
ipcMain.on("lang:words", (_e, map) => {
  if (!map || typeof map !== "object") return;
  words = Object.fromEntries(Object.entries(map).filter(([k, v]) => typeof k === "string" && typeof v === "string" && v.length < 200));
  if (process.platform === "darwin") Menu.setApplicationMenu(macMenu());
});
ipcMain.on("devtools", () => win?.webContents.openDevTools({ mode: "detach" }));

function macMenu() {
  return Menu.buildFromTemplate([
    { role: "appMenu" },
    {
      label: say("Edit"),
      submenu: [{ role: "cut" }, { role: "copy" }, { role: "paste" }, { role: "selectAll" }],
    },
    { role: "windowMenu" },
  ]);
}

app.on("open-url", (e, url) => {
  e.preventDefault();
  if (!booted) pendingUrl = url;
  else void openFromUrl(url);
});

app.on("open-file", (e, file) => {
  e.preventDefault();
  if (!booted) pending = file;
  else openPicked(file).then((f) => send("file:opened", f)).catch(() => {});
});

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", (_e, argv) => {
    if (!win) return;
    if (win.isMinimized()) win.restore();
    win.focus();
    const url = urlFromArgs(argv);
    if (url) return void openFromUrl(url).catch(() => {});
    const file = fileFromArgs(argv);
    if (file) openPicked(file).then((f) => send("file:opened", f)).catch(() => {});
  });
  app.whenReady().then(() => {
    Menu.setApplicationMenu(MAC ? macMenu() : null);
    createWindow();
    setupUpdater();
    if (app.isPackaged) app.setAsDefaultProtocolClient("eff1gy");
    app.on("activate", () => BrowserWindow.getAllWindows().length === 0 && createWindow());
  });
  app.on("window-all-closed", () => app.quit());
}

if (process.argv.includes("--smoke")) {
  app.whenReady().then(() => {
    setTimeout(async () => {
      try {
        const img = await win.webContents.capturePage();
        await fs.writeFile(path.join(process.cwd(), "smoke.png"), img.toPNG());
        console.log("smoke ok", img.getSize());
        const file = process.env.EFF1GY_SMOKE_FILE;
        if (file) {
          const opened = await readSave(file);
          await writeSave(file, Buffer.from(opened.data), true);
          const kept = (await fs.readdir(backupDir())).filter((n) => n.startsWith(`${path.basename(file)}.`));
          console.log("file io ok", opened.data.length, "bytes,", kept.length, "backup(s)");
        }
      } catch (e) {
        console.error("smoke failed", e);
        process.exitCode = 1;
      }
      closing = true;
      app.quit();
    }, 4000);
  });
}
