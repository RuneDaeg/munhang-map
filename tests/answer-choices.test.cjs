/* oxlint-disable typescript/no-require-imports */
require('./load-typescript.cjs');
const test = require('node:test');
const assert = require('node:assert/strict');
const { answerChoices, selectedChoiceNumber } = require('../lib/answer-choices.ts');
const texts = (text, more = {}) => answerChoices({text,...more}).map(o => o.text);

test('extracts actual inline and wrapped answer rows without changing the source or guessing an answer', () => {
  const text = '정답은? ① 속력이 증가한다. ② 속력은\n$2\\,\\mathrm{m/s}$이다. ③ 같은 속력이다.\n④ 감소한다. ⑤ 곡선이다.';
  assert.deepEqual(texts(text), ['속력이 증가한다.','속력은\n$2\\,\\mathrm{m/s}$이다.','같은 속력이다.','감소한다.','곡선이다.']);
  assert.deepEqual(answerChoices({text}).map(o => [o.number,o.label]), [[1,'①'],[2,'②'],[3,'③'],[4,'④'],[5,'⑤']]);
  assert.deepEqual(texts('고르시오.\n① 가 ② 나 ③ 다 ④ 라'), ['가','나','다','라']);
  assert.deepEqual(texts('고르시오.\n1) ⑴ 아님\n2) 보기', {type:'객관식'}), ['⑴ 아님','보기']);
});
test('keeps a shared passage, incomplete numbering and short-answer exercises out of the answer list', () => {
  const sharedPassage = {text:'어휘\n① 가 ② 나 ③ 다 ④ 라 ⑤ 마',pages:[1],range:[1,3]};
  assert.deepEqual(texts(sharedPassage.text+'\n서술하시오.',{sharedPassage}), []);
  assert.deepEqual(texts('실험 순서\n1. 질량 측정\n2. 물에 넣는다.\n3. 측정값을 기록한다.'), []);
  assert.deepEqual(texts('옳은 것은? ① 가 ② 나 ④ 라 ⑤ 마'), []);
  assert.deepEqual(texts('다음은 실험 조건이다.\n① 첫 조건 ② 둘째 조건\n이 현상을 설명하시오. [3점]'), []);
  assert.deepEqual(texts('값을 쓰시오.\n① 가 ② 나', {type:'단답형'}), []);
  assert.deepEqual(texts('다음 중 옳은 것은?', {type:'객관식'}), []);
});
test('the source graph after all answer values is not inserted in option five', () => {
  const text='삼각형의 넓이는?\n① 1 ② 2 ③ 3 ④ 4 ⑤ 5\n[삽입 그림: triangle]';
  assert.deepEqual(texts(text), Array.from('12345'));
  assert.equal(texts('옳은 그림은?\n① [삽입 그림: a]\n② [삽입 그림: b]')[1], '[삽입 그림: b]');
});
test('uses true table cells, preserving column headings and math', () => {
  const text='어떤 기구인가?\n:::table\n| | 종류 | 속력 |\n| --- | --- | --- |\n| ① | A | $x_1$ |\n| ② | B | $y_1$ |\n:::';
  assert.deepEqual(texts(text),['종류 A · 속력 $x_1$','종류 B · 속력 $y_1$']);
  assert.deepEqual(texts(text+'\n다음 빈칸을 채우시오.'),[]);
});
test('English passages use underlined words, numbered insertion points, and sentence options', () => {
  const sharedPassage = {text:'글의 흐름으로 보아 주어진 문장이 들어가기에 적절한 곳을 고르시오.', range:[38,39],pages:[7]};
  assert.deepEqual(texts(sharedPassage.text+'\nThis is ( ① ) a ( ② ) passage ( ③ ) to ( ④ ) read ( ⑤ ).',{sharedPassage}),Array(5).fill(''));
  const text='밑줄 친 낱말 중 틀린 것은?\nA ① <u>small</u> cat ② <u>sees</u> the ③ <u>yellow</u> ball ④ <u>rolling</u> very ⑤ <u>quickly</u>.';
  assert.deepEqual(texts(text),['<u>small</u>','<u>sees</u>','<u>yellow</u>','<u>rolling</u>','<u>quickly</u>']);
  const sentences='도표의 내용과 일치하지 않는 것은?\nThe graph depicts household sizes. ① One. ② Two. ③ Three. ④ Four. ⑤ Five.\n* household: 가구';
  assert.deepEqual(texts(sentences),['One.','Two.','Three.','Four.','Five.']);
});
test('reads Korean end-labelled bullet lists without assigning the subsequent statement', () => {
  const text='적절하지 않은 것은?\n:::box\n◦ 시작\n- 처음 문장 · · · ①\n- 다음\n문장 ····· ②\n:::';
  assert.deepEqual(texts(text), ['처음 문장','다음\n문장']);
});
test('confirmed image choices work without embedded text, and remote/unmatched images are ignored', () => {
  const visualChoices=[{label:'①',image:'data:image/png;base64,AAAA'},{label:'②',image:'data:image/jpeg;base64,AAAA'}];
  const choices=answerChoices({text:'그림에서 옳은 것을 고르시오.',visualChoices});
  assert.deepEqual(choices.map(c=>c.image),visualChoices.map(c=>c.image));
  assert.deepEqual(texts('그림에서 고르시오.',{visualChoices:[{label:'①',image:'https://example.com/img'},{label:'②',image:visualChoices[1].image}]}),[]);
});
test('only single unambiguous saved answers preselect a radio', () => {
  for(const s of ['②',' 2 ','2번','② 번']) assert.equal(selectedChoiceNumber(s),2);
  for(const s of [undefined,'','2m/s','②, ④','1/2','06','5.5']) assert.equal(selectedChoiceNumber(s),undefined);
});
