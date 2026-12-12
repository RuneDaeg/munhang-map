/* oxlint-disable typescript/no-require-imports */
const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
require('./load-typescript.cjs');
const { classifyQuestion, chooseQuestionStandard, parseStandardsCsv } = require('../lib/pdf-analysis.ts');
const { validateQuestion } = require('../lib/question-validation.ts');
const { splitPdfQuestion } = require('../lib/pdf-question-edit.ts');

const catalog = parseStandardsCsv(readFileSync(path.join(__dirname, '../public/data/achievement-standards.csv'), 'utf8'));
const question = {number:1, text:'지수가 유리수인 거듭제곱의 값을 구하시오.', type:'문항', standardCode:'',standard:'',confidence:0,domain:'',examSubject:{label:'수학',subjectKeys:['고등학교|대수']}};

test('a manual course with zero matching recommendations still accepts a catalog standard', () => {
  const empty = classifyQuestion(question, catalog, '고등학교|기하');
  assert.equal(empty.domain, '고등학교 · 기하');
  assert.equal(empty.standardCandidates.length, 0);
  assert.equal(empty.standardCode, '');
  const selected = chooseQuestionStandard(empty, catalog, '[12기하01-02]');
  assert.equal(selected.standard, catalog.find(row => row.code === '[12기하01-02]').statement);
  assert.equal(chooseQuestionStandard(empty, catalog, '[12대수01-01]'), undefined);
  assert.equal(chooseQuestionStandard(empty, catalog, '[없는코드]'), undefined);
  const refreshed = classifyQuestion({...selected, text:'좌표와 벡터에 대해 서술하시오.'}, catalog);
  assert.equal(refreshed.standardCode, selected.standardCode);
  const changed = classifyQuestion(refreshed, catalog, '고등학교|대수');
  assert.equal(changed.manualStandardCode, undefined);
  assert.notEqual(changed.standardCode,selected.standardCode);
  assert.equal(splitPdfQuestion(selected,10,[selected])[1].manualStandardCode, undefined);
});

test('manual lookup and validation disambiguate identical standard codes using the course', () => {
  for (const course of ['심화 영어 독해와 작문','심화 독일어']) {
    const selected = chooseQuestionStandard(question, catalog, '[12심독01-01]', '고등학교|'+course);
    assert.equal(selected.standard, catalog.find(r => r.code === selected.standardCode && r.subject === course).statement);
    assert.equal(validateQuestion(selected,catalog).some(f=>f.code==='code_out_of_scope'), false);
  }
});
