import { useEffect, useState } from "react";
import { useModal } from "../focus";
import { t } from "../lib/i18n";
import { Icon } from "./Icon";
import { stash } from "../stash";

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
  const close = () => {
    if (left) return;
    if (at + 1 >= notices.length) stash(KEY, "1");
    setAt(at + 1);
  };
  return <NoticeBox key={at} n={notices[at]} left={left} close={close} />;
}

function NoticeBox({ n, left, close }: { n: Notice; left: number; close: () => void }) {
  const ref = useModal<HTMLDivElement>();

  return (
    <div className="scrim">
      <div className={"dialog notice " + n.tone} role="alertdialog" aria-modal tabIndex={-1} ref={ref} aria-labelledby="notice-title" aria-describedby="notice-text">
        <Icon name={n.tone === "warn" ? "alert" : "check"} size={30} />
        <h2 id="notice-title">{n.title}</h2>
        <p id="notice-text">{n.text}</p>
        <span className="fine">{t("This will only show one time.")}</span>
        <div className="actions">
          <button className="btn primary" disabled={left > 0} onClick={close}>{left ? t("Close ({n})", { n: left }) : t("Close")}</button>
        </div>
      </div>
    </div>
  );
}
