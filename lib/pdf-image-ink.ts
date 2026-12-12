import type { PDFPageProxy } from 'pdfjs-dist';

type Bounds = { left: number; top: number; right: number; bottom: number };
type PixelBytes = Uint8Array | Uint8ClampedArray;
type DecodedImage = {
  width: number; height: number; kind?: number; data?: PixelBytes; bitmap?: ImageBitmap;
};

// PDF.js ImageKind values. In a 1-bit image the high bit is the left pixel
// and a zero bit is black. Rows can end with unused padding bits.
const MONO = 1, RGB = 2, RGBA = 3;
function scanRows(data: PixelBytes, width: number, height: number, kind: number, yOffset: number, ink: Bounds) {
  const channels = kind === RGB ? 3 : 4;
  const stride = kind === MONO ? Math.ceil(width / 8) : width * channels;
  for (let y = 0; y < height; y++) {
    const row = y * stride;
    let first = width, last = -1;
    for (let x = 0; x < width; x++) {
      if (kind === MONO) {
        if (data[row + (x >> 3)] & (128 >> (x & 7))) continue;
      } else {
        const p = row + x * channels;
        const darkness = 255 - Math.min(data[p], data[p + 1], data[p + 2]);
        const alpha = kind === RGBA ? data[p + 3] : 255;
        if (darkness * alpha <= 3 * 255) continue;
      }
      if (x < first) first = x;
      last = x;
    }
    if (first > last) continue;
    ink.left = Math.min(ink.left, first);
    ink.right = Math.max(ink.right, last + 1);
    ink.top = Math.min(ink.top, yOffset + y);
    ink.bottom = Math.max(ink.bottom, yOffset + y + 1);
  }
}

/** Measure the decoded picture itself, before the PDF paints surrounding prose
 * over its blank background. Do not allocate a second full-size RGBA image. */
function measure(source: DecodedImage): Bounds | undefined {
  const { width, height, data, kind, bitmap } = source;
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1 ||
      width * height > 12_000_000 || width > 16_384 || height > 16_384) return;
  const ink = { left: width, right: 0, top: height, bottom: 0 };
  if (data && (kind === MONO || kind === RGB || kind === RGBA)) {
    const stride = kind === MONO ? Math.ceil(width / 8) : width * (kind === RGB ? 3 : 4);
    if (data.length < stride * height) return;
    scanRows(data, width, height, kind, 0, ink);
  } else if (bitmap && typeof document !== 'undefined') {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = Math.min(128, height);
    try {
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) return;
      for (let y = 0; y < height; y += canvas.height) {
        const rows = Math.min(canvas.height, height - y);
        ctx.clearRect(0, 0, width, rows);
        ctx.drawImage(bitmap, 0, y, width, rows, 0, 0, width, rows);
        scanRows(ctx.getImageData(0, 0, width, rows).data, width, rows, RGBA, y, ink);
      }
    } finally {
      canvas.width = canvas.height = 1;
    }
  }
  if (ink.right <= ink.left || ink.bottom <= ink.top) return;
  return { left: ink.left / width, top: ink.top / height, right: ink.right / width, bottom: ink.bottom / height };
}

function transformedBox(bounds: Bounds, [a, b, c, d, e, f]: number[]) {
  // Image data starts at the top left, PDF's unit square at the bottom left.
  const xs = [bounds.left, bounds.right], ys = [1 - bounds.top, 1 - bounds.bottom];
  const points = xs.flatMap(x => ys.map(y => [a * x + c * y + e, b * x + d * y + f]));
  return {
    left: Math.min(...points.map(p => p[0])), right: Math.max(...points.map(p => p[0])),
    top: Math.min(...points.map(p => p[1])), bottom: Math.max(...points.map(p => p[1])),
  };
}

/** Optional fourth argument of pdfImageAreas. Call after rendering the page,
 * before cleanup releases the decoded objects. Raw PDF bounds remain available
 * to the caller for tiling, layout and labels painted separately from the image. */
export function createPdfImageInkReader(page: Pick<PDFPageProxy, 'objs' | 'commonObjs'>) {
  const cache = new WeakMap<object, Bounds | null>();
  return (reference: unknown, matrix: number[]) => {
    let source = reference;
    if (typeof source === 'string') {
      const pool = source.startsWith('g_') ? page.commonObjs : page.objs;
      if (!pool.has(source)) return;
      source = pool.get(source);
    }
    if (!source || typeof source !== 'object') return;
    if (!cache.has(source)) {
      try {
        cache.set(source, measure(source as DecodedImage) ?? null);
      } catch {
        // An unavailable/closed bitmap must not prevent PDF text extraction.
        cache.set(source, null);
      }
    }
    const measured = cache.get(source);
    if (!measured) return;
    const ink = transformedBox(measured, matrix);
    const raw = transformedBox({ left: 0, top: 0, right: 1, bottom: 1 }, matrix);
    const x = Math.max(raw.left, ink.left - 1.5), y = Math.max(raw.top, ink.top - 1.5);
    const right = Math.min(raw.right, ink.right + 1.5), bottom = Math.min(raw.bottom, ink.bottom + 1.5);
    if (right > x && bottom > y) return { x, y, width: right - x, height: bottom - y };
  };
}
