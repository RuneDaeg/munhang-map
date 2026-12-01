/* oxlint-disable typescript/no-require-imports */
require('./load-typescript.cjs');
const test = require('node:test');
const assert = require('node:assert/strict');
const { createRequire } = require('node:module');
const { createCanvas, Image, loadImage } = createRequire(require.resolve('pdfjs-dist/package.json'))('@napi-rs/canvas');
const { joinCaptures } = require('../lib/question-capture.ts');

test('only the API copy is converted from print PNG to a bounded JPEG, preserving the order of parts', async (t) => {
  const originalDocument = global.document, originalImage = global.Image;
  t.after(() => { global.document = originalDocument; global.Image = originalImage; });
  global.document = { createElement: () => createCanvas(1, 1) };
  global.Image = Image;
  const canvas = createCanvas(1800, 2400);
  const ctx = canvas.getContext('2d');
  function capture(color) {
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    return { page: 1, box: [0, 0, 1, 1], image: canvas.toDataURL('image/png') };
  }
  const red = capture('red'), blue = capture('blue');
  const single = await joinCaptures([red]);
  assert.match(single, /^data:image\/jpeg;base64,/);
  assert.equal((await loadImage(single)).width, 1600);
  assert.match(red.image, /^data:image\/png;base64,/);
  assert.equal(await joinCaptures([{ ...red, image: single }]), single);

  const joined = await joinCaptures([red, blue]);
  assert.ok(joined.length <= 7_000_000);
  const pair = await loadImage(joined);
  assert.ok(pair.width <= 1600 && pair.height <= 4096 && pair.width * pair.height <= 4_001_600);
  const view = createCanvas(1, 2).getContext('2d');
  view.drawImage(pair, 0, 0, 1, 2);
  const pixels = view.getImageData(0, 0, 1, 2).data;
  assert.ok(pixels[0] > pixels[2] && pixels[4] < pixels[6]);
});
