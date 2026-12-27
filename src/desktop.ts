export interface OpenedFile {
  path: string;
  name: string;
  data: Uint8Array;
  version?: string;
}

export interface EmuSave {
  path: string;
  emulator: string;
  mtime: number;
  size: number;
}

export type InstallTrouble = "download" | "nobody" | "lost" | "full" | "refused" | "stopped";
export interface Installing {
  stage: "getting" | "waiting" | "sending";
  percent?: number;
}

export interface LinkConsole {
  host: string;
  port: number;
  console: string;
}

export interface LinkSave {
  id: string;
  media: number;
  size: number;
  name: string;
  user?: string;
  file?: string;
}

export interface UpdateStatus {
  state: "idle" | "checking" | "downloading" | "available" | "current" | "ready" | "error" | "unavailable";
  version?: string;
  percent?: number;
  message?: string;
}

export interface Desktop {
  platform: string;
  open(): Promise<OpenedFile | null>;
  pick(exts: string[]): Promise<OpenedFile | null>;
  read(path: string): Promise<OpenedFile>;
  initialFile(): Promise<OpenedFile | null>;
  write(path: string, data: Uint8Array, keepBackups?: number, expect?: string): Promise<string>;
  saveAs(name: string, data: Uint8Array, ext?: string, keepBackups?: number, opts?: { export?: boolean; current?: string }): Promise<{ path: string; name: string; version?: string; same?: boolean } | null>;
  backup(path: string, keep?: number): Promise<boolean>;
  pathFor(file: File): string;
  info(): Promise<{ version: string; platform: string; packaged: boolean }>;
  accent?(): Promise<string>;
  onAccent?(fn: (color: string) => void): () => void;
  official?(): Promise<boolean>;
  openBackups(): Promise<string>;
  checkUpdates(): Promise<UpdateStatus>;
  updateState(): Promise<UpdateStatus>;
  installUpdate(): Promise<boolean>;
  onUpdate(fn: (s: UpdateStatus) => void): () => void;
  onFileOpened(fn: (f: OpenedFile) => void): () => void;
  onFileChanged?(fn: (f: OpenedFile) => void): () => void;
  onFileUnreadable?(fn: (f: { path: string; name: string; reason: string }) => void): () => void;
  watch?(path: string | null): Promise<boolean>;
  scanEmulators?(extra: string[]): Promise<EmuSave[]>;
  pickFolder?(): Promise<string | null>;
  linkFind?(hosts?: string[]): Promise<LinkConsole[]>;
  linkInstall?(hosts: string[], typed: string): Promise<{ ok: true; host: string; version: string } | { ok: false; why: InstallTrouble }>;
  linkStopInstall?(): Promise<void>;
  onLinkInstalling?(fn: (s: Installing) => void): () => void;
  linkList?(host: string, port: number, code?: string): Promise<LinkSave[]>;
  linkGet?(host: string, port: number, id: string, media: number, code?: string): Promise<Uint8Array>;
  linkPut?(host: string, port: number, id: string, media: number, data: Uint8Array, code?: string, was?: string): Promise<boolean>;
  linkKeep?(name: string, data: Uint8Array): Promise<boolean>;
  linkGame?(host: string, port: number, code?: string): Promise<{ app: string; name: string }>;
  mgbaHello?(): Promise<{ code: string; title: string }>;
  mgbaRead?(at: string, size: number): Promise<Uint8Array>;
  mgbaSwap?(at: string, before: Uint8Array, after: Uint8Array): Promise<boolean>;
  linkScan?(host: string, port: number, stride: number, end: number, min: number, code?: string): Promise<{ addr: string; count: number }[]>;
  linkRead?(host: string, port: number, at: string, size: number, code?: string): Promise<Uint8Array>;
  linkWrite?(host: string, port: number, at: string, data: Uint8Array, code?: string, was?: string): Promise<boolean>;
  setDirty(value: boolean | Record<string, boolean>): void;
  setTheme(theme: string): void;
  setZoom?(zoom: number): void;
  setAutoUpdate?(on: boolean): void;
  quit(): void;
  reload?(): void;
  setWords?(map: Record<string, string>): void;
  arcaThere?(): Promise<boolean>;
  arcaSend?(text: string): Promise<boolean>;
  pluginsList?(): Promise<{ id: string; code: string }[]>;
  pluginsAdd?(): Promise<{ id: string; code: string } | null>;
  pluginsRemove?(id: string): Promise<boolean>;
  devtools(): void;
}

export const desktop = (window as unknown as { desktop?: Desktop }).desktop;

export function pickInBrowser(): Promise<OpenedFile | null> {
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.onchange = async () => {
      const file = input.files?.[0];
      resolve(file ? { path: "", name: file.name, data: new Uint8Array(await file.arrayBuffer()) } : null);
    };
    input.oncancel = () => resolve(null);
    input.click();
  });
}

export function download(name: string, data: Uint8Array) {
  const url = URL.createObjectURL(new Blob([data as BlobPart], { type: "application/octet-stream" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
