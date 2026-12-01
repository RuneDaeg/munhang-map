import type { AnalyzedQuestion } from './pdf-analysis';
import { normalizeQuestionText } from './math-normalization';
import { hasHwpxIdentity, readQuestionContext, sourceBasename } from './question-context';
import { assertQuestionsStorable } from './question-storage-check';

export type BankItem = { id: string; sourceFileName: string; savedAt: string; number: number; sourceQuestionNumber?: number; sourceQuestionLabel?: string; sectionLabel?: string; standardCode: string; domain: string; text: string; confidence: number };
export type BankEntry = { id: string; revision: string; savedAt?: string; question: AnalyzedQuestion };

async function bankRequest<T>(path = '', body?: unknown): Promise<T> {
  const json = body === undefined ? undefined : JSON.stringify(body);
  if (path === '' && json && json.length * 3 > 80_000_000 && (json.length > 80_000_000 || new Blob([json]).size > 80_000_000)) {
    throw new Error('캡처를 포함한 문제함 저장 용량이 80MB를 넘습니다. 원본 시험지를 나누어 불러와 주세요.');
  }
  const response = await fetch(`/api/question-bank${path}`, json === undefined ? undefined : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: json });
  if (!response.headers.get('content-type')?.includes('application/json')) throw new Error('내 문제함은 새 로컬 실행본에서 사용할 수 있습니다. 문항맵.command 또는 문항맵.bat로 실행해 주세요.');
  const result = await response.json() as { error?: string };
  if (!response.ok) throw new Error(result.error || '문제함 요청을 처리하지 못했습니다.');
  return result as T;
}

export async function listBankItems(): Promise<BankItem[]> {
  const result = await bankRequest<{ items: BankItem[] }>();
  if (!Array.isArray(result.items)) throw new Error('문제함 목록을 읽지 못했습니다.');
  return result.items.map((item) => ({ ...item, text: normalizeQuestionText(item.text) }));
}

export async function saveToQuestionBank(sourceFileName: string, questions: AnalyzedQuestion[], sourcePages: string[]): Promise<{ saved: number; updated: boolean }> {
  const hwpx = questions.length > 0 && questions.every(hasHwpxIdentity) && new Set(questions.map(question => question.sourceFingerprint)).size === 1;
  if (!questions.length || (!sourcePages.length && !hwpx) || (hwpx && sourcePages.length)) throw new Error('PDF 또는 HWPX 분석을 완료한 후 저장해 주세요.');
  if (questions.length > (hwpx ? 1000 : 200)) throw new Error('문제함에는 한 번에 PDF 200문항, HWPX 1,000문항까지 저장할 수 있습니다.');
  assertQuestionsStorable(questions);
  const bytes = hwpx ? undefined : await crypto.subtle.digest('SHA-256', new TextEncoder().encode(sourcePages.join('')));
  const sourceFingerprint = hwpx ? questions[0].sourceFingerprint : [...new Uint8Array(bytes!)].map((value) => value.toString(16).padStart(2, '0')).join('');
  // Whitelist the document content. Never send API settings or full source pages.
  const snapshots = questions.map((question) => ({ number: question.number, type: question.type, text: normalizeQuestionText(question.text), standardCode: question.standardCode, standard: question.standard, domain: question.domain, confidence: question.confidence, questionCaptures: question.questionCaptures?.map(({ page, box, image }) => ({ page, box, image })), captureWarning: question.captureWarning, captureReviewed: question.captureReviewed, visionEnhanced: question.visionEnhanced, textEdited: question.textEdited, analysisWarning: question.analysisWarning, visualChoices: question.visualChoices?.map(({label,page,box,image})=>({label,page,box,image})) }));
  return bankRequest<{ saved: number; updated: boolean }>('', { sourceFileName: sourceBasename(sourceFileName), sourceFingerprint,
    questions: snapshots.map((snapshot,index)=>({...snapshot,...readQuestionContext(questions[index] as unknown as Record<string,unknown>)})) });
}

export async function loadBankSelection(ids: string[]): Promise<AnalyzedQuestion[]> {
  const result = await bankRequest<{ questions: AnalyzedQuestion[] }>('/selection', { ids });
  if (!Array.isArray(result.questions) || result.questions.length !== ids.length) throw new Error('선택한 문항을 불러오지 못했습니다.');
  return result.questions.map((question) => ({ ...question, text: normalizeQuestionText(question.text) }));
}

export async function loadBankItem(id: string): Promise<BankEntry> {
  const entry = await bankRequest<BankEntry>('/item', { id });
  if (entry.id !== id || !/^[a-f0-9]{64}$/.test(entry.revision) || typeof entry.question?.text !== 'string') throw new Error('문제함 문항을 읽지 못했습니다.');
  return { ...entry, question: { ...entry.question, text: normalizeQuestionText(entry.question.text) } };
}

export async function updateBankItem(entry: BankEntry, text: string, answer?: string): Promise<BankEntry> {
  assertQuestionsStorable([{ number: entry.question.number, text }]);
  if (answer !== undefined && (typeof answer !== 'string' || answer.length > 500)) throw new Error('정답은 500자 이하로 입력해 주세요.');
  // Send only editable text/answer and optimistic revision, never caller-supplied
  // images, classification, filenames or API settings.
  return bankRequest<BankEntry>('/update', { id: entry.id, revision: entry.revision, text: normalizeQuestionText(text), ...(answer !== undefined ? { answer } : {}) });
}
