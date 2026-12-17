import { useEffect, useSyncExternalStore } from "react";
import { t } from "../lib/i18n";
import { currentJob, watchJob } from "../lib/pace";

const STAYS = new Set(["Tab", "Enter", " "]);

export function Working() {
  const job = useSyncExternalStore(watchJob, currentJob);
  const on = !!job;

  // the save shouldn't change under a job that's halfway through it, so shortcuts wait until it's done
  useEffect(() => {
    if (!on) return;
    const key = (e: KeyboardEvent) => {
      if (STAYS.has(e.key)) return;
      e.stopPropagation();
      e.preventDefault();
      if (e.key === "Escape") currentJob()?.cancel();
    };
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
  }, [on]);

  if (!job) return null;
  const part = job.total ? Math.min(1, job.at / job.total) : 0;
  return (
    <div className="scrim">
      <div className="sheet working" role="dialog" aria-label={job.title} aria-busy>
        <header><h2>{job.title}</h2></header>
        <div className="sheet-body">
          <div className="bar" role="progressbar" aria-valuenow={Math.round(part * 100)}><i style={{ width: `${part * 100}%` }} /></div>
          <div className="working-at">
            <span>{job.name}</span>
            <span>{t("{n} of {total}", { n: job.at, total: job.total })}</span>
          </div>
        </div>
        <footer><button className="btn" autoFocus onClick={job.cancel}>{t("Cancel")}</button></footer>
      </div>
    </div>
  );
}
