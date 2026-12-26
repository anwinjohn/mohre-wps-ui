import { ApiError } from '../../services/onboardingApi';

export const errMsg = (error: unknown) =>
  error instanceof ApiError
    ? error.message
    : error instanceof Error && error.message
      ? error.message
      : 'Something went wrong. Please try again.';

/** Moves focus to the first invalid field after React has flushed. */
export const focusFirstInvalid = (root: HTMLElement | null) =>
  window.setTimeout(
    () => root?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus(),
    0
  );
