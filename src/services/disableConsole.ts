export function lockDownConsole(): void {
  if (typeof window === 'undefined' || !window.console) return;

  const noop = () => {};
  const originalClear =
    typeof window.console.clear === 'function'
      ? window.console.clear.bind(window.console)
      : noop;

  // 1. Dynamically override every function on window.console
  (Object.keys(window.console) as Array<keyof Console>).forEach((key) => {
    if (typeof window.console[key] === 'function') {
      try {
        (window.console[key] as unknown) = noop;
      } catch {
        // Ignore read-only properties
      }
    }
  });

  // 2. Freeze the console object to prevent tampering
  try {
    Object.freeze(window.console);
  } catch {
    // Ignore if already frozen
  }

  // 3. Periodically clear the console
  setInterval(() => {
    originalClear();
  }, 1000);
}
