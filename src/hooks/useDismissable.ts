import { useEffect, useRef, type RefObject } from 'react';

/**
 * Calls `onDismiss` when the user presses Escape (refocus = true) or
 * mouses down outside `containerRef` (refocus = false). Same behaviour as
 * the original TenantMenu listeners.
 */
export function useDismissable(
  open: boolean,
  containerRef: RefObject<HTMLElement | null>,
  onDismiss: (refocus: boolean) => void
): void {
  const callback = useRef(onDismiss);
  useEffect(() => {
    callback.current = onDismiss;
  });

  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => {
      if (
        !(e.target instanceof Node) ||
        !containerRef.current?.contains(e.target)
      )
        callback.current(false);
    };
    const esc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') callback.current(true);
    };
    document.addEventListener('mousedown', away);
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('mousedown', away);
      document.removeEventListener('keydown', esc);
    };
  }, [open, containerRef]);
}
