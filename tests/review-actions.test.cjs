/* oxlint-disable typescript/no-require-imports */
require('./load-typescript.cjs');
const test = require('node:test');
const assert = require('node:assert/strict');
const { hasWarning, recognitionSelection, recognitionLabels, warningKind } = require('../lib/review-actions.ts');
const { recognizeQuestionBatch } = require('../lib/batch-recognition.ts');

test('mapping-only and crop warnings never preselect a paid transcription', () => {
  for (const code of ['mapping_unresolved', 'code_not_in_catalog', 'code_out_of_scope', 'code_overused', 'set_uniform_code']) {
    const q = { validationFlags: [{ code }] };
    assert.equal(hasWarning(q, 'mapping'), true);
    assert.equal(hasWarning(q, 'recognition'), false);
  }
  assert.equal(warningKind({code:'capture_review'}), 'capture');
  assert.equal(warningKind({code:'choice_count'}), 'recognition');
  assert.equal(hasWarning({validationFlags:[{code:'code_overused'},{code:'choice_count'}]}, 'recognition'),true);
});

test('paid selection preserves source references and order, skips missing captures, and distinguishes identical printed numbers', () => {
  const questions = [4,1,5,3].map(number => ({number, questionCaptures:[{}]}));
  questions[1].sourceQuestionNumber = 4;
  questions[2].questionCaptures = [];
  questions[3].sourceFormat = 'hwpx';
  const subset = recognitionSelection(questions, [1,3,5,4,1,999]);
  assert.deepEqual(subset.map(q => q.number), [4,1]);
  assert.equal(subset[0], questions[0]);
  assert.equal(recognitionLabels(questions).get(1), '4번 (목록 2번째)');
});

test('retry identifies only the failed item, keeping the unrequested remainder distinct', async () => {
  const questions = [2,7,9].map(number => ({number, questionCaptures:[{}]}));
  const calls = [];
  let fail = true;
  const options = {
    recognize: async ([q]) => {
      calls.push(q.number);
      if (fail && q.number === 7) throw new Error('network');
      return {questions:[q], failures:[], warnings:[]};
    },
    shouldStop: () => false,
    onProgress: () => {},
  };
  const first = await recognizeQuestionBatch(questions, options);
  assert.deepEqual(first.failedNumbers,[7]);
  assert.deepEqual(first.unrequestedNumbers,[9]);
  fail = false;
  const retry = await recognizeQuestionBatch(recognitionSelection(questions, first.failedNumbers), options);
  assert.deepEqual(calls,[2,7,7]);
  assert.equal(retry.completed,1);
});
