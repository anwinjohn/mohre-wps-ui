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
 * Captures the full page as PNG. Excludes the bug-report UI and toasts.
 * Mark sensitive elements with `data-private` to hide them from the capture.
 * Password controls are always hidden, even when a component forgot the marker.
 */

export async function captureApplicationScreenshot(
  maxWidth = 1280,
  maxBytes = 5 * 1024 * 1024
): Promise<ScreenshotAsset | null> {
  try {
    const { default: html2canvas } = await import('html2canvas');

    const fullWidth = Math.max(
      document.documentElement.scrollWidth,
      window.innerWidth
    );
    const fullHeight = Math.max(
      document.documentElement.scrollHeight,
      window.innerHeight
    );

    let scale = Math.min(1, maxWidth / fullWidth);
    for (let attempt = 0; attempt < 5; attempt++) {
      const canvas = await html2canvas(document.documentElement, {
        scale,
        useCORS: true,
        logging: false,
        windowWidth: fullWidth,
        windowHeight: fullHeight,
        scrollX: 0,
        scrollY: 0,
        ignoreElements: (el) =>
          el.classList.contains('br-root') ||
          el.classList.contains('ns-viewport'),
        onclone: (doc) => {
          doc.querySelectorAll<HTMLElement>('[data-private]').forEach((el) => {
            el.style.visibility = 'hidden';
          });
          doc
            .querySelectorAll<HTMLInputElement>(
              'input[type="password"], input[autocomplete*="password" i]'
            )
            .forEach((input) => {
              input.value = '';
              input.setAttribute('value', '');
              input.style.visibility = 'hidden';
            });
        },
      });
      const base64 = canvas.toDataURL('image/png').split(',')[1] ?? '';
      if (base64.length * 0.75 <= maxBytes)
        return {
          fileName: 'application-screenshot.png',
          mimeType: 'image/png',
          base64,
        };
      if (attempt === 4) return null;
      scale *= 0.75;
    }
    return null;
  } catch {
    return null;
  }
}
