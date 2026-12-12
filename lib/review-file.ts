import type { AnalyzedQuestion } from './pdf-analysis';
import { cropPage, type QuestionCapture } from './question-capture';
import { validCaptureBox } from './capture-editor';
import { normalizeQuestionText } from './math-normalization';
import { hasHwpxIdentity, readQuestionContext, sourceBasename } from './question-context';
import { freePdfQuestionId } from './pdf-question-edit';

const format = 'munhang-map-review';
export const MAX_REVIEW_FILE_BYTES = 80_000_000;
export const MAX_DRAFT_REVIEW_BYTES = 160_000_000;
type ReviewOptions = { includeCaptureImages?: boolean; forLocalDraft?: boolean };

export class ReviewSizeError extends Error {
  constructor() {
    super('고화질 캡처를 포함하면 검토 파일이 80MB를 넘습니다.');
  }
}

function validPdfCapturePng(value: unknown): value is string {
  return typeof value === 'string' && value.length <= 15_000_000
    && (value.length - 'data:image/png;base64,'.length) % 4 === 0
    && /^data:image\/png;base64,iVBORw0KGgo[A-Za-z0-9+/]+={0,2}$/.test(value);
}

function restoreSplitIds(questions: AnalyzedQuestion[], hwpx: boolean) {
  const groups = new Map<number, AnalyzedQuestion[]>();
  for (const question of questions) {
    const group = groups.get(question.number);
    if (group) group.push(question);
    else groups.set(question.number, [question]);
  }
  const used = new Set(groups.keys());
  for (const [printedNumber, group] of groups) {
    if (group.length === 1) continue;
    // v0.7.21 assigned printed numbers to manually split PDF fragments. Repair
    // just those fragments; preserve the original question, text and answers.
    const originals = group.filter(q => !q.type.startsWith('수동 분리') || q.sourceQuestionNumber !== undefined);
    if (hwpx || originals.length > 1) throw new Error('검토 파일의 내부 문항 번호가 중복되었습니다. 정답이 여러 문항에 연결되지 않도록 중단했습니다.');
    const original = originals[0] ?? group[0];
    for (const fragment of group) {
      if (fragment === original) continue;
      fragment.sourceQuestionNumber = printedNumber;
      fragment.number = freePdfQuestionId(used, printedNumber);
      used.add(fragment.number);
    }
  }
}

