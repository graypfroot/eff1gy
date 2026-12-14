import { useEffect, useState } from "react";
import { t } from "../lib/i18n";
import { Icon } from "./Icon";

export interface Notice {
  title: string;
  text: string;
  tone: "warn" | "free";
}

const KEY = "noticesSeen";
const WAIT = 3;

export function OnceNotices({ notices }: { notices: Notice[] }) {
  const [at, setAt] = useState(() => (localStorage.getItem(KEY) === "1" ? notices.length : 0));
  const [left, setLeft] = useState(WAIT);

  useEffect(() => {
    if (at >= notices.length) return;
    setLeft(WAIT);
    const id = setInterval(() => setLeft((n) => Math.max(0, n - 1)), 1000);
    return () => clearInterval(id);
  }, [at, notices.length]);

  if (at >= notices.length) return null;
  const n = notices[at];
  const close = () => {
    if (left) return;
    if (at + 1 >= notices.length) localStorage.setItem(KEY, "1");
    setAt(at + 1);
  };

  return (
    <div className="scrim">
      <div className={"dialog notice " + n.tone} role="alertdialog" aria-labelledby="notice-title">
        <Icon name={n.tone === "warn" ? "alert" : "check"} size={30} />
        <h2 id="notice-title">{n.title}</h2>
        <p>{n.text}</p>
        <span className="fine">{t("This will only show one time.")}</span>
        <div className="actions">
          <button key={at} className="btn primary" disabled={left > 0} onClick={close}>{left ? t("Close ({n})", { n: left }) : t("Close")}</button>
        </div>
      </div>
    </div>
  );
}
