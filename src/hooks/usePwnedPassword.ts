import { useCallback, useEffect, useRef, useState } from 'react';
import { passwordApi, type BreachResult } from '../services/passwordApi';

const MIN_LENGTH = 8;
const DEBOUNCE_MS = 800;

/**
 * Advisory breach check. Runs after the user pauses typing and immediately on
 * `checkNow()` (call it from the field's onBlur). A stale result is cleared as
 * soon as the password changes. Never blocks anything.
 */
export function usePwnedPassword(password: string, enabled = false) {
  const [result, setResult] = useState<BreachResult>({ status: 'idle' });
  const lastChecked = useRef('');
  const request = useRef(0);

  const run = useCallback(async (pw: string) => {
    if (!enabled) return;
    if (pw.length < MIN_LENGTH || pw === lastChecked.current) return;
    lastChecked.current = pw;
    const id = ++request.current;
    setResult({ status: 'checking' });
    const r = await passwordApi.checkBreach(pw);
    if (id === request.current) setResult(r);
  }, [enabled]);

  useEffect(() => {
    if (password === lastChecked.current) return;
    request.current++; // drop any in-flight result for the old password
    lastChecked.current = '';
    setResult({ status: 'idle' });
    if (!enabled || password.length < MIN_LENGTH) return;
    const t = setTimeout(() => void run(password), DEBOUNCE_MS);
    return () => clearTimeout(t);
  }, [enabled, password, run]);

  return { result, checkNow: () => run(password) };
}
