'use client';
/* oxlint-disable next/no-img-element -- Local document images use data URLs; do not send them through an image optimizer. */

import './workspace-shell.css';
import { Fragment, lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { mergePdfQuestionContent, splitPdfQuestion } from '@/lib/pdf-question-edit';
import { hasLegacyFigure, relinkPdfFigures } from '@/lib/pdf-figure-relink';
import { RecognitionPicker } from '@/components/recognition-picker';
import { hasWarning, recognitionLabels, recognitionSelection, warningKind, warningLabels, type ReviewWarningKind } from '@/lib/review-actions';
import { validateExamQuestions } from '@/lib/question-validation';
import { questionLabel } from '@/lib/question-context';
import {
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  Check,
  ChevronLeft,
  ChevronRight,
  CircleHelp,
  Download,
  FileText,
  FileUp,
  FolderOpen,
  List,
  ListFilter,
  LoaderCircle,
  ScanSearch,
  ShieldAlert,
  SlidersHorizontal,
  Sparkles,
  Upload,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@/components/ui/empty';
import {
  NativeSelect,
  NativeSelectOption,
} from '@/components/ui/native-select';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import QuestionTextEditor, { type QuestionEditorHandle } from '@/components/question-text-editor';
import {
  classifyQuestion,
  chooseQuestionStandard,
  loadAchievementStandards,
  type AnalyzedQuestion,
  type StandardRecord,
} from '@/lib/pdf-analysis';
import { enhanceQuestionsWithVision, getVisionStatus, openApiConnectionSettings, type VisionStatus } from '@/lib/vision-recognition';
import { recognizeQuestionBatch, type BatchRecognitionProgress } from '@/lib/batch-recognition';
import { receiveRecognition, resolveRecognition, type ReviewWorkspace } from '@/lib/recognition-merge';
import { CaptureEditor } from '@/components/capture-editor';
import { LocalDraft } from '@/components/local-draft';
import type { DraftWork, ParsedReview } from '@/lib/local-draft-client';
import { SourceComparison } from '@/components/source-comparison';
import './review-workbench.css';
import { downloadReview, parseReview, MAX_REVIEW_FILE_BYTES, ReviewSizeError } from '@/lib/review-file';
import type { QuestionCapture } from '@/lib/question-capture';
import { normalizeQuestionText } from '@/lib/math-normalization';
import { questionStructures } from '@/lib/question-content';
import { countUnresolvedGlyphs, glyphWarning } from '@/lib/pdf-text';
import { runExamAnalysis, type AnalysisProgress as ProgressState } from '@/lib/analysis-workflow';
import { AnalysisProgress } from '@/components/analysis-progress';
import { ExportDialog } from '@/components/export-dialog';
import { QuestionBank } from '@/components/question-bank';
import { VersionCheck } from '@/components/version-check';
import { SupportReport } from '@/components/support-report';
import { QuestionAnswerField } from '@/components/question-answer-field';
import { AnswerImportDialog, type AnswerUpdate } from '@/components/answer-import-dialog';
import { saveToQuestionBank } from '@/lib/question-bank';
import { version } from '@/package.json';

const MathText = lazy(() => import('@/components/math-text'));

const sampleQuestions: AnalyzedQuestion[] = [
  {
    number: 1,
    type: '객관식 · 3점',
    text: '수레가 직선 선로에서 일정한 속력으로 3초 동안 6 m를 이동했다. 수레의 운동에 대한 설명으로 옳은 것은?\n① 수레의 속력은 1초마다 증가한다.\n② 수레의 속력은 2 m/s이다.\n③ 3초일 때 이동 거리는 8 m이다.\n④ 수레의 운동 방향은 매초 바뀐다.\n⑤ 이동 거리와 시간의 그래프는 곡선이다.',
    standardCode: '[12물리01-02]',
    standard: '뉴턴 운동 법칙으로 등가속도 운동을 설명하고, 교통안전 사고 예방에 적용할 수 있다.',
    confidence: 96,
    domain: '고등학교 · 물리학',
  },
  {
    number: 2,
    type: '객관식 · 3점',
    text: '질량이 같은 두 물체 A, B를 지면에서 각각 4 m, 1 m 높이에 정지시켰다가 놓았다. 공기 저항을 무시할 때, 지면에 닿기 직전 A의 운동량의 크기는 B의 몇 배인가?\n① 1/4배\n② 1/2배\n③ 1배\n④ 2배\n⑤ 4배',
    standardCode: '[12물리01-03]',
    standard: '작용과 반작용 관계와 운동량 보존 법칙을 알고, 스포츠, 교통수단, 발사체 등에 적용할 수 있다.',
    confidence: 91,
    domain: '고등학교 · 물리학',
  },
  {
    number: 3,
    type: '객관식 · 2점',
    text: '진공에서 진행하는 전자기파 A의 진동수는 B의 2배이다. A와 B에 대한 설명으로 옳은 것은?\n① A의 속력은 B의 2배이다.\n② A의 주기는 B의 2배이다.\n③ A의 파장은 B의 절반이다.\n④ 두 전자기파의 파장은 같다.\n⑤ A가 한 번 진동할 동안 B는 두 번 진동한다.',
    standardCode: '[12물리03-01]',
    standard: '빛의 중첩과 간섭을 통해 빛의 파동성을 알고, 이를 이용한 기술과 현상을 예를 들어 설명할 수 있다.',
    confidence: 78,
    domain: '고등학교 · 물리학',
  },
];

export default function Home() {
  const inputRef = useRef<HTMLInputElement>(null);
  const figurePdfRef = useRef<HTMLInputElement>(null);
  const reviewInputRef = useRef<HTMLInputElement>(null);
  const [sourcePages, setSourcePages] = useState<string[]>([]);
  const [sourcePdf, setSourcePdf] = useState<File | null>(null);
  const [editingCapture, setEditingCapture] = useState<number | null>(null);
  const [fileName, setFileName] = useState('예시 · 2026학년도 6월 모의평가_물리학Ⅰ.pdf');
  const [selected, setSelected] = useState(0);
  const [reviewTab, setReviewTab] = useState('questions');
  const [warningsOnly, setWarningsOnly] = useState(false);
  const [inlineOpen, setInlineOpen] = useState(true);
  const [wideReview, setWideReview] = useState(false);
  const [workspace, setWorkspace] = useState<ReviewWorkspace>({
    questions: sampleQuestions, conflicts: [], recognitionNotice: '',
  });
  const questionData = workspace.questions;
  function setQuestionData(update: (current: AnalyzedQuestion[]) => AnalyzedQuestion[]) {
    setWorkspace(current => ({ ...current, questions: update(current.questions) }));
  }
  const [pageCount, setPageCount] = useState(24);
  const [status, setStatus] = useState<'ready' | 'analyzing'>('ready');
  const [loadingFileName, setLoadingFileName] = useState('');
  const [error, setError] = useState('');
  const [qualityWarning, setQualityWarning] = useState('');
  const [hwpxNotices, setHwpxNotices] = useState<string[]>([]);
  const [exportOpen, setExportOpen] = useState(false);
  const [analysisProgress, setAnalysisProgress] = useState(0);
  const [isDemo, setIsDemo] = useState(true);
  const [standards, setStandards] = useState<StandardRecord[]>([]);
  const checkedQuestions = useMemo(()=>validateExamQuestions(questionData,standards.length ? standards : undefined),[questionData,standards]);
  const [visionAvailable, setVisionAvailable] = useState(false);
  const [visionModel, setVisionModel] = useState('');
  const [visionProvider, setVisionProvider] = useState('');
  const [visionKeyHint, setVisionKeyHint] = useState('');
  const [visionUsage, setVisionUsage] = useState<VisionStatus['usage']>();
  const [visionRemaining, setVisionRemaining] = useState<number | null>(null);
  const [desktopMode, setDesktopMode] = useState(false);
  const [localMode, setLocalMode] = useState(false);
  const [visionProgress, setVisionProgress] = useState('');
  const [visionError, setVisionError] = useState('');
  const [recognizingQuestion, setRecognizingQuestion] = useState<number | null>(null);
  const [batchRunning, setBatchRunning] = useState(false);
  const [batchProgress, setBatchProgress] = useState<BatchRecognitionProgress | null>(null);
  const [batchStopping, setBatchStopping] = useState(false);
  const batchStopRef = useRef(false);
  const [batchLabel, setBatchLabel] = useState('전체');
  const [recognitionPicker, setRecognitionPicker] = useState<number[] | null>(null);
  const [failedNumbers, setFailedNumbers] = useState<number[]>([]);
  const [unrequestedNumbers, setUnrequestedNumbers] = useState<number[]>([]);
  const [warningFilter, setWarningFilter] = useState<ReviewWarningKind | 'all'>('all');
  const [analysisState, setAnalysisState] = useState<ProgressState | null>(null);
  const [bankOpen, setBankOpen] = useState(false);
  const [answerOpen, setAnswerOpen] = useState(false);
  const [answerMessage, setAnswerMessage] = useState('');
  const [savingBank, setSavingBank] = useState(false);
  const [bankMessage, setBankMessage] = useState('');
  const operationRef = useRef(false);
  const fileOperation = useRef(0);
  const busy = status === 'analyzing' || recognizingQuestion !== null || savingBank || batchRunning || answerOpen;
  const isHwpx = questionData[0]?.sourceFormat === 'hwpx';
  const canSaveReview = !isDemo && questionData.length > 0 && (sourcePages.length > 0 || isHwpx);

  useEffect(() => {
    const query = window.matchMedia('(min-width: 80rem)');
    const sync = () => setWideReview(query.matches);
    sync();
    query.addEventListener('change', sync);
    return () => query.removeEventListener('change', sync);
  }, []);

  const draftWork = useMemo<DraftWork | null>(() => canSaveReview && status === 'ready'
    ? { fileName, questions: questionData, sourcePages, sourcePdf, selected } : null,
  [canSaveReview, status, fileName, questionData, sourcePages, sourcePdf, selected]);

  function resetReviewView() {
    setReviewTab('questions');
    setWarningsOnly(false);
    setWarningFilter('all');
    setRecognitionPicker(null);
    setFailedNumbers([]);
    setUnrequestedNumbers([]);
    setInlineOpen(true);
  }

  useEffect(() => {
    void loadAchievementStandards().then((items) => {
      setStandards(items);
      setQuestionData(current => current === sampleQuestions ? current.map(question => classifyQuestion(question, items)) : current);
    }).catch(() => undefined);
  }, []);

  function applyVisionStatus(vision: VisionStatus) {
    setVisionAvailable(vision.available);
    setVisionModel(vision.model);
    setVisionProvider(vision.providerLabel ?? '');
    setVisionKeyHint(vision.keyHint ?? '');
    setVisionUsage(vision.usage);
    setVisionRemaining(typeof vision.estimatedRemainingUsd === 'number' ? vision.estimatedRemainingUsd : null);
    setDesktopMode(Boolean(vision.desktop));
    setLocalMode(Boolean(vision.local && !vision.desktop));
  }

  useEffect(() => {
    let latest = 0;
    function refresh() {
      const request = ++latest;
      void getVisionStatus().then(status => { if (request === latest) applyVisionStatus(status); }).catch(() => undefined);
    }
    function whenVisible() { if (document.visibilityState === 'visible') refresh(); }
    refresh();
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', whenVisible);
    return () => {
      latest++;
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', whenVisible);
    };
  }, []);

  useEffect(() => {
    type Context = { registerTool: (tool: unknown, options?: { signal?: AbortSignal }) => void | Promise<void> };
    const context = (document as Document & { modelContext?: Context }).modelContext;
    if (!context?.registerTool) return;
    const lifecycle = new AbortController();
    const register = async () => {
      await context.registerTool({
        name: 'get_exam_analysis_summary',
        title: '시험지 분석 요약 조회',
        description: '현재 화면의 파일 이름, 문항 수, 성취기준 수와 자동 검토 항목 수를 조회합니다. 정확도는 아닙니다.',
        inputSchema: { type: 'object', properties: {}, additionalProperties: false },
        annotations: { readOnlyHint: true, untrustedContentHint: true },
        execute: () => ({ fileName, questionCount: checkedQuestions.length, standardCount: new Set(checkedQuestions.map((q) => q.standardCode).filter(Boolean)).size, reviewQuestionCount: checkedQuestions.filter(q=>q.validationFlags?.length).length }),
      }, { signal: lifecycle.signal });
      await context.registerTool({
        name: 'select_exam_question',
        title: '검토할 문항 선택',
        description: '문항 번호를 선택해 같은 문항을 화면의 검토 패널에 표시합니다.',
        inputSchema: { type: 'object', properties: { questionNumber: { type: 'integer', minimum: 1 } }, required: ['questionNumber'], additionalProperties: false },
        annotations: { readOnlyHint: false, untrustedContentHint: false },
        execute: (input: unknown) => {
          const number = Number((input as { questionNumber?: number }).questionNumber);
          const index = questionData.findIndex((question) => question.number === number);
          if (index < 0) throw new Error('해당 문항 번호가 없습니다.');
          resetReviewView();
          setSelected(index);
          return { selectedQuestion: number };
        },
      }, { signal: lifecycle.signal });
    };
    void register().catch(() => undefined);
    return () => lifecycle.abort();
  }, [fileName, questionData, checkedQuestions]);

  async function handleFile(file: File) {
    if (operationRef.current || recognizingQuestion !== null || savingBank) return;
    if (/\.hwp$/i.test(file.name)) { setError('HWP는 HWPX와 다른 파일 형식입니다. 한글에서 ‘다른 이름으로 저장 → HWPX’로 변환해 주세요. 확장자만 바꾸면 열리지 않습니다.'); return; }
    if (!/\.(pdf|hwpx)$/i.test(file.name)) { setError('시험지는 PDF 또는 HWPX 파일을 선택해 주세요.'); return; }
    if (file.size > 64 * 1024 * 1024) { setError('시험지 파일은 64MB 이하로 나누어 선택하세요.'); return; }
    fileOperation.current++;
    operationRef.current = true;
    setStatus('analyzing'); setAnalysisProgress(0); setAnalysisState(null);
    setError(''); setLoadingFileName(file.name); setVisionProgress(`${file.name} 불러오는 중`);
    try {
      const result = await runExamAnalysis(file, (progress) => {
        setAnalysisState(progress); setAnalysisProgress(progress.percent); setVisionProgress(progress.detail);
      });
      setPageCount(result.pageCount); setSourcePages(result.sourcePages); setStandards(result.catalog);
      setSourcePdf(/\.pdf$/i.test(file.name) ? file : null);
      setWorkspace({ questions: result.questions, conflicts: [], recognitionNotice: '' });
      setFileName(file.name); setQualityWarning(result.qualityWarning); setHwpxNotices(result.extractionNotices); setIsDemo(false);
      setSelected(0); resetReviewView(); setEditingCapture(null);
      setVisionError(''); setBankMessage(''); setAnswerMessage(''); setBatchProgress(null);
      setVisionProgress(''); setStatus('ready');
      void getVisionStatus().then(applyVisionStatus).catch(() => undefined);
    } catch (reason) {
      const message = reason instanceof Error ? reason.message : '파일 분석 중 오류가 발생했습니다.';
      setError(`${file.name} 열기 실패 · ${message} 기존 작업을 유지했습니다.`);
      setVisionProgress(''); setStatus('ready');
    } finally { setLoadingFileName(''); operationRef.current = false; }
  }

  async function linkOriginalFigures(file: File) {
    if (busy || operationRef.current) return;
    if (!/\.pdf$/i.test(file.name) || file.size > 64 * 1024 * 1024) {
      setError('64MB 이하의 원본 PDF를 선택해 주세요.');
      return;
    }
    operationRef.current = true;
    setStatus('analyzing'); setLoadingFileName(file.name); setError('');
    try {
      const result = await runExamAnalysis(file, progress => {
        setAnalysisState(progress); setAnalysisProgress(progress.percent);
      });
      const {questions, linked} = relinkPdfFigures(questionData, sourcePages, result.questions, result.sourcePages);
      setWorkspace(current => ({...current, questions, recognitionNotice: linked
        ? `기존 검토에 그림 ${linked}개를 연결했습니다. 검토 JSON을 저장하면 그림도 함께 보관됩니다.`
        : '원문에서 위치와 설명이 일치하는 그림을 찾지 못했습니다. 문항 원문 캡처를 확인해 주세요.'}));
      setSourcePdf(file);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '원본 PDF의 그림을 연결하지 못했습니다.');
    } finally {
      setStatus('ready'); setLoadingFileName(''); operationRef.current = false;
    }
  }

  async function saveCurrentToBank() {
    if (operationRef.current || status !== 'ready' || recognizingQuestion !== null || savingBank || isDemo) return;
    setSavingBank(true); setBankMessage('');
    try {
      const result = await saveToQuestionBank(fileName, checkedQuestions, sourcePages);
      setBankMessage(`${result.saved}문항을 내 문제함에 ${result.updated ? '업데이트' : '저장'}했습니다. 다른 파일의 문항과 함께 선택해 내보낼 수 있습니다.`);
    } catch (reason) { setBankMessage(reason instanceof Error ? reason.message : '문제함에 저장하지 못했습니다.'); }
    finally { setSavingBank(false); }
  }

  function updateSelectedText(text: string) {
    setQuestionData((current) => current.map((question, index) => index === selected ? { ...question, text, assessmentText:undefined, mappingReason:undefined, validationFlags:undefined, textEdited:true, visionEnhanced: false } : question));
  }

  function updateSelectedAnswer(answer: string) {
    setQuestionData(current => current.map((question, index) => index === selected ? { ...question, answer: answer || undefined, answerSource: answer ? '직접 입력' : undefined } : question));
  }

  function applyAnswers(updates: AnswerUpdate[]) {
    const byNumber = new Map(updates.map(update => [update.number, update]));
    setQuestionData(current => current.map(question => {
      const update = byNumber.get(question.number);
      return update ? { ...question, answer: update.answer, answerSource: update.answerSource } : question;
    }));
    setAnswerMessage(`${updates.length}문항에 정답을 반영했습니다. 검토 JSON 또는 내 문제함에 저장해 보관하세요.`);
    setAnswerOpen(false);
  }

  async function applyReview(review: ParsedReview, pdf: File | null, index: number, fromDraft: boolean): Promise<DraftWork> {
    const catalog = standards.length ? standards : await loadAchievementStandards();
    const questions = review.questions.map(question => {
      const classified = classifyQuestion(question, catalog);
      if (fromDraft) return { ...classified, standardCode:question.standardCode, standard:question.standard, confidence:question.confidence, domain:question.domain };
      // A saved course with no chosen code is a valid review state, even when
      // the current classifier can offer new candidates for that course.
      if (question.selectedSubjectKey && !question.standardCode) return {
        ...classified, standardCode:'', standard:'성취기준을 선택해 주세요.', confidence:0,
        mappingReason:undefined,
      };
      if (classified.manualStandardCode) return classified;
      const chosen = classified.standardCandidates?.find(candidate => candidate.code === question.standardCode);
      if (chosen) return { ...classified, standardCode:chosen.code, standard:chosen.standard, confidence:chosen.confidence, domain:chosen.domain };
      if (question.selectedSubjectKey && question.standardCode) {
        return chooseQuestionStandard(classified, catalog, question.standardCode) ?? classified;
      }
      return classified;
    });
    const selectedIndex = Math.max(0, Math.min(index, questions.length - 1));
    setWorkspace({ questions, conflicts: [], recognitionNotice: '' });
    setStandards(catalog); setSourcePages(review.sourcePages); setFileName(review.fileName);
    setSourcePdf(pdf); setPageCount(review.sourcePages.length); setSelected(selectedIndex);
    resetReviewView(); setIsDemo(false); setQualityWarning(''); setHwpxNotices([]); setStatus('ready');
    setEditingCapture(null); setVisionError(''); setBankMessage(''); setBatchProgress(null); setAnswerMessage('');
    if (fromDraft) requestAnimationFrame(() => {
      const target = document.getElementById(wideReview ? `question-select-${selectedIndex}` : 'question-inspector');
      target?.focus({ preventScroll:true });
      target?.scrollIntoView({ block:'start' });
    });
    return { fileName:review.fileName, questions, sourcePages:review.sourcePages, sourcePdf:pdf, selected:selectedIndex };
  }

  async function resumeLocalDraft(review: ParsedReview, pdf: File | null, index: number) {
    if (operationRef.current || busy) throw new Error('현재 작업이 끝나면 저장된 작업을 열 수 있습니다.');
    operationRef.current = true;
    try { return await applyReview(review, pdf, index, true); }
    finally { operationRef.current = false; }
  }

  async function handleReviewFile(file: File) {
    if (operationRef.current || recognizingQuestion !== null || savingBank) return;
    if (file.size > MAX_REVIEW_FILE_BYTES) { setError('검토 파일은 80MB 이하만 열 수 있습니다.'); return; }
    fileOperation.current++;
    operationRef.current = true; setAnalysisState(null); setAnalysisProgress(0);
    setStatus('analyzing'); setError(''); setLoadingFileName(file.name); setVisionProgress('저장한 캡처 범위를 불러오는 중');
    try {
      const review = await parseReview(await file.text());
      await applyReview(review, null, 0, false);
    } catch (reason) {
      const message = reason instanceof Error ? reason.message : '검토 파일을 열지 못했습니다.';
      setError(`${file.name} 열기 실패 · ${message} 기존 작업을 유지했습니다.`); setStatus('ready');
    }
    finally { setLoadingFileName(''); setVisionProgress(''); operationRef.current = false; }
  }

  function saveCaptureEdits(captures: QuestionCapture[]) {
    setQuestionData((questions) => questions.map((question, index) => index === editingCapture ? { ...question, questionCaptures: captures, type: question.type.replace(/\d+쪽/, `${captures[0].page}쪽`), sourcePageImage: sourcePages[captures[0].page - 1], captureReviewed: true, captureWarning: undefined, visualChoices:undefined, analysisWarning:question.visualChoices?.length?'캡처 범위를 변경했습니다. 그림 선택지는 수정된 문항 전체 캡처를 기준으로 확인하세요.':question.analysisWarning, visionEnhanced: false } : question));
    setEditingCapture(null);
  }

  function saveReviewFile() {
    try {
      try { downloadReview(fileName, checkedQuestions, sourcePages); }
      catch (reason) {
        if (!(reason instanceof ReviewSizeError)) throw reason;
        if (!window.confirm('고화질 캡처를 포함하면 검토 파일이 80MB를 넘습니다. 편집 내용, 페이지 미리보기와 캡처 좌표만 저장할까요? 고화질 이미지는 내보내기에서 ZIP으로 따로 받을 수 있습니다.')) return;
        downloadReview(fileName, checkedQuestions, sourcePages, { includeCaptureImages: false });
      }
    } catch (reason) { setError(reason instanceof Error ? reason.message : '검토 JSON을 저장하지 못했습니다.'); }
  }

  function updateSelectedStandard(code: string, courseKey?: string) {
    setQuestionData(current => current.map((question, index) =>
      index === selected ? chooseQuestionStandard(question, standards, code, courseKey) ?? question : question));
  }

  function updateSelectedSubject(subjectKey: string) {
    setQuestionData((current) => current.map((question, index) => index === selected ? classifyQuestion(question, standards, subjectKey) : question));
  }

  function refreshSelectedCandidates() {
    setQuestionData((current) => current.map((question, index) => index === selected ? classifyQuestion(question, standards) : question));
  }

  async function recognizeSelectedQuestion() {
    const question = questionData[selected];
    if (!question?.questionCaptures?.length || operationRef.current || recognizingQuestion !== null || savingBank || status === 'analyzing') return;
    operationRef.current = true;
    setRecognizingQuestion(question.number);
    setVisionError('');
    try {
      const connection = await getVisionStatus();
      applyVisionStatus(connection);
      if (!connection.available) throw new Error(connection.desktop || connection.local ? '먼저 API 연결을 설정해 주세요. 기본 분석과 성취기준 추천은 API 없이 사용할 수 있습니다.' : '로컬 .env.local에 OPENAI_API_KEY를 설정한 뒤 개발 서버를 다시 시작해 주세요.');
      const message = [
        `${questionLabel(question)} 문항의 캡처 이미지와 추출문을 ${connection.providerLabel || '연결된 AI 공급자'}에 전송하여 판독할까요?`,
        '해당 문항에 연결된 공통 지문도 포함될 수 있습니다. API 요금이 발생할 수 있으며 판독 결과로 현재 내용을 갱신합니다.',
        '미공개 시험지·개인정보 등 외부 반출 금지 자료라면 취소하세요. API 키를 로컬에 저장해도 판독 자료는 선택한 공급자 또는 설정한 서버로 전송됩니다.',
        ...(question.textEdited ? ['직접 편집한 내용이 있습니다. 계속하기 전에 검토 파일 저장을 권장합니다.'] : []),
      ].join('\n\n');
      if (!window.confirm(message)) return;
      const result = await enhanceQuestionsWithVision([question]);
      if (result.failures.length) throw new Error(result.failures[0]);
      if (result.warnings.length) setVisionError(result.warnings.join(' '));
      const catalog = standards.length ? standards : await loadAchievementStandards();
      setStandards(catalog);
      const enhanced = classifyQuestion(result.questions[0], catalog);
      setFailedNumbers(previous => previous.filter(number => number !== question.number));
      setUnrequestedNumbers(previous => previous.filter(number => number !== question.number));
      setWorkspace(current => receiveRecognition(current, [{ source: question, question: enhanced }], `${questionLabel(question)} API 판독 완료`));
      void getVisionStatus().then(applyVisionStatus).catch(() => undefined);
    } catch (reason) {
      setVisionError(reason instanceof Error ? reason.message : '선택 문항의 API 판독을 완료하지 못했습니다.');
    } finally {
      setRecognizingQuestion(null);
      operationRef.current = false;
    }
  }

  async function runBatch(numbers?: number[]) {
    if (operationRef.current || busy || isDemo || !questionData.length || status !== 'ready') return;
    const snapshot = numbers ? recognitionSelection(questionData, numbers) : questionData;
    if (!snapshot.length) return;
    const scope = numbers ? '선택' : '전체';
    const labels = recognitionLabels(questionData);
    operationRef.current = true;
    setBatchLabel(scope);
    setBatchRunning(true); setBatchStopping(false); batchStopRef.current = false;
    setVisionError(''); setBatchProgress(null);
    try {
      const missing = snapshot.filter(question => !question.questionCaptures?.length);
      if (missing.length) throw new Error(`${missing.map(questionLabel).join(', ')}의 문항 캡처가 없습니다. 먼저 캡처 범위를 지정하세요.`);
      if (snapshot.length > 200) throw new Error('API 판독은 200문항 이하로 나누어 실행하세요.');
      const connection = await getVisionStatus();
      applyVisionStatus(connection);
      if (!connection.available) throw new Error('먼저 API 연결을 설정해 주세요. 기본 분석과 성취기준 추천은 API 없이 사용할 수 있습니다.');
      const edited = snapshot.filter(question => question.textEdited).length;
      if (!window.confirm([
        `현재 시험지 ${scope} ${snapshot.length}문항의 캡처 이미지와 추출문을 ${connection.providerLabel || '연결된 AI 공급자'}에 전송하여 판독할까요?`,
        `전송 대상 · ${snapshot.map(q => labels.get(q.number)).join(', ')}`,
        `문항마다 순서대로 요청하며 최대 ${snapshot.length}회의 API 판독 비용이 발생할 수 있습니다. 연결된 공통 지문도 포함될 수 있습니다. 이미 판독한 문항도 다시 요청합니다.`,
        '미공개 시험지·개인정보 등 외부 반출 금지 자료라면 취소하세요. API 키를 로컬에 저장해도 판독 자료는 선택한 공급자 또는 설정한 서버로 전송됩니다.',
        '진행 중 중단하면 현재 요청까지만 마칩니다. 이미 전송된 요청에는 비용이 발생할 수 있습니다. 완료된 결과는 유지하고, 실패하면 다음 요청을 멈춥니다.',
        ...(edited ? [`직접 편집한 문항이 ${edited}개 있습니다. 결과로 갱신하기 전에 검토 저장으로 백업하는 것을 권장합니다.`] : []),
      ].join('\n\n'))) return;
      const catalog = standards.length ? standards : await loadAchievementStandards();
      setStandards(catalog);
      const result = await recognizeQuestionBatch(snapshot, {
        recognize: enhanceQuestionsWithVision,
        shouldStop: () => batchStopRef.current,
        onProgress: progress => { setBatchProgress(progress); setRecognizingQuestion(progress.current); },
      });
      const updates = result.updates.map(({ source, question }) => ({ source, question: classifyQuestion(question, catalog) }));
      const attemptedNumbers = new Set(snapshot.slice(0, result.attempted).map(q => q.number));
      // A retry replaces only the attempted items. Keep previously unrequested
      // items available until they actually run or the teacher changes exam.
      setFailedNumbers(previous => Array.from(new Set([...previous.filter(n => !attemptedNumbers.has(n)), ...result.failedNumbers])));
      setUnrequestedNumbers(previous => Array.from(new Set([...previous.filter(n => !attemptedNumbers.has(n)), ...result.unrequestedNumbers])));
      const remaining = result.total - result.attempted;
      const summary = `${scope} API 판독 ${result.stopped ? '중단' : result.failures.length ? '오류로 중단' : '처리 완료'} · 응답 완료 ${result.completed}/${result.total}문항 · 실패 ${result.failures.length}문항 · 미요청 ${remaining}문항`;
      setWorkspace(current => receiveRecognition(current, updates, summary));
      if (result.failures.length || result.warnings.length) setVisionError([...result.failures, ...result.warnings].join(' '));
      void getVisionStatus().then(applyVisionStatus).catch(() => undefined);
    } catch (reason) {
      setVisionError(reason instanceof Error ? reason.message : '문항 API 판독을 완료하지 못했습니다.');
    } finally {
      setBatchRunning(false); setRecognizingQuestion(null); setBatchStopping(false); operationRef.current = false;
    }
  }

  function splitSelectedQuestion(position: number) {
    const question = questionData[selected];
    if (operationRef.current || !question || question.sourceFormat === 'hwpx' || position < 8 || position > question.text.length - 8) return;
    if (questionData.length >= 200) { setError('PDF는 최대 200문항까지 나눌 수 있습니다.'); return; }
    let parts: [AnalyzedQuestion, AnalyzedQuestion];
    try { parts = splitPdfQuestion(question, position, questionData); }
    catch (reason) { setError(reason instanceof Error ? reason.message : '문항을 나눌 수 없습니다.'); return; }
    const [first, second] = parts.map(part => classifyQuestion(part, standards));
    setQuestionData((current) => [...current.slice(0, selected), first, second, ...current.slice(selected + 1)]);
    setFailedNumbers([]); setUnrequestedNumbers([]);
    setSelected(selected + 1);
  }

  function mergeWithPrevious() {
    if (operationRef.current || selected === 0) return;
    const previous = questionData[selected - 1];
    const current = questionData[selected];
    const questionCaptures = [...(previous.questionCaptures ?? []), ...(current.questionCaptures ?? [])].filter((capture, index, all) => all.findIndex((item) => item.image === capture.image) === index);
    let content: ReturnType<typeof mergePdfQuestionContent>;
    try { content = mergePdfQuestionContent(previous, current); }
    catch (reason) { setError(reason instanceof Error ? reason.message : '문항을 합칠 수 없습니다.'); return; }
    const merged = classifyQuestion({ ...previous, ...content, assessmentText: undefined, questionCaptures, captureReviewed: false, captureWarning: previous.captureWarning ?? current.captureWarning, textEdited:true, visualChoices:undefined, analysisWarning:undefined, figureImage: undefined, visionEnhanced: false, type: previous.type.replace('자동 추출', '수동 병합') }, standards);
    setQuestionData((items) => [...items.slice(0, selected - 1), merged, ...items.slice(selected + 1)]);
    setFailedNumbers([]); setUnrequestedNumbers([]);
    setSelected(selected - 1);
  }

  const standardGroups = useMemo(() => {
    const groups = new Map<string, number[]>();
    questionData.forEach((question, index) => {
      const code = question.standardCode || '해당 없음';
      const indices = groups.get(code);
      if (indices) indices.push(index);
      else groups.set(code, [index]);
    });
    return groups;
  }, [questionData]);
  const standardCount = standardGroups.size - Number(standardGroups.has('해당 없음'));
  const opening = isDemo && status !== 'analyzing';
  const allIndices = checkedQuestions.map((_, index) => index);
  const flagged = allIndices.filter(index => checkedQuestions[index].validationFlags?.length);
  const flaggedIndices = flagged.filter(index => hasWarning(checkedQuestions[index], warningsOnly ? warningFilter : 'all'));
  const needsReview = flagged.length;
  const noFlags = checkedQuestions.length - needsReview;
  // Keep an edited row mounted when its last warning clears, until the teacher moves on.
  const visibleIndices = warningsOnly ? allIndices.filter(index => index === selected || hasWarning(checkedQuestions[index], warningFilter)) : allIndices;
  const position = visibleIndices.indexOf(selected);
  const activeStep = exportOpen ? 2 : status === 'analyzing' || isDemo || !questionData.length ? 0 : 1;
  const nextFlagged = flaggedIndices.find(index => index > selected) ?? flaggedIndices[0];

  function openQuestion(index: number, revealRow = false, focusStandard = false) {
    setSelected(index);
    setInlineOpen(true);
    requestAnimationFrame(() => {
      if (focusStandard) {
        const standardSelect = document.getElementById('question-standard');
        standardSelect?.focus({ preventScroll: true });
        standardSelect?.scrollIntoView({ block: 'center' });
      } else if (!wideReview) {
        const inspector = document.getElementById('question-inspector');
        inspector?.focus({ preventScroll: true });
        inspector?.scrollIntoView({ block: 'start' });
      } else if (revealRow) {
        document.getElementById(`question-select-${index}`)?.focus();
      }
    });
  }

  function closeInlineInspector() {
    setInlineOpen(false);
    requestAnimationFrame(() => {
      const trigger = document.getElementById(`question-select-${selected}`);
      trigger?.focus({ preventScroll: true });
      trigger?.scrollIntoView({ block: 'center' });
    });
  }

  function toggleWarnings() {
    setReviewTab('questions');
    setWarningFilter('all');
    setWarningsOnly(!warningsOnly);
    if (!warningsOnly && needsReview && !flaggedIndices.includes(selected)) setSelected(flaggedIndices[0]);
  }

  function filterByWarning(kind: ReviewWarningKind | 'all') {
    setWarningFilter(kind);
    const first = flagged.find(index => hasWarning(checkedQuestions[index], kind));
    if (first !== undefined && !hasWarning(checkedQuestions[selected], kind)) setSelected(first);
  }

  const currentQuestion = checkedQuestions[selected];
  const inspector = currentQuestion && (
    <QuestionInspector key={`${fileName}-${selected}`}
      question={currentQuestion}
      catalog={standards}
      canEditBoundary={!busy}
      canMerge={selected > 0}
      recognizing={recognizingQuestion === currentQuestion.number}
      canRecognize={!busy && Boolean(currentQuestion.questionCaptures?.length)}
      canEditCapture={!busy && sourcePages.length > 0}
      onEditCapture={() => setEditingCapture(selected)}
      onTextChange={updateSelectedText}
      onAnswerChange={updateSelectedAnswer}
      onStandardChange={updateSelectedStandard}
      onSubjectChange={updateSelectedSubject}
      onRefresh={refreshSelectedCandidates}
      onRecognize={() => void recognizeSelectedQuestion()}
      onSplit={splitSelectedQuestion}
      onMerge={mergeWithPrevious}
      onCloseInline={wideReview ? undefined : closeInlineInspector}
      onNextFlagged={nextFlagged !== undefined && nextFlagged !== selected ? () => openQuestion(nextFlagged, true) : undefined}
    />
  );

  return (
    <main className="desk-shell">
      <a className="desk-skip" href={opening || status === 'analyzing' ? '#file-heading' : '#review-navigation'}>
        {opening || status === 'analyzing' ? '파일 영역으로 바로가기' : '문항 검토로 바로가기'}
      </a>
      <aside className="desk-rail" aria-label="문항맵 작업 탐색">
        <div className="desk-brand">
          <span className="desk-brand-mark" aria-hidden="true"><BookOpen /></span>
          <span className="desk-brand-name">문항맵</span>
        </div>
        <nav className="desk-nav" aria-label="작업 공간">
          <a className="desk-nav-link" href="#file-heading" aria-current="page" title="시험지 작업실"><FileText /><span>시험지 작업실</span></a>
          <Button variant="ghost" title="내 문제함" disabled={busy} onClick={() => setBankOpen(true)}><FolderOpen /><span>내 문제함</span></Button>
        </nav>
        <div className="desk-tools">
          <span className="desk-version-control" title="버전 확인"><VersionCheck current={version} autoCheck={localMode} /></span>
          <Dialog>
            <DialogTrigger render={<Button variant="ghost" aria-label="도움말" title="도움말" />}><CircleHelp /><span>도움말</span></DialogTrigger>
            <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-md" showCloseButton={false}>
              <DialogTitle>문항맵 사용법</DialogTitle>
              <DialogDescription>시험지 한 부를 불러와 검토하고 수업 자료로 저장하는 순서입니다.</DialogDescription>
              <ol className="list-decimal space-y-3 pl-5 leading-6">
                <li><strong>시험지 불러오기.</strong> PDF나 HWPX를 선택하세요. 첫 분석은 내 컴퓨터에서 진행합니다.</li>
                <li><strong>문항 검토.</strong> 문항 번호를 눌러 본문·정답·성취기준을 고칩니다. ‘확인 필요만 보기’를 누르면 경고가 있는 문항부터 확인할 수 있습니다.</li>
                <li><strong>저장 및 내보내기.</strong> 이어서 편집하려면 ‘검토 JSON 저장’을, 여러 시험지의 문항을 모으려면 ‘문제함에 저장’을 누르세요. ‘내보내기’에서 문서나 캡처 이미지를 받습니다.</li>
              </ol>
              <DialogClose render={<Button variant="outline" />}>닫기</DialogClose>
            </DialogContent>
          </Dialog>
        </div>
        <span className="desk-version" aria-label={`앱 버전 ${version}`}>v{version}</span>
      </aside>
      <div className="desk-content">
        <header className="desk-top">
          <ol aria-label="작업 단계" className="desk-steps">
            {['파일 불러오기', '문항 검토', '내보내기'].map((step, index) => (
              <li key={step} aria-current={index === activeStep ? 'step' : undefined}>
                <span aria-hidden="true">{index < activeStep ? <Check /> : index + 1}</span>{step}
              </li>
            ))}
          </ol>
          <div className="desk-resources">
            <a href="https://dorms.school" target="_blank" rel="noopener noreferrer">AI 교사 커뮤니티 DoRms <ArrowUpRight aria-hidden="true" /></a>
            <SupportReport version={version} fileName={fileName} questions={checkedQuestions} sourcePages={sourcePages} busy={busy} />
          </div>
        </header>
        <div className="desk-inner">
        <div id="document-security-warning" role="note" aria-labelledby="document-security-title" className="desk-document-note">
          <ShieldAlert aria-hidden="true" className="mt-0.5 size-5 shrink-0" />
          <div className="desk-note-copy">
            <h2 id="document-security-title" className="font-bold">외부 반출 금지 문서를 넣지 마세요</h2>
            <p>{opening ? 'API 판독 시 문항 캡처와 추출문(공통 지문 포함)이 선택한 AI 공급자 또는 설정한 서버로 전송됩니다.' : 'API 판독 시 문항과 지문이 외부로 전송됩니다.'}</p>
            <details className="desk-note-details">
              <summary className="w-fit cursor-pointer font-medium underline underline-offset-2">사용할 수 있는 자료와 전송 범위</summary>
              <p className="mt-1">{!opening && 'API 판독 시 문항 캡처와 추출문(공통 지문 포함)이 선택한 AI 공급자 또는 설정한 서버로 전송됩니다. '}미공개 시험지·출제 중 문항·개인정보·기관 기밀 등 외부 전송이 금지된 자료는 사용하지 마세요. 최초 PDF 분석은 로컬 처리이며, HWPX 분석과 정답 연결도 내 컴퓨터에서 진행합니다. API는 개별·전체 판독을 직접 실행하고 확인할 때 전송합니다. 문항맵은 반출 금지 여부를 자동 판별하지 않습니다.</p>
            </details>
          </div>
        </div>
        </div>

      <section aria-labelledby="file-heading" className="desk-inner desk-workspace">
        <input ref={inputRef} aria-label="PDF 또는 HWPX 시험지 선택" disabled={busy} type="file" accept=".pdf,.hwpx,application/pdf" className="hidden" onClick={event => { event.currentTarget.value = ''; }} onChange={event => event.target.files?.[0] && void handleFile(event.target.files[0])} />
        <input ref={figurePdfRef} aria-label="그림을 연결할 원본 PDF 선택" disabled={busy} type="file" accept="application/pdf,.pdf" className="hidden" onClick={event => { event.currentTarget.value = ''; }} onChange={event => event.target.files?.[0] && void linkOriginalFigures(event.target.files[0])} />
        <input ref={reviewInputRef} aria-label="검토 파일 선택" disabled={busy} type="file" accept=".json,application/json" className="hidden" onClick={event => { event.currentTarget.value = ''; }} onChange={event => event.target.files?.[0] && void handleReviewFile(event.target.files[0])} />
        <div className={`desk-file ${opening ? 'desk-file-opening' : ''}`}>
          <div className="desk-file-main">
            <div className="desk-file-info">
              <span className="desk-file-symbol" aria-hidden="true"><FileText /></span>
              <div className="min-w-0">
                <h1 id="file-heading" tabIndex={-1}>{opening ? '시험지 작업실' : loadingFileName || fileName}</h1>
                <p>{opening ? 'PDF·HWPX 시험지에서 문항을 추출하고 성취기준에 연결하세요.' : status === 'analyzing' ? '내 컴퓨터에서 시험지를 분석하고 있습니다.' : [isHwpx ? 'HWPX' : pageCount ? `${pageCount}쪽` : '', `문항 ${questionData.length}개`, `성취기준 ${standardCount}개`, '2022 개정 교육과정'].filter(Boolean).join(' · ')}</p>
              </div>
              {!opening && status !== 'analyzing' && questionData.length > 0 && <a className="desk-review-jump" href="#review-navigation">문항 검토로 이동 <ArrowRight aria-hidden="true" /></a>}
            </div>
            <div className="desk-file-actions">
              <Button className="desk-upload" disabled={busy} onClick={() => inputRef.current?.click()}><Upload />{isDemo ? '내 시험지 불러오기' : 'PDF·HWPX 불러오기'}</Button>
              {!isDemo && !sourcePdf && questionData.some(hasLegacyFigure) && <Button variant="outline" disabled={busy} onClick={() => figurePdfRef.current?.click()}>원본 PDF에서 그림 연결</Button>}
              <Button className="desk-open-review" variant="outline" disabled={busy} onClick={() => reviewInputRef.current?.click()}><FileUp />검토 파일 열기</Button>
            </div>
          </div>
          <div className="desk-file-status">
            <span className="desk-local-badge">첫 분석은 로컬 · 자동 API 판독 꺼짐</span>
            <span className="flex items-center gap-2"><span aria-hidden="true" className={`size-2 rounded-full ${visionAvailable ? 'bg-emerald-600' : 'bg-stone-500'}`} />선택 문항 API {visionAvailable ? '연결됨 · 대기' : '미연결'}</span>
            {visionAvailable && <span className="max-w-full break-all">{[visionProvider || 'AI API', visionKeyHint || '서버 키', visionModel].filter(Boolean).join(' · ')}</span>}
            {visionAvailable && visionUsage && <span>토큰 {formatCompact(visionUsage.inputTokens + visionUsage.outputTokens)} · 앱 추정 ${visionUsage.estimatedUsd.toFixed(4)}{visionRemaining !== null ? ` · 잔액 $${visionRemaining.toFixed(4)}` : ''}</span>}
            {(desktopMode || localMode) && <Button size="sm" variant="ghost" disabled={busy} onClick={() => void openApiConnectionSettings()} className="desk-api"><SlidersHorizontal />API 연결 {visionAvailable ? '변경·사용량 보기' : '설정'}</Button>}
            {localMode && <div className="desk-draft"><LocalDraft work={draftWork} busy={busy} fileOperation={fileOperation} onRestore={resumeLocalDraft} /></div>}
          </div>
        </div>

        <div className="review-workbench mt-4 min-w-0">
          <div className="flex min-w-0 flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
              <div className="min-w-0 flex-1 basis-72">
                <div className="flex items-center gap-2 text-xs font-semibold text-muted-foreground">{status === 'analyzing' ? <LoaderCircle className="size-4 animate-spin" /> : <ScanSearch className="size-4" />} {status === 'analyzing' ? (visionProgress || `문항을 찾는 중 · ${analysisProgress}%`) : isDemo ? '예시 분석 결과' : '시험지 분석 완료'}</div>
                <h2 className="mt-1 text-2xl font-bold tracking-tight text-foreground sm:text-[1.8rem]">{status === 'analyzing' ? 'API 없이 문항을 분석하고 있습니다' : '문항과 성취기준을 확인하세요'}</h2>
                {!isDemo && questionData.some(question => question.examSubject) && <p className="mt-1 text-sm text-muted-foreground">시험지 과목 · {[...new Set(questionData.map(question => question.examSubject?.label).filter(Boolean))].join(' · ')}</p>}
                {error && <p role="alert" className="mt-2 max-w-2xl text-sm font-medium leading-6 text-destructive">{error}</p>}
                {qualityWarning && <output className="mt-2 block max-w-2xl rounded-lg bg-amber-50 px-3 py-2 text-sm font-medium leading-6 text-amber-800">{qualityWarning}</output>}
                {visionError && <p role="alert" className="mt-2 max-w-2xl rounded-lg bg-red-50 px-3 py-2 text-sm font-medium leading-6 text-red-700">{visionError}</p>}
                {(batchRunning || workspace.recognitionNotice) && <div className="mt-2 max-w-2xl rounded-lg border bg-muted/40 p-3">
                  <output aria-live="polite" className="block text-sm font-medium">{batchRunning
                    ? batchProgress ? `${batchLabel} API 판독 · 응답 완료 ${batchProgress.completed}/${batchProgress.total}문항${batchProgress.current !== null ? ` · ${questionLabel(questionData.find(item => item.number === batchProgress.current) ?? { number: batchProgress.current })} 요청 중` : ''}${batchStopping ? ' · 현재 문항 후 중단 대기' : ''}` : batchLabel + ' API 판독 준비 중'
                    : workspace.recognitionNotice}</output>
                  {!batchRunning && failedNumbers.length > 0 && <Button size="sm" variant="outline" className="mt-2 mr-2" disabled={busy} onClick={() => void runBatch(failedNumbers)}>실패 문항만 재시도 ({failedNumbers.length})</Button>}
                  {!batchRunning && unrequestedNumbers.length > 0 && <Button size="sm" variant="outline" className="mt-2" disabled={busy} onClick={() => setRecognitionPicker(unrequestedNumbers)}>미요청 문항 선택 ({unrequestedNumbers.length})</Button>}
                  {batchRunning && batchProgress && <Button size="sm" variant="outline" className="mt-2" disabled={batchStopping} onClick={() => { batchStopRef.current = true; setBatchStopping(true); }}>현재 문항 후 중단</Button>}
                </div>}
                {workspace.conflicts.map(conflict => {
                  const current = questionData.find(item => item.number === conflict.source.number);
                  if (!current) return null;
                  return <details key={current.number} className="mt-2 max-w-2xl rounded-lg border p-3 text-sm">
                    <summary className="cursor-pointer font-semibold">{questionLabel(current)} · 수정한 본문과 API 판독본 비교</summary>
                    <div className="mt-3 grid gap-3 sm:grid-cols-2">
                      <div><strong>현재 수정본</strong><p className="max-h-56 overflow-auto whitespace-pre-wrap break-words">{current.text}</p></div>
                      <div><strong>API 판독본</strong><p className="max-h-56 overflow-auto whitespace-pre-wrap break-words">{conflict.question.text}</p></div>
                    </div>
                    <div className="mt-3 flex flex-wrap gap-2">
                      <Button variant="outline" size="sm" onClick={() => setWorkspace(value => resolveRecognition(value, conflict, false))}>직접 수정본 유지</Button>
                      <Button size="sm" onClick={() => setWorkspace(value => resolveRecognition(value, conflict, true))}>API 판독본 적용</Button>
                    </div>
                  </details>;
                })}
                {bankMessage && <output className="mt-2 block max-w-2xl whitespace-pre-wrap break-words text-sm leading-6 text-primary">{bankMessage}</output>}
                {answerMessage && <output aria-live="polite" className="mt-2 block text-sm text-primary">{answerMessage}</output>}
                {isHwpx && status !== 'analyzing' && <details key={fileName} className="mt-2 max-w-2xl text-sm leading-6 text-muted-foreground">
                  <summary className="w-fit cursor-pointer rounded font-medium text-primary">HWPX 추출 안내 · 페이지 캡처는 PDF에서</summary>
                  {hwpxNotices.length > 0 ? <ul className="mt-1 list-disc pl-5">{hwpxNotices.map(notice => <li key={notice}>{notice}</li>)}</ul>
                    : <p className="mt-1">원본 쪽수와 배치를 확인하거나 API로 문항 이미지를 판독하려면 PDF를 열어 주세요.</p>}
                </details>}
              </div>
              {status !== 'analyzing' && <div className="flex min-w-0 flex-wrap items-center gap-2">
                {!isDemo && <>
                  <Button variant="outline" onClick={saveReviewFile} disabled={busy || !canSaveReview}>검토 JSON 저장</Button>
                  <Button variant="outline" onClick={() => void saveCurrentToBank()} disabled={busy || !canSaveReview || status !== 'ready'}>{savingBank ? <LoaderCircle className="animate-spin" /> : <FolderOpen />}{savingBank ? '문제함 저장 중…' : '문제함에 저장'}</Button>
                </>}
                <Button variant={isDemo ? 'outline' : 'default'} onClick={() => setExportOpen(true)} disabled={busy || !questionData.length}><Download />내보내기</Button>
              </div>}
            </div>
            {!isDemo && status !== 'analyzing' && <div className="flex flex-wrap items-center gap-2">
              <Button size="sm" variant="secondary" disabled={busy || status !== 'ready' || !questionData.length} onClick={() => setAnswerOpen(true)}>정답 파일 연결</Button>
              {!isHwpx && <>
                <Button size="sm" variant="secondary" disabled={busy || !questionData.some(q => q.questionCaptures?.length)} onClick={() => setRecognitionPicker([])}><Sparkles />선택 문항 API 판독</Button>
                <Button size="sm" variant="secondary" disabled={busy || status !== 'ready' || !questionData.length} onClick={() => void runBatch()}>{batchRunning ? <LoaderCircle className="animate-spin" /> : <Sparkles />}{batchRunning && batchLabel === '전체' ? '전체 API 판독 중…' : '전체 문항 API 판독'}</Button>
              </>}
            </div>}

            {status === 'analyzing' ? <AnalysisProgress progress={analysisState} detail={visionProgress} /> : <Tabs value={reviewTab} onValueChange={value => { setReviewTab(String(value)); if (value === 'standards') setWarningsOnly(false); }} className="mt-1">
              <div id="review-navigation" tabIndex={-1} className="review-controls">
                <TabsList className="review-tabs h-auto">
                  <TabsTrigger value="questions" className="px-3"><List /> 문항별 보기</TabsTrigger>
                  <TabsTrigger value="standards" className="px-3"><ListFilter /> 성취기준별 보기</TabsTrigger>
                </TabsList>
                <div className="flex min-w-0 flex-wrap items-center gap-2">
                  {warningsOnly && <NativeSelect aria-label="경고 유형" value={warningFilter} onChange={e => filterByWarning(e.target.value as ReviewWarningKind | 'all')}>
                    <NativeSelectOption value="all">모든 경고 ({needsReview})</NativeSelectOption>
                    {(Object.keys(warningLabels) as ReviewWarningKind[]).map(kind => {
                      const count = flagged.filter(index => hasWarning(checkedQuestions[index], kind)).length;
                      return <NativeSelectOption key={kind} value={kind} disabled={!count}>{warningLabels[kind]} ({count})</NativeSelectOption>;
                    })}
                  </NativeSelect>}
                  <Badge variant="secondary" className="border border-border bg-card text-muted-foreground"><Check aria-hidden="true" />자동 경고 없음 {noFlags}</Badge>
                  <Button size="sm" variant={warningsOnly ? 'default' : 'outline'} disabled={!needsReview && !warningsOnly} aria-pressed={warningsOnly} onClick={toggleWarnings}><ListFilter />확인 필요만 보기 {needsReview}</Button>
                </div>
              </div>

              <TabsContent value="questions" className="min-w-0 pt-2">
                <div className="proof-workspace">
                  <div className="proof-index min-w-0">
                    <div className="review-list-heading flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-baseline gap-2"><h3 className="text-base font-bold">{warningsOnly ? '확인할 문항' : '문항 목록'}</h3><span className="text-xs tabular-nums text-muted-foreground">{visibleIndices.length}개</span></div>
                      <div className="flex items-center gap-1"><Button onClick={() => openQuestion(visibleIndices[position - 1], true)} disabled={position <= 0} variant="ghost" size="icon-sm" aria-label="이전 문항"><ChevronLeft /></Button><span className="px-1 text-xs tabular-nums">{position + 1} / {visibleIndices.length}</span><Button onClick={() => openQuestion(visibleIndices[position + 1], true)} disabled={position < 0 || position >= visibleIndices.length - 1} variant="ghost" size="icon-sm" aria-label="다음 문항"><ChevronRight /></Button></div>
                    </div>
                    {warningsOnly && checkedQuestions[selected] && !hasWarning(checkedQuestions[selected], warningFilter) && <output className="block px-4 py-2 text-sm text-muted-foreground">현재 문항의 경고가 해소되었습니다. 편집을 마칠 때까지 이 문항을 표시합니다.</output>}
                    <div className="proof-index-list">
                      {!questionData.length && (
                        <Empty className="min-h-[360px] border-0">
                          <EmptyHeader>
                            <EmptyMedia variant="icon"><ScanSearch /></EmptyMedia>
                            <EmptyTitle>표시할 문항이 없습니다</EmptyTitle>
                            <EmptyDescription>오류 내용을 확인한 뒤 다른 PDF/HWPX를 선택해 주세요.</EmptyDescription>
                          </EmptyHeader>
                        </Empty>
                      )}
                      {visibleIndices.map(index => {
                        const question = checkedQuestions[index];
                        return <Fragment key={`${question.number}-${index}`}>
                        {/* The number button handles keyboard activation; the article adds a larger pointer target. */}
                        {/* oxlint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-noninteractive-element-interactions */}
                        <article onClick={() => { if (!window.getSelection()?.toString()) openQuestion(index); }} aria-label={`${questionLabel(question)} 추출 문항`} data-selected={selected === index} className="review-paper group">
                          <button type="button" id={`question-select-${index}`} onClick={event => { event.stopPropagation(); openQuestion(index); }} aria-label={`${questionLabel(question)} 문항 정보 보기`} aria-pressed={selected === index} aria-expanded={wideReview ? undefined : selected === index && inlineOpen} aria-controls={selected === index && (wideReview || inlineOpen) ? 'question-inspector' : undefined} className="review-question-number scroll-mt-20 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">{question.sourceQuestionLabel ? '예제' : String(question.sourceQuestionNumber ?? question.number).padStart(2, '0')}</button>
                          <div className="review-question-meta flex flex-wrap items-center gap-x-2 gap-y-1"><span className="text-xs font-medium text-muted-foreground">{question.type}{question.sectionLabel ? ` · ${question.sectionLabel}` : ''}{question.sourceQuestionLabel ? ` · ${question.sourceQuestionLabel}` : ''}</span><Badge variant="outline" className="h-5 border-primary/15 bg-primary/5 text-primary">{question.domain}</Badge>{countUnresolvedGlyphs(question.text) ? <Badge variant="secondary" className="h-5 bg-amber-100 text-amber-900">문자 복원 확인 필요</Badge> : question.visionEnhanced && <Badge variant="secondary" className="h-5 bg-emerald-50 text-emerald-700">수식·그림 인식</Badge>}
                          </div>
                          <div className="review-question-state flex flex-wrap items-center gap-2">
                            {hasWarning(question, 'mapping') && <button type="button" className="rounded text-xs font-semibold text-primary underline underline-offset-2" aria-label={questionLabel(question) + ' 성취기준 경고 확인'} onClick={event => { event.stopPropagation(); openQuestion(index, false, true); }}>성취기준 확인</button>}
                            <span title="코드로 검사한 항목이며 경고가 없어도 원문 대조는 필요합니다" className="review-state" data-warning={!!question.validationFlags?.length}>{question.validationFlags?.length ? <ShieldAlert aria-hidden="true" /> : <Check aria-hidden="true" />}{question.validationFlags?.length ? `검토 ${question.validationFlags.length}건` : '경고 없음'}</span>
                          </div>
                          {/* The preview is keyboard focusable for horizontal scrolling of wide tables and math. */}
                          {/* oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex */}
                          {!wideReview && <section className="review-question-body min-w-0 overflow-x-auto text-[15px] leading-7 focus-visible:outline-2 focus-visible:outline-ring" data-question-preview aria-label={`${questionLabel(question)} 문항 내용`} tabIndex={0}><Suspense fallback={normalizeQuestionText(question.text)}><MathText text={question.text} compact sourceImages={question.sourceImages ?? (question.sourceFormat === 'hwpx' ? [] : undefined)} /></Suspense></section>}
                        </article>
                        {!wideReview && inlineOpen && selected === index && inspector}
                        </Fragment>;
                      })}
                    </div>
                  </div>

                  {wideReview && inspector}
                </div>
              </TabsContent>

              <TabsContent value="standards" className="min-w-0 pt-2">
                <div className="grid gap-3 md:grid-cols-2">
                  {Array.from(standardGroups, ([code, indices]) => {
                    const question = questionData[indices[0]];
                    return <article key={code} className="review-standard-card flex min-w-0 flex-col rounded-lg border bg-card p-4 sm:p-5">
                      <div className="flex flex-wrap items-center justify-between gap-2"><Badge variant="outline" className="font-mono text-primary">{code}</Badge><span className="text-xs text-muted-foreground">연결 문항 {indices.length}개</span></div>
                      <h3 className="mt-3 font-bold">{code === '해당 없음' ? '성취기준 미지정' : question.domain}</h3>
                      {code !== '해당 없음' && <p className="mt-1 text-sm leading-6 text-muted-foreground">{question.standard}</p>}
                      <div className="mt-3 flex flex-wrap gap-2 border-t pt-3">
                        {indices.map(index => <Button key={index} variant="outline" size="sm" aria-label={`${questionLabel(questionData[index])} 검토하기`} onClick={() => { setReviewTab('questions'); setWarningsOnly(false); openQuestion(index, true); }}>{questionLabel(questionData[index])}<ArrowRight /></Button>)}
                      </div>
                    </article>;
                  })}
                </div>
              </TabsContent>
            </Tabs>}
          </div>
        </div>
      </section>
      {recognitionPicker && <RecognitionPicker questions={checkedQuestions} initial={recognitionPicker} onClose={() => setRecognitionPicker(null)} onSelect={numbers => { setRecognitionPicker(null); void runBatch(numbers); }} />}
      {exportOpen && <ExportDialog fileName={fileName} questions={questionData} onClose={() => setExportOpen(false)} />}
      {bankOpen && <QuestionBank onClose={() => setBankOpen(false)} />}
      {answerOpen && <AnswerImportDialog questions={questionData} onApply={applyAnswers} onClose={() => setAnswerOpen(false)} />}
      {editingCapture !== null && questionData[editingCapture] && <CaptureEditor key={editingCapture} question={questionData[editingCapture]} sourcePages={sourcePages} sourcePdf={sourcePdf} onClose={() => setEditingCapture(null)} onSave={saveCaptureEdits} />}
      <footer className="mx-auto flex max-w-[1540px] flex-col gap-2 px-6 pb-8 text-xs leading-5 text-muted-foreground sm:flex-row sm:justify-between">
        <span className="text-sm font-medium">
          제작자: 여광재(온양고등학교) · Rune<br />
          <a className="underline underline-offset-4 hover:text-foreground" href="https://github.com/RuneDaeg/munhang-map/blob/main/LICENSE" target="_blank" rel="noreferrer">MIT 라이선스</a>
          {' · '}
          <a data-dorms-check-source="" className="underline underline-offset-4 hover:text-foreground" href="./usage.html" target="_blank" rel="noopener noreferrer">이용·보호 안내<span className="sr-only"> (새 탭)</span></a>
        </span>
        <span>성취기준 데이터: worksheet-grab · 2022 개정 교육과정</span>
        <span className="flex flex-wrap gap-x-4"><a className="underline underline-offset-4 hover:text-foreground" href="https://github.com/pblsketch/worksheet-grab/tree/090e24e331f779a2e329cf686c5c5444f9221ca9/data" target="_blank" rel="noreferrer">데이터 출처</a><a className="underline underline-offset-4 hover:text-foreground" href="https://github.com/jkf87/hwpx-skill" target="_blank" rel="noreferrer">HWPX 구현 참고</a><a className="underline underline-offset-4 hover:text-foreground" href="https://github.com/KaTeX/KaTeX" target="_blank" rel="noreferrer">KaTeX</a></span>
      </footer>
      </div>
    </main>
  );
}

function QuestionInspector({ question, catalog, canEditBoundary, canMerge, recognizing, canRecognize, canEditCapture, onEditCapture, onTextChange, onAnswerChange, onStandardChange, onSubjectChange, onRefresh, onRecognize, onSplit, onMerge, onCloseInline, onNextFlagged }: {
  question: AnalyzedQuestion;
  catalog: StandardRecord[];
  canEditBoundary: boolean;
  canMerge: boolean;
  recognizing: boolean;
  canRecognize: boolean;
  canEditCapture: boolean;
  onEditCapture: () => void;
  onTextChange: (text: string) => void;
  onAnswerChange: (answer: string) => void;
  onStandardChange: (code: string, courseKey?: string) => void;
  onSubjectChange: (subjectKey: string) => void;
  onRefresh: () => void;
  onRecognize: () => void;
  onSplit: (position: number) => void;
  onMerge: () => void;
  onCloseInline?: () => void;
  onNextFlagged?: () => void;
}) {
  const textRef = useRef<QuestionEditorHandle>(null);
  const [cursor, setCursor] = useState(0);
  const [showAllSubjects, setShowAllSubjects] = useState(false);
  const [showTypeset, setShowTypeset] = useState(false);
  const [standardQuery, setStandardQuery] = useState('');
  const contentBlocks = useMemo(() => questionStructures(question.text), [question.text]);
  const boxCount = contentBlocks.filter((block) => block.kind === 'box').length;
  const tableCount = contentBlocks.filter((block) => block.kind === 'table').length;
  const allSubjects = useMemo(() => [...new Map(catalog.map((item) => [`${item.school}|${item.subject}`, `${item.school} · ${item.subject}`])).entries()], [catalog]);
  const subjectCandidates = question.subjectCandidates ?? [{ key: question.domain.replace(' · ', '|'), label: question.domain, confidence: question.confidence }];
  const standardCandidates = question.standardCandidates ?? [{ code: question.standardCode, standard: question.standard, domain: question.domain, confidence: question.confidence }];
  const selectedSubject = question.selectedSubjectKey ?? subjectCandidates.find(candidate => candidate.label === question.domain)?.key ?? subjectCandidates[0]?.key ?? '';
  const manualSubject = question.selectedSubjectKey || (showAllSubjects && selectedSubject);
  const displayedSubjects = showAllSubjects ? allSubjects : subjectCandidates.map(({key,label}) => [key,label]);
  const selectedLabel = allSubjects.find(([key]) => key === selectedSubject)?.[1];
  const courseStandards = useMemo(() => manualSubject ? catalog.filter(row => `${row.school}|${row.subject}` === manualSubject) : [], [catalog, manualSubject]);
  const recommendedCodes = new Set(question.standardCandidates?.filter(candidate => candidate.domain.replace(' · ', '|') === manualSubject).map(candidate => candidate.code));
  const searchTerms = standardQuery.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const visibleStandards = manualSubject ? courseStandards.filter(row => {
    const text = (row.code + row.statement).toLowerCase().replace(/\s+/g, '');
    return searchTerms.every(term => text.includes(term));
  }).map(row => ({ code:row.code, standard:row.statement })) : standardCandidates;
  const visibleCode = visibleStandards.some(row => row.code === question.standardCode) ? question.standardCode : '';
  function insertLatex(value: string) {
    const position = textRef.current?.selectionStart ?? question.text.length;
    onTextChange(`${question.text.slice(0, position)}${value}${question.text.slice(position)}`);
    const nextPosition = position + value.length;
    requestAnimationFrame(() => {
      textRef.current?.focus();
      textRef.current?.setSelectionRange(nextPosition, nextPosition);
      setCursor(nextPosition);
    });
  }
  const hasCaptures = Boolean(question.questionCaptures?.length);
  const paperTitle = hasCaptures && !showTypeset ? '시험지 원문' : '문항 미리보기 · 수식·표·보기';
  const readingPane = (
    <div className="proof-reading-pane">
      <div className="proof-pane-head">
        <h4>{paperTitle}</h4>
        {hasCaptures && <button type="button" className="proof-view-switch" onClick={() => setShowTypeset(value => !value)}>{showTypeset ? '시험지 원문 보기' : '추출문 미리보기'}</button>}
      </div>
      {hasCaptures && !showTypeset ? (
        <div className="proof-captures">
          {question.questionCaptures?.map((capture, index) => (
            <figure key={`${capture.page}-${index}`} className="mb-3 overflow-hidden rounded-md border">
              <figcaption className="border-b bg-secondary/60 px-3 py-2 text-xs font-semibold text-primary">문항 전체 원문 캡처 · {capture.page}쪽{question.questionCaptures!.length > 1 ? ` · ${index + 1}/${question.questionCaptures!.length}` : ''} · 문서에 첨부됨</figcaption>
              <img src={capture.image} alt={`${questionLabel(question)} 문항의 발문, 그림자료, 선택지를 포함한 원문 캡처 ${index + 1}`} className="h-auto w-full bg-white object-contain" />
            </figure>
          ))}
        </div>
      ) : (
        <div className="proof-typeset">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            {(boxCount > 0 || tableCount > 0) && <Badge variant="secondary">{`상자 ${boxCount}개 · 표 ${tableCount}개`}</Badge>}
          </div>
          {contentBlocks.some((block) => block.kind === 'box' && block.inferred) && <p className="mb-2 text-xs text-muted-foreground">보기 제목과 항목·선택지 구분을 바탕으로 상자를 묶었습니다. 원문과 비교해 주세요.</p>}
          <Suspense fallback={<p className="text-sm text-muted-foreground">문항 미리보기를 불러오는 중…</p>}><MathText text={question.text} sourceImages={question.sourceImages ?? (question.sourceFormat === 'hwpx' ? [] : undefined)} /></Suspense>
          {question.visualChoices?.length ? <div className="mt-4 space-y-3" aria-label="원본 그림 선택지">
            <p className="text-sm font-semibold">그림 선택지 · 원본 모양 보존</p>
            {question.visualChoices.map((choice,index)=><figure key={`${choice.page}-${choice.label}-${index}`} className="border bg-white p-2"><figcaption className="text-sm text-muted-foreground">{choice.label} 원본 선택지 · 문서에 첨부됨</figcaption><img src={choice.image} alt={`${choice.label} 선택지의 칸 배치와 숫자·수식을 보존한 원본`} className="h-auto max-w-full" /></figure>)}
          </div>:null}
        </div>
      )}
      {!question.questionCaptures?.length && question.figureImage && (
        <figure className="mt-4 overflow-hidden rounded-xl border">
          <figcaption className="bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800">자동 감지한 문항 그림자료 · 문서에 첨부됨</figcaption>
          <img src={question.figureImage} alt={`${questionLabel(question)} 문항의 자동 감지 그림자료`} className="h-auto w-full bg-white object-contain" />
        </figure>
      )}
      {question.sourcePageImage && (
        <details className="mt-3 overflow-hidden rounded-xl border">
          <summary className="cursor-pointer bg-muted/50 px-3 py-2 text-xs font-semibold text-muted-foreground">원문 페이지 펼쳐서 인식 결과 확인</summary>
          <img src={question.sourcePageImage} alt={`${questionLabel(question)} 문항이 포함된 PDF 원문 페이지`} className="h-auto w-full bg-white object-contain" />
        </details>
      )}
    </div>
  );
  return (
    <aside id="question-inspector" tabIndex={-1} className="question-inspector review-inspector min-w-0 scroll-mt-20 overflow-hidden rounded-lg border bg-card focus-visible:outline-2 focus-visible:outline-ring" aria-label={`${questionLabel(question)} 문항 정보`}>
      <div className="inspector-head">
        <div className="flex min-w-0 items-center justify-between gap-2">
          <h3 className="min-w-0 break-words text-lg font-bold tracking-tight text-primary">{questionLabel(question)} 문항 정보</h3>
          <Badge variant="outline" className="shrink-0 border-primary/25 bg-card text-primary">후보 {standardCandidates.length}개</Badge>
        </div>
        <div className="proof-mapping-summary">
          <p className="font-mono text-base font-semibold text-primary">{question.standardCode}</p>
          <p className="text-sm font-medium text-foreground">{question.domain}</p>
        </div>
        <div className="proof-capture-actions"><SourceComparison question={question} /><Button variant="outline" disabled={!canEditCapture} onClick={onEditCapture}>캡처 범위 수정</Button>{question.captureReviewed && <Badge className="bg-emerald-100 text-emerald-800">범위 확인 완료</Badge>}</div>
        {(onNextFlagged || onCloseInline) && <div className="proof-nav-actions">
          {onNextFlagged && <Button variant="outline" size="sm" className="bg-background text-foreground" onClick={onNextFlagged}>다음 확인 문항 <ArrowRight /></Button>}
          {onCloseInline && <Button variant="outline" size="sm" className="bg-background text-foreground" onClick={onCloseInline}>문항 정보 닫기</Button>}
        </div>}
      </div>
      <div className="proof-folios">
        {onCloseInline ? (
          <details className="proof-mobile-source">
            <summary>{hasCaptures ? '시험지 원문·미리보기 펼치기' : '문항 미리보기 펼치기'}</summary>
            {readingPane}
          </details>
        ) : (
          // The original and editor scroll independently on wide screens.
          // oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex
          <section className="proof-paper-scroll" aria-label={paperTitle} tabIndex={0}>{readingPane}</section>
        )}
        {/* The scrollable region needs a tab stop for keyboard-only scrolling. */}
        {/* oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex */}
        <section className="question-inspector-body p-3 sm:p-4" tabIndex={0} aria-label={`${questionLabel(question)} 문항 상세 내용 · 스크롤 가능`}>
          <div className="proof-pane-head"><h4>문항 편집</h4><span>{questionLabel(question)}</span></div>
          {!!question.sourceImages?.length && <p className="mb-2 text-xs leading-5 text-muted-foreground">[삽입 그림: ID] 표식을 옮기면 화면과 DOCX·HWPX에서도 그 위치에 그림이 들어갑니다. ID는 바꾸지 마세요.</p>}
          <QuestionTextEditor ref={textRef} value={question.text} onChange={onTextChange} onCursor={setCursor} />
          <div className="mt-3 rounded-xl border p-3">
            {question.sourceItemId && <p className="mb-2 text-xs text-muted-foreground">원본 문항 코드: {question.sourceItemId} · {question.sectionLabel}</p>}
            <QuestionAnswerField id="question-answer" question={question} value={question.answer ?? ''} onChange={onAnswerChange} />
            <p className="mt-2 break-words text-xs text-muted-foreground">{question.answerSource && `출처: ${question.answerSource} · `}정답은 ‘정답 포함 (교사용)’을 선택하면 문서에 들어갑니다.</p>
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-1.5">
            <span className="mr-1 text-xs font-semibold text-muted-foreground">LaTeX 삽입</span>
            <Button variant="outline" size="sm" onClick={() => insertLatex('$\\frac{a}{b}$')}>분수</Button>
            <Button variant="outline" size="sm" onClick={() => insertLatex('$x^{2}$')}>제곱</Button>
            <Button variant="outline" size="sm" onClick={() => insertLatex('$\\sqrt{x}$')}>루트</Button>
            <Button variant="outline" size="sm" onClick={() => insertLatex('$60\\,\\mathrm{km/h}$')}>단위</Button>
            <Button variant="outline" size="sm" disabled={recognizing || normalizeQuestionText(question.text) === question.text} onClick={() => onTextChange(normalizeQuestionText(question.text))}>텍스트 표기 정리</Button>
          </div>
          <p className="mt-2 text-xs leading-5 text-muted-foreground">일반 문장은 평문으로, 실제 수식만 $…$로 입력하세요. ‘텍스트 표기 정리’는 불필요한 text 표기와 깨진 탭을 정리하며 API를 사용하지 않습니다.</p>
          <div className="mt-3 flex flex-wrap gap-1.5">
            <Button variant="outline" size="sm" onClick={() => insertLatex('\n:::box 자료\n자료 내용을 입력하세요.\n:::\n')}>자료 상자 삽입</Button>
            <Button variant="outline" size="sm" onClick={() => insertLatex('\n:::box <보기>\nㄱ. 보기 내용\nㄴ. 보기 내용\n:::\n')}>보기 상자 삽입</Button>
            <Button variant="outline" size="sm" onClick={() => insertLatex('\n:::table\n| 구분 | 값 |\n| --- | --- |\n| A | 10 |\n| B | 20 |\n:::\n')}>자료표 삽입</Button>
          </div>
          <p className="mt-2 text-xs leading-5 text-muted-foreground">로컬 추출이나 API 판독의 구조 정보로 자료 상자·보기를 한 칸 표로, 행·열 자료를 여러 칸 표로 만듭니다. 표식이 없어도 명확한 보기 목록은 자동으로 묶습니다. 위 미리보기에서 원문과 비교하세요. 편집칸의 :::는 상자 경계, |는 셀 구분이며 문서에는 실제 표로 저장됩니다.</p>
          <Button variant="outline" className="mt-3 w-full" disabled={!canRecognize} onClick={onRecognize}>
            {recognizing ? <LoaderCircle className="animate-spin" /> : <Sparkles />} {recognizing ? '이 문항 API 판독 중…' : '이 문항만 API로 판독'}
          </Button>
          <p className="mt-2 text-xs leading-5 text-muted-foreground">API 판독은 선택 사항입니다. 실행 전 문항 캡처·추출문 전송과 비용 가능성을 확인합니다. 문항 캡처가 없으면 먼저 캡처 범위를 지정하세요.</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button variant="outline" size="sm" disabled={!canEditBoundary || question.sourceFormat === 'hwpx' || cursor < 8 || cursor > question.text.length - 8} onClick={() => onSplit(cursor)}>커서에서 문항 나누기</Button>
            <Button variant="outline" size="sm" disabled={!canEditBoundary || question.sourceFormat === 'hwpx' || !canMerge} onClick={onMerge}>이전 문항과 합치기</Button>
          </div>
          <p className="mt-2 text-xs leading-5 text-muted-foreground">{question.sourceFormat === 'hwpx' ? 'HWPX는 정답·해설·그림의 문항별 연결을 보존하기 위해 여기서 분리·병합하지 않습니다. 경계가 틀리면 한글 원본을 수정해 다시 가져오세요.' : '경계가 틀리면 새 문항이 시작되는 위치에 커서를 놓고 나누세요.'}</p>
          {(question.explanation || question.explanationImages?.length) && <details className="mb-4 rounded-xl border p-3">
            <summary className="cursor-pointer text-sm font-semibold">원문 해설 보기 · 검토 JSON·문제함에만 보존</summary>
            <Suspense fallback={<p>해설을 불러오는 중…</p>}><MathText text={question.explanation ?? ''} sourceImages={question.sourceFormat === 'hwpx' ? question.explanationImages ?? [] : undefined} /></Suspense>
          </details>}
          {question.examSubject && <p className="mb-3 rounded-lg bg-primary/5 px-3 py-2 text-sm text-primary">{question.sourceFormat === 'hwpx' ? 'HWPX 문서 정보' : `${question.examSubject.page}쪽 머리말`}에서 ‘{question.examSubject.label}’ 감지 · {question.selectedSubjectKey ? '직접 선택한 교과를 우선 반영' : '관련 교과 안에서 성취기준 추천'}</p>}
          {question.captureWarning && <output className="mb-3 block rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">{question.captureWarning}</output>}
          {question.analysisWarning && <output className="mb-3 block rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">{question.analysisWarning}</output>}
          {question.mappingReason && <p className="mb-3 rounded-lg bg-primary/5 px-3 py-2 text-sm">{question.mappingArea && <strong>{question.mappingArea} · </strong>}{question.mappingReason}</p>}
          {!!question.validationFlags?.length && <details className="mb-3 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900"><summary className="cursor-pointer font-medium">자동 검토 항목 {question.validationFlags.length}건</summary>{(Object.keys(warningLabels) as ReviewWarningKind[]).map(kind => {
            const flags = question.validationFlags!.filter(flag => warningKind(flag) === kind);
            if (!flags.length) return null;
            return <div className="mt-3" key={kind}>
              <strong>{warningLabels[kind]}</strong>
              <ul className="my-1 list-disc space-y-1 pl-5">{flags.map(flag => <li key={flag.code}>{flag.message}</li>)}</ul>
              {kind === 'mapping' && <Button variant="outline" size="sm" onClick={() => document.getElementById('question-standard')?.focus()}>성취기준 후보 확인</Button>}
              {kind === 'capture' && <Button variant="outline" size="sm" disabled={!canEditCapture} onClick={onEditCapture}>원문 캡처 범위 확인</Button>}
              {kind === 'recognition' && <Button variant="outline" size="sm" onClick={() => textRef.current?.focus()}>추출 본문 확인</Button>}
            </div>;
          })}</details>}
          {glyphWarning(question.text) && <output className="mb-3 block rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">{glyphWarning(question.text)}</output>}
          <div className="my-5 h-px bg-border" />
          <div>
            <label htmlFor="question-subject" className="text-xs font-semibold text-muted-foreground">이 문항의 교과 후보</label>
            <NativeSelect id="question-subject" value={selectedSubject} onChange={(event) => { onSubjectChange(event.target.value); setStandardQuery(''); setShowAllSubjects(false); }} className="mt-2 w-full">
              {!selectedSubject && <NativeSelectOption value="" disabled>교과를 선택하세요</NativeSelectOption>}
              {selectedLabel && !displayedSubjects.some(([key]) => key === selectedSubject) && <NativeSelectOption value={selectedSubject}>{selectedLabel}</NativeSelectOption>}
              {displayedSubjects.map(([key, label]) => <NativeSelectOption key={key} value={key}>{label}</NativeSelectOption>)}
            </NativeSelect>
            <Button variant="ghost" size="sm" className="mt-1" onClick={() => setShowAllSubjects((value) => !value)}>{showAllSubjects ? '추천 교과만 보기' : '다른 교과 직접 선택'}</Button>
          </div>
          <div className="mt-5">
            {manualSubject && <div className="mb-3">
              <label htmlFor="question-standard-search" className="text-xs font-semibold text-muted-foreground">성취기준 검색</label>
              <input id="question-standard-search" type="search" value={standardQuery} onChange={event => setStandardQuery(event.target.value)} placeholder="코드 또는 내용으로 검색" className="mt-2 w-full rounded-lg border bg-background px-3 py-2 text-sm" />
            </div>}
            <label htmlFor="question-standard" className="text-xs font-semibold text-muted-foreground">{manualSubject ? `이 교과의 성취기준 · ${visibleStandards.length}개` : '성취기준 후보'}</label>
            <NativeSelect id="question-standard" value={visibleCode} disabled={!visibleStandards.length} onChange={(event) => { onStandardChange(event.target.value, manualSubject || undefined); setShowAllSubjects(false); }} className="mt-2 w-full">
              {(!visibleCode || manualSubject) && <NativeSelectOption value="" disabled>성취기준을 선택하세요</NativeSelectOption>}
              {visibleStandards.map(row => <NativeSelectOption key={row.code} value={row.code}>{manualSubject && recommendedCodes.has(row.code) ? '추천 · ' : ''}{row.code} {row.standard}</NativeSelectOption>)}
            </NativeSelect>
            {manualSubject && !visibleStandards.length && <output className="mt-2 block text-xs text-muted-foreground">{standardQuery.trim() ? '검색 결과가 없습니다.' : '등록된 성취기준이 없습니다.'}</output>}
          </div>
          <p className="mt-4 rounded-xl border border-primary/10 bg-primary/5 p-4 text-sm leading-6 text-foreground/80">{question.standard}</p>
          <Button variant="outline" className="mt-3 w-full" onClick={onRefresh}>수정한 문장으로 후보 다시 찾기 <ScanSearch /></Button>
        </section>
      </div>
    </aside>
  );
}


function formatCompact(value: number) {
  return new Intl.NumberFormat('ko-KR', { notation: value >= 10_000 ? 'compact' : 'standard', maximumFractionDigits: 1 }).format(value);
}
