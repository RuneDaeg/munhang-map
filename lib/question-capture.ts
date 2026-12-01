import type { CaptureBox } from './pdf-layout';
import { blobToDataUrl, getPngDpi, withPngDpi } from './png-density';

export type QuestionCapture = { page: number; box: CaptureBox; image: string };

export async function cropPage(image: string, box: CaptureBox) {
  const source = await loadImage(image);
  const [x, y, width, height] = box;
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(source.naturalWidth * width));
  canvas.height = Math.max(1, Math.round(source.naturalHeight * height));
  const context = canvas.getContext('2d', { alpha: false });
  if (!context) throw new Error('문항 전체 캡처를 만들지 못했습니다.');
  context.drawImage(source, x * source.naturalWidth, y * source.naturalHeight, width * source.naturalWidth, height * source.naturalHeight, 0, 0, canvas.width, canvas.height);
  try {
    if (!image.startsWith('data:image/png;base64,')) return canvas.toDataURL('image/jpeg', 0.94);
    const sourceBytes = Uint8Array.from(atob(image.slice('data:image/png;base64,'.length)), ch => ch.charCodeAt(0));
    const sourcePng = new Blob([sourceBytes], { type: 'image/png' });
    const dpi = await getPngDpi(sourcePng);
    const png = await new Promise<Blob>((resolve, reject) => canvas.toBlob(
      blob => blob ? resolve(blob) : reject(new Error('캡처 PNG를 저장하지 못했습니다.')), 'image/png'));
    return await blobToDataUrl(dpi ? await withPngDpi(png, dpi) : png);
  } finally { canvas.width = canvas.height = 1; }
}

export async function cropSavedRegion(pageImage: string, region: Pick<QuestionCapture, 'page' | 'box'>, stored: QuestionCapture[]) {
  const [x, y, w, h] = region.box;
  const containing = stored.find(c => {
    const [left, top, width, height] = c.box;
    return c.page === region.page && c.image.startsWith('data:image/png;base64,') &&
      x >= left && y >= top && x + w <= left + width + 1e-8 && y + h <= top + height + 1e-8;
  });
  if (!containing) return cropPage(pageImage, region.box);
  const [left, top, width, height] = containing.box;
  return cropPage(containing.image, [(x - left) / width, (y - top) / height, w / width, h / height]);
}

// Only explicit API recognition uses this JPEG. ZIP and document exports use
// the original region images. Keep both the canvas and the HTTP payload bounded.
export async function joinCaptures(captures: QuestionCapture[]) {
  if (!captures.length) throw new Error('판독할 캡처가 없습니다.');
  const first = captures[0].image;
  if (captures.length === 1 && first.startsWith('data:image/jpeg;base64,') && first.length <= 7_000_000) return first;
  const dimensions: Array<{ width: number; height: number }> = [];
  for (const capture of captures) {
    const image = await loadImage(capture.image);
    dimensions.push({ width: image.naturalWidth, height: image.naturalHeight });
  }
  const width = Math.min(1600, Math.max(...dimensions.map(d => d.width)));
  const heights = dimensions.map(d => width * d.height / d.width);
  const height = heights.reduce((total, value) => total + value, 16 * (captures.length - 1));
  const scale = Math.min(1, 4096 / height, Math.sqrt(4_000_000 / (width * height)));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.floor(width * scale));
  canvas.height = Math.max(1, Math.ceil(height * scale));
  const context = canvas.getContext('2d', { alpha: false });
  if (!context) throw new Error('이어지는 문항 캡처를 만들지 못했습니다.');
  try {
    context.fillStyle = 'white';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.imageSmoothingQuality = 'high';
    let y = 0;
    for (const [index, capture] of captures.entries()) {
      const image = await loadImage(capture.image);
      context.drawImage(image, 0, Math.round(y * scale), canvas.width, Math.max(1, Math.round(heights[index] * scale)));
      y += heights[index] + 16;
    }
    const jpeg = canvas.toDataURL('image/jpeg', 0.92);
    if (jpeg.length <= 7_000_000) return jpeg;
    return canvas.toDataURL('image/jpeg', 0.75);
  } finally { canvas.width = canvas.height = 1; }
}

function loadImage(source: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('PDF 원문 이미지를 읽지 못했습니다.'));
    image.src = source;
  });
}
