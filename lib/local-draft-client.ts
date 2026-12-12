import { parseReview, serializeReview } from './review-file';
import type { AnalyzedQuestion } from './pdf-analysis';

export interface DraftWork {
  fileName: string;
  questions: AnalyzedQuestion[];
  sourcePages: string[];
  sourcePdf: File | null;
  selected: number;
}
export type ParsedReview = Awaited<ReturnType<typeof parseReview>>;
export type RestoreDraft = (review: ParsedReview, pdf: File | null, selected: number) => Promise<DraftWork>;
interface Metadata {
  revision: string;
  enabled: boolean;
  fileName: string;
  selected: number;
  count: number;
  hasPdf: boolean;
  updatedAt: string | null;
}
type Phase = 'loading' | 'idle' | 'pending' | 'saving' | 'restoring' | 'error' | 'conflict';
type View = { phase: Phase; meta: Metadata | null; message: string };
function sameContent(a: DraftWork | null, b: DraftWork) {
  return a?.questions === b.questions && a.sourcePages === b.sourcePages && a.sourcePdf === b.sourcePdf && a.fileName === b.fileName;
}
class Conflict extends Error {}

async function request(path: string, revision?: string, options: RequestInit = {}) {
  const headers = new Headers(options.headers);
  if (revision) headers.set('If-Match',revision);
  const response = await fetch('/api/review-draft' + path, {
    ...options, cache: 'no-store',
    headers,
  });
  if (!response.ok) {
    const error = await response.json<{ error?: string }>().catch(() => null);
    const message = error?.error || '로컬 서버에 자동 저장 요청을 전달하지 못했습니다.';
    if (response.status === 409) throw new Conflict(message);
    throw new Error(message);
  }
  return response;
}

// Maintain one in-flight write. Re-read the latest work after each response;
// a slow capture save must never overwrite an edit made in the meantime.
export class LocalDraftClient {
  private view: View = { phase:'loading', meta:null, message:'' };
  private listeners = new Set<() => void>();
  private current: DraftWork | null = null;
  private saved: DraftWork | null = null;
  private timer?: ReturnType<typeof setTimeout>;
  private connected = false;
  private epoch = 0;

