import { useEffect, useState, type ReactNode } from "react";
import type { UpdateStatus } from "../desktop";
import { said, t } from "../lib/i18n";
import { Modal } from "./Dialog";
import { Icon } from "./Icon";

interface CheckProps {
  status: UpdateStatus | null;
  onCheck: () => void;
  onInstall: () => void;
  extra?: ReactNode;
  quiet?: boolean;
}

export function UpdateCheck({ status, onCheck, onInstall, extra, quiet }: CheckProps) {
  const [spin, setSpin] = useState(false);
  useEffect(() => {
    if (!spin) return;
    const t = setTimeout(() => setSpin(false), 1200);
    return () => clearTimeout(t);
  }, [spin]);

  const state = spin && status?.state !== "downloading" && status?.state !== "ready" ? "checking" : status?.state ?? "idle";
  const check = () => {
    setSpin(true);
    onCheck();
  };

  return (
    <>
      <div className="update-state" role="status">
        {state === "checking" && (
          <>
            <svg className="spinner" viewBox="0 0 40 40"><circle cx="20" cy="20" r="16" /></svg>
            <span>{t("Checking for updates")}</span>
          </>
        )}
        {state === "downloading" && (
          <>
            <svg className="spinner" viewBox="0 0 40 40"><circle cx="20" cy="20" r="16" /></svg>
            <span>{t("Downloading {version}", { version: status?.version ?? t("update") })}{status?.percent ? ` · ${status.percent}%` : ""}</span>
            <div className="bar"><i style={{ width: `${status?.percent ?? 0}%` }} /></div>
          </>
        )}
        {state === "current" && <span className="good"><Icon name="check" size={18} />{t("You're up to date")}</span>}
        {state === "ready" && <span className="good"><Icon name="check" size={18} />{t("Version {version} is ready to install", { version: status?.version ?? "" })}</span>}
        {state === "available" && <span className="good"><Icon name="check" size={18} />{t("Version {version} is out", { version: status?.version ?? "" })}</span>}
        {state === "error" && <span className="bad"><Icon name="alert" size={18} />{status?.message ? said(status.message) : t("Couldn't check for updates")}</span>}
        {state === "unavailable" && <span>{t("Updates only work in the installed app")}</span>}
      </div>
      <div className="actions">
        {state === "ready" ? (
          <button className="btn primary" autoFocus onClick={onInstall}>{t("Restart and update")}</button>
        ) : state === "available" ? (
          <button className="btn primary" autoFocus onClick={onInstall}>{t("Download")}</button>
        ) : (
          <button className={quiet ? "btn" : "btn primary"} autoFocus={!quiet} disabled={state === "checking" || state === "downloading"} onClick={check}>
            {state === "current" || state === "error" ? t("Check again") : t("Check for updates")}
          </button>
        )}
        {extra}
      </div>
    </>
  );
}

interface AboutProps {
  name: string;
  logo: string;
  version: string;
  status: UpdateStatus | null;
  onCheck: () => void;
  onInstall: () => void;
  repo: string;
  children?: ReactNode;
  onClose: () => void;
}

export function AppAbout({ name, logo, version, status, onCheck, onInstall, repo, children, onClose }: AboutProps) {
  return (
    <Modal label={`About ${name}`} onClose={onClose} className="dialog updater about">
      <img src={logo} alt="" />
      <h2>{name}</h2>
      {version && <p>{t("Version {version}", { version })}</p>}
      <UpdateCheck status={status} onCheck={onCheck} onInstall={onInstall} extra={<button className="btn" onClick={onClose}>{t("Close")}</button>} />
      {children}
      <p className="fine">
        <a href={`https://github.com/graypfroot/${repo}/issues/new/choose`} target="_blank" rel="noreferrer">{t("Report an issue")}</a>
        {" · "}
        <a href={`https://github.com/graypfroot/${repo}`} target="_blank" rel="noreferrer">GitHub</a>
      </p>
      <p className="fine">{t("Not affiliated with Nintendo, Game Freak or The Pokémon Company. Pokémon and its sprites belong to their owners.")}</p>
    </Modal>
  );
}
