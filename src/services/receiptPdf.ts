import html2canvas from 'html2canvas';

/** Filename used for downloads and the email attachment. */
export function receiptFileName(registrationNumber: string): string {
  const safe = registrationNumber.replace(/[^A-Za-z0-9_-]+/g, '_');
  return `Registration-Receipt-${safe || 'receipt'}.pdf`;
}

/**
 * Minimal A4 PDF writer: one JPEG page scaled to fit, using only the PDF
 * base-14 primitives so no extra dependency is needed. Returns the document
 * as a Uint8Array.
 */
function buildSinglePagePdf(jpegBytes: Uint8Array, width: number, height: number): Uint8Array {
  const A4_WIDTH = 595.28;
  const A4_HEIGHT = 841.89;
  const margin = 36;
  const boxW = A4_WIDTH - margin * 2;
  const scale = Math.min(boxW / width, (A4_HEIGHT - margin * 2) / height);
  const drawW = width * scale;
  const drawH = height * scale;
  const x = (A4_WIDTH - drawW) / 2;
  const y = (A4_HEIGHT - drawH) / 2;

  const enc = new TextEncoder();
  const chunks: Uint8Array[] = [];
  let length = 0;
  const push = (data: string | Uint8Array) => {
    const bytes = typeof data === 'string' ? enc.encode(data) : data;
    chunks.push(bytes);
    length += bytes.length;
  };

  push('%PDF-1.4\n');
  const offsets: number[] = [];
  const obj = (body: () => void) => {
    offsets.push(length);
    body();
  };

  const imageXref = 4;
  obj(() => push(`1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n`));
  obj(() =>
    push(
      `2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n`
    )
  );
  obj(() =>
    push(
      `3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${A4_WIDTH.toFixed(2)} ${A4_HEIGHT.toFixed(2)}] /Resources << /XObject << /Im0 ${imageXref} 0 R >> >> /Contents 5 0 R >>\nendobj\n`
    )
  );
  obj(() => {
    push(
      `${imageXref} 0 obj\n<< /Type /XObject /Subtype /Image /Width ${width} /Height ${height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpegBytes.length} >>\nstream\n`
    );
    push(jpegBytes);
    push(`\nendstream\nendobj\n`);
  });
  const contentStart = length;
  obj(() => {
    const content =
      `q\n${drawW.toFixed(2)} 0 0 ${drawH.toFixed(2)} ${x.toFixed(2)} ${y.toFixed(2)} cm\n/Im0 Do\nQ\n`;
    push(
      `5 0 obj\n<< /Length ${content.length} >>\nstream\n${content}\nendstream\nendobj\n`
    );
  });
  void contentStart;
  obj(() =>
    push(
      `6 0 obj\n<< /Producer (mohre-wps) /Title (Registration Receipt) >>\nendobj\n`
    )
  );

  const xrefStart = length;
  push(
    `xref\n0 7\n0000000000 65535 f \n` +
      offsets
        .map((o) => `${String(o).padStart(10, '0')} 00000 n \n`)
        .join('')
  );
  push(`trailer\n<< /Size 7 /Root 1 0 R /Info 6 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`);

  const out = new Uint8Array(length);
  let cursor = 0;
  for (const chunk of chunks) {
    out.set(chunk, cursor);
    cursor += chunk.length;
  }
  return out;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

/**
 * Renders the offscreen print receipt node to a single-page A4 PDF and
 * returns it as Base64 (no data: prefix), ready for an email attachment.
 */
export async function receiptToBase64Pdf(root: HTMLElement): Promise<string> {
  const canvas = await html2canvas(root, {
    scale: 2,
    backgroundColor: '#ffffff',
    logging: false,
    useCORS: true,
  });
  const dataUrl = canvas.toDataURL('image/jpeg', 0.92);
  const [, base64Jpeg] = dataUrl.split(',');
  if (!base64Jpeg) throw new Error('Could not rasterise the receipt.');
  const jpegBytes = Uint8Array.from(atob(base64Jpeg), (c) => c.charCodeAt(0));
  const pdf = buildSinglePagePdf(jpegBytes, canvas.width, canvas.height);
  return bytesToBase64(pdf);
}
