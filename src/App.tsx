import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { said, t } from "./lib/i18n";
import { desktop, download, pickInBrowser, type OpenedFile, type UpdateStatus } from "./desktop";
import { cloneMon, FORMATS, openSave, PARTY, type GameEvents, type Loc, type Mon, type RawBlock, type SaveFile } from "./lib";
import { mergeBlocks, snapshotBlocks } from "./lib/rawmerge";
import { same } from "./lib/bytes";
import { check, loadLearnsets, type Learnsets } from "./lib/check";
import { History } from "./lib/history";
import { addHex, canLive, changedRanges, lineUp, locate, type LineUp } from "./lib/liveram";
import { PER_BOX } from "./lib/scblock/save";
import mgbaScript from "../link/mgba/eff1gy.lua?raw";
import { legalize } from "./lib/legalize";
import { adopt, snapshot } from "./lib/transfer";
import { BlocksPanel } from "./components/Blocks";
import { addPlugin, listPlugins, PluginHost, pluginsOff, removePlugin, setPluginOn, type PluginFile } from "./plugins";
import { makePluginApi, type PluginContext } from "./pluginApi";
import { EventsPanel } from "./components/Events";
import { GiftDialog } from "./components/Gifts";
import { buildGift, eventPlace, type Gift } from "./lib/giftdb";
import type { Recovered } from "./lib/recover";
import { Dialog, Modal } from "./components/Dialog";
import { Toasts, type Toast } from "./components/Toasts";
import { UpdateCheck } from "./components/Updates";
import { BatchDialog, CheckDialog, LegalizeDialog, LivingDexDialog, ShowdownDialog, UpdateDialog, type LegalFix, type Stuck } from "./components/Dialogs";
import { dexSteps, placeAll, type DexOptions } from "./lib/livingdex";
import { paced, type Step } from "./lib/pace";
import { Working } from "./components/Working";
import { buildSet } from "./lib/importset";
import { applyShowdown, parseShowdown, toShowdown } from "./lib/showdown";
import { NATURES } from "./lib/data";
import { Editor } from "./components/Editor";
import { Plaque } from "./components/Plaque";
import { Icon } from "./components/Icon";
import { MenuPanel, TitleBar, useShortcuts, type MenuDef, type MenuEntry } from "./components/Menu";
import { BagPanel, TrainerPanel } from "./components/Panels";
import { boxLabel, matches, slotName, Storage } from "./components/Storage";
import { Seg } from "./components/controls";
import { readingTime, useAccess, zoomBy } from "./access";
import { focusPicked, nextPane } from "./focus";
import { EmuSaves } from "./components/EmuSaves";
import { ConsoleSaves, type LinkTarget } from "./components/ConsoleSaves";
import { links } from "./lib/link";
import { OnceNotices, type Notice } from "./components/Notices";
import { SettingsDialog } from "./components/Settings";
import { getSettings, setSettings, useSettings } from "./settings";
import { loadLanguage, resolve, tNodes } from "./locale";
import { placeEncounter } from "./lib/encounters";
import { stash } from "./stash";

const CHANGED = "Another program changed this file since Eff1gy read it";
const REFUSED = /nothing was written|mGBA said: (moved|that address isn't in the game's ram|unaligned write|no game loaded in mGBA)/;

export const DISCLAIMER =
  "Eff1gy does not approve of cheating in competitive games. Do not use genned pokemon in competitive play.";

const OFFICIAL_HOSTS = ["graypfroot.github.io", "localhost", "127.0.0.1"];
const OFFICIAL_URL = "https://github.com/graypfroot/eff1gy";

export const FREE = "If someone sold you Eff1gy, you got scammed. The only real download is github.com/graypfroot/eff1gy.";

const NOTICES: Notice[] = [
  { tone: "warn", title: "Not for competitive play", text: DISCLAIMER },
  { tone: "free", title: "Free and ad-free for life", text: FREE },
];

type View = "Boxes" | "Trainer" | "Bag" | "Events" | "Blocks";

interface Doc {
  save: SaveFile;
  path: string;
  emulator?: string;
  live?: boolean;
  link?: LinkTarget;
  version?: string;
}

type LiveNote = "restart" | "overwrote" | "conflict";

const print = (m: Mon) => JSON.stringify([m.species, m.form, m.pid, m.level, m.ivs, m.evs, m.moves, m.nickname, m.item, m.ability, m.nature, m.ball, m.otName, m.pokerus]);
const PLAYED = new Set(["hours", "minutes", "seconds"]);
const fields = (s: SaveFile) => new Map<string, string>([
  ...[...s.all()].map(([m, loc]): [string, string] => [`${loc.box}:${loc.index}`, print(m)]),
  ...Object.entries(s.trainer).filter(([k]) => !PLAYED.has(k)).map(([k, v]): [string, string] => [`trainer:${k}`, JSON.stringify(v)]),
  ...s.pockets.map((p): [string, string] => [`bag:${p.name}`, JSON.stringify(p.slots)]),
  ...s.boxes.map((b, i): [string, string] => [`boxname:${i}`, b.name]),
]);

async function clobbered(before: Uint8Array | null, mine: Uint8Array, now: Uint8Array, name: string) {
  if (!before) return false;
  try {
    const saves = await Promise.all([before, mine, now].map((b) => openSave(b, name)));
    const [o, w, n] = saves.map(fields);
    let kept = 0;
    let lost = 0;
    for (const k of new Set([...o.keys(), ...w.keys()])) {
      if (o.get(k) === w.get(k)) continue;
      if (n.get(k) === w.get(k)) kept++;
      else if (n.get(k) === o.get(k)) lost++;
    }
    return lost > 0;
  } catch {
    return false;
  }
}

const fits = (s: SaveFile, l: Loc) => (l.box === PARTY ? l.index < 6 : l.box >= 0 && l.box < s.boxes.length && l.index < s.boxes[l.box].slots.length);

let toastId = 0;

