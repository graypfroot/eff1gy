// for arca, bytte and samle. windows and linux get it in the background and swap on restart, a mac gets sent to the download
function makeUpdates({ app, ipcMain, shell, send, macDownload, every = 4 * 60 * 60 * 1000 }) {
  const mac = process.platform === "darwin";
  let status = { state: "idle" };
  let updater = null;
  const set = (next) => {
    status = next;
    send("update", status);
  };
  const failed = (e) => set({ state: "error", message: String(e?.message ?? e).split("\n")[0] });
  if (app.isPackaged) {
    try {
      updater = require("electron-updater").autoUpdater;
    } catch {
      updater = null;
    }
  }
  if (updater) {
    updater.autoDownload = !mac;
    updater.autoInstallOnAppQuit = true;
    updater.on("update-available", (i) => status.state !== "ready" && set(mac ? { state: "available", version: i.version } : { state: "downloading", version: i.version, percent: 0 }));
    updater.on("download-progress", (p) => status.state !== "ready" && set({ state: "downloading", version: status.version, percent: Math.round(p.percent) }));
    updater.on("update-downloaded", (i) => set({ state: "ready", version: i.version }));
    updater.on("update-not-available", () => status.state !== "ready" && set({ state: "current" }));
    updater.on("error", (e) => status.state === "checking" && failed(e));
  }

  const check = () => {
    if (!updater) {
      set({ state: "unavailable" });
      return status;
    }
    if (["ready", "downloading", "checking"].includes(status.state)) return status;
    set({ state: "checking" });
    updater.checkForUpdates().then((r) => !r && status.state === "checking" && set({ state: "current" }), failed);
    return status;
  };

  ipcMain.handle("update:check", () => check());
  ipcMain.handle("update:state", () => status);
  ipcMain.handle("update:install", () => {
    if (mac && status.state === "available") return shell.openExternal(macDownload);
    if (status.state === "ready" && updater) updater.quitAndInstall(true, true);
  });
  ipcMain.handle("app:version", () => app.getVersion());

  return {
    start() {
      if (!updater) return;
      const quiet = () => updater.checkForUpdates().catch(() => {});
      quiet();
      setInterval(quiet, every);
    },
  };
}

module.exports = { makeUpdates };
