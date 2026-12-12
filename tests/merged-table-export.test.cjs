/* oxlint-disable typescript/no-require-imports */
require('./load-typescript.cjs');
const test = require('node:test');
const assert = require('node:assert/strict');
const { docxQuestionContent, hwpxQuestionContent } = require('../lib/table-export.ts');

const merged = [
  ':::table', '@spans 1,1:1x2 2,2:2x2',
  '| 혼합 용액 | | 값 |', '| --- | --- | --- |',
  '| 실험 Ⅰ | 환산값 | |', '| 실험 Ⅱ | | |', ':::',
].join('\n');

function hwpx(text) {
  let id = 1;
  return hwpxQuestionContent(text, {
    nextId: () => id++, border: 1, headerBorder: 2,
    paragraph: value => '<hp:p><hp:t>' + value + '</hp:t></hp:p>',
  });
}

test('Word writes one value and matching vertical continuations with the same grid span and width', () => {
  const word = docxQuestionContent(merged);
  const rows = [...word.matchAll(/<w:tr>([\s\S]*?)<\/w:tr>/g)].map(([xml]) => xml);
  assert.equal(rows.length, 3);
  assert.equal((word.match(/환산값/g) || []).length, 1);
  assert.equal((word.match(/<w:tc>/g) || []).length, 6);
  const merge = /<w:tcW w:w="(\d+)" w:type="dxa"\/><w:gridSpan w:val="2"\/><w:vMerge w:val="(restart|continue)"\/>/;
  assert.equal(rows[1].match(merge)[2], 'restart');
  assert.equal(rows[2].match(merge)[2], 'continue');
  assert.equal(rows[1].match(merge)[1], rows[2].match(merge)[1]);
  assert.match(rows[0], /<w:tblHeader\/>/);
  assert.doesNotMatch(word, /@spans/);
});

test('Hancom writes only the upper-left cell of each span with the total spanned dimensions', () => {
  const xml = hwpx(merged);
  const cells = [...xml.matchAll(/<hp:tc\b[\s\S]*?<\/hp:tc>/g)].map(([cell]) => {
    const [,c,r,cols,rows,w,h] = cell.match(/<hp:cellAddr colAddr="(\d+)" rowAddr="(\d+)"\/><hp:cellSpan colSpan="(\d+)" rowSpan="(\d+)"\/><hp:cellSz width="(\d+)" height="(\d+)"\/>/);
    return {r:+r,c:+c,rows:+rows,cols:+cols,w:+w,h:+h};
  });
  assert.equal((xml.match(/환산값/g) || []).length,1);
  assert.deepEqual(cells.map(v=>[v.r,v.c,v.rows,v.cols]), [[0,0,1,2],[0,2,1,1],[1,0,1,1],[1,1,2,2],[2,0,1,1]]);
  assert.equal(cells[2].w + cells[3].w,40000);
  assert.equal(cells[3].h,cells[2].h + cells[4].h);
  assert.doesNotMatch(xml, /@spans/);
});

test('merges across the header boundary disable repeated header rows while plain identical cells remain separate', () => {
  const crossing = ':::table\n@spans 1,1:2x1\n| 구분 | 값 |\n| --- | --- |\n| | 10 |\n:::';
  assert.doesNotMatch(docxQuestionContent(crossing), /<w:tblHeader/);
  assert.match(hwpx(crossing), /repeatHeader="0"/);
  const plain = ':::table\n| 30 | 30 |\n| 30 | 30 |\n:::';
  assert.equal((docxQuestionContent(plain).match(/>30</g) || []).length,4);
  assert.doesNotMatch(docxQuestionContent(plain), /w:vMerge|w:gridSpan/);
  assert.equal((hwpx(plain).match(/>30</g) || []).length,4);
});