export function App() {
  const [doc, setDoc] = useState<Doc | null>(null);
  const docGen = useRef(0);
  const saveSeq = useRef(0);
  const lastSaved = useRef(0);
  const [rev, setRev] = useState(0);
  const [unsaved, setUnsaved] = useState(false);
  const [sel, setSel] = useState<Loc | null>(null);
  const [box, setBox] = useState(0);
  const [view, setViewNow] = useState<View>("Boxes");
  const [work, setWork] = useState<{ save: SaveFile; dirty: boolean; base: Map<string, RawBlock> } | null>(null);
  const [events, setEvents] = useState<GameEvents | null>(null);
  const [pane, setPane] = useState<"boxes" | "mon">("boxes");
  const narrow = useNarrow();
  const [filter, setFilter] = useState("");
  const [hover, setHover] = useState<Mon | null>(null);
  const [ctx, setCtx] = useState<{ loc: Loc; x: number; y: number; byKeys: boolean } | null>(null);
  const [about, setAbout] = useState(false);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [update, setUpdate] = useState<UpdateStatus | null>(null);
  const [version, setVersion] = useState("");
  const [unofficial, setUnofficial] = useState(false);
  const [fileOver, setFileOver] = useState(false);
  const [clip, setClip] = useState<{ mon: Mon; from: SaveFile } | null>(null);
  const [cut, setCut] = useState<Mon | null>(null);
  const [heard, setHeard] = useState("");
  const [learn, setLearn] = useState<Learnsets | null>(null);
  const settings = useSettings();
  useAccess();
  const [lang, setLang] = useState(() => resolve(settings.language));
  const autoBackup = settings.backups;
  const [showSettings, setShowSettings] = useState(false);
  const [noticeKey, setNoticeKey] = useState(0);
  const [askBackup, setAskBackup] = useState(false);
  const backupOn = useRef(autoBackup);
  backupOn.current = autoBackup;
  const [dialog, setDialog] = useState<"batch" | "check" | "update" | "showdown" | "dex" | "gifts" | null>(null);
  const [legal, setLegal] = useState<{ fixes: LegalFix[]; stuck: Stuck[]; left: number } | null>(null);
  const [liveNote, setLiveNote] = useState<LiveNote | null>(null);
  const [arca, setArca] = useState(false);
  useEffect(() => {
    void desktop?.arcaThere?.().then(setArca).catch(() => {});
  }, []);
  const onDisk = useRef<Uint8Array | null>(null);
  const written = useRef<{ path: string; bytes: Uint8Array; before: Uint8Array | null } | null>(null);
  const incoming = useRef<OpenedFile | null>(null);
  const docRef = useRef<Doc | null>(null);
  docRef.current = doc;
  const noteRef = useRef(liveNote);
  noteRef.current = liveNote;
  const history = useRef<History | null>(null);
  const verdicts = useRef(new Map<Mon, { rev: number; learn: Learnsets | null; bad: boolean }>());
  const [recent, setRecent] = useState<string[]>(() => {
    try {
      const list: unknown = JSON.parse(localStorage.getItem("recent") ?? "[]");
      return Array.isArray(list) ? list.filter((p): p is string => typeof p === "string") : [];
    } catch {
      return [];
    }
  });
  const search = useRef<HTMLInputElement>(null);
  const dirty = useRef(false);
  const damaged = useRef(false);

  const save = doc?.save ?? null;

  const mon = save && sel ? save.get(sel) : null;
  useEffect(() => {
    setSel((s) => (s && s.box !== PARTY && s.box !== box ? null : s));
  }, [box]);
  const lifted = cut && save?.find(cut) ? cut : null;

  const drop = useCallback((id: number) => setToasts((t) => t.filter((x) => x.id !== id)), []);
  const toast = useCallback((text: string, err = false) => {
    const id = ++toastId;
    setToasts((t) => [...t, { id, text, err }]);
    const ms = readingTime(text, err ? 5000 : 2400);
    if (ms < Infinity) setTimeout(() => drop(id), ms);
  }, [drop]);

  useEffect(() => {
    setWork(null);
    setEvents(null);
  }, [save]);

  useEffect(() => {
    if (view !== "Events" || !save || events) return;
    let live = true;
    void save.events().then((e) => live && setEvents(e));
    return () => {
      live = false;
    };
  }, [view, save, events]);

  useEffect(() => {
    if (view !== "Blocks" || !save || work) return;
    let live = true;
    void openSave(save.export(), save.fileName || "main").then((w) => live && setWork({ save: w, dirty: false, base: snapshotBlocks(w) }));
    return () => {
      live = false;
    };
  }, [view, save, work]);

  dirty.current = unsaved || !!work?.dirty;

  const applyBlocks = useCallback(async (): Promise<SaveFile | boolean> => {
    if (!work?.dirty || !save) return true;
    try {
      const now = await openSave(save.export(), save.fileName || "main");
      const both = mergeBlocks(now, work.save, work.base);
      if (both.length) {
        toast(t("{blocks} changed somewhere else too, so nothing was applied", { blocks: both.join(", ") }), true);
        return false;
      }
      const next = await openSave(now.packRaw() ?? now.export(), save.fileName || "main");
      docGen.current++;
      setDoc((d) => (d ? { ...d, save: next } : d));
      setBox((b) => Math.min(b, next.boxes.length - 1));
      setUnsaved(true);
      setWork(null);
      toast(t("Block edits applied"));
      return next;
    } catch (e) {
      toast(t("The edited save doesn't open anymore, so nothing was applied: {error}", { error: said(e) }), true);
      return false;
    }
  }, [work, save, toast]);

  const setView = useCallback((to: View) => {
    if (view === "Blocks" && to !== "Blocks" && work?.dirty) void applyBlocks().then((ok) => ok && setViewNow(to));
    else {
      if (to !== "Blocks") setWork(null);
      setViewNow(to);
    }
  }, [view, work, applyBlocks]);

  const edits = useRef(0);
  const changed = useCallback(() => {
    history.current?.record();
    edits.current++;
    setWork((w) => (w && !w.dirty ? null : w));
    setHover(null);
    setRev((r) => r + 1);
    setUnsaved(true);
  }, []);

  useEffect(() => {
    history.current = save ? new History(save) : null;
    verdicts.current.clear();
    setLearn(null);
    if (!save) return;
    let live = true;
    void loadLearnsets(save).then((l) => live && setLearn(l));
    return () => {
      live = false;
    };
  }, [save]);

  const step = useCallback((redo: boolean) => {
    const at = document.activeElement as HTMLElement | null;
    if (at?.matches("input, textarea")) at.blur();
    const h = history.current;
    if (!h || !(redo ? h.redo() : h.undo())) return;
    edits.current++;
    setHover(null);
    setRev((r) => r + 1);
    setUnsaved(true);
  }, []);

  const [ram, setRam] = useState<{ link?: LinkTarget; targets: string[]; last: Uint8Array; game: string } | null>(null);
  const [ramBusy, setRamBusy] = useState(false);
  const ramRef = useRef(ram);
  ramRef.current = ram;
  const ramQueue = useRef(Promise.resolve());

  const stopLive = useCallback(() => setRam(null), []);

  const findInMgba = useCallback(async (mine: Uint8Array, stride: number, slots: number): Promise<LineUp> => {
    const ewram = await desktop!.mgbaRead!("2000000", 0x40000);
    const iwram = await desktop!.mgbaRead!("3000000", 0x8000);
    return locate(ewram, 0x2000000, mine, stride, slots, iwram);
  }, []);

  const goLive = useCallback(async () => {
    const l = doc?.link;
    const s = doc?.save;
    if (!s || !canLive(s) || (!l && !desktop)) return;
    if (unsaved && !window.confirm(t("Box edits you haven't saved will be lost."))) return;
    setRamBusy(true);
    try {
      const { stride, end, slots } = s.liveLayout();
      let hit: LineUp;
      let game: string;
      if (l) {
        if (!links.canLive(l)) return;
        game = (await links.game(l)).name;
        const runs = (await links.scan(l, stride, end, PER_BOX)).filter((r) => r.count >= slots);
        if (!runs.length) throw new Error(t("Couldn't find the boxes in {game}. Make sure it's past the title screen.", { game }));
        const found = [];
        for (const r of runs) found.push({ addr: r.addr, bytes: await links.read(l, r.addr, r.count * stride) });
        hit = lineUp(s.liveBoxes(), found, stride, slots);
      } else {
        if (!desktop?.mgbaHello || !desktop.mgbaRead) return;
        await desktop.mgbaHello();
        game = "mGBA";
        hit = await findInMgba(s.liveBoxes(), stride, slots);
      }
      if ("error" in hit) throw new Error(t(hit.error));
      s.liveLoad(hit.ram);
      history.current = new History(s);
      edits.current++;
      setRev((r) => r + 1);
      setRam({ link: l, targets: hit.targets, last: hit.ram.slice(), game });
    } catch (e) {
      toast(said(e), true);
    } finally {
      setRamBusy(false);
    }
  }, [doc, unsaved, toast, findInMgba]);

  useEffect(() => {
    setRam(null);
  }, [save]);

  useEffect(() => {
    const s = save;
    if (!ram || !s || !canLive(s) || !desktop) return;
    const timer = setTimeout(() => {
      ramQueue.current = ramQueue.current.then(async () => {
        const cur = ramRef.current;
        if (!cur || cur !== ram) return;
        const { stride, slots } = s.liveLayout();
        const next = s.liveBoxes();
        const done: { at: string; before: Uint8Array; after: Uint8Array }[] = [];
        const ranges = changedRanges(cur.last, next, stride);
        try {
          for (const r of ranges) {
            const before = cur.last.slice(r.offset, r.offset + r.bytes.length);
            const l = cur.link;
            if (l) {
              for (const at of cur.targets) {
                await links.write(l, addHex(at, r.offset), r.bytes, before);
                done.push({ at: addHex(at, r.offset), before, after: r.bytes });
              }
            } else {
              const put = async () => {
                for (const at of cur.targets) {
                  await desktop!.mgbaSwap!(addHex(at, r.offset), before, r.bytes);
                  done.push({ at: addHex(at, r.offset), before, after: r.bytes });
                }
              };
              // emerald and frlg move their save data around on map changes, so find it again and retry once
              await put().catch(async () => {
                const hit = await findInMgba(cur.last, stride, slots);
                if ("error" in hit) throw new Error(t(hit.error));
                cur.targets = hit.targets;
                await put();
              });
            }
          }
        } catch (e) {
          let back = true;
          for (const d of done.reverse()) {
            await (cur.link ? links.write(cur.link, d.at, d.before, d.after) : desktop!.mgbaSwap!(d.at, d.after, d.before)).catch(() => (back = false));
          }
          throw Object.assign(e instanceof Error ? e : new Error(String(e)), { partway: !back || !REFUSED.test(String((e as Error)?.message ?? e)) });
        }
        for (const r of ranges) cur.last.set(r.bytes, r.offset);
      }).catch((e) => {
        setRam(null);
        toast(e?.partway ? t("Live editing stopped partway, so the game might only have some of the change: {error}", { error: said(e) }) : t("Live editing stopped: {error}", { error: said(e) }), true);
      });
    }, 250);
    return () => clearTimeout(timer);
  }, [rev, ram, save, toast, findInMgba]);

  const exportFile = useCallback(async (name: string, bytes: Uint8Array, ext: string) => {
    try {
      await desktop?.saveAs(name, bytes, ext, undefined, { export: true, current: docRef.current?.path || undefined });
    } catch (e) {
      toast(said(e), true);
    }
  }, [toast]);

  const saveScript = useCallback(async () => {
    const bytes = new TextEncoder().encode(mgbaScript);
    if (desktop) await exportFile("eff1gy.lua", bytes, "lua");
    else download("eff1gy.lua", bytes);
  }, [exportFile]);

  const issues = useMemo(() => {
    if (!save || !mon || !settings.legality) return [];
    return check(save, mon, learn).filter((i) => i.severe || !settings.seriousOnly);
  }, [save, mon, learn, rev, settings.legality, settings.seriousOnly, lang]);

  const reportIssue = useCallback(() => {
    const os = { win32: "Windows", darwin: "Mac", linux: "Linux" }[desktop?.platform ?? ""] ?? "Phone or browser";
    const q = new URLSearchParams({ template: "bug.yml", platform: os, version: version || "web", game: save?.game ?? "" });
    window.open(`https://github.com/graypfroot/eff1gy/issues/new?${q}`, "_blank");
  }, [save, version]);

  const makeLegal = useCallback(async (mons: [Mon, Loc][]) => {
    if (!save) return;
    const fixes: LegalFix[] = [];
    function* go(save: SaveFile): Generator<Step, true> {
      let done = false;
      try {
        for (const [i, [m, loc]] of mons.entries()) {
          yield { at: i + 1, total: mons.length, name: save.data.species[m.species]?.n };
          fixOne(save, m, loc);
        }
        done = true;
        return true;
      } finally {
        // cancelled halfway, so everything goes back to how it was
        if (!done) for (const f of fixes) Object.assign(mons.find(([, l]) => l === f.loc)![0], cloneMon(f.before));
      }
    }
    const fixOne = (save: SaveFile, m: Mon, loc: Loc) => {
      const before = cloneMon(m);
      const was = [...new Set(check(save, m, learn).map((i) => i.text))];
      const s = getSettings();
      if (!legalize(save, m, learn, { shiny: s.fixShiny, ball: s.fixBall, trainer: s.fixTrainer })) return;
      const now = check(save, m, learn);
      const fixed = was.filter((t) => !now.some((i) => i.text === t));
      if (!fixed.length) {
        Object.assign(m, cloneMon(before));
        return;
      }
      fixes.push({ loc, before, after: cloneMon(m), fixed, still: [...new Set(now.filter((i) => i.severe).map((i) => i.text))] });
    };
    if (!(await paced(mons.length > 1 ? t("Make All Pokémon Legal") : t("Make Legal"), go(save))) || docRef.current?.save !== save) return;
    const stuck: Stuck[] = [];
    let left = 0;
    for (const [m, loc] of mons) {
      const issues = m.bad ? [t("Data is unreadable")] : [...new Set(check(save, m, learn).filter((i) => i.severe).map((i) => i.text))];
      if (!issues.length) continue;
      left++;
      if (!fixes.some((f) => f.loc.box === loc.box && f.loc.index === loc.index)) stuck.push({ loc, mon: m, issues });
    }
    if (!fixes.length && !stuck.length) return toast(t("Nothing to fix"));
    if (fixes.length) changed();
    setLegal({ fixes, stuck, left });
  }, [save, learn, changed, toast]);

  const revertFix = useCallback((fix: LegalFix, undo: boolean) => {
    if (!save) return;
    save.set(fix.loc, cloneMon(undo ? fix.before : fix.after));
    changed();
  }, [save, changed]);

  const flagged = useCallback((m: Mon) => {
    if (!save || !settings.legality || !settings.flagDots) return false;
    const hit = verdicts.current.get(m);
    if (hit && hit.rev === rev && hit.learn === learn) return hit.bad;
    const bad = check(save, m, learn).some((i) => i.severe);
    verdicts.current.set(m, { rev, learn, bad });
    return bad;
  }, [save, learn, rev, settings.legality, settings.flagDots, lang]);

  const remember = useCallback((path: string) => {
    setRecent((list) => [path, ...list.filter((p) => p !== path)].slice(0, 6));
  }, []);
  useEffect(() => {
    stash("recent", JSON.stringify(recent));
  }, [recent]);

  const load = useCallback(async (file: OpenedFile, emulator?: string, link?: LinkTarget) => {
    if (dirty.current && !window.confirm(t("Discard unsaved changes?"))) return;
    try {
      const next = await openSave(file.data, file.name);
      docGen.current++;
      setDoc({ save: next, path: file.path, emulator, live: !!emulator, link, version: file.version });
      onDisk.current = file.data;
      written.current = null;
      setLiveNote(null);
      setBox(Math.min(next.currentBox, next.boxes.length - 1));
      setSel(next.party.length ? { box: PARTY, index: 0 } : null);
      setView("Boxes");
      setFilter("");
      setUnsaved(false);
      if (file.path) remember(file.path);
      if (desktop && file.path) {
        if (backupOn.current === null) setAskBackup(true);
        else if (backupOn.current) void desktop.backup(file.path, getSettings().keepBackups).catch((e) => toast(said(e), true));
      }
      damaged.current = !next.checksOk;
      if (!next.checksOk) toast(t("This save has checksum errors"), true);
    } catch (e) {
      toast(said(e), true);
    }
  }, [toast, remember]);

  const [rescue, setRescue] = useState<{ name: string; result: Recovered } | null>(null);
  const holdEff1gy = useCallback(async () => {
    const file = desktop ? await desktop.open() : await pickInBrowser();
    if (!file) return;
    const { recover } = await import("./lib/recover");
    setRescue({ name: file.name, result: await recover(file.data, file.name) });
  }, []);

  const openDialog = useCallback(async () => {
    const file = desktop ? await desktop.open() : await pickInBrowser();
    if (file) await load(file);
  }, [load]);

  const saveNowRef = useRef<(saveAs: boolean) => Promise<void>>(async () => {});
  const saveNow = useCallback((saveAs: boolean) => saveNowRef.current(saveAs), []);
  const writeDoc = useCallback(async (doc: Doc | null, saveAs: boolean) => {
    if (!doc) return;
    const keep = backupOn.current ? getSettings().keepBackups : 0;
    const target = doc.link ? t("the {game} save on your {console}", { game: doc.link.game, console: doc.link.console }) : doc.path.split(/[\\/]/).pop();
    if ((desktop || doc.link) && !saveAs && (doc.path || doc.link) && getSettings().confirmSave && !window.confirm(t("Overwrite {target}?", { target: target ?? "" }))) return;
    try {
      const at = edits.current;
      const gen = docGen.current;
      const seq = ++saveSeq.current;
      // an older save finishing late shouldnt undo what a newer one already set up
      const current = () => docGen.current === gen && seq > lastSaved.current;
      const bytes = doc.save.export();
      const saved = await openSave(bytes, doc.save.fileName || "main");
      if (doc.link && links.canUse(doc.link) && !saveAs) {
        const l = doc.link;
        if (damaged.current && !window.confirm(t("This save opened with checksum errors. Overwrite it anyway?"))) return;
        await links.put(l, bytes);
        const sent = saved;
        if (current()) {
          damaged.current = !saved.checksOk;
          lastSaved.current = seq;
          if (edits.current === at) setDoc({ save: sent, path: "", link: l });
          setUnsaved(edits.current !== at);
        }
        toast(t("Saved to your {console}.", { console: l.console }));
        return;
      }
      let path = doc.path;
      let name = doc.save.fileName || "save.sav";
      let version = doc.version;
      const inPlace = async (to: string) => {
        if (noteRef.current === "conflict") {
          toast(t("The game just saved this file"), true);
          return null;
        }
        if (damaged.current && !window.confirm(t("This save opened with checksum errors. Overwrite it anyway?"))) return null;
        return desktop!.write(to, bytes, keep, doc.version).catch(async (e: unknown) => {
          if (!String(e).includes(CHANGED)) throw e;
          if (!window.confirm(t("Another program changed this file since Eff1gy opened it. Overwrite it anyway?"))) return null;
          return desktop!.write(to, bytes, keep, (await desktop!.read(to)).version);
        });
      };
      if (desktop) {
        if (saveAs || !path) {
          const where = await desktop.saveAs(path || name, bytes, undefined, keep, { export: false, current: doc.path || undefined });
          if (!where) return;
          path = where.path;
          name = where.name;
          version = where.version;
          if (where.same) {
            const wrote = await inPlace(where.path);
            if (wrote === null) return;
            version = wrote;
          }
        } else {
          const wrote = await inPlace(path);
          if (wrote === null) return;
          version = wrote;
        }
      } else {
        download(name, bytes);
      }
      const same = path === doc.path;
      if (desktop && path && !same) remember(path);
      if (!current()) {
        toast(desktop ? t("Saved") : t("Exported"));
        return;
      }
      damaged.current = !saved.checksOk;
      lastSaved.current = seq;
      const newer = edits.current !== at;
      if (newer) setDoc((d) => d && { ...d, path, version, emulator: same ? d.emulator : undefined, live: same && d.live });
      else setDoc({ save: saved, path, version, emulator: same ? doc.emulator : undefined, live: same && doc.live });
      setUnsaved(newer);
      if (desktop) written.current = { path, bytes, before: same ? onDisk.current : null };
      if (desktop && same && doc.live) {
        setLiveNote(getSettings().restartReminder ? "restart" : null);
        if (!getSettings().restartReminder) toast(t("Saved"));
      } else {
        setLiveNote(null);
        toast(desktop ? t("Saved") : t("Exported"));
      }
      onDisk.current = bytes;
    } catch (e) {
      toast(t("Could not save: {error}", { error: said(e) }), true);
    }
  }, [toast, remember]);
  const write = useCallback((saveAs: boolean, fresh?: SaveFile) => writeDoc(fresh && doc ? { ...doc, save: fresh } : doc, saveAs), [doc, writeDoc]);
  saveNowRef.current = async (saveAs: boolean) => {
    if (!saveAs && noteRef.current === "conflict") return toast(t("The game just saved this file"), true);
    if (!saveAs && !dirty.current) return;
    const applied = view === "Blocks" ? await applyBlocks() : true;
    if (applied) await write(saveAs, applied === true ? undefined : applied);
  };

  const reload = useCallback(async (f: OpenedFile) => {
    const d = docRef.current;
    if (!d) return;
    const next = await openSave(f.data, f.name);
    onDisk.current = f.data;
    damaged.current = !next.checksOk;
    docGen.current++;
    setDoc({ save: next, path: d.path, emulator: d.emulator, live: true, version: f.version });
    setBox((b) => Math.min(b, next.boxes.length - 1));
    setSel((s) => (s && fits(next, s) ? s : null));
    setHover(null);
    setCtx(null);
    setCut(null);
    setUnsaved(false);
  }, []);

  useEffect(() => {
    if (!desktop?.watch) return;
    void desktop.watch(settings.liveReload ? doc?.path || null : null);
  }, [doc?.path, settings.liveReload]);

  useEffect(() => {
    const root = document.documentElement;
    const media = window.matchMedia("(prefers-color-scheme: light)");
    const apply = () => {
      root.dataset.theme = settings.theme === "system" ? (media.matches ? "light" : "dark") : settings.theme;
    };
    apply();
    desktop?.setTheme(settings.theme);
    media.addEventListener("change", apply);
    return () => media.removeEventListener("change", apply);
  }, [settings.theme]);

  useEffect(() => {
    const code = resolve(settings.language);
    let live = true;
    void loadLanguage(code).then(() => live && setLang(code));
    return () => {
      live = false;
    };
  }, [settings.language]);

  useEffect(() => {
    document.documentElement.dataset.box = settings.boxSize;
    document.documentElement.dataset.marks = settings.slotMarks ? "on" : "off";
  }, [settings.boxSize, settings.slotMarks]);

  useEffect(() => {
    desktop?.setAutoUpdate?.(settings.autoUpdate);
  }, [settings.autoUpdate]);

  useEffect(() => {
    if (!desktop?.onFileChanged) return;
    return desktop.onFileChanged((f) => {
      const d = docRef.current;
      if (!d || f.path !== d.path) return;
      const clash = () => {
        incoming.current = f;
        setLiveNote("conflict");
      };
      if (dirty.current) return clash();
      void (async () => {
        const w = written.current?.path === f.path ? written.current : null;
        const lost = !!w && (await clobbered(w.before, w.bytes, f.data, f.name));
        if (docRef.current !== d) return;
        if (dirty.current) return clash();
        try {
          await reload(f);
        } catch (e) {
          toast(t("Couldn't read the game's new save: {error}", { error: said(e) }), true);
          return;
        }
        if (!lost) written.current = null;
        setLiveNote(lost ? "overwrote" : null);
        if (!lost) toast(t("The game saved, so this is its latest save"));
      })();
    });
  }, [reload, toast]);

  useEffect(() => {
    if (!desktop?.onFileUnreadable) return;
    return desktop.onFileUnreadable((f) => {
      if (f.path === docRef.current?.path) toast(t("Couldn't read the game's new save: {error}", { error: f.reason }), true);
    });
  }, [toast]);

  const putBack = useCallback(async () => {
    const d = docRef.current;
    const w = written.current;
    if (!d || !w || w.path !== d.path || !desktop) return;
    if (dirty.current && !window.confirm(t("Discard unsaved changes?"))) return;
    const game = onDisk.current;
    const version = await desktop.write(d.path, w.bytes, backupOn.current ? getSettings().keepBackups : 0, d.version).catch((e: unknown) => {
      toast(t("Could not save: {error}", { error: said(e) }), true);
      return null;
    });
    if (version === null) return;
    await reload({ path: d.path, name: d.path.split(/[\\/]/).pop() ?? "", data: w.bytes, version });
    written.current = { path: d.path, bytes: w.bytes, before: game };
    setLiveNote(getSettings().restartReminder ? "restart" : null);
  }, [reload, toast]);

  const keepMine = useCallback(() => {
    const f = incoming.current;
    incoming.current = null;
    if (f?.version) setDoc((d) => d && { ...d, version: f.version });
    setLiveNote(null);
  }, []);

  const takeGames = useCallback(async () => {
    const f = incoming.current;
    incoming.current = null;
    setLiveNote(null);
    if (f) await reload(f).catch((e) => toast(t("Couldn't read the game's new save: {error}", { error: said(e) }), true));
  }, [reload, toast]);

  const closeDoc = useCallback(() => {
    if (dirty.current && !window.confirm(t("Discard unsaved changes?"))) return;
    setLiveNote(null);
    docGen.current++;
    setDoc(null);
    setSel(null);
    setUnsaved(false);
  }, []);

  const place = useCallback((loc: Loc, m: Mon) => {
    if (!save) return;
    m.dirty = true;
    save.set(loc, m);
    const at = save.find(m);
    if (!at) return toast(t("No room left in the boxes"), true);
    setSel(at);
    changed();
  }, [save, changed, toast]);

  const firstFree = useCallback((): Loc | null => {
    if (!save) return null;
    const order = [box, ...save.boxes.map((_, i) => i).filter((i) => i !== box)];
    for (const b of order) {
      const i = save.boxes[b].slots.indexOf(null);
      if (i >= 0) return { box: b, index: i };
    }
    return null;
  }, [save, box]);

  const target = useCallback((): Loc | null => {
    if (save && sel && !save.get(sel) && (sel.box !== PARTY || save.party.length < 6)) return sel;
    return firstFree();
  }, [save, sel, firstFree]);

  const fresh = useCallback((): Mon | null => {
    if (!save) return null;
    const m = save.blank();
    const s = getSettings();
    if (s.newLevel) {
      save.setLevel(m, s.newLevel);
      if (save.has("met") && m.metLevel > m.level) m.metLevel = m.level;
      placeEncounter(save, m, true);
    }
    if (s.newBall && save.has("ball") && save.lists.balls.some(([v]) => v === s.newBall)) m.ball = s.newBall;
    if (s.newLanguage && save.has("language") && save.lists.languages.some(([v]) => v === s.newLanguage)) m.language = s.newLanguage;
    return m;
  }, [save]);

  const create = useCallback(() => {
    const loc = target();
    const m = fresh();
    if (save && loc && m) place(loc, m);
  }, [save, target, place, fresh]);

  const importShowdown = useCallback(async (text: string, legal: boolean) => {
    if (!save) return;
    const sets = parseShowdown(text);
    if (!sets.length) return toast(t("Nothing to import"), true);
    const used = new Set<string>();
    const free = (): Loc | null => {
      const start = target();
      const order = [...(start ? [start] : []), ...[box, ...save.boxes.map((_, i) => i).filter((i) => i !== box)].flatMap((b) => save.boxes[b].slots.map((_, index) => ({ box: b, index })))];
      return order.find((l) => !save.get(l) && !used.has(`${l.box}:${l.index}`)) ?? null;
    };
    const s = getSettings();
    const notes: string[] = [];
    let first: Loc | null = null;
    let count = 0;
    function* build(save: SaveFile) {
      const out: ReturnType<typeof buildSet>[] = [];
      for (const [i, set] of sets.entries()) {
        yield { at: i + 1, total: sets.length, name: set.species };
        out.push(legal
          ? buildSet(save, () => fresh()!, set, learn, { shiny: s.fixShiny, ball: s.fixBall, trainer: s.fixTrainer })
          : applyShowdown(save, fresh()!, set));
      }
      return out;
    }
    const built = await paced(t("Import Showdown Sets"), build(save));
    if (!built || docRef.current?.save !== save) return;
    setDialog(null);
    for (const r of built) {
      const loc = free();
      if (!loc) {
        notes.push(t("No room left in the boxes"));
        break;
      }
      if ("error" in r) {
        notes.push(r.error);
        continue;
      }
      notes.push(...r.warnings);
      save.set(loc, r.mon);
      // let's go shares one limit between the boxes and the party, so an empty looking slot can still say no
      if (!save.find(r.mon)) {
        notes.push(t("No room left in the boxes"));
        break;
      }
      used.add(`${loc.box}:${loc.index}`);
      first ??= loc;
      count++;
    }
    if (count && first) {
      changed();
      if (first.box !== PARTY) setBox(first.box);
      setSel(first);
    }
    toast([t("Imported {n} Pokémon", { n: count }), ...notes.slice(0, 3)].join(" · "), notes.length > 0);
  }, [save, box, target, fresh, learn, changed, toast]);

  const fillDex = useCallback(async (opts: DexOptions) => {
    if (!save) return;
    const s = getSettings();
    const dex = await paced(t("Fill Living Dex"), dexSteps(save, () => fresh()!, learn, opts, { shiny: s.fixShiny, ball: s.fixBall, trainer: s.fixTrainer }));
    if (!dex || docRef.current?.save !== save) return;
    setDialog(null);
    const { mons, illegal, failed, plain } = dex;
    const order = [box, ...save.boxes.map((_, i) => i).filter((i) => i !== box)].flatMap((b) => save.boxes[b].slots.map((_, index) => ({ box: b, index })));
    const { placed, first } = placeAll(save, mons, order);
    if (placed && first) {
      changed();
      if (first.box !== PARTY) setBox(first.box);
      setSel(first);
    }
    const notes = [t("Added {n} Pokémon", { n: placed })];
    if (illegal && !opts.keepIllegal) notes.push(t("{n} couldn't be made legal", { n: failed.length <= 5 ? failed.join(", ") : illegal }));
    if (plain) notes.push(t("{n} can never be shiny, so they're left out", { n: plain }));
    if (placed < mons.length) notes.push(t("No room left in the boxes"));
    toast(notes.join(" · "), placed < mons.length);
  }, [save, box, fresh, learn, changed, toast]);

  const makeFresh = useCallback(() => fresh()!, [fresh]);

  const addGift = useCallback((g: Gift) => {
    if (!save) return;
    const r = buildGift(save, g, makeFresh, learn);
    const loc = target();
    if (!r?.ok) return toast(t("Couldn't make that one, try again"), true);
    if (!loc) return toast(t("No room left in the boxes"), true);
    place(loc, r.mon);
    toast(t("Added {n} Pokémon", { n: 1 }));
  }, [save, makeFresh, learn, target, place, toast]);

  const unlockClothes = useCallback(() => {
    if (!save) return;
    const n = save.clothesLeft();
    if (n === null) return toast(t("This save is from an older version of the game."), true);
    if (!n) return toast(t("Nothing new to unlock"));
    save.allClothes = true;
    changed();
    toast(t("Unlocked {n} clothing items", { n }));
  }, [save, changed, toast]);

  const pluginCtx = useRef<PluginContext>({ save: null, learn: null, sel: null, box: 0, fresh: () => null, changed: () => {}, toast: () => {} });
  pluginCtx.current = { save, learn, sel, box, fresh, changed, toast };
  const host = useRef<PluginHost | null>(null);
  const [pluginFiles, setPluginFiles] = useState<PluginFile[]>([]);
  const [pluginRev, setPluginRev] = useState(0);
  useEffect(() => {
    const api = makePluginApi(() => pluginCtx.current);
    const h = new PluginHost(() => api, () => setPluginRev((n) => n + 1));
    host.current = h;
    void listPlugins().then((files) => {
      setPluginFiles(files);
      const off = pluginsOff();
      for (const f of files) if (!off.has(f.id)) h.load(f);
    });
    return () => h.dispose();
  }, []);

  const copyText = useCallback((text: string, note: string) => {
    void navigator.clipboard.writeText(text).then(() => toast(note), () => toast(t("Couldn't copy"), true));
  }, [toast]);

  const copy = useCallback(() => {
    if (mon && save) {
      setClip({ mon: cloneMon(mon), from: save });
      setCut(null);
      toast(t("Copied"));
    }
  }, [mon, save, toast]);

  const cutMon = useCallback(() => {
    if (!mon || !sel || !save) return;
    setCut(mon);
  }, [mon, sel, save]);

  const move = useCallback((from: Loc, to: Loc, copyIt = false) => {
    if (!save) return;
    const kept = sel && save.get(sel);
    save.move(from, to, copyIt);
    if (kept) setSel(save.find(kept) ?? sel);
    changed();
  }, [save, sel, changed]);

  const paste = useCallback(() => {
    const from = cut && save?.find(cut);
    if (save && from && sel) {
      if (from.box === sel.box && from.index === sel.index) return setCut(null);
      save.move(from, sel);
      const at = save.find(cut)!;
      if (at.box === from.box && at.index === from.index) return toast(t("That Pokémon cannot be pasted here"), true);
      setCut(null);
      setSel(at);
      return changed();
    }
    if (!save || !clip || !sel) return;
    if (sel.box === PARTY && !save.get(sel) && save.party.length >= 6) return;
    const { mon: arrived, reason, dropped } = adopt(clip.from, save, clip.mon);
    if (!arrived) return toast(reason ?? t("That Pokémon cannot be pasted here"), true);
    place(sel, arrived);
    if (dropped.length) toast(t("Left behind: {list}", { list: dropped.join(", ") }));
  }, [save, clip, cut, sel, place, changed, toast]);

  const remove = useCallback(() => {
    if (!save || !sel || !save.get(sel) || !save.canClear(sel)) return;
    save.set(sel, null);
    changed();
  }, [save, sel, changed]);

  const exportMon = useCallback(async () => {
    if (!save || !mon || mon.bad) return;
    const bytes = save.exportMon(mon);
    if (!bytes) return;
    const name = `${String(mon.species).padStart(3, "0")} - ${mon.nickname || save.data.species[mon.species]?.n}`.replace(/[\\/:*?"<>|\u0000-\u001f]/g, "_") + `.${save.monExt}`;
    if (desktop) await exportFile(name, bytes, save.monExt);
    else download(name, bytes);
  }, [save, mon, exportFile]);

  const importMon = useCallback(async () => {
    if (!save) return;
    const file = desktop ? await desktop.pick([save.monExt]) : await pickInBrowser();
    if (!file) return;
    const m = save.importMon(file.data, file.name);
    const loc = target();
    if (!m) toast(t("Not a .{ext} file for this game", { ext: save.monExt }), true);
    else if (!loc) toast(t("No free slot"), true);
    else place(loc, m);
  }, [save, target, place, toast]);

  const anyDirty = unsaved || !!work?.dirty;
  useEffect(() => desktop?.setDirty(anyDirty), [anyDirty]);

  useEffect(() => {
    if (desktop) void desktop.official?.().then((ok) => setUnofficial(!ok));
    else if (import.meta.env.PROD && !OFFICIAL_HOSTS.includes(location.hostname)) setUnofficial(true);
  }, []);

  useEffect(() => {
    if (!desktop) {
      setVersion(__APP_VERSION__);
      const warn = (e: BeforeUnloadEvent) => dirty.current && e.preventDefault();
      window.addEventListener("beforeunload", warn);
      return () => window.removeEventListener("beforeunload", warn);
    }
    void desktop.info().then((i) => setVersion(i.version));
    void desktop.updateState().then(setUpdate);
    void desktop.initialFile().then((f) => f && load(f));
    const offUpdate = desktop.onUpdate(setUpdate);
    const offFile = desktop.onFileOpened((f) => void load(f));
    return () => {
      offUpdate();
      offFile();
    };
  }, [load]);

  useEffect(() => {
    if (!import.meta.env.DEV) return;
    (window as unknown as { demo: (k: string) => void }).demo = (kind) =>
      void import("./dev").then(async (m) => load({ path: "", name: `${kind}.sav`, data: await m.demo(kind) }));
  }, [load]);

  // enter in the search box walks through what it found
  const nextMatch = useCallback((dir: 1 | -1) => {
    const q = filter.trim();
    if (!save || !q) return;
    const hits = [...save.all()].filter(([m]) => matches(save, m, q));
    if (!hits.length) return setHeard(t("No matches"));
    const at = hits.findIndex(([m]) => m === mon);
    const [m, loc] = hits[at < 0 ? (dir > 0 ? 0 : hits.length - 1) : (at + dir + hits.length) % hits.length];
    if (loc.box !== PARTY) setBox(loc.box);
    setSel(loc);
    setHeard(`${slotName(save, m, flagged(m))}, ${t("{box} · slot {n}", { box: loc.box === PARTY ? t("Party") : boxLabel(save, loc.box), n: loc.index + 1 })}`);
  }, [save, filter, mon, flagged]);

  const name = doc?.link ? doc.link.game : save?.fileName;
  useEffect(() => {
    document.title = name ? `${unsaved ? "* " : ""}${name} - Eff1gy` : "Eff1gy";
  }, [name, unsaved]);

  const checkNow = useCallback(() => {
    if (desktop) return void desktop.checkUpdates().then(setUpdate);
    setUpdate({ state: "checking" });
    setTimeout(() => setUpdate({ state: "unavailable" }), 1300);
  }, []);
  const installUpdate = useCallback(() => {
    if (update?.state === "available" || !dirty.current || window.confirm(t("Discard unsaved changes and restart?"))) void desktop?.installUpdate();
  }, [update?.state]);

  const readyVersion = update?.state === "ready" ? update.version ?? "" : null;
  useEffect(() => {
    if (readyVersion !== null) toast(t("Update {version} is ready", { version: readyVersion }).replace("  ", " "));
  }, [readyVersion, toast]);

  const chooseBackup = useCallback((on: boolean) => {
    setSettings({ backups: on });
    setAskBackup(false);
    if (on && doc?.path) void desktop?.backup(doc.path, getSettings().keepBackups).then((made) => made && toast(t("Backup saved"))).catch(() => {});
  }, [doc, toast]);

  const menus = useMemo((): MenuDef[] => {
    const has = !!save;
    const canMon = !!mon && !mon.bad;
    const pkm = !!save?.monExt;
    const sorted = (run: () => void) => {
      run();
      const at = mon && save!.find(mon);
      if (at) setSel(at);
      changed();
    };
    return [
      {
        label: t("File"),
        items: [
          { label: t("Open…"), shortcut: "Ctrl+O", run: () => void openDialog() },
          { label: "Holding an Eff1gy…", run: () => void holdEff1gy() },
          { label: desktop ? t("Save") : t("Export"), shortcut: "Ctrl+S", disabled: !has || (!unsaved && !work?.dirty), run: () => void saveNow(false) },
          ...(desktop ? [{ label: t("Save As…"), shortcut: "Ctrl+Shift+S", disabled: !has, run: () => void saveNow(true) }] : []),
          ...(desktop && recent.length
            ? [null, ...recent.map((p) => ({
                label: p.split(/[\\/]/).slice(-2).join(" / "),
                run: () => void desktop!.read(p).then(load).catch(() => toast(t("That file is no longer there"), true)),
              }))]
            : []),
          null,
          { label: t("Import Pokémon…"), disabled: !has || !pkm, run: () => void importMon() },
          { label: t("Export Pokémon…"), disabled: !canMon || !pkm, run: () => void exportMon() },
          null,
          ...(desktop
            ? [
                { label: t("Auto-Backup Saves"), checked: !!autoBackup, run: () => chooseBackup(!autoBackup) },
                { label: t("Open Backups Folder"), run: () => void desktop!.openBackups() },
                null,
              ]
            : []),
          { label: t("Close"), shortcut: "Ctrl+W", disabled: !has, run: closeDoc },
          null,
          { label: t("Settings…"), shortcut: "Ctrl+,", run: () => setShowSettings(true) },
          ...(desktop ? [{ label: t("Exit"), run: () => desktop!.quit() }] : []),
        ],
      },
      {
        label: t("Edit"),
        items: [
          { label: t("Undo"), shortcut: "Ctrl+Z", disabled: !history.current?.canUndo, run: () => step(false) },
          { label: t("Redo"), shortcut: "Ctrl+Y", disabled: !history.current?.canRedo, run: () => step(true) },
          null,
          { label: t("New Pokémon"), shortcut: "Ctrl+N", disabled: !has, run: create },
          null,
          { label: t("Cut"), shortcut: "Ctrl+X", disabled: !mon, run: cutMon },
          { label: t("Copy"), shortcut: "Ctrl+C", disabled: !canMon, run: copy },
          { label: t("Copy as Showdown Set"), shortcut: "Ctrl+Shift+C", disabled: !canMon, run: () => save && mon && copyText(toShowdown(save, mon), t("Copied")) },
          { label: t("Paste"), shortcut: "Ctrl+V", disabled: !has || (!clip && !lifted) || !sel, run: paste },
          { label: t("Delete"), shortcut: "Delete", disabled: !mon || !sel || !save?.canClear(sel), run: remove },
        ],
      },
      {
        label: t("View"),
        items: [
          { label: t("Boxes"), shortcut: "Ctrl+1", disabled: !has, run: () => { setView("Boxes"); focusPicked(); } },
          { label: t("Trainer"), shortcut: "Ctrl+2", disabled: !has, run: () => setView("Trainer") },
          { label: t("Bag"), shortcut: "Ctrl+3", disabled: !has, run: () => setView("Bag") },
          { label: t("Events"), shortcut: "Ctrl+5", disabled: !has || !save?.hasEvents(), run: () => setView("Events") },
          { label: t("Blocks"), shortcut: "Ctrl+4", disabled: !has || !save?.rawBlocks().length, run: () => setView("Blocks") },
          null,
          { label: t("Find"), shortcut: "Ctrl+F", disabled: !has, run: () => { setView("Boxes"); setTimeout(() => search.current?.focus()); } },
          { label: t("Previous Box"), shortcut: "Ctrl+ArrowLeft", disabled: !has, run: () => save && setBox((b) => (b + save.boxes.length - 1) % save.boxes.length) },
          { label: t("Next Box"), shortcut: "Ctrl+ArrowRight", disabled: !has, run: () => save && setBox((b) => (b + 1) % save.boxes.length) },
          ...(desktop?.setZoom
            ? [
                null,
                { label: t("Zoom In"), shortcut: "Ctrl+=", anywhere: true, run: () => zoomBy(1) },
                { label: t("Zoom Out"), shortcut: "Ctrl+-", anywhere: true, run: () => zoomBy(-1) },
                { label: t("Actual Size"), shortcut: "Ctrl+0", anywhere: true, run: () => zoomBy(0) },
              ]
            : []),
        ],
      },
      {
        label: t("Tools"),
        items: [
          { label: t("Batch Edit…"), shortcut: "Ctrl+B", disabled: !has, run: () => setDialog("batch") },
          { label: t("Check Legality…"), shortcut: "Ctrl+L", disabled: !has, run: () => setDialog("check") },
          { label: t("Make Selected Pokémon Legal"), disabled: !mon || !sel || mon.bad, run: () => mon && sel && makeLegal([[mon, sel]]) },
          { label: t("Make All Pokémon Legal"), disabled: !has, run: () => save && makeLegal([...save.all()]) },
          ...(save && canLive(save) && ((doc?.link && links.canLive(doc.link)) || (!doc?.link && save.gen === 3 && desktop?.mgbaRead))
            ? [ram ? { label: t("Stop Editing Live"), run: stopLive } : { label: t("Edit Boxes Live in the Game"), disabled: ramBusy, run: () => void goLive() }]
            : []),
          ...(save?.gen === 3 && desktop?.mgbaRead ? [{ label: t("Save the mGBA Script…"), run: () => void saveScript() }] : []),
          null,
          { label: t("Fill Living Dex…"), disabled: !has, run: () => setDialog("dex") },
          { label: t("Mystery Gift Database…"), disabled: !has || eventPlace(save!) === null, run: () => setDialog("gifts") },
          ...(save?.hasClothes() ? [{ label: t("Unlock Clothing"), run: unlockClothes }] : []),
          { label: t("Import Showdown Sets…"), shortcut: "Ctrl+Shift+V", disabled: !has, run: () => setDialog("showdown") },
          {
            label: t("Copy Box as Showdown Team"), disabled: !has, run: () => {
              const list = save!.boxes[box].slots.filter((m): m is Mon => !!m && !m.bad);
              copyText(list.map((m) => toShowdown(save!, m)).join("\n\n"), t("Copied {n} sets", { n: list.length }));
            },
          },
          null,
          { label: t("Sort Box"), disabled: !has, run: () => sorted(() => save!.sortBox(box)) },
          { label: t("Sort All Boxes"), disabled: !has, run: () => sorted(() => save!.boxes.forEach((_, i) => save!.sortBox(i))) },
          null,
          { label: t("Clear Box…"), disabled: !has, run: () => {
            if (!window.confirm(t("Delete every Pokémon in this box?"))) return;
            const kept = save!.clearBox(box) > 0 && save!.monExt === "pb7" && save!.boxes[box].slots.some(Boolean);
            changed();
            if (kept) toast(t("Your partner Pokémon stayed in the box"));
          } },
        ],
      },
      {
        label: t("Plugins"),
        items: [
          ...[...(host.current?.plugins.values() ?? [])].flatMap((p) => p.commands.map((c) => ({ label: c.label, run: () => host.current?.run(p.id, c.id) }))),
          ...(host.current?.plugins.size && [...host.current.plugins.values()].some((p) => p.commands.length) ? [null] : []),
          { label: t("Manage Plugins…"), run: () => setShowSettings(true) },
        ],
      },
      {
        label: t("Help"),
        items: [
          { label: t("Check for Updates…"), run: () => setDialog("update") },
          { label: t("Report an Issue…"), run: reportIssue },
          { label: t("About Eff1gy"), run: () => setAbout(true) },
        ],
      },
    ];
  }, [save, doc, ram, ramBusy, goLive, stopLive, saveScript, mon, sel, clip, lifted, box, recent, rev, autoBackup, chooseBackup, step, load, openDialog, holdEff1gy, write, importMon, exportMon, closeDoc, create, copy, cutMon, paste, remove, changed, toast, makeLegal, reportIssue, copyText, unlockClothes, lang, pluginRev, unsaved, work]);

  useShortcuts(menus);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key !== "F6" || document.querySelector(".scrim, .menu, .combo-pop")) return;
      e.preventDefault();
      nextPane(e.shiftKey ? -1 : 1);
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);

  // hands the pokemon to eff1gy arca through its inbox, the same shape arca stores it in
  const sendToArca = useCallback(async (m: Mon) => {
    if (!save || !desktop?.arcaSend) return;
    const bytes = save.exportMon(m);
    const portable = snapshot(save, m);
    if (!bytes || !portable) return toast(t("That Pokémon could not be read"), true);
    let raw = "";
    for (const b of bytes) raw += String.fromCharCode(b);
    const id = Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, "0")).join("");
    const entry = { id, ext: save.monExt, data: btoa(raw), game: save.game, gen: save.gen, added: new Date().toISOString(), portable, ...(m.isEgg ? { egg: true } : {}) };
    try {
      await desktop.arcaSend(JSON.stringify(entry));
    } catch (e) {
      return toast(said(e), true);
    }
    const at = docRef.current?.save === save ? save.find(m) : null;
    const now = at && save.exportMon(m);
    if (!at || !now || !same(now, bytes)) return toast(t("Sent to Arca, but it changed here meanwhile, so it's still in this save too"), true);
    save.set(at, null);
    changed();
    toast(t("Sent to Arca. Save here to finish moving it."));
  }, [save, changed, toast]);

  const contextItems = useMemo((): MenuEntry[] => {
    if (!save || !ctx) return [];
    const m = save.get(ctx.loc);
    const pkm = !!save.monExt;
    return m
      ? [
          { label: t("Cut"), shortcut: "Ctrl+X", run: cutMon },
          { label: t("Copy"), shortcut: "Ctrl+C", disabled: m.bad, run: copy },
          { label: t("Copy as Showdown Set"), disabled: m.bad, run: () => copyText(toShowdown(save, m), t("Copied")) },
          { label: t("Paste"), shortcut: "Ctrl+V", disabled: !clip && !lifted, run: paste },
          ...(pkm ? [null, { label: t("Export…"), disabled: m.bad, run: () => void exportMon() }] : []),
          ...(arca && pkm ? [{ label: t("Send to Arca"), disabled: m.bad || !save.canClear(ctx.loc), run: () => void sendToArca(m) }] : []),
          null,
          { label: t("Make Legal"), disabled: m.bad, run: () => makeLegal([[m, ctx.loc]]) },
          null,
          { label: t("Delete"), shortcut: "Delete", disabled: !save.canClear(ctx.loc), run: remove },
        ]
      : [
          { label: t("New Pokémon"), shortcut: "Ctrl+N", run: create },
          { label: t("Paste"), shortcut: "Ctrl+V", disabled: !clip && !lifted, run: paste },
          ...(pkm ? [null, { label: t("Import…"), run: () => void importMon() }] : []),
          { label: t("Import Showdown Sets…"), run: () => setDialog("showdown") },
        ];
  }, [save, ctx, clip, lifted, copy, cutMon, paste, exportMon, remove, create, importMon, makeLegal, copyText, lang, arca, sendToArca]);

  const fileDrop = {
    onDragOver: (e: React.DragEvent) => {
      if (!e.dataTransfer.types.includes("Files")) return;
      e.preventDefault();
      setFileOver(true);
    },
    onDragLeave: (e: React.DragEvent) => e.currentTarget === e.target && setFileOver(false),
    onDrop: async (e: React.DragEvent) => {
      if (!e.dataTransfer.types.includes("Files")) return;
      e.preventDefault();
      setFileOver(false);
      const file = e.dataTransfer.files[0];
      if (file) await load({ path: desktop?.pathFor(file) ?? "", name: file.name, data: new Uint8Array(await file.arrayBuffer()) });
    },
  };

  const total = useMemo(() => (save ? [...save.all()].length : 0), [save, unsaved, doc, rev]);
  const failed = save?.checks.filter((c) => !c.ok) ?? [];
  const hoverText = save && hover && !hover.bad
    ? [hover.isEgg ? t("Egg") : hover.nickname || save.data.species[hover.species]?.n, t("Lv. {level}", { level: hover.level }),
        save.nature(hover) >= 0 ? NATURES[save.nature(hover)] : "",
        hover.item && save.has("item") ? save.data.items.get(hover.item) ?? "" : ""].filter(Boolean).join("  ·  ")
    : "";

  return (
    <div className="app" key={lang} {...fileDrop}>
      <TitleBar menus={menus} title={name} subtitle={doc?.link ? t("on your {console}", { console: doc.link.console }) : save?.game} unsaved={unsaved} />
      {unofficial && (
        <div className="unofficial" role="alert">
          <Icon name="alert" size={18} />
          <span><b>{t("This isn't the official Eff1gy.")}</b></span>
          <button className="btn sm" onClick={() => window.open(OFFICIAL_URL, "_blank")}>{t("Get the official version")}</button>
        </div>
      )}

      {save && (ram || ramBusy) && (
        <div className="livebar" role="status">
          <Icon name={ram ? "check" : "box"} size={16} />
          {ram ? <span><b>{t("Live in {game}.", { game: ram.game })}</b></span>
            : <span>{t("Looking for the boxes in the game...")}</span>}
          {ram && <button className="btn sm ghost" onClick={stopLive}>{t("Stop")}</button>}
        </div>
      )}

      {save && liveNote && (
        <div className={"livebar" + (liveNote === "restart" ? "" : " warn")} role="status">
          <Icon name={liveNote === "restart" ? "check" : "alert"} size={16} />
          {liveNote === "restart" && <span><b>{t("Saved.")}</b> {t("Restart the game in {emulator} so it loads your changes.", { emulator: doc?.emulator || t("your emulator") })}</span>}
          {liveNote === "overwrote" && <span><b>{t("The game overwrote your changes.")}</b></span>}
          {liveNote === "conflict" && <span><b>{t("The game just saved this file")}</b> {t("while you had unsaved edits.")}</span>}
          {liveNote === "overwrote" && <button className="btn sm" onClick={() => void putBack()}>{t("Put my changes back")}</button>}
          {liveNote === "conflict" && (
            <>
              <button className="btn sm" onClick={() => void takeGames()}>{t("Load the game's save")}</button>
              <button className="btn sm ghost" onClick={keepMine}>{t("Keep my edits")}</button>
            </>
          )}
          {liveNote !== "conflict" && <button className="btn ghost icon sm" onClick={() => setLiveNote(null)} aria-label={t("Dismiss")}><Icon name="x" size={14} /></button>}
        </div>
      )}

      {!save ? (
        <main className="welcome">
          <div className="hero">
            <img src="./icon.png" alt="" />
            <Plaque word="Eff1gy" />
            <button className="btn primary lg" onClick={() => void openDialog()}><Icon name="folder" size={17} />{t("Open save file")}</button>
          </div>
          <ConsoleSaves onOpen={(t) => void links.get(t)
            .then(async (data) => {
              if (desktop && getSettings().backups !== false) await desktop.linkKeep?.(`${t.game} ${t.console}`, data).catch(() => {});
              await load({ path: "", name: t.file ?? (t.media === 3 ? "save.sav" : "main"), data }, undefined, t);
            })
            .catch((e) => toast(said(e), true))} />
          {settings.emuList && <EmuSaves onOpen={(p, emu) => void desktop!.read(p).then((f) => load(f, emu)).catch(() => toast(t("Couldn't open that save"), true))} />}
          <details className="games">
            <summary><Icon name="chevronDown" size={14} />{t("Supported games")}</summary>
            <dl className="platforms">
              {FORMATS.map((f) => (
                <Platform key={f.games} name={f.platform} games={f.games} />
              ))}
            </dl>
          </details>
        </main>
      ) : (
        <main className={"work pane-" + pane}>
          <section className="card" aria-label={t("Pokémon")}>
            <Editor
              checking={settings.legality}
              save={save}
              mon={mon}
              canCreate={!!target()}
              canPaste={!!clip && !!sel}
              issues={issues}
              canDelete={!!sel && save.canClear(sel)}
              onChange={changed}
              onCreate={create}
              onPaste={paste}
              onCopy={copy}
              onDelete={remove}
              onMakeLegal={() => mon && sel && makeLegal([[mon, sel]])}
            />
          </section>
          <section className="card" aria-label={t(view)}>
            <div className="toolbar">
              <Seg<View> label={t("View")} value={view} onChange={setView} options={[
                { id: "Boxes", label: <><Icon name="box" size={14} />{t("Boxes")}</> },
                { id: "Trainer", label: <><Icon name="user" size={14} />{t("Trainer")}</> },
                { id: "Bag", label: <><Icon name="bag" size={14} />{t("Bag")}</> },
                ...(save.hasEvents() ? [{ id: "Events" as View, label: <><Icon name="flag" size={14} />{t("Events")}</> }] : []),
                { id: "Blocks", label: <><Icon name="grid" size={14} />{t("Blocks")}</> },
              ]} />
              <span className="grow" />
              {view === "Boxes" && (
                <div className="search">
                  <Icon name="search" size={15} />
                  <input ref={search} className="field" placeholder={t("Find Pokémon")} aria-label={t("Find Pokémon")} value={filter} spellCheck={false}
                    onChange={(e) => setFilter(e.target.value)} onKeyDown={(e) => {
                      if (e.key === "Escape") setFilter("");
                      if (e.key === "Enter") nextMatch(e.shiftKey ? -1 : 1);
                    }} />
                  {filter && <button aria-label={t("Clear")} onClick={() => setFilter("")}><Icon name="x" size={13} /></button>}
                </div>
              )}
              {view === "Blocks" && work?.dirty && (
                <>
                  <button className="btn" onClick={() => setWork(null)}>{t("Discard")}</button>
                  <button className="btn" onClick={() => void applyBlocks()}>{t("Apply changes")}</button>
                </>
              )}
              <button className="btn primary" disabled={!unsaved && !work?.dirty} onClick={() => void saveNow(false)}>{desktop ? t("Save") : t("Export")}</button>
            </div>
            {view === "Boxes" && (
              <Storage
                save={save}
                box={Math.min(box, save.boxes.length - 1)}
                setBox={setBox}
                sel={sel}
                filter={filter.trim()}
                onSelect={setSel}
                onOpen={() => narrow && setPane("mon")}
                onChange={changed}
                onHover={setHover}
                flagged={flagged}
                onContext={(loc, x, y, byKeys) => setCtx({ loc, x, y, byKeys })}
                lifted={lifted}
                onLetGo={() => setCut(null)}
                onMove={move}
              />
            )}
            {view === "Trainer" && <TrainerPanel save={save} onChange={changed} />}
            {view === "Bag" && <BagPanel save={save} onChange={changed} toast={toast} />}
            {view === "Events" && events && <EventsPanel save={save} events={events} onChange={changed} />}
            {view === "Blocks" && work && (
              <BlocksPanel save={work.save} onEdit={() => setWork((w) => (w && !w.dirty ? { ...w, dirty: true } : w))}
                onExport={(b) => {
                  const name = `${b.label.replace(/[^\w -]/g, "")}.bin`;
                  if (desktop) void exportFile(name, b.data.slice(), "bin");
                  else download(name, b.data.slice());
                }}
                onImport={async (b) => {
                  const file = desktop ? await desktop.pick(["bin"]) : await pickInBrowser();
                  if (!file) return;
                  if (file.data.length !== b.data.length) return toast(t("That file is {got} bytes but this block is {want}", { got: file.data.length, want: b.data.length }), true);
                  b.data.set(file.data);
                  setWork((w) => (w ? { ...w, dirty: true } : w));
                }} />
            )}
          </section>
        </main>
      )}

      {save && (
        <nav className="mobile-nav">
          <button className={pane === "boxes" ? "on" : ""} aria-pressed={pane === "boxes"} onClick={() => setPane("boxes")}><Icon name="box" size={18} />{t("Boxes")}</button>
          <button className={pane === "mon" ? "on" : ""} aria-pressed={pane === "mon"} onClick={() => setPane("mon")}><Icon name="sparkle" size={16} />{t("Pokémon")}</button>
        </nav>
      )}

      <footer className="statusbar">
        {save && (
          <>
            <span className={"item " + (failed.length ? "err" : "ok")}>
              <i className="led" />{failed.length ? t("Checksum mismatch ({names})", { names: failed.map((c) => c.name).join(", ") }) : t("Checksums valid")}
            </span>
            <span className="item">{total} {t("Pokémon")}</span>
          </>
        )}
        <span className="grow hover">{hoverText}</span>
        {update?.state === "checking" && <span>{t("Checking for updates…")}</span>}
        {update?.state === "downloading" && <span>{update.percent ? t("Downloading update {percent}%", { percent: update.percent }) : t("Downloading update…")}</span>}
        {update?.state === "current" && <span>{t("Up to date")}</span>}
        {update?.state === "ready" && (
          <button onClick={installUpdate}>
            {update.version ? t("Restart to update to {version}", { version: update.version }) : t("Restart to update")}
          </button>
        )}
        {update?.state === "available" && <button onClick={installUpdate}>{t("Download {version}", { version: update.version ?? "" })}</button>}
        {version && <span>v{version}</span>}
      </footer>

      {save && dialog === "batch" && (
        <BatchDialog save={save} box={Math.min(box, save.boxes.length - 1)} filter={filter.trim()} onClose={() => setDialog(null)}
          onApply={(count) => {
            setDialog(null);
            if (count) changed();
            toast(t("Edited {n} Pokémon", { n: count }));
          }} />
      )}
      {save && legal && (
        <LegalizeDialog save={save} fixes={legal.fixes} stuck={legal.stuck} left={legal.left} onRevert={revertFix} onClose={() => setLegal(null)}
          onJump={(loc) => {
            setLegal(null);
            setView("Boxes");
            if (loc.box !== PARTY) setBox(loc.box);
            setSel(loc);
            focusPicked();
          }} />
      )}
      {save && dialog === "check" && (
        <CheckDialog save={save} learn={learn} seriousOnly={settings.seriousOnly} onClose={() => setDialog(null)}
          onJump={(loc) => {
            setDialog(null);
            setView("Boxes");
            if (loc.box !== PARTY) setBox(loc.box);
            setSel(loc);
            focusPicked();
          }} />
      )}
      {rescue && (
        <Dialog title="Holding an Eff1gy" onClose={() => setRescue(null)}>
          <div className="sheet-body rescue">
            <ul>
              {rescue.result.notes.map((n, i) => (
                <li key={i} className={n.kind}><Icon name={n.kind === "lost" ? "alert" : "check"} size={15} />{n.text}</li>
              ))}
            </ul>
          </div>
          <footer>
            <button className="btn" onClick={() => setRescue(null)}>{t("Close")}</button>
            {rescue.result.bytes && (
              <button className="btn primary" onClick={() => {
                const bytes = rescue.result.bytes!;
                setRescue(null);
                void load({ path: "", name: rescue.name, data: bytes }).then(() => setUnsaved(true));
              }}>{t("Open it")}</button>
            )}
          </footer>
        </Dialog>
      )}
      {save && dialog === "gifts" && <GiftDialog save={save} learn={learn} make={makeFresh} onAdd={addGift} onClose={() => setDialog(null)} />}
      {save && dialog === "dex" && <LivingDexDialog onRun={fillDex} onClose={() => setDialog(null)} />}
      {save && dialog === "showdown" && <ShowdownDialog onImport={importShowdown} onClose={() => setDialog(null)} />}
      <Working />
      {dialog === "update" && (
        <UpdateDialog status={update} version={version} onClose={() => setDialog(null)} onInstall={installUpdate} onCheck={checkNow} />
      )}
      <OnceNotices key={noticeKey} notices={NOTICES.map((n) => ({ ...n, title: t(n.title), text: t(n.text) }))} />
      {showSettings && (
        <SettingsDialog onClose={() => setShowSettings(false)} onNotices={() => {
          localStorage.removeItem("noticesSeen");
          setNoticeKey((k) => k + 1);
        }}
          plugins={pluginFiles.map((f) => ({ id: f.id, on: !pluginsOff().has(f.id), loaded: host.current?.plugins.get(f.id) }))}
          onAddPlugin={async () => {
            const f = await addPlugin().catch((e) => { toast(said(e), true); return null; });
            if (!f) return;
            setPluginFiles((list) => [...list.filter((x) => x.id !== f.id), f]);
            setPluginOn(f.id, true);
            host.current?.load(f);
          }}
          onTogglePlugin={(id, on) => {
            setPluginOn(id, on);
            const f = pluginFiles.find((x) => x.id === id);
            if (on && f) host.current?.load(f);
            else host.current?.unload(id);
          }}
          onRemovePlugin={async (id) => {
            await removePlugin(id);
            host.current?.unload(id);
            setPluginFiles((list) => list.filter((x) => x.id !== id));
          }} />
      )}
      {askBackup && (
        <Modal label="Eff1gy" onClose={() => setAskBackup(false)}>
          <img src="./icon.png" alt="" />
          <p className="question">{t("Eff1gy can auto-backup your save, would you like to enable this option?")}</p>
          <div className="actions">
            <button className="btn primary" autoFocus onClick={() => chooseBackup(true)}>{t("Enable")}</button>
            <button className="btn" onClick={() => chooseBackup(false)}>{t("No thanks")}</button>
          </div>
        </Modal>
      )}
      {ctx && <MenuPanel label={t("Pokémon")} items={contextItems} x={ctx.x} y={ctx.y} byKeys={ctx.byKeys} onClose={() => setCtx(null)} />}
      {fileOver && <div className="dropzone">{t("Drop to open")}</div>}
      {about && (
        <Modal label={t("About Eff1gy")} onClose={() => setAbout(false)}>
          <img src="./icon.png" alt="" />
          <p className="quote">feast your eyes. my burobu card collection. - louise belcher</p>
          <h2>Eff<i>1</i>gy</h2>
          {version && <p>{t("Version {version}", { version })}</p>}
          {desktop && <UpdateCheck status={update} onCheck={checkNow} onInstall={installUpdate} quiet />}
          <p>{t(DISCLAIMER)}</p>
          <p>{t("Free and ad-free for life.")}{" "}{t(FREE)}</p>
          <p className="fine">{t("Not affiliated with Nintendo, Game Freak or The Pokémon Company. Pokémon and its sprites belong to their owners.")}</p>
          <p className="credit">
            {tNodes("made by {who} with {heart}", {
              who: <a href="https://github.com/graypfroot" target="_blank" rel="noreferrer">graypfroot</a>,
              heart: (
                <svg className="heart" viewBox="0 0 24 24" aria-label={t("love")}>
                  <path d="M12 21s-7.500-4.600-9.800-9.300C.600 8.200 2.500 4.500 6.200 4.500c2.100 0 3.800 1.100 5.800 3.400 2-2.300 3.700-3.400 5.800-3.400 3.700 0 5.600 3.700 4 7.200C19.500 16.400 12 21 12 21z" />
                </svg>
              ),
            })}
          </p>
          <div className="actions">
            <button className="btn" onClick={reportIssue}>{t("Report an issue")}</button>
            <button className="btn primary" autoFocus onClick={() => setAbout(false)}>{t("Close")}</button>
          </div>
        </Modal>
      )}
      <Toasts list={toasts} onDrop={drop} />
      <div className="sr" aria-live="polite">{heard}</div>
    </div>
  );
}

function useNarrow() {
  const [narrow, setNarrow] = useState(() => matchMedia("(max-width: 760px)").matches);
  useEffect(() => {
    const q = matchMedia("(max-width: 760px)");
    const update = () => setNarrow(q.matches);
    q.addEventListener("change", update);
    return () => q.removeEventListener("change", update);
  }, []);
  return narrow;
}

function Platform({ name, games }: { name: string; games: string }) {
  return (
    <>
      <dt>{name}</dt>
      <dd>{games}</dd>
    </>
  );
}
