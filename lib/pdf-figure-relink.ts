import type { AnalyzedQuestion } from './pdf-analysis';

export function hasLegacyFigure(question: AnalyzedQuestion) {
  return question.sourceFormat !== 'hwpx' && /\[그림:\s*[^\]\n]+\]/.test(question.text);
}

/** Page pixels establish document identity. Only replace an existing caption
 * where the saved question and a freshly measured figure agree. */
export function relinkPdfFigures(saved: AnalyzedQuestion[], pages: string[], fresh: AnalyzedQuestion[], freshPages: string[]) {
  if (!pages.length || pages.length !== freshPages.length || pages.some((page,i) => page !== freshPages[i]))
    throw new Error('검토 파일의 원문 페이지와 일치하지 않습니다. 이 검토에 사용한 원본 PDF를 선택해 주세요.');
  let linked = 0;
  const questions = saved.map(q => {
    if (!hasLegacyFigure(q)) return q;
    const other = fresh.find(f => f.number === q.number && f.questionCaptures?.[0]?.page === q.questionCaptures?.[0]?.page);
    if (!other?.sourceImages?.length) return q;
    let text = q.text;
    let assessment = q.assessmentText;
    let passage = q.sharedPassage?.text;
    const images = [...q.sourceImages ?? []];
    for (const image of other.sourceImages) {
      if (!image.label || images.some(i => i.id === image.id)) continue;
      const old = '[그림: ' + (image.label === '표 안의 그림' ? '원문 캡처 참조' : image.label) + ']';
      const marker = '[삽입 그림: ' + image.id + ']';
      if (other.sourceImages.filter(i => i.label === image.label).length !== 1 ||
        !other.text.includes(marker) || !text.includes(old) || text.indexOf(old) !== text.lastIndexOf(old)) continue;
      text = text.replace(old, () => marker);
      assessment = assessment?.replace(old, () => marker);
      passage = passage?.replace(old, () => marker);
      images.push(image);
      linked++;
    }
    return text === q.text ? q : { ...q, text, assessmentText:assessment, sourceImages:images,
      sharedPassage:q.sharedPassage && passage !== undefined ? {...q.sharedPassage,text:passage} : q.sharedPassage,
      validationFlags:undefined };
  });
  return {questions, linked};
}
