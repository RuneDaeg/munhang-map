/* oxlint-disable typescript/no-require-imports */
require('./load-typescript.cjs');
const test = require('node:test');
const assert = require('node:assert/strict');
const { createPdfImageInkReader } = require('../lib/pdf-image-ink.ts');
const { pdfImageAreas } = require('../lib/pdf-visual-choices.ts');

const matrix = [100, 0, 0, -100, 10, 120];
const pool = () => ({ objs: new Map(), commonObjs: new Map() });
function picture(kind) {
  const channels = kind === 2 ? 3 : 4;
  const data = new Uint8Array(10 * 10 * channels).fill(255);
  for (let y = 2; y < 5; y++) for (let x = 2; x < 6; x++) data[(y * 10 + x) * channels] = 4;
  return { data, kind, width: 10, height: 10 };
}
function close(box, expected) {
  for (const [key, value] of Object.entries(expected)) assert.ok(Math.abs(box[key] - value) < 1e-8, key);
}

test('an image can extend into the question above but its actual ink can stay in the correct question', () => {
  const page = pool();
  page.objs.set('diagram', picture(2));
  const ops = { transform: 1, paintImageXObject: 2 };
  const list = { fnArray: [1, 2], argsArray: [matrix, ['diagram']] };
  const raw = pdfImageAreas(list, ops, [1, 0, 0, 1, 0, 0]);
  const [measured] = pdfImageAreas(list, ops, [1, 0, 0, 1, 0, 0], createPdfImageInkReader(page));
  const { ink, ...geometry } = measured;
  assert.deepEqual(geometry, raw[0]);
  close(ink, { x: 28.5, y: 38.5, width: 43, height: 33 });
  assert.ok(raw[0].y < 35 && ink.y > 35);
});

test('bitmap margins respect PDF rotation, alpha, edge clipping and shared global objects', () => {
  const page = pool(), source = picture(3);
  source.data.fill(0, 0, 4); // Fully transparent black outside the diagram.
  page.commonObjs.set('g_document-picture', source);
  const read = createPdfImageInkReader(page);
  close(read('g_document-picture', [0, 100, 100, 0, 5, 8]), { x: 53.5, y: 26.5, width: 33, height: 43 });
  close(read('g_document-picture', matrix), { x: 28.5, y: 38.5, width: 43, height: 33 });
  close(read({ width: 6, height: 1, kind: 1, data: Uint8Array.of(0x7c) }, matrix),
    { x: 10, y: 20, width: 100 / 6 + 1.5, height: 100 });
});

test('unset pixels, padded monochrome rows, unsupported resources and oversized images retain the raw bounds', () => {
  const read = createPdfImageInkReader(pool());
  for (const source of ['unloaded', undefined, { width: 6, height: 1, kind: 1, data: Uint8Array.of(0xfc) },
    { width: 10, height: 10, kind: 3, data: new Uint8Array(400) },
    { width: 9, height: 1, kind: 1, data: Uint8Array.of(255) },
    { width: 10000, height: 10000, kind: 2, data: new Uint8Array(3) }]) {
    assert.equal(read(source, matrix), undefined);
  }
});

test('decoded bitmap bands retain thin strokes across the band boundary and release their scratch canvas', () => {
  const { createRequire } = require('node:module');
  const { createCanvas } = createRequire(require.resolve('pdfjs-dist/package.json'))('@napi-rs/canvas');
  const bitmap = createCanvas(100, 300), paint = bitmap.getContext('2d');
  paint.fillStyle = '#333';
  paint.fillRect(51, 127, 1, 4);
  const previous = globalThis.document;
  let scratch;
  const canvasDocument = { createElement: () => (scratch = createCanvas(1, 1)) };
  try {
    globalThis.document = canvasDocument;
    const read = createPdfImageInkReader(pool());
    close(read({ width: 100, height: 300, bitmap }, [100, 0, 0, -300, 0, 300]),
      { x: 49.5, y: 125.5, width: 4, height: 7 });
    assert.equal(scratch.height, 1);
    assert.equal(scratch.width, 1);
  } finally {
    if (previous === undefined) delete globalThis.document;
    else globalThis.document = previous;
  }
});
