require('./load-typescript.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { structureQuestionRegion } = require('../lib/pdf-structures.ts');
const { relinkPdfFigures } = require('../lib/pdf-figure-relink.ts');

const line = (text,x,y,width) => ({text,x,y,width,height:7});
const region = (items, images, choiceBoxes = []) => structureQuestionRegion(
  items,[],[0,.2,1,.8],200,200,[],images,{page:2,choiceBoxes},
);
test('a paper figure uses measured ink when its white padding crosses the question start', () => {
  const items = [line('다음 자료를 읽으시오.',10,43,165),line('① 보기',10,130,42)];
  const image = {x:20,y:30,width:160,height:105,ink:{x:32,y:60,width:136,height:44}};
  const result = region(items,[image]);
  assert.equal(result.text,'다음 자료를 읽으시오.\n[삽입 그림: pdf-p2-i1]\n① 보기');
  assert.equal(result.figures.length,1);
  assert.ok(result.figures[0].box[1]>.28);
  assert.equal(region(items,[image],[[.05,.25,.9,.4]]).figures.length,0);
});
test('graph overlays stay inside their crop and a distinct later image keeps its own anchor', () => {
  const items=[line('삼각형 ABC의 넓이는?',5,42,110),line('A',68,60,8),line('B',28,99,8),
    line('C',113,99,8),line('① 보기',3,120,40)];
  const result=region(items,[{x:27,y:66,width:91,height:40},{x:34,y:140,width:60,height:22}]);
  assert.equal(result.figures.length,2);
  assert.ok(result.figures.find(f=>f.id==='pdf-p2-i1').box[1]<=.30);
  assert.match(result.text,/넓이는\?\n\[삽입 그림: pdf-p2-i1\]\n① 보기\n\[삽입 그림: pdf-p2-i2\]/);
});
test('reconnecting an old review replaces only a unique caption from the same document and question', () => {
  const q = {number:2,text:'수정한 설명\n[그림: A, B]\n① 보기',questionCaptures:[{page:1}],answer:'③',standardCode:'manual'};
  const incoming = {...q,text:'원본\n[삽입 그림: fig1]',sourceImages:[{id:'fig1',label:'A, B',image:'crop'}]};
  const run = (saved, fresh, pages=['page']) => relinkPdfFigures([saved],['page'],[fresh],pages);
  assert.throws(()=>run(q,incoming,['other']),/일치하지/);
  assert.equal(run({...q,text:q.text+'\n[그림: A, B]'},incoming).linked,0);
  assert.equal(run(q,{...incoming,number:3}).linked,0);
  const result=run(q,incoming);
  assert.equal(result.linked,1);
  assert.equal(result.questions[0].text,'수정한 설명\n[삽입 그림: fig1]\n① 보기');
  assert.equal(result.questions[0].answer,'③');
  assert.equal(result.questions[0].standardCode,'manual');
});

test('only the printed bitmap enters a material box when its white margin crosses the border', () => {
  const materials={x:20,y:60,width:160,height:84,kind:'box',text:'실험 자료',rows:[],title:'',header:false};
  const items=[line('자료를 읽으시오.',12,42,110),line('실험 자료',24,63,60),line('①',12,155,10)];
  const image={x:45,y:82,width:90,height:69,ink:{x:49,y:89,width:80,height:49}};
  const result=structureQuestionRegion(items,[],[0,0,1,1],200,200,[materials],[image],{page:7,choiceBoxes:[]});
  assert.equal(result.figures.length,1);
  assert.match(result.text,/:::box[^\n]*\n실험 자료\n\[삽입 그림: pdf-p7-i1\]\n:::\n①/);
  assert.ok((result.figures[0].box[1]+result.figures[0].box[3])*200<144);
});