export function serializeReview(fileName: string, questions: AnalyzedQuestion[], sourcePages: string[], options: ReviewOptions = {}) {
  const hwpx = !sourcePages.length && questions.every(hasHwpxIdentity) && new Set(questions.map(question => question.sourceFingerprint)).size === 1;
  if (questions.length > (hwpx ? 1000 : 200)) throw new Error('검토 파일은 PDF 200문항, HWPX 1,000문항까지 저장할 수 있습니다.');
  const byteLimit = options.forLocalDraft ? MAX_DRAFT_REVIEW_BYTES : MAX_REVIEW_FILE_BYTES;
  function tooLarge() {
    if (options.forLocalDraft) throw new Error('작업 초안이 160MB를 넘습니다. 검토 JSON으로 별도 저장하세요.');
    throw new ReviewSizeError();
  }
  const captureImages = new Map<string, number>();
  let encodedImageBytes = 0;
  function saveRegion({ page, box, image }: QuestionCapture) {
    if (options.includeCaptureImages === false || !image.startsWith('data:image/png;')) return { page, box };
    let imageIndex = captureImages.get(image);
    if (imageIndex === undefined) {
      if (!validPdfCapturePng(image)) throw new Error('문항 캡처 PNG가 올바르지 않습니다.');
      encodedImageBytes += image.length;
      if (encodedImageBytes > byteLimit) tooLarge();
      imageIndex = captureImages.size;
      captureImages.set(image, imageIndex);
    }
    return { page, box, imageIndex };
  }
  const savedQuestions = questions.map((question) => ({
    number: question.number, type: question.type, text: options.forLocalDraft ? question.text : normalizeQuestionText(question.text),
    standardCode: question.standardCode, standard: question.standard, domain: question.domain, confidence: question.confidence,
    examSubject: question.examSubject, selectedSubjectKey: question.selectedSubjectKey, manualStandardCode: question.manualStandardCode,
    captureReviewed: question.captureReviewed, captureWarning: question.captureWarning, visionEnhanced: question.visionEnhanced,
    textEdited: question.textEdited, analysisWarning: question.analysisWarning,
    ...readQuestionContext(question as unknown as Record<string,unknown>),
    visualChoices: question.visualChoices?.map(choice => ({ label: choice.label, ...saveRegion(choice) })),
    sourcePage: hasHwpxIdentity(question) ? 0 : Math.max(1, sourcePages.indexOf(question.sourcePageImage ?? '') + 1),
    regions: question.questionCaptures?.map(saveRegion) ?? [],
  }));
  const json = JSON.stringify({
    format, version: 1, fileName, sourcePages, questions: savedQuestions,
    captureImages: captureImages.size ? [...captureImages.keys()] : undefined,
  });
  // UTF-8 is at most three bytes per JS code unit. Only measure large files.
  if (json.length > byteLimit || (json.length * 3 > byteLimit && new Blob([json]).size > byteLimit)) {
    if (captureImages.size || options.forLocalDraft) tooLarge();
    throw new Error('검토 파일이 80MB를 넘습니다. 원본 시험지를 나누어 불러와 주세요.');
  }
  return json;
}

