import type { PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist';
import type { CaptureBox } from './pdf-layout';
import { blobToDataUrl, withPngDpi } from './png-density';

const PRINT_SCALE = 300 / 72; // A PDF point is 1/72 of an inch.
const MAX_SIDE = 8192;
const MAX_PIXELS = 12_000_000;
// The local question bank accepts data URLs up to 15,000,000 characters.
const MAX_PNG_BYTES = Math.floor((15_000_000 - 'data:image/png;base64,'.length) / 4) * 3 - 21;

export function pdfCanvasSize(width: number, height: number, requestedScale: number) {
  if (![width, height, requestedScale].every(n => Number.isFinite(n) && n > 0)) throw new Error('PDF 캡처 크기를 확인해 주세요.');
  let scale = Math.min(requestedScale, MAX_SIDE / width, MAX_SIDE / height, Math.sqrt(MAX_PIXELS / width / height));
  let pixelWidth = Math.max(1, Math.ceil(width * scale));
  let pixelHeight = Math.max(1, Math.ceil(height * scale));
  // Rounding outward can add one row or column at the allocation limit.
  if (pixelWidth * pixelHeight > MAX_PIXELS || pixelWidth > MAX_SIDE || pixelHeight > MAX_SIDE) {
    pixelWidth = Math.max(1, Math.min(MAX_SIDE, Math.floor(width * scale)));
    pixelHeight = Math.max(1, Math.min(MAX_SIDE, Math.floor(height * scale)));
    scale = Math.min(scale, pixelWidth / width, pixelHeight / height);
  }
  return { width: pixelWidth, height: pixelHeight, scale };
}

async function renderRegion(page: PDFPageProxy, box: CaptureBox) {
  const [x, y, w, h] = box;
  if (!box.every(Number.isFinite) || x < 0 || y < 0 || x >= 1 || y >= 1 || w <= 0 || h <= 0 ||
      x + w > 1.000001 || y + h > 1.000001) throw new Error('PDF 문항 캡처 범위를 확인해 주세요.');
  // Layout boxes use top-left coordinates in the rotated, cropped PDF viewport.
  // Offsetting that same viewport keeps /Rotate, CropBox and UserUnit intact.
  const base = page.getViewport({ scale: 1 });
  const regionWidth = base.width * Math.min(w, 1 - x);
  const regionHeight = base.height * Math.min(h, 1 - y);
  let requestedScale = PRINT_SCALE;
  for (;;) {
    const { width, height, scale } = pdfCanvasSize(regionWidth, regionHeight, requestedScale);
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    let blob: Blob | null;
    try {
      const context = canvas.getContext('2d', { alpha: false });
      if (!context) throw new Error('문항 캡처용 캔버스를 준비하지 못했습니다.');
      const viewport = page.getViewport({ scale, offsetX: -x * base.width * scale, offsetY: -y * base.height * scale });
      await page.render({ canvasContext: context, viewport, background: 'white' }).promise;
      blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/png'));
    } finally {
      canvas.width = canvas.height = 1;
    }
    if (!blob?.size) throw new Error('PDF 문항을 PNG로 저장하지 못했습니다.');
    if (blob.size <= MAX_PNG_BYTES) return blobToDataUrl(await withPngDpi(blob, scale * 72));
    // Noise-heavy scans can exceed the byte budget even at a safe pixel count.
    // Draw from the PDF again to avoid resampling an already rasterized crop.
    requestedScale = scale * Math.min(0.85, Math.sqrt(MAX_PNG_BYTES / blob.size));
  }
}

export function createPdfCaptureRenderer(pdf: PDFDocumentProxy) {
  let current: PDFPageProxy | undefined;
  let pending = Promise.resolve();
  let closed = false;
  const cache = new Map<string, string>(); // Common passages can recur in several questions.
  function render(page: number, box: CaptureBox): Promise<string> {
    if (closed) return Promise.reject(new Error('원본 PDF가 닫혔습니다.'));
    const task = pending.then(async () => {
      const key = [page, ...box].join(',');
      const saved = cache.get(key);
      if (saved) return saved;
      if (current?.pageNumber !== page) {
        current?.cleanup();
        current = await pdf.getPage(page);
      }
      const image = await renderRegion(current, box);
      cache.set(key, image);
      return image;
    });
    // Only one crop canvas and one page's operator list are needed at a time.
    pending = task.then(() => {}, () => {});
    return task;
  }
  async function destroy() {
    closed = true;
    await pending;
    cache.clear();
    current?.cleanup();
    await pdf.destroy();
  }
  return { render, destroy };
}

export async function openPdfCaptureRenderer(file: File) {
  const pdfjs = await import('pdfjs-dist');
  pdfjs.GlobalWorkerOptions.workerSrc = '/pdf.worker.min.mjs';
  const loading = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) });
  try {
    return createPdfCaptureRenderer(await loading.promise);
  } catch (error) {
    await loading.destroy();
    throw error;
  }
}
