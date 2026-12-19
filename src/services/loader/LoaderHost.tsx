import React, { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { loader, useLoader, type LoaderTask } from './loaderService';
import './loader.css';

function Mark() {
  return (
    <div className="ld-mark" aria-hidden="true">
      <svg className="ld-ring" viewBox="0 0 100 100">
        <defs>
          <linearGradient id="ld-grad" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#087e9c" />
            <stop offset="1" stopColor="#2ee6e2" />
          </linearGradient>
        </defs>
        <circle className="ld-track" cx="50" cy="50" r="44" />
        <circle className="ld-arc" cx="50" cy="50" r="44" />
      </svg>
      <svg className="ld-logo" viewBox="0 0 76 76">
        <path
          className="p1"
          d="M9 28 34 3q5-5 10 0l9 9-34 34q-5 5-10 0l-9-9q-5-5 0-9Z"
          fill="#18A7B5"
        />
        <path
          className="p2"
          d="M34 38 48 24q5-5 10 0l9 9-24 24q-5 5-10 0l-9-9Z"
          fill="#367588"
        />
        <path
          className="p3"
          d="m40 60 8-8q5-5 10 0l9 9-8 8q-5 5-10 0Z"
          fill="#264B56"
        />
      </svg>
    </div>
  );
}

function Dialog({ tasks, appRoot }: { tasks: LoaderTask[]; appRoot: string }) {
  const uid = useId();
  const frame = useRef<HTMLDivElement>(null);
  const cancelBtn = useRef<HTMLButtonElement>(null);
  const last = useRef<LoaderTask | undefined>(undefined);
  const live = tasks[tasks.length - 1];
  if (live) last.current = live; // keep showing the last message during the minimum-visible hold
  const task = live ?? last.current;
  const [slow, setSlow] = useState(false);

  // block the page behind: inert + scroll lock, restore focus afterwards
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    const root = document.querySelector(appRoot);
    root?.setAttribute('inert', '');
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    (cancelBtn.current ?? frame.current)?.focus();
    return () => {
      root?.removeAttribute('inert');
      document.body.style.overflow = prev;
      if (opener && document.contains(opener)) opener.focus?.();
    };
  }, [appRoot]);

  // "taking longer than usual" hint, measured from when the current task started
  useEffect(() => {
    setSlow(false);
    if (!task) return;
    const wait = Math.max(
      0,
      loader.getConfig().slowAfterMs - (Date.now() - task.startedAt)
    );
    const t = setTimeout(() => setSlow(true), wait);
    return () => clearTimeout(t);
  }, [task?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // keep focus inside the loader; Escape cancels only when cancelling is allowed
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Tab') {
      e.preventDefault();
      (cancelBtn.current ?? frame.current)?.focus();
    } else if (e.key === 'Escape' && task?.cancellable && live) {
      e.preventDefault();
      loader.cancel(live.id);
    }
  };

  if (!task) return null;
  const pct = task.progress;
  const extra = tasks.length - 1;

  return (
    <div className="ld-root ld-scrim">
      <div
        ref={frame}
        className="ld-card"
        role="dialog"
        aria-modal="true"
        tabIndex={-1}
        aria-labelledby={`${uid}-t`}
        aria-describedby={task.description ? `${uid}-d` : undefined}
        aria-busy="true"
        onKeyDown={onKeyDown}
      >
        <Mark />
        <div className="ld-text" role="status" aria-live="polite">
          <h2 id={`${uid}-t`}>{task.message}</h2>
          {task.description && <p id={`${uid}-d`}>{task.description}</p>}
        </div>
        {pct !== null && (
          <div className="ld-progress">
            <div
              className="ld-bar"
              role="progressbar"
              aria-label="Progress"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(pct)}
            >
              <i style={{ width: `${pct}%` }} />
            </div>
            <span>{Math.round(pct)}%</span>
          </div>
        )}
        {extra > 0 && (
          <p className="ld-more">
            +{extra} more operation{extra === 1 ? '' : 's'} in progress
          </p>
        )}
        {slow && (
          <p className="ld-slow">
            This is taking longer than usual. Please keep this page open.
          </p>
        )}
        {task.cancellable && live && (
          <button
            ref={cancelBtn}
            type="button"
            className="ld-cancel"
            onClick={() => loader.cancel(live.id)}
          >
            Cancel
          </button>
        )}
      </div>
    </div>
  );
}

/** Mount once near the app root. `appRoot` is the selector of the element to make inert while loading. */
export function LoaderHost({ appRoot = '#root' }: { appRoot?: string }) {
  const { visible, tasks } = useLoader();
  if (!visible || typeof document === 'undefined') return null;
  return createPortal(
    <Dialog tasks={tasks} appRoot={appRoot} />,
    document.body
  );
}
