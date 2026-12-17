import { useEffect, useRef, type ReactNode } from "react";
import { useModal } from "../focus";
import { t } from "../lib/i18n";
import { Icon } from "./Icon";

const stack: object[] = [];

export function useEscape(onClose: () => void) {
  const latest = useRef(onClose);
  latest.current = onClose;
  useEffect(() => {
    const me = {};
    stack.push(me);
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented || stack[stack.length - 1] !== me) return;
      e.preventDefault();
      latest.current();
    };
    window.addEventListener("keydown", key);
    return () => {
      window.removeEventListener("keydown", key);
      stack.splice(stack.indexOf(me), 1);
    };
  }, []);
}

interface ModalProps {
  label: string;
  // leave it out for one that has to be answered
  onClose?: () => void;
  className?: string;
  role?: "dialog" | "alertdialog";
  children: ReactNode;
}

// the dark layer and the box on it. keeps the keyboard inside and gives it back afterwards
export function Modal({ label, onClose, className = "dialog", role = "dialog", children }: ModalProps) {
  useEscape(() => onClose?.());
  const ref = useModal<HTMLDivElement>();
  return (
    <div className="scrim" onMouseDown={(e) => e.target === e.currentTarget && onClose?.()}>
      <div ref={ref} tabIndex={-1} className={className} role={role} aria-modal aria-label={label}>{children}</div>
    </div>
  );
}

export function Dialog({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  return (
    <Modal label={title} onClose={onClose} className={"sheet" + (wide ? " wide" : "")}>
      <header role="none">
        <h2>{title}</h2>
        <button className="btn ghost icon sm" aria-label={t("Close")} onClick={onClose}><Icon name="x" size={15} /></button>
      </header>
      {children}
    </Modal>
  );
}
