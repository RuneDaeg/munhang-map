/* oxlint-disable typescript/no-require-imports */
require('./load-typescript.cjs');
const test = require('node:test');
const assert = require('node:assert/strict');
const { enhanceQuestionsWithVision } = require('../lib/vision-recognition.ts');
const image = 'data:image/jpeg;base64,/9j/2Q==';
const choices = '① 1\n② 2\n③ 3\n④ 4\n⑤ 5';
async function reread(t, text, latexText) {
  const previous = global.fetch;
  t.after(() => {global.fetch = previous;});
  global.fetch = async () => Response.json({questions:[{number:1,latexText}]});
  const {questions,failures} = await enhanceQuestionsWithVision([{number:1,text,sourcePageImage:image}]);
  assert.deepEqual(failures,[]);
  return questions[0].text;
}

test('a complete printed calculation prompt keeps its plain layout while retaining the API formula',async t=>{
  const source = '$a+b$ 의 값은 ? [2점]\n' + choices;
  const recovered = '문항을 읽고 답을 고르시오.\n:::box\n$a+$$c$\n:::\n문항의 값은? [2점]\n' + choices;
  const result = await reread(t,source,recovered);
  assert.doesNotMatch(result,/문항을 읽고|문항의 값|:::/);
  assert.match(result,/\$a\+\s*c\$\s*의 값은/);
  assert.match(result,/⑤ 5/);
});

test('the original five standalone answer options stay outside a fabricated 보기',async t=>{
  const source = '수로 고른 답은? [2점]\n'+choices;
  const result = await reread(t,source,'수로 고른 답은? [2점]\n:::box <보기>\n'+choices.replace('② 2','② 20')+'\n:::');
  assert.doesNotMatch(result,/:::|<보기>/);
  assert.match(result,/② 20/);
  assert.match(result,/⑤ 5/);
});

test('a matching printed condition box retains its caption when it has named conditions and no 보기 label',async t=>{
  const body='(가) 정수의 개수는 세 개이다.\n(나) 조건을 동시에 만족시키는 실수가 존재한다.';
  const source = '다음 조건을 만족시킨다.\n:::box\n'+body+'\n:::\n함숫값을 구하시오.';
  const greater = source.replace(':::box',':::box <보기>').replace('세 개','네 개');
  const result = await reread(t,source,greater);
  assert.match(result,/:::box\n\(가\)/);
  assert.match(result,/네 개/);
});

test('image-only material and a genuine boxed option list can still be recovered',async t=>{
  const source = '<보기>에서 옳은 답을 고르시오.\n'+choices;
  const supplied = '<보기>에서 옳은 답을 고르시오.\n:::box <보기>\n'+choices+'\n:::';
  assert.match(await reread(t,source,supplied),/:::box <보기>/);
  const body='다음 그림은 실험 결과이다.\n:::box\n실험에서 측정한 수치와 설명\n:::\n값을 구하시오.';
  assert.match(await reread(t,'다음 그림은 실험 결과이다. 값을 구하시오.',body),/:::box\n실험/);
});

test('a split set may reuse the source math boundary only when all constraints agree',async t=>{
  const set=String.raw`$\left\{u | f(u)×g(u)=0, u≠3\right\}$`;
  const split=String.raw`$\{u$ | $f(u)\times g(u)=0$ , $u≠3\}$`;
  const source=`집합 ${set}의 원소를 구하시오.`;
  assert.equal(await reread(t,source,source.replace(set,split)),source);
  const revised=source.replace(set,split.replace('≠3','≠2'));
  assert.equal(await reread(t,source,revised),revised);
});
