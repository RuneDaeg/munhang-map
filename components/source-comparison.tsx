'use client';

import { lazy, Suspense, useId, useState } from 'react';
import { Columns2, X } from 'lucide-react';
import type { AnalyzedQuestion } from '@/lib/pdf-analysis';
import { questionLabel } from '@/lib/question-context';
import { Button } from './ui/button';
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from './ui/dialog';

const MathText = lazy(() => import('./math-text'));

export function SourceComparison({ question }: { question: AnalyzedQuestion }) {
  const id = useId();
  const [zoom, setZoom] = useState(100);
  const [panel, setPanel] = useState<'source' | 'text'>('source');
  const captures = question.questionCaptures;
  if (!captures?.length) return null;

  return (
    <Dialog>
      <DialogTrigger render={<Button variant="default" />}><Columns2 />원문 대조</DialogTrigger>
      <DialogContent showCloseButton={false} className="flex h-[min(94dvh,60rem)] max-w-[calc(100%-1rem)] flex-col gap-0 overflow-hidden rounded-none border border-border bg-card p-0 sm:max-w-[min(95vw,80rem)]">
        <header className="flex items-center justify-between gap-3 border-b border-primary bg-card px-4 py-3 text-primary sm:px-5">
          <DialogTitle className="proof-compare-title">{questionLabel(question)} 원문 대조</DialogTitle>
          <DialogClose render={<Button variant="outline" size="sm" />}><X />닫기</DialogClose>
        </header>
        <DialogDescription className="sr-only">원문 캡처와 현재 추출 내용을 비교합니다. 원문을 확대해 표와 수식을 확인할 수 있습니다.</DialogDescription>
        <fieldset className="flex gap-2 border-b bg-card px-3 py-2 md:hidden" aria-label="대조 화면 선택">
          <Button size="sm" variant={panel === 'source' ? 'default' : 'outline'} aria-pressed={panel === 'source'} aria-controls={id + '-source'} onClick={() => setPanel('source')}>원문 캡처</Button>
          <Button size="sm" variant={panel === 'text' ? 'default' : 'outline'} aria-pressed={panel === 'text'} aria-controls={id + '-text'} onClick={() => setPanel('text')}>추출 내용</Button>
        </fieldset>
        <div className="grid min-h-0 flex-1 md:grid-cols-2">
          <section id={id + '-source'} aria-label="원문 캡처" className={`min-h-0 min-w-0 flex-col bg-muted md:flex md:border-r ${panel === 'source' ? 'flex' : 'hidden'}`}>
            <div className="flex min-h-12 flex-wrap items-center justify-between gap-2 border-b bg-card px-4 py-2">
              <h3 className="font-semibold">원문 캡처</h3>
              <label className="flex items-center gap-1.5 text-xs font-medium">
                확대
                <select aria-label="원문 확대" value={zoom} onChange={event => setZoom(Number(event.target.value))} className="rounded-md border bg-card px-2 py-1.5">
                  <option value={100}>폭 맞춤</option>
                  <option value={150}>150%</option>
                  <option value={200}>200%</option>
                </select>
              </label>
            </div>
            {/* Scrollable content must accept keyboard focus for arrow-key navigation. */}
            {/* oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex */}
            <section tabIndex={0} aria-label="원문 캡처 스크롤" className="min-h-0 flex-1 overflow-auto overscroll-contain p-3 focus-visible:outline-2 focus-visible:outline-inset focus-visible:outline-ring">
              {captures.map((capture, i) => (
                <figure key={i} className="mb-3 border bg-white last:mb-0" style={{ width: zoom + '%' }}>
                  <figcaption className="border-b px-3 py-1 text-xs font-medium tabular-nums text-muted-foreground">{capture.page}쪽{captures.length > 1 && ` · ${i + 1}/${captures.length}`}</figcaption>
                  {/* The local crop retains the original exam resolution when enlarged. */}
                  {/* oxlint-disable-next-line next/no-img-element */}
                  <img src={capture.image} alt={`${questionLabel(question)} 원문 캡처 ${i + 1}`} className="block h-auto w-full bg-white" />
                </figure>
              ))}
            </section>
          </section>
          <section id={id + '-text'} aria-label="추출 내용" className={`min-h-0 min-w-0 flex-col bg-card md:flex ${panel === 'text' ? 'flex' : 'hidden'}`}>
            <h3 className="proof-compare-editor flex min-h-12 items-center border-b bg-card px-4 py-2 font-semibold">추출 내용</h3>
            {/* Scrollable content must accept keyboard focus for arrow-key navigation. */}
            {/* oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex */}
            <section tabIndex={0} aria-label="추출 내용 스크롤" className="proof-compare-text min-h-0 flex-1 overflow-auto overscroll-contain p-4 text-[15px] sm:p-6 leading-7 focus-visible:outline-2 focus-visible:outline-inset focus-visible:outline-ring">
              <Suspense fallback={question.text}><MathText text={question.text} sourceImages={question.sourceImages ?? (question.sourceFormat === 'hwpx' ? [] : undefined)} /></Suspense>
              {question.visualChoices?.map((choice, i) => (
                <figure key={i} className="mt-3 border p-2">
                  <figcaption className="text-xs text-muted-foreground">{choice.label} 그림 선택지</figcaption>
                  {/* oxlint-disable-next-line next/no-img-element */}
                  <img src={choice.image} alt={choice.label + ' 그림 선택지'} className="h-auto max-w-full" />
                </figure>
              ))}
            </section>
          </section>
        </div>
      </DialogContent>
    </Dialog>
  );
}
