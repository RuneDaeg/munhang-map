'use client';

import { useEffect, useRef, useState, useSyncExternalStore, type RefObject } from 'react';
import { Button } from './ui/button';
import { LocalDraftClient, type DraftWork, type RestoreDraft } from '../lib/local-draft-client';

export function LocalDraft({ work, onRestore, busy, fileOperation }: { work: DraftWork | null; onRestore: RestoreDraft; busy: boolean; fileOperation: RefObject<number> }) {
  const [client] = useState(() => new LocalDraftClient());
  const { phase, meta, message } = useSyncExternalStore(client.subscribe, client.snapshot, client.snapshot);
  const restoreRef = useRef(onRestore);
  useEffect(() => { restoreRef.current = onRestore; }, [onRestore]);
  useEffect(() => { client.setWork(work); }, [client, work]);
  useEffect(() => {
    const generation = fileOperation.current;
    void client.connect((...args) => {
      if (fileOperation.current !== generation) throw new Error('새 시험지 열기가 시작되어 초안 불러오기를 멈췄습니다.');
      return restoreRef.current(...args);
    });
    return () => client.disconnect();
  }, [client, fileOperation]);
  useEffect(() => {
    if (!meta?.enabled || !['pending','saving','error','conflict'].includes(phase) || !work) return;
    const flush = () => { if (document.visibilityState === 'hidden') void client.flush(); };
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); };
    document.addEventListener('visibilitychange', flush);
    window.addEventListener('beforeunload', warn);
    return () => { document.removeEventListener('visibilitychange',flush); window.removeEventListener('beforeunload',warn); };
  }, [phase, meta?.enabled, work, client]);

  const locked = busy || ['loading','saving','restoring'].includes(phase);
  const status = message || (phase === 'pending' ? '변경 사항 저장 대기 중' : phase === 'saving' ? '작업 저장 중…' :
    phase === 'restoring' ? '마지막 작업 복원 중…' : meta?.updatedAt ? '자동 저장 완료' : meta?.enabled ? '자동 저장 켜짐' : '');
  return <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t px-5 py-1.5 text-xs text-muted-foreground sm:px-6">
    <Button variant="ghost" size="sm" className="min-h-8 px-1 text-xs" disabled={locked || !meta} onClick={() => {
      if (meta?.enabled) {
        void client.disable(file => window.confirm(`자동 저장을 끄고 이 컴퓨터의 ${file || '작업'} 초안과 보관된 원본 PDF를 삭제할까요? 현재 열린 문항은 계속 편집할 수 있습니다.`));
      } else if (window.confirm('이 컴퓨터에 마지막 시험지 한 부의 문항·정답·캡처와 원본 PDF(있는 경우)를 자동 저장할까요? 앱을 다시 열면 마지막 문항으로 돌아옵니다. 자동 저장을 끄면 초안을 삭제합니다.')) void client.enable();
    }}>{meta?.enabled ? '자동 저장 끄기' : '자동 저장 켜기'}</Button>
    {status && <output className={phase === 'error' || phase === 'conflict' ? 'text-amber-800' : undefined}>{status}</output>}
    {(phase === 'conflict' || phase === 'error') && <div className="flex flex-wrap gap-2">
      <Button size="sm" variant="outline" disabled={busy} onClick={() => {
        if (!work || window.confirm('저장된 작업을 열어 현재 화면을 바꿀까요?')) {
          const generation = fileOperation.current;
          void client.resume((...args) => {
            if (fileOperation.current !== generation) throw new Error('새 시험지 열기가 시작되어 초안 불러오기를 멈췄습니다.');
            return restoreRef.current(...args);
          });
        }
      }}>저장된 작업 이어하기</Button>
      {work && <Button size="sm" variant="outline" disabled={busy} onClick={() => {
        if (window.confirm('이 컴퓨터의 초안을 지금 보고 있는 시험지로 교체할까요?')) void client.replace();
      }}>현재 작업으로 교체</Button>}
    </div>}
  </div>;
}