export async function parseReview(content: string, options: Pick<ReviewOptions, 'forLocalDraft'> = {}) {
  const value = JSON.parse(content);
  if (value?.format !== format || value.version !== 1 || typeof value.fileName !== 'string' || !Array.isArray(value.sourcePages) || value.sourcePages.length > 200 || !value.sourcePages.every((image: unknown) => typeof image === 'string' && /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(image)) || !Array.isArray(value.questions) || !value.questions.length || value.questions.length > 1000) throw new Error('문항맵에서 저장한 검토 파일인지 확인해 주세요.');
  const sourcePages: string[] = value.sourcePages;
  const hwpx = sourcePages.length === 0 && value.questions.every((item: Record<string, unknown>) => item && hasHwpxIdentity(item)) && new Set(value.questions.map((item: Record<string, unknown>) => item.sourceFingerprint)).size === 1;
  if (!sourcePages.length && !hwpx) throw new Error('HWPX 원본 정보가 올바르지 않습니다.');
  if (!hwpx && value.questions.length > 200) throw new Error('PDF 검토 파일은 200문항까지 불러올 수 있습니다.');
  const captureImages: string[] = value.captureImages === undefined ? [] : value.captureImages;
  if (!Array.isArray(captureImages) || (hwpx && captureImages.length) || !captureImages.every(validPdfCapturePng)) throw new Error('검토 파일의 문항 캡처 PNG가 올바르지 않습니다.');
  async function restoreImage(region: { imageIndex?: number; page: number; box: QuestionCapture['box'] }) {
    if (region.imageIndex === undefined) return cropPage(sourcePages[region.page - 1], region.box);
    if (!Number.isSafeInteger(region.imageIndex) || region.imageIndex < 0 || region.imageIndex >= captureImages.length) throw new Error('검토 파일의 문항 캡처 이미지 번호가 올바르지 않습니다.');
    return captureImages[region.imageIndex];
  }
  const questions: AnalyzedQuestion[] = [];
  for (const item of value.questions) {
    if (!Number.isInteger(item?.number) || item.number < 1 || item.number > (hwpx ? 1000 : 200) || !['type', 'text', 'standardCode', 'standard', 'domain'].every((key) => typeof item[key] === 'string') || !Number.isFinite(item.confidence) || !Array.isArray(item.regions)
      || (hwpx ? item.sourcePage !== 0 || item.regions.length > 0 || (item.visualChoices !== undefined && (!Array.isArray(item.visualChoices) || item.visualChoices.length > 0))
        : item.sourceFormat === 'hwpx' || !Number.isInteger(item.sourcePage) || !sourcePages[item.sourcePage - 1] || !item.regions.length || item.regions.length > 40 || !item.regions.every((region: { page?: number; box?: unknown }) => Number.isInteger(region?.page) && sourcePages[(region.page ?? 0) - 1] && validCaptureBox(region.box)))) throw new Error('검토 파일의 문항 또는 캡처 범위가 올바르지 않습니다.');
    const subject = item.examSubject;
    if (subject && (typeof subject.label !== 'string' || typeof subject.headerText !== 'string' || !Number.isInteger(subject.page) || (hwpx ? subject.page < 1 || subject.page > 200 : !sourcePages[subject.page - 1]) || !Array.isArray(subject.subjectKeys) || !subject.subjectKeys.every((key: unknown) => typeof key === 'string'))) throw new Error('검토 파일의 과목 정보가 올바르지 않습니다.');
    const captures = [];
    for (const region of item.regions) captures.push({ page: region.page, box: region.box, image: await restoreImage(region) });
    const visualChoices: NonNullable<AnalyzedQuestion['visualChoices']>=[];
    if(item.visualChoices!==undefined) {
      if(!Array.isArray(item.visualChoices)||item.visualChoices.length>20||!item.visualChoices.every((v: {label?:string;page?:number;box?:unknown})=>typeof v?.label==='string'&&/^[①②③④⑤]$/.test(v.label)&&Number.isInteger(v.page)&&sourcePages[(v.page??0)-1]&&validCaptureBox(v.box))) throw new Error('그림 선택지 캡처 정보가 올바르지 않습니다.');
      for(const choice of item.visualChoices) visualChoices.push({label:choice.label,page:choice.page,box:choice.box,image:await restoreImage(choice)});
    }
    questions.push({
      ...readQuestionContext(item,sourcePages.length),
      number: item.number, type: item.type, text: options.forLocalDraft ? item.text : normalizeQuestionText(item.text),
      standardCode: item.standardCode, standard: item.standard, domain: item.domain, confidence: item.confidence,
      selectedSubjectKey: typeof item.selectedSubjectKey === 'string' ? item.selectedSubjectKey : undefined,
      manualStandardCode: typeof item.manualStandardCode === 'string' && item.manualStandardCode === item.standardCode ? item.manualStandardCode : undefined,
      examSubject: subject ? { label: subject.label, headerText: subject.headerText, page: subject.page, subjectKeys: subject.subjectKeys } : undefined,
      captureReviewed: item.captureReviewed === true,
      captureWarning: typeof item.captureWarning === 'string' ? item.captureWarning : undefined,
      visionEnhanced: item.visionEnhanced === true,
      textEdited: item.textEdited === true,
      analysisWarning: typeof item.analysisWarning==='string'?item.analysisWarning.slice(0,3000):undefined,
      visualChoices: visualChoices.length?visualChoices:undefined,
      sourcePageImage: hwpx ? undefined : sourcePages[item.sourcePage - 1], questionCaptures: captures,
    });
  }
  restoreSplitIds(questions, hwpx);
  return { fileName: sourceBasename(value.fileName) || '시험지', questions, sourcePages };
}

export function downloadReview(fileName: string, questions: AnalyzedQuestion[], sourcePages: string[], options: ReviewOptions = {}) {
  const url = URL.createObjectURL(new Blob([serializeReview(fileName, questions, sourcePages, options)], { type: 'application/json' }));
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `${fileName.replace(/\.(pdf|hwpx)$/i, '').replace(/[\\/:*?"<>|]/g, '_')}_검토.json`;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
