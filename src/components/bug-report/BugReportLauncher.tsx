import React from 'react';
import { createPortal } from 'react-dom';
import { Bug } from 'lucide-react';
import { bugReport, useBugReport } from '../../services/bugReportService';
import '../../styles/bugReport.css';

export interface BugReportLauncherProps {
  /** Tooltip and accessible name. */
  label?: string;
  /** Distance from the right edge, in px. */
  right?: number;
  /** Distance from the bottom edge, in px. Raise it to clear a fixed footer bar. */
  bottom?: number;
}

/**
 * Always-visible floating "Report a Bug" button. Fixed-position and portalled to <body>,
 * so it never affects layout or scrolling. Hidden while the report dialog is open.
 * Mount once near the app root.
 */
export function BugReportLauncher({
  label = 'Report a Bug',
  right = 20,
  bottom = 20,
}: BugReportLauncherProps) {
  const { status } = useBugReport();
  if (typeof document === 'undefined') return null;
  const style = {
    '--br-fab-right': `${right}px`,
    '--br-fab-bottom': `${bottom}px`,
  } as React.CSSProperties;
  return createPortal(
    <div
      className={`br-root br-fab${status !== 'closed' ? ' is-hidden' : ''}`}
      style={style}
    >
      <button
        type="button"
        className="br-fab-btn"
        aria-label={label}
        onClick={() => bugReport.open()}
      >
        <Bug aria-hidden="true" strokeWidth={1.9} />
      </button>
      <span className="br-fab-tip" aria-hidden="true">
        {label}
      </span>
    </div>,
    document.body
  );
}
