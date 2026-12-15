import React, { useState } from 'react';
import { ChevronRight, Copy } from 'lucide-react';
import { notify } from '../services';
import { copyText } from '../shared/format';

function Prim({ v }: { v: unknown }) {
  if (v === null) return <span className="jt-null">null</span>;
  if (typeof v === 'string') return <span className="jt-str">"{v}"</span>;
  if (typeof v === 'number') return <span className="jt-num">{String(v)}</span>;
  if (typeof v === 'boolean')
    return <span className="jt-bool">{String(v)}</span>;
  return <span className="jt-null">{String(v)}</span>;
}

function Node({
  k,
  v,
  depth,
  open: openAt,
}: {
  k?: string | number;
  v: unknown;
  depth: number;
  open: number;
}) {
  const [open, setOpen] = useState(depth < openAt);
  const label =
    k !== undefined ? (
      <>
        <span className="jt-k">{typeof k === 'number' ? k : `"${k}"`}</span>
        :{' '}
      </>
    ) : null;
  if (v === null || typeof v !== 'object')
    return (
      <div className="jt-row">
        {label}
        <Prim v={v} />
      </div>
    );
  const isArr = Array.isArray(v);
  const entries: [string | number, unknown][] = isArr
    ? (v as unknown[]).map((x, i) => [i, x])
    : Object.entries(v as Record<string, unknown>);
  const [o, c] = isArr ? ['[', ']'] : ['{', '}'];
  if (!entries.length)
    return (
      <div className="jt-row">
        {label}
        <span className="jt-p">
          {o}
          {c}
        </span>
      </div>
    );
  return (
    <div>
      <button
        type="button"
        className="jt-toggle"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <ChevronRight aria-hidden="true" className={open ? 'open' : ''} />
        {label}
        <span className="jt-p">{o}</span>
        {!open && (
          <span className="jt-sum">
            {entries.length} {isArr ? 'items' : 'keys'}{' '}
            <span className="jt-p">{c}</span>
          </span>
        )}
      </button>
      {open && (
        <>
          <div className="jt-children">
            {entries.map(([ek, ev]) => (
              <Node key={ek} k={ek} v={ev} depth={depth + 1} open={openAt} />
            ))}
          </div>
          <div className="jt-row">
            <span className="jt-p">{c}</span>
          </div>
        </>
      )}
    </div>
  );
}

/** Collapsible, copyable JSON tree. */
export function JsonViewer({
  value,
  title,
  empty = 'No data captured',
}: {
  value: unknown;
  title?: string;
  empty?: string;
}) {
  const [openAt, setOpenAt] = useState(2);
  const isEmpty = value === undefined;
  const copy = async () =>
    notify.success(
      (await copyText(JSON.stringify(value, null, 2)))
        ? 'JSON copied to clipboard.'
        : 'Copy failed.',
      { id: 'copy', reportable: false }
    );
  return (
    <div className="jt">
      <div className="jt-bar">
        <strong>{title}</strong>
        {!isEmpty && (
          <span>
            <button
              type="button"
              onClick={() => setOpenAt(openAt > 2 ? 2 : 99)}
            >
              {openAt > 2 ? 'Collapse' : 'Expand all'}
            </button>
            <button type="button" onClick={copy}>
              <Copy aria-hidden="true" /> Copy
            </button>
          </span>
        )}
      </div>
      <div className="jt-body" key={openAt} role="tree" aria-label={title}>
        {isEmpty ? (
          <p className="jt-empty">{empty}</p>
        ) : (
          <Node v={value} depth={0} open={openAt} />
        )}
      </div>
    </div>
  );
}
