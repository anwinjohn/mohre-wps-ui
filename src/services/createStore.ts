export type Listener = () => void;

/** Tiny observable store compatible with React's useSyncExternalStore. */
export function createStore<S>(initial: S) {
  let state = initial;
  const listeners = new Set<Listener>();
  return {
    get: (): S => state,
    set(next: S | ((prev: S) => S)): void {
      state = typeof next === "function" ? (next as (prev: S) => S)(state) : next;
      listeners.forEach((l) => l());
    },
    subscribe(listener: Listener): () => void {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
  };
}
