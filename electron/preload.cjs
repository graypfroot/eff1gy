const { contextBridge, ipcRenderer, webUtils } = require("electron");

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
  write: (file, data, keepBackup) => ipcRenderer.invoke("file:write", file, data, keepBackup),
  saveAs: (name, data, ext, keepBackup) => ipcRenderer.invoke("file:saveAs", name, data, ext, keepBackup),
  backup: (file, keep) => ipcRenderer.invoke("file:backup", file, keep),
  pathFor: (file) => webUtils.getPathForFile(file),
  info: () => ipcRenderer.invoke("app:info"),
  official: () => ipcRenderer.invoke("app:official"),
  openBackups: () => ipcRenderer.invoke("backups:open"),
  checkUpdates: () => ipcRenderer.invoke("update:check"),
  updateState: () => ipcRenderer.invoke("update:state"),
  installUpdate: () => ipcRenderer.invoke("update:install"),
  onUpdate: (fn) => listen("update", fn),
  onFileOpened: (fn) => listen("file:opened", fn),
  onFileChanged: (fn) => listen("file:changed", fn),
  watch: (file) => ipcRenderer.invoke("file:watch", file),
  scanEmulators: (extra) => ipcRenderer.invoke("emu:scan", extra),
  pickFolder: () => ipcRenderer.invoke("emu:folder"),
  linkFind: (hosts) => ipcRenderer.invoke("link:find", hosts),
  linkList: (host, port) => ipcRenderer.invoke("link:list", host, port),
  linkGet: (host, port, id, media) => ipcRenderer.invoke("link:get", host, port, id, media),
  linkPut: (host, port, id, media, data) => ipcRenderer.invoke("link:put", host, port, id, media, data),
  linkKeep: (name, data) => ipcRenderer.invoke("link:keep", name, data),
  setDirty: (value) => ipcRenderer.send("dirty", value),
  setTheme: (theme) => ipcRenderer.send("theme", theme),
  setAutoUpdate: (on) => ipcRenderer.send("update:auto", on),
  quit: () => ipcRenderer.send("quit"),
  reload: () => ipcRenderer.send("reload"),
  devtools: () => ipcRenderer.send("devtools"),
});
