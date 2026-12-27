const { contextBridge, ipcRenderer, webFrame, webUtils } = require("electron");

const listen = (channel, fn) => {
  const handler = (_e, payload) => fn(payload);
  ipcRenderer.on(channel, handler);
  return () => ipcRenderer.removeListener(channel, handler);
};

contextBridge.exposeInMainWorld("desktop", {
  platform: process.platform,
  open: () => ipcRenderer.invoke("file:open"),
  pick: (exts) => ipcRenderer.invoke("file:pick", exts),
  read: (file) => ipcRenderer.invoke("file:read", file),
  initialFile: () => ipcRenderer.invoke("file:initial"),
  write: (file, data, keepBackup, expect) => ipcRenderer.invoke("file:write", file, data, keepBackup, expect),
  saveAs: (name, data, ext, keepBackup, opts) => ipcRenderer.invoke("file:saveAs", name, data, ext, keepBackup, opts),
  backup: (file, keep) => ipcRenderer.invoke("file:backup", file, keep),
  pathFor: (file) => {
    const p = webUtils.getPathForFile(file);
    if (p) ipcRenderer.sendSync("file:dropped", p);
    return p;
  },
  info: () => ipcRenderer.invoke("app:info"),
  accent: () => ipcRenderer.invoke("accent"),
  onAccent: (fn) => listen("accent", fn),
  official: () => ipcRenderer.invoke("app:official"),
  openBackups: () => ipcRenderer.invoke("backups:open"),
  checkUpdates: () => ipcRenderer.invoke("update:check"),
  updateState: () => ipcRenderer.invoke("update:state"),
  installUpdate: () => ipcRenderer.invoke("update:install"),
  onUpdate: (fn) => listen("update", fn),
  onFileOpened: (fn) => listen("file:opened", fn),
  onFileChanged: (fn) => listen("file:changed", fn),
  onFileUnreadable: (fn) => listen("file:unreadable", fn),
  watch: (file) => ipcRenderer.invoke("file:watch", file),
  scanEmulators: (extra) => ipcRenderer.invoke("emu:scan", extra),
  pickFolder: () => ipcRenderer.invoke("emu:folder"),
  pluginsList: () => ipcRenderer.invoke("plugins:list"),
  pluginsAdd: () => ipcRenderer.invoke("plugins:add"),
  pluginsRemove: (id) => ipcRenderer.invoke("plugins:remove", id),
  linkFind: (hosts) => ipcRenderer.invoke("link:find", hosts),
  linkInstall: (hosts, typed) => ipcRenderer.invoke("link:install", hosts, typed),
  linkStopInstall: () => ipcRenderer.invoke("link:stopInstall"),
  onLinkInstalling: (fn) => listen("link:installing", fn),
  linkList: (host, port, code) => ipcRenderer.invoke("link:list", host, port, code),
  linkGet: (host, port, id, media, code) => ipcRenderer.invoke("link:get", host, port, id, media, code),
  linkPut: (host, port, id, media, data, code, was) => ipcRenderer.invoke("link:put", host, port, id, media, data, code, was),
  linkGame: (host, port, code) => ipcRenderer.invoke("link:game", host, port, code),
  linkScan: (host, port, stride, end, min, code) => ipcRenderer.invoke("link:scan", host, port, stride, end, min, code),
  linkRead: (host, port, at, size, code) => ipcRenderer.invoke("link:read", host, port, at, size, code),
  linkWrite: (host, port, at, data, code, was) => ipcRenderer.invoke("link:write", host, port, at, data, code, was),
  mgbaHello: () => ipcRenderer.invoke("mgba:hello"),
  mgbaRead: (at, size) => ipcRenderer.invoke("mgba:read", at, size),
  mgbaSwap: (at, before, after) => ipcRenderer.invoke("mgba:swap", at, before, after),
  linkKeep: (name, data) => ipcRenderer.invoke("link:keep", name, data),
  setDirty: (value) => ipcRenderer.send("dirty", value),
  setTheme: (theme) => ipcRenderer.send("theme", theme),
  setZoom: (zoom) => {
    webFrame.setZoomFactor(zoom);
    ipcRenderer.send("zoom", zoom);
  },
  setAutoUpdate: (on) => ipcRenderer.send("update:auto", on),
  quit: () => ipcRenderer.send("quit"),
  reload: () => ipcRenderer.send("reload"),
  setWords: (map) => ipcRenderer.send("lang:words", map),
  arcaThere: () => ipcRenderer.invoke("arca:there"),
  arcaSend: (text) => ipcRenderer.invoke("arca:send", text),
  devtools: () => ipcRenderer.send("devtools"),
});
