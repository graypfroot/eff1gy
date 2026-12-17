import { t } from "../lib/i18n";
import { useSettings } from "../settings";
import { Icon } from "./Icon";

export interface Toast {
  id: number;
  text: string;
  err?: boolean;
}

// stays on the page even when it's empty, or screen readers miss the first message
export function Toasts({ list, onDrop }: { list: Toast[]; onDrop: (id: number) => void }) {
  const { stay } = useSettings();
  return (
    <div className="toasts" role="log">
      {list.map((x) => (
        <div key={x.id} className={"toast" + (x.err ? " err" : "")}>
          <Icon name={x.err ? "alert" : "check"} size={15} /><span>{x.text}</span>
          {stay && <button className="btn ghost icon sm" aria-label={t("Dismiss")} onClick={() => onDrop(x.id)}><Icon name="x" size={13} /></button>}
        </div>
      ))}
    </div>
  );
}
