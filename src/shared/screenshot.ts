import type { ScreenshotAsset } from './bugReportTypes';

/** Warm the (large) library in the background so capture starts instantly later. */
export function preloadScreenshotLib(): void {
  const idle =
    (window as Window & { requestIdleCallback?: (cb: () => void) => void })
      .requestIdleCallback ?? ((cb: () => void) => setTimeout(cb, 1500));
  idle(() => {
    void import('html2canvas').catch(() => undefined);
  });
}

/**
 * Captures the visible viewport as PNG. Excludes the bug-report UI and toasts.
 * Mark sensitive elements with `data-private` to hide them from the capture.
 */
export async function captureApplicationScreenshot(
  maxWidth = 1280
): Promise<ScreenshotAsset | null> {
  try {
    const { default: html2canvas } = await import('html2canvas');
    const canvas = await html2canvas(document.body, {
      scale: Math.min(1, maxWidth / window.innerWidth),
      useCORS: true,
      logging: false,
      width: window.innerWidth,
      height: window.innerHeight,
      x: window.scrollX,
      y: window.scrollY,
      ignoreElements: (el) =>
        el.classList.contains('br-root') ||
        el.classList.contains('ns-viewport'),
      onclone: (doc) =>
        doc.querySelectorAll<HTMLElement>('[data-private]').forEach((el) => {
          el.style.visibility = 'hidden';
        }),
    });
    return {
      fileName: 'application-screenshot.png',
      mimeType: 'image/png',
      base64: canvas.toDataURL('image/png').split(',')[1],
    };
  } catch {
    return null; // never block a bug report because the capture failed
  }
}
