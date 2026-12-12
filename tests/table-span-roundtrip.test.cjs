/* oxlint-disable typescript/no-require-imports */
require('./load-typescript.cjs');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');
const MathText = require('../components/math-text.tsx').default;
const { questionTextFromBlocks, questionStructures, questionPlainText, restoreQuestionStructure } = require('../lib/question-content.ts');
const { preserveSourceStructures } = require('../lib/structure-completeness.ts');
const { formatRuns } = require('../lib/text-formatting.ts');
const { serializeReview, parseReview } = require('../lib/review-file.ts');
const { createQuestionBank } = require('../local/question-bank.cjs');

const rows = [['구분','함께 쓴 값','','별도'],['A','','','30'],['B','독립','독립','30']];
const spans = [{row:0,column:1,rowSpan:2,colSpan:2}];
const table = (grid, merges) => questionTextFromBlocks([{kind:'table',title:'',text:'',rows:grid,header:true,spans:merges}]);
const source = table(rows,spans);

test('merged anchors survive editable source, whole-question formatting and nested boxes', () => {
  assert.deepEqual(questionStructures(source)[0].spans,spans);
  assert.equal(restoreQuestionStructure(source),source);
  const box = ':::box 자료\n' + source + '\n:::';
  assert.deepEqual(questionStructures(box)[1].spans,spans);
  assert.equal(questionPlainText(box).includes('@spans'),false);
  assert.deepEqual(questionStructures(formatRuns([{text:box,bold:true,underline:true}]))[1].spans,spans);
});

test('screen shows a 2x2 anchor once in the same HTML row group and retains independent repeated values', () => {
  for (const compact of [true,false]) {
    const html = renderToStaticMarkup(React.createElement(MathText,{text:source,compact}));
    assert.match(html,/<th\b[^>]*rowSpan="2"[^>]*colSpan="2"/i);
    assert.doesNotMatch(html,/<thead\b/i);
    assert.equal((html.match(/함께 쓴 값/g) ?? []).length,1);
    assert.equal((html.match(/독립/g) ?? []).length,2);
    assert.equal((html.match(/>30</g) ?? []).length,2);
    assert.equal((html.match(/<(?:th|td)\b/g) ?? []).length,9);
  }
});

test('malformed merges cannot hide covered content; flat legacy grids preserve independently repeated values', () => {
  assert.equal(table(rows,[{...spans[0],column:0}]),undefined);
  assert.equal(table(rows,[spans[0],spans[0]]),undefined);
  assert.equal(table(rows,[{...spans[0],rowSpan:4}]),undefined);
  const malformed = source.replace('@spans 1,2:2x2','@spans 1,1:2x2');
  assert.equal(questionStructures(malformed).length,0);
  assert.equal(restoreQuestionStructure(malformed),malformed);
  const legacy = table([['항목','비고'],['가','반복'],['나','반복']]);
  assert.equal(questionStructures(legacy)[0].spans,undefined);
  assert.equal(restoreQuestionStructure(legacy),legacy);
});

test('a reread preserves measured merges, independently repeated raw values and edited prose', () => {
  const repeated = rows.map(row=>[...row]);
  repeated[0][2] = repeated[1][1] = repeated[1][2] = rows[0][1];
  const original = '이전 발문\n'+source;
  const result = preserveSourceStructures('새 발문\n'+table(repeated), original);
  assert.equal(result.text,'새 발문\n'+source);
  assert.match(result.warning,/병합/);
  repeated[1][2]='다른 값';
  assert.equal(preserveSourceStructures(table(repeated),original).text, original);
});

test('review JSON and a fresh bank instance recover the exact editable spans', async t => {
  const data = fs.mkdtempSync(path.join(os.tmpdir(),'munhang-merged-table-'));
  t.after(()=>fs.rmSync(data,{recursive:true,force:true}));
  const old = table(rows);
  const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jM1cAAAAASUVORK5CYII=';
  const questions = [source,old].map((text,i)=>({number:i+1,type:'자료',text,standardCode:'',standard:'',domain:'',confidence:0,questionCaptures:[{page:1,box:[0,0,1,1],image:png}]}));
  const restored = await parseReview(serializeReview('표.pdf',questions,['data:image/jpeg;base64,/9j/2Q==']));
  createQuestionBank(data).save({sourceFileName:'표.pdf',sourceFingerprint:'f'.repeat(64),questions:restored.questions});
  const reopened = createQuestionBank(data);
  for (const q of reopened.select(reopened.list().map(i=>i.id))) {
    assert.equal(q.text,questions[q.number-1].text);
    assert.deepEqual(questionStructures(q.text)[0].spans,q.number===1 ? spans : undefined);
  }
});
