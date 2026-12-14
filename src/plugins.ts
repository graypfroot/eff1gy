import { desktop, pickInBrowser } from "./desktop";

export const SDK = `"use strict";
const eff1gy = (() => {
  let seq = 0;
  const pending = new Map();
  const commands = new Map();
  const call = (method, ...args) => new Promise((resolve, reject) => {
    const id = ++seq;
    pending.set(id, [resolve, reject]);
    postMessage({ eff1gy: 1, type: "call", id, method, args });
  });
  onmessage = (e) => {
    const m = e.data;
    if (!m || m.eff1gy !== 1) return;
    if (m.type === "result") {
      const p = pending.get(m.id);
      if (!p) return;
      pending.delete(m.id);
      if (m.ok) p[0](m.value);
      else p[1](new Error(m.error));
    } else if (m.type === "run") {
      const fn = commands.get(m.id);
      if (fn) Promise.resolve().then(fn).catch((err) => call("ui.toast", String((err && err.message) || err), true));
    }
  };
  return Object.freeze({
    plugin: (info) => postMessage({ eff1gy: 1, type: "plugin", name: String((info && info.name) || ""), version: String((info && info.version) || "") }),
    command: (label, fn) => {
      const id = "c" + commands.size;
      commands.set(id, fn);
      postMessage({ eff1gy: 1, type: "command", id, label: String(label) });
    },
    save: Object.freeze({
      info: () => call("save.info"),
      all: () => call("save.all"),
      get: (loc) => call("save.get", loc),
      set: (loc, patch) => call("save.set", loc, patch),
      add: (patch) => call("save.add", patch),
      remove: (loc) => call("save.remove", loc),
      selected: () => call("save.selected"),
    }),
    legality: Object.freeze({ check: (loc) => call("legality.check", loc), fix: (loc) => call("legality.fix", loc) }),
    showdown: Object.freeze({ import: (text) => call("showdown.import", String(text)), export: (loc) => call("showdown.export", loc) }),
    data: Object.freeze({ species: () => call("data.species"), moves: () => call("data.moves"), items: () => call("data.items") }),
    ui: Object.freeze({ toast: (text) => call("ui.toast", String(text)) }),
  });
})();
self.eff1gy = eff1gy;
`;

export type PluginApi = Record<string, (...args: unknown[]) => unknown>;

export interface PluginFile {
  id: string;
  code: string;
}

export interface LoadedPlugin {
  id: string;
  name: string;
  version: string;
  commands: { id: string; label: string }[];
  error?: string;
}

const STORE = "plugins";
const OFF = "pluginsOff";

export async function listPlugins(): Promise<PluginFile[]> {
  if (desktop?.pluginsList) return desktop.pluginsList();
  try {
    return JSON.parse(localStorage.getItem(STORE) ?? "[]");
  } catch {
    return [];
  }
}

export async function addPlugin(): Promise<PluginFile | null> {
  if (desktop?.pluginsAdd) return desktop.pluginsAdd();
  const f = await pickInBrowser();
  if (!f || !/\.js$/i.test(f.name)) return null;
  const file = { id: f.name.replace(/[^\w .()-]/g, "_"), code: new TextDecoder().decode(f.data) };
  const all = (await listPlugins()).filter((p) => p.id !== file.id);
  localStorage.setItem(STORE, JSON.stringify([...all, file]));
  return file;
}

export async function removePlugin(id: string) {
  if (desktop?.pluginsRemove) return desktop.pluginsRemove(id);
  localStorage.setItem(STORE, JSON.stringify((await listPlugins()).filter((p) => p.id !== id)));
  return true;
}

export const pluginsOff = (): Set<string> => {
  try {
    return new Set(JSON.parse(localStorage.getItem(OFF) ?? "[]"));
  } catch {
    return new Set();
  }
};

export const setPluginOn = (id: string, on: boolean) => {
  const off = pluginsOff();
  if (on) off.delete(id);
  else off.add(id);
  localStorage.setItem(OFF, JSON.stringify([...off]));
};

export class PluginHost {
  private frames = new Map<string, HTMLIFrameElement>();
  readonly plugins = new Map<string, LoadedPlugin>();

  constructor(private api: () => PluginApi, private onChange: () => void) {
    window.addEventListener("message", this.onMessage);
  }

  dispose() {
    window.removeEventListener("message", this.onMessage);
    for (const id of [...this.frames.keys()]) this.unload(id);
  }

  load(file: PluginFile) {
    this.unload(file.id);
    const frame = document.createElement("iframe");
    frame.setAttribute("sandbox", "allow-scripts");
    frame.style.display = "none";
    frame.src = "./plugin-host.html";
    frame.dataset.plugin = file.id;
    this.frames.set(file.id, frame);
    this.plugins.set(file.id, { id: file.id, name: file.id.replace(/\.js$/, ""), version: "", commands: [] });
    (frame as HTMLIFrameElement & { code?: string }).code = `${SDK}\ntry {\n${file.code}\n} catch (e) { eff1gy.ui.toast(String((e && e.message) || e)); }\n`;
    document.body.appendChild(frame);
    this.onChange();
  }

  unload(id: string) {
    this.frames.get(id)?.remove();
    this.frames.delete(id);
    this.plugins.delete(id);
    this.onChange();
  }

  run(id: string, command: string) {
    this.frames.get(id)?.contentWindow?.postMessage({ eff1gy: 1, type: "run", id: command }, "*");
  }

  private onMessage = (e: MessageEvent) => {
    const entry = [...this.frames].find(([, f]) => f.contentWindow === e.source);
    if (!entry) return;
    const [id, frame] = entry;
    const m = e.data;
    const p = this.plugins.get(id);
    if (!m || m.eff1gy !== 1 || !p) return;
    const reply = (msg: object) => frame.contentWindow?.postMessage({ eff1gy: 1, ...msg }, "*");
    if (m.type === "ready") {
      reply({ type: "load", code: (frame as HTMLIFrameElement & { code?: string }).code });
    } else if (m.type === "plugin") {
      p.name = String(m.name || p.name).slice(0, 60);
      p.version = String(m.version || "").slice(0, 20);
      this.onChange();
    } else if (m.type === "command" && p.commands.length < 30) {
      p.commands.push({ id: String(m.id), label: String(m.label).slice(0, 60) });
      this.onChange();
    } else if (m.type === "error") {
      p.error = String(m.text).slice(0, 200);
      this.onChange();
    } else if (m.type === "call") {
      const fn = Object.prototype.hasOwnProperty.call(this.api(), m.method) ? this.api()[m.method] : null;
      const args = Array.isArray(m.args) ? m.args : [];
      Promise.resolve()
        .then(() => {
          if (!fn) throw new Error(`no such call: ${String(m.method)}`);
          return fn(...args);
        })
        .then((value) => reply({ type: "result", id: m.id, ok: true, value }), (err) => reply({ type: "result", id: m.id, ok: false, error: String(err?.message ?? err) }));
    }
  };
}
