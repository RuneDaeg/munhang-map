import type { AnalyzedQuestion } from './pdf-analysis';
import { referencedSourceImageIds, splitSourceImageMarkers } from './source-image-markers';
import { splitFormattedText } from './text-formatting';

// PDF review files and the question bank support at most 200 questions.
// Reuse a free ID after a merge, including when ID 200 is already occupied.
export function freePdfQuestionId(used: ReadonlySet<number>, preferred: number): number {
  if (preferred >= 1 && preferred <= 200 && !used.has(preferred)) return preferred;
  for (let id = 1; id <= 200; id++) {
    if (!used.has(id)) return id;
  }
  throw new Error('PDF는 최대 200문항까지 나눌 수 있습니다.');
}

export function splitPdfQuestion(question: AnalyzedQuestion, position: number, questions: AnalyzedQuestion[]): [AnalyzedQuestion, AnalyzedQuestion] {
  let offset = 0;
  for (const part of splitSourceImageMarkers(question.text)) {
    const end = offset + (part.kind === 'image' ? part.marker : part.text).length;
    if (part.kind === 'image' && position > offset && position < end)
      throw new Error('삽입 그림 표식의 앞이나 뒤에서 문항을 나눠 주세요.');
    offset = end;
  }
  const [left, right] = splitFormattedText(question.text, position);
  const leftIds = referencedSourceImageIds(left);
  const rightIds = referencedSourceImageIds(right);
  const rightText = right.trim();
  const marker = rightText.match(/^([1-9]\d{0,3})\s*(?:\.(?!\d)|\))\s*/);
  const sourceNumber = marker ? Number(marker[1]) : (question.sourceQuestionNumber ?? question.number) + 1;
  const number = freePdfQuestionId(new Set(questions.map(item => item.number)), sourceNumber);
  const common = {
    ...question, assessmentText: undefined, validationFlags: undefined,
    // A split creates a new region identity even while the original crops are retained.
    questionCaptures: question.questionCaptures?.slice(),
    captureWarning: '텍스트를 수동으로 나눴습니다. 캡처에는 분리 전 영역이 보존되어 있으므로 범위를 확인해 주세요.',
    captureReviewed: false, textEdited: true, visualChoices: undefined, analysisWarning: undefined,
    figureImage: undefined, visionEnhanced: false,
  };
  return [
    { ...common, text: left.trim(), sourceImages: question.sourceImages?.filter(image => leftIds.has(image.id) || !rightIds.has(image.id)) },
    { ...common, sourceImages: question.sourceImages?.filter(image => rightIds.has(image.id)), number, sourceQuestionNumber: sourceNumber, manualStandardCode: undefined, answer: undefined, answerSource: undefined,
      text: marker ? rightText : `${sourceNumber}. ${rightText}`, type: question.type.replace('자동 추출', '수동 분리') },
  ];
}

/** Image IDs are local to each question, including older imported review files. */
export function mergePdfQuestionContent(previous: AnalyzedQuestion, current: AnalyzedQuestion) {
  const sourceNumber = current.sourceQuestionNumber ?? current.number;
  const parts = splitSourceImageMarkers(current.text);
  const leftIds = referencedSourceImageIds(previous.text);
  const rightIds = referencedSourceImageIds(current.text);
  for (const image of previous.sourceImages ?? []) leftIds.add(image.id);
  for (const image of current.sourceImages ?? []) rightIds.add(image.id);
  const reserved = new Set([...leftIds, ...rightIds]);
  const renamed = new Map<string, string>();
  let sequence = 0;
  for (const id of rightIds) {
    if (!leftIds.has(id)) continue;
    let next: string;
    do { next = `merged-figure-${++sequence}`; } while (reserved.has(next));
    reserved.add(next);
    renamed.set(id, next);
  }
  const continuation = parts.map(part => {
    if (part.kind === 'text') return part.text;
    const id = renamed.get(part.id);
    return id ? `[삽입 그림: ${id}]` : part.marker;
  }).join('');
  const numbered = new RegExp(`^\\s*${sourceNumber}\\s*[.)]`).test(continuation) ? continuation : `${sourceNumber}. ${continuation}`;
  const followingImages = current.sourceImages?.map(image => ({ ...image, id: renamed.get(image.id) ?? image.id }));
  const sourceImages = [...(previous.sourceImages ?? []), ...(followingImages ?? [])];
  if (sourceImages.length > 40 || sourceImages.reduce((total, item) => total + item.image.length, 0) > 40_000_000)
    throw new Error('합친 문항의 삽입 그림이 저장 한도(40개 또는 40MB)를 넘습니다.');
  return { text: `${previous.text}\n${numbered}`, sourceImages: sourceImages.length ? sourceImages : undefined };
}
