import { ZOOMS } from "../access";
import { desktop } from "../desktop";
import { t } from "../lib/i18n";
import { setSettings as set, useSettings, type Font } from "../settings";
import { Check, Row, Seg } from "./controls";

export function AccessRows() {
  const s = useSettings();
  return (
    <>
      {desktop?.setZoom && (
        <Row label={t("Zoom")}>
          <Seg value={String(s.zoom)} onChange={(v) => set({ zoom: +v })} options={ZOOMS.map((n) => ({ id: String(n), label: `${n}%` }))} />
        </Row>
      )}
      <Row label={t("Font")}>
        <Seg<Font> value={s.font} onChange={(v) => set({ font: v })}
          options={[{ id: "normal", label: t("Normal") }, { id: "clear", label: t("Easy to read") }, { id: "dyslexic", label: t("Dyslexia") }]} />
      </Row>
      <Row label={t("High contrast")}>
        <Check value={s.contrast} onChange={(v) => set({ contrast: v })} />
      </Row>
      <Row label={t("No animations")}>
        <Check value={s.still} onChange={(v) => set({ still: v })} />
      </Row>
      <Row label={t("Keep messages until I close them")}>
        <Check value={s.stay} onChange={(v) => set({ stay: v })} />
      </Row>
    </>
  );
}
