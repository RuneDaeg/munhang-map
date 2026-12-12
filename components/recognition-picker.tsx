'use client';

import { useState } from 'react';
import { Button } from './ui/button';
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from './ui/dialog';
import type { AnalyzedQuestion } from '../lib/pdf-analysis';
import { hasWarning, recognitionLabels, recognitionSelection, selectableForRecognition, warningKind, warningLabels } from '../lib/review-actions';

export function RecognitionPicker({ questions, initial, onClose, onSelect }: {
  questions: AnalyzedQuestion[];
  initial: number[];
  onClose: () => void;
  onSelect: (numbers: number[]) => void;
}) {
  const [picked, setPicked] = useState(() => new Set(initial));
  const labels = recognitionLabels(questions);
  const selected = recognitionSelection(questions, Array.from(picked));
  const warned = questions.filter(q => selectableForRecognition(q) && hasWarning(q, 'recognition'));
  function toggle(id: number, checked: boolean) {
    setPicked(previous => {
      const next = new Set(previous);
      if (checked) next.add(id); else next.delete(id);
      return next;
    });
  }
  return <Dialog open onOpenChange={open => { if (!open) onClose(); }}>
    <DialogContent className="flex max-h-[90dvh] flex-col sm:max-w-xl" showCloseButton={false}>
      <DialogTitle>API로 판독할 문항 선택</DialogTitle>
      <DialogDescription>원문 캡처와 추출문을 보낼 문항을 선택하세요. 다음 단계에서 전송할 번호와 공급자를 확인합니다.</DialogDescription>
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" size="sm" disabled={!warned.length} onClick={() => setPicked(new Set(warned.map(q => q.number)))}>판독 경고만 선택 ({warned.length})</Button>
        <Button variant="ghost" size="sm" disabled={!picked.size} onClick={() => setPicked(new Set())}>선택 해제</Button>
      </div>
      <div className="min-h-0 overflow-y-auto rounded-lg border">
        {questions.map(q => {
          const available = selectableForRecognition(q);
          const categories = Array.from(new Set(q.validationFlags?.map(warningKind)));
          return <label key={q.number} className="flex cursor-pointer items-center gap-3 border-b px-3 py-2.5 text-sm last:border-0">
            <input type="checkbox" aria-label={labels.get(q.number) + ' 판독 선택'} className="size-4 flex-none accent-primary" checked={picked.has(q.number) && available} disabled={!available} onChange={event => toggle(q.number, event.target.checked)} />
            <span className="min-w-0"><strong>{labels.get(q.number)}</strong> <span className="text-xs text-muted-foreground">{available ? categories.map(kind => warningLabels[kind]).join(' · ') : '원문 캡처 없음'}</span></span>
          </label>;
        })}
      </div>
      <output className="max-h-16 overflow-auto text-sm" aria-live="polite">선택 {selected.length}문항{selected.length > 0 && ' · ' + selected.map(q => labels.get(q.number)).join(', ')}</output>
      <div className="flex flex-wrap justify-end gap-2">
        <DialogClose render={<Button variant="outline" />}>취소</DialogClose>
        <Button disabled={!selected.length} onClick={() => onSelect(selected.map(q => q.number))}>전송 대상 확인</Button>
      </div>
    </DialogContent>
  </Dialog>;
}
