import {
  useId,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
} from 'react';
import type { LucideIcon } from 'lucide-react';

type Base = { icon?: LucideIcon; label: string; error?: string; hint?: string };

export function TextField({
  icon: Icon,
  label,
  error,
  hint,
  trailing,
  ...rest
}: Base & { trailing?: ReactNode } & InputHTMLAttributes<HTMLInputElement>) {
  const id = useId();
  const describedBy =
    [error && `${id}-err`, hint && `${id}-hint`].filter(Boolean).join(' ') ||
    undefined;
  return (
    <>
      <label className={`field${error ? ' is-invalid' : ''}`}>
        {Icon && <Icon aria-hidden="true" />}
        <input
          placeholder={label}
          title={label}
          {...rest}
          aria-label={label}
          aria-invalid={!!error}
          aria-describedby={describedBy}
        />
        {trailing}
      </label>
      {hint && !error && (
        <p className="wiz-helper" id={`${id}-hint`}>
          {hint}
        </p>
      )}
      {error && (
        <p className="field-error" id={`${id}-err`} role="alert">
          {error}
        </p>
      )}
    </>
  );
}

export function SelectField({
  icon: Icon,
  label,
  error,
  options,
  value,
  ...rest
}: Base & {
  options: readonly string[];
} & SelectHTMLAttributes<HTMLSelectElement>) {
  const id = useId();
  return (
    <>
      <label className={`field${error ? ' is-invalid' : ''}`}>
        {Icon && <Icon aria-hidden="true" />}
        <select
          value={value}
          required
          {...rest}
          aria-label={label}
          aria-invalid={!!error}
          aria-describedby={error ? `${id}-err` : undefined}
        >
          <option value="" disabled>
            {label}
          </option>
          {options.map((o) => (
            <option key={o} value={o}>
              {o}
            </option>
          ))}
        </select>
      </label>
      {error && (
        <p className="field-error" id={`${id}-err`} role="alert">
          {error}
        </p>
      )}
    </>
  );
}
