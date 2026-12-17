import { useMemo, useState } from "react";
import type { Mon, SaveFile } from "../lib";
import type { Learnsets } from "../lib/check";
import { giftName, workingGifts, type Gift } from "../lib/giftdb";
import { t } from "../lib/i18n";
import { Dialog } from "./Dialogs";
import { Icon } from "./Icon";
import { Sprite } from "./Sprite";
import { formName } from "./Storage";

interface Props {
  save: SaveFile;
  learn: Learnsets | null;
  make: () => Mon;
  onAdd: (g: Gift) => void;
  onClose: () => void;
}

export function GiftDialog({ save, learn, make, onAdd, onClose }: Props) {
  const list = useMemo(() => workingGifts(save, make, learn), [save, learn, make]);
  const [q, setQ] = useState("");
  const needle = q.trim().toLowerCase();
  const shown = list.filter(({ gift }) => !needle || giftName(save, gift).toLowerCase().includes(needle) || (gift.moves ?? []).some((m) => m.toLowerCase().includes(needle)));
  const ballName = (m: Mon) => save.lists.balls.find(([v]) => v === m.ball)?.[1];

  return (
    <Dialog title={t("Mystery Gift Database")} onClose={onClose} wide>
      <div className="sheet-body gifts">
        <div className="gift-tools">
          <div className="block-search">
            <Icon name="search" size={14} />
            <input className="field" autoFocus placeholder={t("Search")} aria-label={t("Search")} value={q} spellCheck={false} onChange={(e) => setQ(e.target.value)} />
          </div>
          <span className="ev-count" role="status">{t("{n} events", { n: shown.length })}</span>
        </div>
        <div className="gift-list">
          {shown.map(({ gift, mon }, i) => (
            <div key={i} className="gift-row">
              <Sprite species={mon.species} form={formName(save, mon)} shiny={save.isShiny(mon)} />
              <div className="gift-main">
                <b>{giftName(save, gift)}</b>
                <span className="gift-tags">
                  <span>{t("Lv. {level}", { level: mon.level })}</span>
                  {gift.nature && <span>{gift.nature}</span>}
                  {save.has("ball") && ballName(mon) && <span>{ballName(mon)}</span>}
                  {gift.shiny === 2 && <span className="tag shiny">{t("Shiny")}</span>}
                  {gift.jp && <span className="tag">{t("Japanese")}</span>}
                </span>
                {gift.moves?.length ? <small>{gift.moves.join(" · ")}</small> : null}
              </div>
              <button className="btn sm" aria-label={`${t("Add")}: ${giftName(save, gift)}`} onClick={() => onAdd(gift)}><Icon name="plus" size={13} />{t("Add")}</button>
            </div>
          ))}
        </div>
      </div>
    </Dialog>
  );
}
