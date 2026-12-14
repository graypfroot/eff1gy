import type { ReactNode } from "react";
import { desktop } from "../desktop";
import { BALL_NAMES } from "../lib/balls";
import { resetEverything, setSettings, useSettings, type BoxSize, type Theme } from "../settings";
import { Dialog } from "./Dialogs";
import { Check, Combo, Num, Seg } from "./controls";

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

export function SettingsDialog({ onClose, onNotices }: { onClose: () => void; onNotices: () => void }) {
  const s = useSettings();
  const set = setSettings;

  return (
    <Dialog title="Settings" onClose={onClose} wide>
      <div className="sheet-body settings">
        <section>
          <h3>Saving</h3>
          {desktop && (
            <>
              <Row label="Back up saves">
                <Check value={!!s.backups} onChange={(v) => set({ backups: v })} />
              </Row>
              <Row label="Backups to keep per save">
                <Num className="narrow" value={s.keepBackups} min={1} max={500} disabled={!s.backups} onChange={(v) => set({ keepBackups: v })} />
              </Row>
              <Row label="Reload when the game saves">
                <Check value={s.liveReload} onChange={(v) => set({ liveReload: v })} />
              </Row>
              <Row label="Remind me to restart the game after saving">
                <Check value={s.restartReminder} onChange={(v) => set({ restartReminder: v })} />
              </Row>
            </>
          )}
          <Row label="Ask before overwriting a save">
            <Check value={s.confirmSave} onChange={(v) => set({ confirmSave: v })} />
          </Row>
        </section>

        <section>
          <h3>Legality</h3>
          <Row label="Check legality">
            <Check value={s.legality} onChange={(v) => set({ legality: v })} />
          </Row>
          <Row label="Only show serious problems">
            <Check value={s.seriousOnly} onChange={(v) => set({ seriousOnly: v })} />
          </Row>
          <Row label="Flag dots in boxes">
            <Check value={s.flagDots} onChange={(v) => set({ flagDots: v })} />
          </Row>
          <Row label="Make Legal can change">
            <div className="set-checks">
              <Check value={s.fixShiny} onChange={(v) => set({ fixShiny: v })}>Shininess</Check>
              <Check value={s.fixBall} onChange={(v) => set({ fixBall: v })}>Ball</Check>
              <Check value={s.fixTrainer} onChange={(v) => set({ fixTrainer: v })}>OT gender</Check>
            </div>
          </Row>
        </section>

        <section>
          <h3>Looks</h3>
          <Row label="Theme">
            <Seg<Theme> value={s.theme} onChange={(v) => set({ theme: v })}
              options={[{ id: "dark", label: "Dark" }, { id: "light", label: "Light" }, { id: "system", label: "System" }]} />
          </Row>
          <Row label="Box size">
            <Seg<BoxSize> value={s.boxSize} onChange={(v) => set({ boxSize: v })}
              options={[{ id: "compact", label: "Small" }, { id: "normal", label: "Normal" }, { id: "large", label: "Large" }]} />
          </Row>
          <Row label="Shiny and held item marks in boxes">
            <Check value={s.slotMarks} onChange={(v) => set({ slotMarks: v })} />
          </Row>
          {desktop && (
            <Row label="Emulator saves on the start screen">
              <Check value={s.emuList} onChange={(v) => set({ emuList: v })} />
            </Row>
          )}
        </section>

        <section>
          <h3>New Pokémon</h3>
          <Row label="Level">
            <div className="set-pair">
              <Check value={s.newLevel > 0} onChange={(v) => set({ newLevel: v ? 50 : 0 })}>Custom</Check>
              <Num className="narrow" value={s.newLevel || 50} min={1} max={100} disabled={!s.newLevel} onChange={(v) => set({ newLevel: v })} />
            </div>
          </Row>
          <Row label="Ball">
            <Combo value={s.newBall} options={BALLS} onChange={(v) => set({ newBall: v })} />
          </Row>
          <Row label="Language">
            <Combo value={s.newLanguage} options={LANGUAGES} onChange={(v) => set({ newLanguage: v })} />
          </Row>
        </section>

        {desktop && (
          <section>
            <h3>Updates</h3>
            <Row label={desktop.platform === "darwin" ? "Check for updates automatically" : "Update automatically"}>
              <Check value={s.autoUpdate} onChange={(v) => set({ autoUpdate: v })} />
            </Row>
          </section>
        )}

        <section>
          <h3>Reset</h3>
          <div className="set-buttons">
            <button className="btn" onClick={() => { onClose(); onNotices(); }}>Show the notices again</button>
            <button className="btn danger" onClick={() => {
              if (!window.confirm("Reset every setting and forget recent files and added folders?")) return;
              resetEverything();
              if (desktop?.reload) desktop.reload();
              else location.reload();
            }}>Reset everything</button>
          </div>
        </section>
      </div>
    </Dialog>
  );
}