  snapshot = () => this.view;
  subscribe = (notify: () => void) => {
    this.listeners.add(notify);
    return () => { this.listeners.delete(notify); };
  };
  private publish(phase: Phase, meta = this.view.meta, message = '') {
    this.view = { phase, meta, message };
    this.listeners.forEach(listener => listener());
  }
  private failed(error: unknown) {
    this.publish(error instanceof Conflict ? 'conflict' : 'error', this.view.meta,
      error instanceof Error ? error.message : '작업 초안을 저장하거나 불러오지 못했습니다.');
  }
  async connect(restore: RestoreDraft) {
    this.connected = true;
    const epoch = ++this.epoch;
    try {
      const meta: Metadata = await (await request('')).json();
      if (!this.connected || epoch !== this.epoch) return;
      if (meta.enabled && meta.count) {
        this.publish('conflict', meta, '이 컴퓨터에 저장된 작업이 있습니다.');
        if (!this.current) await this.resume(restore);
      } else {
        this.publish('idle', meta);
        this.schedule();
      }
    } catch (error) { if (this.connected && epoch === this.epoch) this.failed(error); }
  }
  disconnect() {
    this.connected = false;
    clearTimeout(this.timer);
    this.epoch++;
  }
  setWork(work: DraftWork | null) {
    if (!work) return; // Demo and an analysis in progress are never saved.
    this.current = work;
    this.schedule();
  }
  private dirty() {
    return Boolean(this.current && (!sameContent(this.saved, this.current) || this.current.selected !== this.saved?.selected));
  }
  private schedule() {
    if (!this.connected || !this.view.meta?.enabled || !['idle','pending'].includes(this.view.phase) || !this.dirty()) return;
    clearTimeout(this.timer);
    if (this.view.phase !== 'pending') this.publish('pending');
    this.timer = setTimeout(() => void this.flush(), 450);
  }
  flush = async () => {
    if (this.view.phase !== 'pending' || !this.current || !this.view.meta?.enabled) return;
    clearTimeout(this.timer);
    const work = this.current, revision = this.view.meta.revision;
    this.publish('saving');
    try {
      const headers: Record<string,string> = { 'X-Draft-Selected': String(work.selected) };
      let path = '/cursor', body: Blob | undefined;
      if (!sameContent(this.saved, work)) {
        path = '/save';
        const review = new Blob([serializeReview(work.fileName, work.questions, work.sourcePages, {forLocalDraft:true})]);
        const mode = work.sourcePdf ? work.sourcePdf === this.saved?.sourcePdf ? 'keep' : 'replace' : 'clear';
        headers['X-Draft-Pdf'] = mode;
        headers['X-Review-Bytes'] = String(review.size);
        body = mode === 'replace' ? new Blob([review, work.sourcePdf!]) : review;
      }
      const meta: Metadata = await (await request(path,revision,{method:'POST',headers,body})).json();
      this.saved = work;
      this.publish('idle',meta);
      this.schedule();
    } catch (error) { this.failed(error); }
  };
  async enable() {
    if (this.view.phase !== 'idle' || !this.view.meta || this.view.meta.enabled) return;
    this.publish('saving');
    try {
      const meta: Metadata = await (await request('/enable',this.view.meta.revision,{method:'POST'})).json();
      this.saved = null;
      this.publish('idle',meta);
      this.schedule();
    } catch (error) { this.failed(error); }
  }
  async disable(confirmRemoval: (fileName: string) => boolean) {
    if (!this.view.meta || ['saving','restoring','loading'].includes(this.view.phase)) return;
    clearTimeout(this.timer);
    const previous = this.view;
    this.publish('saving');
    try {
      const latest: Metadata = await (await request('')).json();
      if (!latest.enabled) {
        this.saved = null;
        this.publish('idle',latest);
        return;
      }
      if (!confirmRemoval(latest.fileName)) {
        if (previous.meta?.revision !== latest.revision) this.publish('conflict',latest,'다른 창에서 저장된 작업이 바뀌었습니다.');
        else { this.publish(previous.phase,previous.meta,previous.message); this.schedule(); }
        return;
      }
      const meta: Metadata = await (await request('/disable',latest.revision,{method:'POST'})).json();
      this.saved = null;
      this.publish('idle',meta);
    } catch (error) { this.failed(error); }
  }
  async resume(restore: RestoreDraft) {
    if (['restoring','saving'].includes(this.view.phase)) return;
    clearTimeout(this.timer);
    const initial = this.current;
    this.publish('restoring');
    try {
      const meta: Metadata = await (await request('')).json();
      this.publish('restoring',meta);
      if (!meta.enabled || !meta.count) {
        this.saved = null;
        this.publish('idle',meta);
        this.schedule();
        return;
      }
      const [review,pdf] = await Promise.all([
        request('/review',meta.revision).then(r => r.text()).then(text => parseReview(text,{forLocalDraft:true})),
        meta.hasPdf ? request('/pdf',meta.revision).then(r => r.blob()).then(blob => new File([blob],meta.fileName,{type:'application/pdf'})) : null,
      ]);
      if (!this.connected) return;
      if (this.current !== initial) throw new Conflict('불러오는 동안 현재 작업이 바뀌었습니다. 이어갈 작업을 선택하세요.');
      const restored = await restore(review,pdf,meta.selected);
      this.current = this.saved = restored;
      this.publish('idle',meta);
    } catch (error) {
      this.publish('conflict',this.view.meta,error instanceof Error ? error.message : '저장된 작업을 불러오지 못했습니다.');
    }
  }
  async replace() {
    if (!this.current || !['conflict','error'].includes(this.view.phase)) return;
    this.publish('saving');
    try {
      const meta: Metadata = await (await request('')).json();
      this.saved = null;
      if (!meta.enabled) { this.publish('idle',meta); return; }
      this.publish('pending',meta);
      await this.flush();
    } catch (error) { this.failed(error); }
  }
}
