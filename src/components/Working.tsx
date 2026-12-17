import { useEffect, useSyncExternalStore } from "react";
import { useModal } from "../focus";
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

  return job && <Sheet job={job} />;
}

function Sheet({ job }: { job: NonNullable<ReturnType<typeof currentJob>> }) {
  const ref = useModal<HTMLDivElement>();
  const part = job.total ? Math.min(1, job.at / job.total) : 0;
  return (
    <div className="scrim">
      <div ref={ref} tabIndex={-1} className="sheet working" role="dialog" aria-modal aria-label={job.title}>
        <header role="none"><h2>{job.title}</h2></header>
        <div className="sheet-body">
          <div className="bar" role="progressbar" aria-label={job.title} aria-valuetext={t("{n} of {total}", { n: job.at, total: job.total })} aria-valuenow={Math.round(part * 100)}><i style={{ width: `${part * 100}%` }} /></div>
          <div className="working-at">
            <span>{job.name}</span>
            <span>{t("{n} of {total}", { n: job.at, total: job.total })}</span>
          </div>
        </div>
        <footer role="none"><button className="btn" autoFocus onClick={job.cancel}>{t("Cancel")}</button></footer>
      </div>
    </div>
  );
}
