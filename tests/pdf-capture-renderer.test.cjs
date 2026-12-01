/* oxlint-disable typescript/no-require-imports */
require('./load-typescript.cjs');
const test = require('node:test');
const assert = require('node:assert/strict');
const { createRequire } = require('node:module');
const { crc32 } = require('node:zlib');
const canvas = createRequire(require.resolve('pdfjs-dist/package.json'))('@napi-rs/canvas');
const { createPdfCaptureRenderer, openPdfCaptureRenderer, pdfCanvasSize } = require('../lib/pdf-capture-renderer.ts');
const { getPngDpi, withPngDpi } = require('../lib/png-density.ts');

function rotatedPdf() {
  const stream = '0 1 0 rg 30 125 50 75 re f\n1 0 0 rg 55 162.5 25 37.5 re f';
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Count 1 /Kids [3 0 R] >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 250] /CropBox [30 50 130 200] /Rotate 90 /UserUnit 2 /Resources << >> /Contents 4 0 R >>',
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
  ];
  let body = '%PDF-1.7\n';
  const offsets = ['0000000000 65535 f '];
  objects.forEach((object, n) => {
    offsets.push(`${String(body.length).padStart(10, '0')} 00000 n `);
    body += `${n + 1} 0 obj\n${object}\nendobj\n`;
  });
  return new File([body, `xref\n0 5\n${offsets.join('\n')}\ntrailer\n<< /Size 5 /Root 1 0 R >>\nstartxref\n${body.length}\n%%EOF`], 'rotation.pdf');
}

test('native PDF.js capture respects rotated crop box and physical units at print resolution', async () => {
  Object.assign(globalThis, { DOMMatrix: canvas.DOMMatrix, ImageData: canvas.ImageData, Path2D: canvas.Path2D });
  global.document = { createElement: () => canvas.createCanvas(1, 1) };
  global.pdfjsWorker = await import('pdfjs-dist/build/pdf.worker.mjs');
  const renderer = await openPdfCaptureRenderer(rotatedPdf());
  try {
    await assert.rejects(renderer.render(1, [0.9, 0, 0.5, 0.5]), /범위/);
    const image = await renderer.render(1, [0.5, 0, 0.5, 0.5]);
    assert.match(image, /^data:image\/png;base64,/);
    const bytes = Buffer.from(image.split(',')[1], 'base64');
    const bitmap = await canvas.loadImage(bytes);
    assert.deepEqual([bitmap.width, bitmap.height], [625, 417]);
    const ctx = canvas.createCanvas(bitmap.width, bitmap.height).getContext('2d');
    ctx.drawImage(bitmap, 0, 0);
    assert.deepEqual([...ctx.getImageData(10, 10, 1, 1).data], [0, 255, 0, 255]);
    assert.deepEqual([...ctx.getImageData(600, 390, 1, 1).data], [255, 0, 0, 255]);
    const blob = new Blob([bytes], { type: 'image/png' });
    assert.ok(Math.abs(await getPngDpi(blob) - 300) < 0.02);
    const changed = Buffer.from(await (await withPngDpi(blob, 144)).arrayBuffer());
    const offset = changed.indexOf('pHYs');
    assert.ok(offset >= 0);
    assert.equal(changed.length, bytes.length);
    assert.equal(changed.readUInt32BE(offset + 4), Math.round(144 / 0.0254));
    assert.equal(changed.readUInt32BE(offset + 13), crc32(changed.subarray(offset, offset + 13)));
    assert.deepEqual(changed.subarray(offset + 17), bytes.subarray(offset + 17));
    assert.equal(await renderer.render(1, [0.5, 0, 0.5, 0.5]), image);
  } finally { await renderer.destroy(); }
  await assert.rejects(renderer.render(1, [0, 0, 1, 1]), /닫/);
});

test('canvas allocations stay bounded for wide and tall user-unit pages', () => {
  for (const [w, h] of [[9_000_000, 750], [750, 9_000_000], [2900, 3100], [10250, 10250], [1, 1]]) {
    const { width, height, scale } = pdfCanvasSize(w, h, 300 / 72);
    assert.ok(width <= 8192 && height <= 8192 && width * height <= 12_000_000);
    assert.ok(w * scale <= width + 0.00001 && h * scale <= height + 0.00001);
  }
  assert.deepEqual(pdfCanvasSize(600, 800, 2), { width: 1200, height: 1600, scale: 2 });
  assert.throws(() => pdfCanvasSize(Infinity, 700, 2), /크기/);
});

test('oversized encodings retry from PDF and repeated regions reuse the PNG', async t => {
  const png = new Blob([canvas.createCanvas(1, 1).toBuffer('image/png')], { type: 'image/png' });
  const canvases = [];
  const originalDocument = global.document;
  t.after(() => { global.document = originalDocument; });
  global.document = { createElement: () => {
    const oversized = !canvases.length;
    const fake = {
      getContext: () => ({}),
      toBlob: callback => callback(oversized ? { size: 12_000_000 } : png),
    };
    canvases.push(fake);
    return fake;
  } };
  const scales = [];
  let cleanup = 0;
  const page = {
    pageNumber: 1,
    getViewport: ({scale}) => ({ width: 600 * scale, height: 800 * scale, scale }),
    render: ({viewport}) => { scales.push(viewport.scale); return { promise: Promise.resolve() }; },
    cleanup: () => { cleanup++; },
  };
  const renderer = createPdfCaptureRenderer({ getPage: async () => page, destroy: async () => {} });
  const box = [0, 0, 0.5, 0.5];
  const images = await Promise.all([renderer.render(1, box), renderer.render(1, box)]);
  await renderer.destroy();
  assert.equal(images[0], images[1]);
  assert.equal(scales.length, 2);
  assert.ok(scales[1] < scales[0]);
  const saved = new Blob([Buffer.from(images[0].split(',')[1], 'base64')]);
  assert.ok(Math.abs(await getPngDpi(saved) - scales[1] * 72) < 0.02);
  assert.equal(cleanup, 1);
  assert.ok(canvases.every(c => c.width === 1 && c.height === 1));
});
