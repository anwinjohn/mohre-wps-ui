import React, { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import html2canvas from 'html2canvas';
import {
  Bug,
  Camera,
  Check,
  ChevronDown,
  Info,
  Loader2,
  X,
} from 'lucide-react';
import {
  bugReport,
  useBugReport,
  validateScreenshot,
} from '../../services/bugReportService';
import '../../styles/bugReport.css';

const fmtTime = (ts: number) => {
  const d = new Date(ts);
  const time = d.toLocaleTimeString('en-US', {
    hour: 'numeric',
    minute: '2-digit',
  });
  const date = d.toLocaleDateString('en-US', {
    month: 'short',
    day: '2-digit',
    year: 'numeric',
  });
  return `${time}, ${date}`;
};
const fmtSize = (b: number) =>
  b < 1048576
    ? `${Math.max(1, Math.round(b / 1024))} KB`
    : `${(b / 1048576).toFixed(1)} MB`;
const FOCUSABLE =
  'button:not([disabled]),textarea,input,[href],[tabindex]:not([tabindex="-1"])';

function Dialog() {
  const { status, context, error, result, openedAt, close } = useBugReport();
  const cfg = bugReport.getConfig();
  const uid = useId();
  const [message, setMessage] = useState('');
  const [detailsOpen, setDetailsOpen] = useState(true);
  const [file, setFile] = useState<File | null>(null);
  const [applicationScreenshot, setApplicationScreenshot] =
    useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [capturing, setCapturing] = useState(false);
  const [captureError, setCaptureError] = useState<string | null>(null);
  const frame = useRef<HTMLElement | null>(null);
  const setFrame = (el: HTMLElement | null) => {
    frame.current = el;
  };
  const input = useRef<HTMLInputElement>(null);
  const opener = useRef<Element | null>(document.activeElement);
  const submitting = status === 'submitting';

  // focus management, scroll lock, Escape, focus trap
  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    frame.current?.querySelector<HTMLElement>('textarea')?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        close();
        return;
      }
      if (e.key !== 'Tab' || !frame.current) return;
      const els = Array.from(
        frame.current.querySelectorAll<HTMLElement>(FOCUSABLE)
      );
      if (!els.length) return;
      const first = els[0],
        last = els[els.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = prevOverflow;
      (opener.current as HTMLElement | null)?.focus?.();
    };
  }, [close]);

  useEffect(() => {
    if (status === 'submitted')
      frame.current?.querySelector<HTMLElement>('[data-close]')?.focus();
  }, [status]);
  useEffect(() => {
    if (!file) {
      setPreview(null);
      return;
    }
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  const pick = (f?: File | null) => {
    if (!f) return;
    const problem = validateScreenshot(f, cfg.maxScreenshotBytes);
    setFileError(problem);
    setFile(problem ? null : f);
  };

  const captureApplication = async (): Promise<File | null> => {
    setCapturing(true);
    setCaptureError(null);
    try {
      const canvas = await html2canvas(document.body, {
        scale: window.devicePixelRatio,
        logging: false,
        useCORS: true,
        allowTaint: false,
      });

      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, 'image/png')
      );

      if (!blob || blob.size > cfg.maxScreenshotBytes) {
        return null;
      }

      // if (!blob) throw new Error('Could not render the page.');
      // if (blob.size > cfg.maxScreenshotBytes) {
      //   throw new Error(
      //     `Screenshot must be ${Math.round(cfg.maxScreenshotBytes / 1048576)}MB or smaller.`
      //   );
      // }

      const screenshot = new File([blob], 'application-screenshot.png', {
        type: 'image/png',
      });
      setApplicationScreenshot(screenshot);
      return screenshot;
    } catch (err) {
      setCaptureError(
        err instanceof Error ? err.message : 'Page capture failed.'
      );
      return null;
    } finally {
      setCapturing(false);
    }
  };

  // const captureApplication = async (): Promise<File | null> => {
  //   setCapturing(true);
  //   setCaptureError(null);
  //   let stream: MediaStream | null = null;
  //   try {
  //     stream = await navigator.mediaDevices.getDisplayMedia({
  //       video: { displaySurface: 'browser' },
  //       audio: false,
  //     });
  //     const video = document.createElement('video');
  //     video.srcObject = stream;
  //     await video.play();
  //     const canvas = document.createElement('canvas');
  //     canvas.width = video.videoWidth;
  //     canvas.height = video.videoHeight;
  //     canvas.getContext('2d')?.drawImage(video, 0, 0);
  //     const blob = await new Promise<Blob | null>((resolve) =>
  //       canvas.toBlob(resolve, 'image/png')
  //     );
  //     if (!blob) throw new Error('Could not capture the selected screen.');
  //     if (blob.size > cfg.maxScreenshotBytes)
  //       throw new Error(
  //         `Screen capture must be ${Math.round(cfg.maxScreenshotBytes / 1048576)}MB or smaller.`
  //       );
  //     const screenshot = new File([blob], 'application-screenshot.png', {
  //       type: 'image/png',
  //     });
  //     setApplicationScreenshot(screenshot);
  //     return screenshot;
  //   } catch (err) {
  //     setCaptureError(
  //       err instanceof Error
  //         ? err.message
  //         : 'Screen capture was cancelled or unavailable.'
  //     );
  //     return null;
  //   } finally {
  //     stream?.getTracks().forEach((track) => track.stop());
  //     setCapturing(false);
  //   }
  // };
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const screen = applicationScreenshot ?? (await captureApplication());
    void bugReport.submit({
      message,
      screenshot: file,
      applicationScreenshot: screen,
    });
  };
  const canSubmit = message.trim().length > 0 && !submitting && !capturing;

  return createPortal(
    <div
      className="br-root br-scrim"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      {status === 'submitted' ? (
        <div
          className="br-card br-done"
          role="dialog"
          aria-modal="true"
          aria-labelledby={`${uid}-done`}
          ref={setFrame}
        >
          <div className="br-check" aria-hidden="true">
            <i />
            <i />
            <i />
            <i />
            <span>
              <Check strokeWidth={3} />
            </span>
          </div>
          <h2 id={`${uid}-done`}>Bug Report Submitted!</h2>
          <p>Thank you for helping us improve {cfg.appName}.</p>
          {result && <p className="br-ref">Reference: {result.id}</p>}
          <button
            type="button"
            className="br-primary"
            data-close
            onClick={close}
          >
            Close
          </button>
        </div>
      ) : (
        <form
          className="br-card"
          role="dialog"
          aria-modal="true"
          aria-labelledby={`${uid}-t`}
          aria-describedby={`${uid}-d`}
          ref={setFrame}
          onSubmit={submit}
          noValidate
        >
          <header className="br-head">
            <Bug className="br-bug" aria-hidden="true" strokeWidth={1.8} />
            <h2 id={`${uid}-t`}>Report a Bug</h2>
            <button
              type="button"
              className="br-x"
              onClick={close}
              disabled={submitting}
              aria-label="Close dialog"
            >
              <X aria-hidden="true" />
            </button>
          </header>
          <p className="br-intro" id={`${uid}-d`}>
            Help us improve! Please share the issue details.
          </p>

          <label className="br-label" htmlFor={`${uid}-m`}>
            Your Message <span aria-hidden="true">*</span>
          </label>
          <div className="br-textarea">
            <textarea
              id={`${uid}-m`}
              value={message}
              maxLength={cfg.maxMessageLength}
              required
              aria-required="true"
              disabled={submitting}
              placeholder="Describe the issue you encountered…"
              onChange={(e) => setMessage(e.target.value)}
            />
            <span className="br-count" aria-live="polite">
              {message.length} / {cfg.maxMessageLength}
            </span>
          </div>

          <button
            type="button"
            className="br-disclosure"
            aria-expanded={detailsOpen}
            aria-controls={`${uid}-det`}
            onClick={() => setDetailsOpen(!detailsOpen)}
          >
            <span>
              Additional Details <small>(Optional)</small>
            </span>
            <ChevronDown
              aria-hidden="true"
              className={detailsOpen ? 'open' : ''}
            />
          </button>
          {detailsOpen && (
            <div className="br-info" id={`${uid}-det`}>
              <Info aria-hidden="true" />
              <div>
                <strong>Auto-collected information:</strong>
                <p>
                  Page: {context.page || 'Unknown'} <i>|</i> Time:{' '}
                  {fmtTime(openedAt)}
                  {context.tenantName ? (
                    <>
                      {' '}
                      <i>|</i> Organisation: {context.tenantName}
                    </>
                  ) : null}
                </p>
                {/* {context.error && <p>Error: {context.error}</p>}
                {(context.userName || context.userEmail) && (
                  <p>User: {[context.userName, context.userEmail].filter(Boolean).join(' · ')}</p>
                )}
                {context.apiExchange && (
                  <pre className="br-debug">{JSON.stringify(context.apiExchange, null, 2)}</pre>
                )} */}
                {Boolean(context.exception) && (
                  <pre className="br-debug">
                    {JSON.stringify(context.exception, null, 2)}
                  </pre>
                )}
              </div>
            </div>
          )}

          <p className="br-label">
            Screenshots <small>(Optional)</small>
          </p>
          <input
            ref={input}
            type="file"
            accept="image/png,image/jpeg"
            hidden
            onChange={(e) => {
              pick(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
          {file ? (
            <div className="br-file">
              {preview && <img src={preview} alt="Screenshot preview" />}
              <span>
                <strong>{file.name}</strong>
                <small>{fmtSize(file.size)}</small>
              </span>
              <button
                type="button"
                onClick={() => setFile(null)}
                aria-label="Remove screenshot"
                disabled={submitting}
              >
                <X aria-hidden="true" />
              </button>
            </div>
          ) : (
            <button
              type="button"
              className={`br-drop${dragging ? ' drag' : ''}`}
              disabled={submitting}
              onClick={() => input.current?.click()}
              onDragOver={(e) => {
                e.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragging(false);
                pick(e.dataTransfer.files?.[0]);
              }}
            >
              <Camera aria-hidden="true" />
              <span>
                <b>Click to upload</b> or drag and drop
              </span>
              <small>
                PNG, JPG (Max {Math.round(cfg.maxScreenshotBytes / 1048576)}MB)
              </small>
            </button>
          )}
          {/* <button
            type="button"
            className="br-capture"
            onClick={() => void captureApplication()}
            disabled={submitting || capturing}
          >
            <Camera aria-hidden="true" />
            {capturing
              ? 'Selecting screen…'
              : applicationScreenshot
                ? 'Capture screen again'
                : 'Capture application screen'}
          </button> */}
          {/* {applicationScreenshot && (
            <p className="br-capture-status">
              Application screenshot ready (
              {fmtSize(applicationScreenshot.size)}).
            </p>
          )} */}
          {captureError && (
            <p className="br-err" role="alert">
              {captureError}
            </p>
          )}
          {fileError && (
            <p className="br-err" role="alert">
              {fileError}
            </p>
          )}
          {error && (
            <p className="br-err" role="alert">
              {error}
            </p>
          )}

          <footer className="br-foot">
            <button
              type="button"
              className="br-secondary"
              onClick={close}
              disabled={submitting}
            >
              Cancel
            </button>
            <button type="submit" className="br-primary" disabled={!canSubmit}>
              {submitting ? (
                <>
                  <Loader2 className="spin" aria-hidden="true" /> Sending…
                </>
              ) : (
                'Submit Bug Report'
              )}
            </button>
          </footer>
        </form>
      )}
    </div>,
    document.body
  );
}

// function matchesHotkey(e: KeyboardEvent, combo: string) {
//   const parts = combo.toLowerCase().split('+');
//   const key = parts[parts.length - 1];
//   return (
//     e.key.toLowerCase() === key &&
//     (parts.includes('mod') ? e.metaKey || e.ctrlKey : true) &&
//     parts.includes('shift') === e.shiftKey &&
//     parts.includes('alt') === e.altKey
//   );
// }

function matchesHotkey(e: KeyboardEvent, combo: string) {
  if (!e.key || !combo) return false;

  const parts = combo.toLowerCase().split('+');
  const rawKey = parts[parts.length - 1];
  const key = rawKey === 'space' ? ' ' : rawKey;
  const eventKey = e.key === ' ' ? ' ' : e.key.toLowerCase();

  return (
    eventKey === key &&
    (parts.includes('mod') ? e.metaKey || e.ctrlKey : true) &&
    parts.includes('shift') === e.shiftKey &&
    parts.includes('alt') === e.altKey
  );
}

/** Mount once near the app root. `hotkey` is optional, e.g. "mod+shift+b". */
export function BugReportHost({ hotkey }: { hotkey?: string }) {
  const { status, openedAt } = useBugReport();
  useEffect(() => {
    if (!hotkey) return;
    const onKey = (e: KeyboardEvent) => {
      if (matchesHotkey(e, hotkey)) {
        e.preventDefault();
        bugReport.open();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [hotkey]);
  return status === 'closed' ? null : <Dialog key={openedAt} />;
}
