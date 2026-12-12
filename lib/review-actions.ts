import type { AnalyzedQuestion } from './pdf-analysis';
import { questionLabel } from './question-context';
import type { ValidationFlag } from './question-validation';

const mappingCodes = new Set(['mapping_unresolved', 'code_not_in_catalog', 'code_out_of_scope', 'code_overused', 'set_uniform_code']);
export const warningLabels = {
  mapping: '성취기준',
  recognition: '본문·수식 판독',
  capture: '캡처 범위',
};
export type ReviewWarningKind = keyof typeof warningLabels;

export function warningKind(flag: ValidationFlag): ReviewWarningKind {
  if (mappingCodes.has(flag.code)) return 'mapping';
  if (flag.code === 'capture_review') return 'capture';
  return 'recognition';
}

export function hasWarning(question: AnalyzedQuestion, kind: ReviewWarningKind | 'all') {
  return question.validationFlags?.some(flag => kind === 'all' || warningKind(flag) === kind) ?? false;
}

export function selectableForRecognition(question: AnalyzedQuestion) {
  return question.sourceFormat !== 'hwpx' && Boolean(question.questionCaptures?.length);
}

/** Always send current, unmodified question references in the exam's reading order. */
export function recognitionSelection(questions: AnalyzedQuestion[], numbers: readonly number[]) {
  const ids = new Set(numbers);
  return questions.filter(question => ids.has(question.number) && selectableForRecognition(question));
}

/** A split can leave two different questions with the same printed label. */
export function recognitionLabels(questions: AnalyzedQuestion[]) {
  const labels = questions.map(questionLabel);
  const counts = new Map<string, number>();
  for (const label of labels) counts.set(label, (counts.get(label) ?? 0) + 1);
  return new Map(questions.map((q, index) => [
    q.number,
    counts.get(labels[index])! > 1 ? labels[index] + ' (목록 ' + (index + 1) + '번째)' : labels[index],
  ]));
}
