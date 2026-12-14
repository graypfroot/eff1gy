import type { ReactNode } from "react";
import { t } from "../lib/i18n";
import { desktop } from "../desktop";
import { BALL_NAMES } from "../lib/balls";
import { UI_LANGUAGES } from "../locale";
import { resetEverything, setSettings, useSettings, type BoxSize, type Theme } from "../settings";
import { Dialog } from "./Dialogs";
import { Check, Combo, Num, Seg } from "./controls";
import type { LoadedPlugin } from "../plugins";
import { Flag } from "./Flag";

const LANGUAGES: [number, string][] = [
  [0, "Same as the game"], [1, "Japanese"], [2, "English"], [3, "French"], [4, "Italian"], [5, "German"], [7, "Spanish"], [8, "Korean"], [9, "Chinese (Simplified)"], [10, "Chinese (Traditional)"],
];
const BALLS: [number, string][] = [[0, "Same as the game"], ...BALL_NAMES.map((n, i): [number, string] => [i, n]).filter(([i, n]) => i > 0 && n)];

const Row = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className="set-row">
    <span>{label}</span>
    <div>{children}</div>
  </div>
);

export interface PluginRow {
  id: string;
  on: boolean;
  loaded?: LoadedPlugin;
}

interface Props {
  onClose: () => void;
  onNotices: () => void;
  plugins: PluginRow[];
  onAddPlugin: () => void;
  onTogglePlugin: (id: string, on: boolean) => void;
  onRemovePlugin: (id: string) => void;
}

