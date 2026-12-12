/* oxlint-disable typescript/no-require-imports */
require('./load-typescript.cjs');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const { createRequire } = require('node:module');
const { createCanvas } = createRequire(require.resolve('pdfjs-dist/package.json'))('@napi-rs/canvas');
const { mergePdfQuestionContent, splitPdfQuestion } = require('../lib/pdf-question-edit.ts');
const { serializeReview, parseReview } = require('../lib/review-file.ts');
const { createQuestionBank } = require('../local/question-bank.cjs');
const { saveToQuestionBank } = require('../lib/question-bank.ts');
const { restoreRecognitionImagePositions } = require('../lib/vision-source-images.ts');
const { enhanceQuestionsWithVision } = require('../lib/vision-recognition.ts');
const { receiveRecognition } = require('../lib/recognition-merge.ts');

const canvas = createCanvas(10, 12), jpeg = canvas.toDataURL('image/jpeg'), png = canvas.toDataURL('image/png');
const img = { id: 'p1-q13-figure-1', image: png, label: '삼각형' };
const marker = '[삽입 그림: p1-q13-figure-1]';
const source = {
  number: 13, type: '자동 추출 문항 · 1쪽', text: `13. 그림과 같이 삼각형의 두 변이 주어져 있다.\n${marker}\n두 변의 길이를 이용하여 각의 크기를 구하시오.`,
  domain: '수학', standard: '교사 선택', standardCode: '[기준]', confidence: 80,
  questionCaptures: [{ page: 1, box: [0, 0, 1, 1], image: png }], sourcePageImage: jpeg,
  sourceImages: [img],
};

test('PDF inline figure survives review, bank save and reopening even without an explicit format', async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'munhang-pdf-inline-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const bank = createQuestionBank(root);
  t.mock.method(globalThis, 'fetch', async (_url, options) => Response.json(bank.save(JSON.parse(options.body))));
  for (const sourceFormat of [undefined, 'pdf']) {
    const restored = (await parseReview(serializeReview('math.pdf', [{ ...source, sourceFormat }], [jpeg]))).questions[0];
    assert.deepEqual(restored.sourceImages, [img]);
    assert.ok(restored.text.includes(marker));
    await saveToQuestionBank('math.pdf', [restored], [jpeg]);
    const reopened = createQuestionBank(root);
    const { question } = reopened.inspect(reopened.list()[0].id);
    assert.deepEqual(question.sourceImages, [img]);
    assert.ok(question.text.includes(marker));
    assert.deepEqual(question.questionCaptures, source.questionCaptures);
  }
});

test('split hands pictures to the child containing their marker, merge renames colliding local IDs', () => {
  const second = { id: 'later', image: jpeg };
  const long = { ...source, text: source.text + '\n14. 다음 그림을 보라.\n[삽입 그림: later]', sourceImages: [img, second] };
  const [first, next] = splitPdfQuestion(long, long.text.indexOf('14.'), [long]);
  assert.deepEqual(first.sourceImages, [img]); assert.deepEqual(next.sourceImages, [second]);
  assert.throws(() => splitPdfQuestion(long, long.text.indexOf(marker) + 5, [long]), /그림 표식/);
  const combined = mergePdfQuestionContent(first, { ...next, text: next.text.replace('later', img.id), sourceImages: [{...second, id: img.id}] });
  assert.deepEqual(combined.sourceImages.map(i => i.image), [png, jpeg]);
  assert.notEqual(combined.sourceImages[1].id, img.id);
  assert.equal(combined.text, first.text + '\n' + next.text.replace('later', combined.sourceImages[1].id));
});

test('vision text retains corrections around anchored figures and discards invented or moved markers', async t => {
  const originalText = source.text;
  const revised = originalText.replace(marker, '').replace('구하시오', '계산하시오');
  for (const candidate of [revised, revised + '\n' + marker, revised.replace('두 변의 길이', '[삽입 그림: bogus]두 변의 길이')]) {
    const restored = restoreRecognitionImagePositions(originalText, candidate);
    assert.equal(restored.trim(), originalText.replace('구하시오', '계산하시오'));
  }
  t.mock.method(globalThis, 'fetch', async () => Response.json({ questions: [{ number: 13, latexText: revised, directStem: revised }] }));
  const result = await enhanceQuestionsWithVision([{...source, questionCaptures: undefined}]);
  assert.deepEqual(result.failures, []);
  assert.ok(result.questions[0].text.includes(marker)); assert.ok(result.questions[0].text.includes('계산하시오'));
  assert.deepEqual(result.questions[0].sourceImages, [img]);
  const ambiguous = restoreRecognitionImagePositions(originalText, '이 문항에서는 전혀 다른 상황을 설명한다.');
  assert.equal(ambiguous, undefined);
});

test('images newly located while recognition runs are not overwritten by an older response', () => {
  const current = { ...source, sourceImages: [img, { id: 'new', image: jpeg }] };
  const result = receiveRecognition({questions: [current], conflicts: [], recognitionNotice: ''},
    [{source, question: {...source, text: '이전 캡처 판독문'}}], '완료');
  assert.equal(result.questions[0], current);
});

test('table-cell figure positions and consecutive figure order survive OCR corrections elsewhere', () => {
  const second = '[삽입 그림: pdf-p2-i36]';
  const table = [
    '다음 자료를 읽고 옳은 것을 고르시오.', ':::table',
    '| 기준 | 첫 번째 실험의 관찰 자료 | 두 번째 실험의 관찰 자료 |',
    `| 특징 | ${marker} | ${second} |`, ':::',
    '표 속 두 장치를 비교하여 설명하시오.',
    marker, second, '원문 다음 문장에 기술된 조건을 사용한다.',
  ].join('\n');
  const candidate = table.replaceAll(marker, '').replaceAll(second, '').replace('옳은 것을', '옳은 것만을');
  assert.equal(restoreRecognitionImagePositions(table, candidate), table.replace('옳은 것을', '옳은 것만을'));
});
