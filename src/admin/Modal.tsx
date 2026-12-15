import React, { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";

const FOCUSABLE = 'button:not([disabled]),textarea,input,select,a[href],[tabindex]:not([tabindex="-1"])';

/** Accessible modal: focus trap, Escape, scroll lock, focus restore. */
export function Modal({ title, onClose, children, wide, busy }: { title: string; onClose: () => void; children: React.ReactNode; wide?: boolean; busy?: boolean }) {
  const frame = useRef<HTMLDivElement>(null);
  const opener = useRef<Element | null>(document.activeElement);
  const idRef = useRef(`m-${Math.random().toString(36).slice(2, 8)}`);

  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    frame.current?.querySelector<HTMLElement>("[data-autofocus]")?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !busy) { e.stopPropagation(); onClose(); return; }
      if (e.key !== "Tab" || !frame.current) return;
      const els = Array.from(frame.current.querySelectorAll<HTMLElement>(FOCUSABLE));
      if (!els.length) return;
      const first = els[0], last = els[els.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    };
    document.addEventListener("keydown", onKey, true);
    return () => { document.removeEventListener("keydown", onKey, true); document.body.style.overflow = prev; (opener.current as HTMLElement | null)?.focus?.(); };
  }, [onClose, busy]);

  return createPortal(
    <div className="ad-scrim" onMouseDown={(e) => { if (e.target === e.currentTarget && !busy) onClose(); }}>
      <div className={`ad-modal${wide ? " wide" : ""}`} role="dialog" aria-modal="true" aria-labelledby={idRef.current} ref={frame}>
        <header><h2 id={idRef.current}>{title}</h2><button type="button" className="ad-iconbtn" onClick={onClose} disabled={busy} aria-label="Close"><X aria-hidden="true" /></button></header>
        {children}
      </div>
    </div>, document.body);
}
