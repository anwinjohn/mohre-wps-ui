import html2canvas from 'html2canvas';
import { jsPDF } from 'jspdf';

/**
 * A4 content width at 96dpi (794px page minus ~14mm side margins), matching
 * the width print-styled receipts are laid out at by the browser.
 */
const A4_CONTENT_PX = 688;
/** 14mm page margin in points, mirroring the @page rule used when printing. */
const A4_MARGIN_PT = (14 / 25.4) * 72;

export interface PdfCaptureOptions {
  orientation?: 'portrait' | 'landscape';
  /** Device-pixel scale of the raster (2 = crisp, larger = heavier). */
  scale?: number;
  /** Points of white margin around the content on every PDF page. */
  marginPt?: number;
  /** Layout width in px; defaults to A4 content width at 96dpi. */
  layoutWidthPx?: number;
  jpegQuality?: number;
}

/** Sanitises a base name into a safe .pdf file name. */
export function pdfFileName(base: string): string {
  const safe = base.replace(/[^A-Za-z0-9_-]+/g, '_');
  return `${safe || 'document'}.pdf`;
}

/**
 * Renders any DOM element to a PDF and returns it as a Base64 string (no
 * data: prefix), ready to attach to a notification payload or download.
 *
 * Works for print-styled receipts — elements hidden on screen and laid out
 * only by @media print rules: the element is cloned into an off-screen
 * holder, the receipt rules from the print stylesheet are applied to the
 * clone, the clone is rasterised, and the raster is assembled into a PDF.
 *
 * Convention for receipt styles: the @media print rules must style the root
 * element and its descendants; document-level rules (html/body/:has) are
 * skipped so hiding the rest of the app is never simulated on screen.
 */
export async function elementToPdfBase64(
  element: HTMLElement,
  options: PdfCaptureOptions = {}
): Promise<string> {
  const pdf = await elementToPdfDocument(element, options);
  return bytesToBase64(new Uint8Array(pdf.output('arraybuffer')));
}

/** Renders an element to a jsPDF document, paginating when it overflows A4. */
export async function elementToPdfDocument(
  element: HTMLElement,
  options: PdfCaptureOptions = {}
): Promise<jsPDF> {
  const width = options.layoutWidthPx ?? A4_CONTENT_PX;
  if (document.fonts) await document.fonts.ready;

  const style = document.createElement('style');
  style.dataset.pdfCapture = 'true';
  style.textContent = `${printStylesFor()}\n${captureCss(width)}`;
  document.head.appendChild(style);

  const holder = document.createElement('div');
  holder.setAttribute('data-pdf-capture', 'true');
  Object.assign(holder.style, {
    position: 'fixed',
    top: '0',
    left: '-10000px',
    width: `${width}px`,
    margin: '0',
    background: '#ffffff',
    zIndex: '-1',
  } satisfies Partial<CSSStyleDeclaration>);
  const clone = element.cloneNode(true) as HTMLElement;
  holder.appendChild(clone);
  document.body.appendChild(holder);

  try {
    const bounds = clone.getBoundingClientRect();
    const canvas = await html2canvas(holder, {
      scale: options.scale ?? 2,
      backgroundColor: '#ffffff',
      logging: false,
      useCORS: true,
      width,
      windowWidth: width,
      height: Math.max(Math.ceil(bounds.height), 1),
      windowHeight: Math.max(Math.ceil(bounds.height), 1),
    });
    if (!canvas.width || !canvas.height) {
      throw new Error('The element could not be rasterised for the PDF.');
    }
    return assemblePdf(canvas, options);
  } finally {
    holder.remove();
    style.remove();
  }
}

/** Collects the receipt rules from the app's @media print stylesheets. */
function printStylesFor(): string {
  let css = '';
  for (const sheet of Array.from(document.styleSheets)) {
    try {
      for (const rule of Array.from(sheet.cssRules)) {
        if (
          rule instanceof CSSMediaRule &&
          /print/i.test(rule.conditionText)
        ) {
          for (const inner of Array.from(rule.cssRules)) {
            if (inner instanceof CSSPageRule) continue;
            // Skip document-level rules; they only matter for real printing.
            const selector = (inner as CSSStyleRule).selectorText ?? '';
            if (/(^|[,.\\s])(html|body)\b|:has\(/i.test(selector)) {
              continue;
            }
            css += `${inner.cssText}\n`;
          }
        }
      }
    } catch {
      /* cross-origin style sheets are inaccessible; skip them */
    }
  }
  return css;
}

/** Off-screen placement for the capture clone, mirroring the @page margins. */
function captureCss(width: number): string {
  const marginPx = Math.round((14 / 25.4) * 96);
  return `
[data-pdf-capture] {
  position: fixed !important;
  top: 0 !important;
  left: -10000px !important;
  z-index: -1 !important;
}
[data-pdf-capture] > * {
  display: block !important;
  margin: 0 !important;
  width: ${width - marginPx * 2}px !important;
  background: #ffffff !important;
}
`;
}

function assemblePdf(
  canvas: HTMLCanvasElement,
  options: PdfCaptureOptions
): jsPDF {
  const pdf = new jsPDF({
    orientation: options.orientation ?? 'portrait',
    unit: 'pt',
    format: 'a4',
  });
  const pageWidth = pdf.internal.pageSize.getWidth();
  const pageHeight = pdf.internal.pageSize.getHeight();
  const margin = options.marginPt ?? A4_MARGIN_PT;
  const contentWidth = pageWidth - margin * 2;
  const contentHeight = pageHeight - margin * 2;
  const imageWidth = contentWidth;
  const imageHeight = (canvas.height * imageWidth) / canvas.width;
  const imageData = canvas.toDataURL(
    'image/jpeg',
    options.jpegQuality ?? 0.92
  );

  if (imageHeight <= contentHeight) {
    pdf.addImage(imageData, 'JPEG', margin, margin, imageWidth, imageHeight);
    return pdf;
  }

  // Content taller than one page: shift the image up page by page.
  let heightLeft = imageHeight - contentHeight;
  pdf.addImage(imageData, 'JPEG', margin, margin, imageWidth, imageHeight);
  while (heightLeft > 0) {
    const y = margin + heightLeft - imageHeight;
    pdf.addPage();
    pdf.addImage(imageData, 'JPEG', margin, y, imageWidth, imageHeight);
    heightLeft -= contentHeight;
  }
  return pdf;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}
