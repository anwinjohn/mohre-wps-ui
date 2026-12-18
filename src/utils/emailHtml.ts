const BLOCKED_TAGS = [
  'script',
  'noscript',
  'iframe',
  'frame',
  'frameset',
  'object',
  'embed',
  'applet',
  'base',
  'form',
  'input',
  'button',
  'select',
  'textarea',
];
const URL_ATTRS = [
  'href',
  'src',
  'xlink:href',
  'background',
  'poster',
  'action',
  'formaction',
  'data',
];

export function isFullHtmlDocument(html: string): boolean {
  return /<!doctype|<html[\s>]|<head[\s>]|<body[\s>]/i.test(html);
}

function isDangerousUrl(value: string, attr: string, tag: string): boolean {
  // eslint-disable-next-line no-control-regex
  const v = value.replace(/[\u0000-\u0020\u00a0]+/g, '').toLowerCase();
  if (/^(javascript|vbscript):/.test(v)) return true;
  if (v.startsWith('data:'))
    return !(
      attr === 'src' &&
      tag === 'img' &&
      /^data:image\/(png|gif|jpe?g|webp);/.test(v)
    );
  return false;
}

function cleanCss(css: string): string {
  return css
    .replace(/@import[^;]*;?/gi, '')
    .replace(/expression\s*\(/gi, '(')
    .replace(/javascript\s*:/gi, '')
    .replace(/behavior\s*:/gi, '')
    .replace(/-moz-binding\s*:/gi, '');
}

function scrub(doc: Document): void {
  doc.querySelectorAll(BLOCKED_TAGS.join(',')).forEach((n) => n.remove());

  // Only HTTPS stylesheets (e.g. web fonts) are kept.
  doc.querySelectorAll('link').forEach((n) => {
    const rel = (n.getAttribute('rel') || '').toLowerCase();
    const href = (n.getAttribute('href') || '').trim().toLowerCase();
    if (rel !== 'stylesheet' || !href.startsWith('https://')) n.remove();
  });

  // Keep <meta charset>/content-type/viewport; drop refresh and cookie meta.
  doc.querySelectorAll('meta[http-equiv]').forEach((n) => {
    if ((n.getAttribute('http-equiv') || '').toLowerCase() !== 'content-type')
      n.remove();
  });

  doc.querySelectorAll('style').forEach((n) => {
    n.textContent = cleanCss(n.textContent || '');
  });

  doc.querySelectorAll('*').forEach((el) => {
    const tag = el.tagName.toLowerCase();
    for (const attr of Array.from(el.attributes)) {
      const name = attr.name.toLowerCase();
      if (name.startsWith('on') || name === 'srcdoc')
        el.removeAttribute(attr.name);
      else if (
        URL_ATTRS.includes(name) &&
        isDangerousUrl(attr.value, name, tag)
      )
        el.removeAttribute(attr.name);
      else if (name === 'style')
        el.setAttribute(attr.name, cleanCss(attr.value));
    }
  });
}

/** Sanitises email HTML while preserving the full document structure and styles. */
export function sanitizeEmailHtml(html: string): string {
  if (!html.trim()) return html;
  if (typeof DOMParser === 'undefined')
    return html.replace(/<script[\s\S]*?<\/script>/gi, '');

  const full = isFullHtmlDocument(html);
  const doctype = full
    ? (html.match(/^\s*<!doctype[^>]*>/i)?.[0].trim() ?? '')
    : '';
  const doc = new DOMParser().parseFromString(html, 'text/html');
  scrub(doc);

  if (full)
    return `${doctype}${doctype ? '\n' : ''}${doc.documentElement.outerHTML}`;

  // Fragment: a leading <style> is parsed into <head>, so carry it over explicitly.
  const head = Array.from(doc.head.querySelectorAll('style, link'))
    .map((n) => n.outerHTML)
    .join('\n');
  return `${head}${head ? '\n' : ''}${doc.body.innerHTML}`;
}

/** Builds the document shown in the preview iframe (sanitised + locked-down CSP). */
export function buildPreviewDocument(html: string): string {
  const doc = new DOMParser().parseFromString(
    sanitizeEmailHtml(html),
    'text/html'
  );
  const csp = doc.createElement('meta');
  csp.setAttribute('http-equiv', 'Content-Security-Policy');
  csp.setAttribute(
    'content',
    "default-src 'none'; img-src https: data:; style-src 'unsafe-inline' https:; font-src https: data:"
  );
  doc.head.prepend(csp);
  if (!doc.querySelector('meta[charset]')) {
    const m = doc.createElement('meta');
    m.setAttribute('charset', 'utf-8');
    doc.head.prepend(m);
  }
  return `<!DOCTYPE html>\n${doc.documentElement.outerHTML}`;
}

/** Plain-text version of an HTML email (ignores <head>, <style>, scripts). */
export function htmlToPlainText(html: string): string {
  if (typeof DOMParser === 'undefined') return html.replace(/<[^>]+>/g, '');
  const doc = new DOMParser().parseFromString(html, 'text/html');
  doc.querySelectorAll('head, style, script, title').forEach((n) => n.remove());
  doc.querySelectorAll('a[href]').forEach((a) => {
    const href = a.getAttribute('href') || '';
    const text = (a.textContent || '').trim();
    if (href && text && href !== text) a.textContent = `${text} (${href})`;
  });
  doc.querySelectorAll('br').forEach((n) => n.replaceWith('\n'));
  doc
    .querySelectorAll('p, div, tr, li, h1, h2, h3, h4, h5, h6, table')
    .forEach((n) => n.append('\n'));
  return (doc.body.textContent || '')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
