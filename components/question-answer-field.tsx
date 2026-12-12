'use client';

import { lazy, Suspense, useMemo } from 'react';
import type { AnalyzedQuestion } from '@/lib/pdf-analysis';
import { answerChoices, selectedChoiceNumber, type AnswerChoice } from '@/lib/answer-choices';
import { referencedSourceImageIds } from '@/lib/source-image-markers';
import { Input } from './ui/input';

const imageNumbers: AnswerChoice[] = ['①', '②', '③', '④', '⑤'].map((label, i) => ({number:i + 1, label, text:''}));
const MathText = lazy(() => import('./math-text'));

type Props = {
  id: string;
  question: AnalyzedQuestion;
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
};

export function QuestionAnswerField({ id, question, value, onChange, disabled }: Props) {
  const parsed = useMemo(() => answerChoices(question), [question]);
  const numbersOnly = parsed.length === 0 && !/서술형|단답형|논술형|주관식/u.test(question.type ?? '') &&
    question.validationFlags?.some(flag => flag.code === 'image_only_choices');
  const options = numbersOnly ? imageNumbers : parsed;
  const selected = selectedChoiceNumber(value);
  return <div className="min-w-0">
    {options.length > 0 && <fieldset disabled={disabled} className="mb-2 min-w-0">
      <legend className="mb-1 text-sm font-semibold">{numbersOnly ? '정답 번호 선택' : '정답 선택'}</legend>
      {numbersOnly && <p className="mb-1 text-xs text-muted-foreground">원문 그림을 보고 번호를 선택하세요.</p>}
      <div className={numbersOnly ? 'flex flex-wrap gap-1' : undefined}>
        {options.map(option => {
          const checked = selected === option.number;
          const imageIds = referencedSourceImageIds(option.text);
          const attached = imageIds.size ? (question.sourceImages ?? []).filter(image => imageIds.has(image.id)) : undefined;
          return <label key={option.number} className="flex min-h-9 cursor-pointer items-start gap-2 rounded-md px-2 py-1.5 text-sm leading-6 has-checked:bg-[var(--proof-mark)] hover:bg-muted/60 has-checked:hover:bg-[var(--proof-mark)] has-disabled:cursor-default">
            <input type="radio" name={id + '-choices'} value={option.label} checked={checked} onChange={() => onChange(option.label)}
              className="mt-1 size-4 shrink-0 accent-[var(--proof-accent)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring" />
            <span className="shrink-0 font-medium">{option.label}</span>
            <span className="min-w-0 whitespace-pre-wrap break-words">
              {option.text && <Suspense fallback={option.text}><MathText inlineOnly text={option.text} sourceImages={attached} /></Suspense>}
              {option.image && <> {/* oxlint-disable-next-line next/no-img-element -- Local exam raster choice. */}
                <img src={option.image} alt={option.label + ' 그림 선택지'} loading="lazy" className="max-h-44 max-w-full rounded bg-white object-contain" /></>}
            </span>
          </label>;
        })}
      </div>
    </fieldset>}
    <div className={options.length ? 'flex flex-wrap items-center gap-2 border-t pt-2' : undefined}>
      <label htmlFor={id} className={options.length ? 'text-xs font-medium text-muted-foreground' : 'mb-1 block text-sm font-semibold'}>
        {options.length ? '정답 직접 입력' : '정답'}
      </label>
      <Input id={id} maxLength={500} value={value} disabled={disabled}
        placeholder={options.length ? '복수 정답 등' : '예: ③, 24, 1/2'} onChange={event => onChange(event.target.value)}
        className={options.length ? 'h-8 min-w-20 flex-1 text-sm' : 'text-sm'} />
      {options.length > 0 && value && <button type="button" disabled={disabled} onClick={() => onChange('')}
        className="rounded px-1 py-1 text-xs font-medium text-muted-foreground underline underline-offset-2 hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring">정답 지우기</button>}
    </div>
  </div>;
}