export function SettingsDialog({ onClose, onNotices, plugins, onAddPlugin, onTogglePlugin, onRemovePlugin }: Props) {
  const s = useSettings();
  const set = setSettings;

  return (
    <Dialog title={t("Settings")} onClose={onClose} wide>
      <div className="sheet-body settings">
        <section>
          <h3>{t("Saving")}</h3>
          {desktop && (
            <>
              <Row label={t("Back up saves")}>
                <Check value={!!s.backups} onChange={(v) => set({ backups: v })} />
              </Row>
              <Row label={t("Backups to keep per save")}>
                <Num className="narrow" value={s.keepBackups} min={1} max={500} disabled={!s.backups} onChange={(v) => set({ keepBackups: v })} />
              </Row>
              <Row label={t("Reload when the game saves")}>
                <Check value={s.liveReload} onChange={(v) => set({ liveReload: v })} />
              </Row>
              <Row label={t("Remind me to restart the game after saving")}>
                <Check value={s.restartReminder} onChange={(v) => set({ restartReminder: v })} />
              </Row>
            </>
          )}
          <Row label={t("Ask before overwriting a save")}>
            <Check value={s.confirmSave} onChange={(v) => set({ confirmSave: v })} />
          </Row>
        </section>

        <section>
          <h3>{t("Legality")}</h3>
          <Row label={t("Check legality")}>
            <Check value={s.legality} onChange={(v) => set({ legality: v })} />
          </Row>
          <Row label={t("Only show serious problems")}>
            <Check value={s.seriousOnly} onChange={(v) => set({ seriousOnly: v })} />
          </Row>
          <Row label={t("Illegal marks in boxes")}>
            <Check value={s.flagDots} onChange={(v) => set({ flagDots: v })} />
          </Row>
          <Row label={t("Make Legal can change")}>
            <div className="set-checks">
              <Check value={s.fixShiny} onChange={(v) => set({ fixShiny: v })}>{t("Shininess")}</Check>
              <Check value={s.fixBall} onChange={(v) => set({ fixBall: v })}>{t("Ball")}</Check>
              <Check value={s.fixTrainer} onChange={(v) => set({ fixTrainer: v })}>{t("OT gender")}</Check>
            </div>
          </Row>
        </section>

        <section>
          <h3>{t("Looks")}</h3>
          <Row label={t("App language")}>
            <Combo value={Math.max(0, UI_LANGUAGES.findIndex((l) => l.id === s.language))} options={UI_LANGUAGES.map((l, i): [number, string] => [i, l.id === "system" ? t("System") : l.name])}
              icon={(i) => <Flag lang={UI_LANGUAGES[i]?.id ?? "system"} />} onChange={(i) => set({ language: UI_LANGUAGES[i].id })} />
          </Row>
          <Row label={t("Theme")}>
            <Seg<Theme> value={s.theme} onChange={(v) => set({ theme: v })}
              options={[{ id: "dark", label: t("Dark") }, { id: "light", label: t("Light") }, { id: "system", label: t("System") }]} />
          </Row>
          <Row label={t("Box size")}>
            <Seg<BoxSize> value={s.boxSize} onChange={(v) => set({ boxSize: v })}
              options={[{ id: "compact", label: t("Small") }, { id: "normal", label: t("Normal") }, { id: "large", label: t("Large") }]} />
          </Row>
          <Row label={t("Shiny and held item marks in boxes")}>
            <Check value={s.slotMarks} onChange={(v) => set({ slotMarks: v })} />
          </Row>
          {desktop && (
            <Row label={t("Emulator saves on the start screen")}>
              <Check value={s.emuList} onChange={(v) => set({ emuList: v })} />
            </Row>
          )}
        </section>

        <section>
          <h3>{t("New Pokémon")}</h3>
          <Row label={t("Level")}>
            <div className="set-pair">
              <Check value={s.newLevel > 0} onChange={(v) => set({ newLevel: v ? 50 : 0 })}>{t("Custom")}</Check>
              <Num className="narrow" value={s.newLevel || 50} min={1} max={100} disabled={!s.newLevel} onChange={(v) => set({ newLevel: v })} />
            </div>
          </Row>
          <Row label={t("Ball")}>
            <Combo value={s.newBall} options={BALLS.map(([i, n]): [number, string] => [i, i ? n : t(n)])} onChange={(v) => set({ newBall: v })} />
          </Row>
          <Row label={t("Language")}>
            <Combo value={s.newLanguage} options={LANGUAGES.map(([i, n]): [number, string] => [i, t(n)])} onChange={(v) => set({ newLanguage: v })} />
          </Row>
        </section>

        {desktop && (
          <section>
            <h3>{t("Updates")}</h3>
            <Row label={desktop.platform === "darwin" ? t("Check for updates automatically") : t("Update automatically")}>
              <Check value={s.autoUpdate} onChange={(v) => set({ autoUpdate: v })} />
            </Row>
          </section>
        )}

        <section>
          <h3>{t("Plugins")}</h3>
          {plugins.map((p) => (
            <Row key={p.id} label={p.loaded ? `${p.loaded.name}${p.loaded.version ? ` ${p.loaded.version}` : ""}` : p.id.replace(/\.js$/, "")}>
              <div className="set-pair">
                {p.loaded?.error && <span className="set-error" title={p.loaded.error}>{t("Error")}</span>}
                <Check value={p.on} onChange={(v) => onTogglePlugin(p.id, v)} />
                <button className="btn ghost sm" onClick={() => window.confirm(t("Remove {name}?", { name: p.loaded?.name ?? p.id })) && onRemovePlugin(p.id)}>{t("Remove")}</button>
              </div>
            </Row>
          ))}
          <div className="set-buttons">
            <button className="btn" onClick={onAddPlugin}>{t("Add plugin…")}</button>
          </div>
        </section>

        <section>
          <h3>{t("Reset")}</h3>
          <div className="set-buttons">
            <button className="btn" onClick={() => { onClose(); onNotices(); }}>{t("Show the notices again")}</button>
            <button className="btn danger" onClick={() => {
              if (!window.confirm(t("Reset every setting and forget recent files and added folders?"))) return;
              resetEverything();
              if (desktop?.reload) desktop.reload();
              else location.reload();
            }}>{t("Reset everything")}</button>
          </div>
        </section>
      </div>
    </Dialog>
  );
}
