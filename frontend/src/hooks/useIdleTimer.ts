import { useEffect, useRef, useCallback } from 'react';

const IDLE_EVENTS: (keyof WindowEventMap)[] = [
  'mousemove',
  'keydown',
  'mousedown',
  'scroll',
  'touchstart',
];

interface IdleTimerOptions {
  onWarn?: () => void;
  warnBeforeMs?: number;
  enabled?: boolean;
  // 사용자 활동(타이머 reset)이 감지될 때 호출. 경고 모달 닫기 등에 사용.
  onActivity?: () => void;
  // 지정하면 같은 키를 쓰는 다른 탭과 활동을 공유한다(이 localStorage 키에 마지막 활동 시각 기록).
  syncKey?: string;
}

// claude 수정 (2026-12-18): 탭 간 활동 공유 — mousemove 마다 쓰지 않도록 기록은 최대 이 간격에 한 번
export const IDLE_SYNC_WRITE_INTERVAL_MS = 5 * 1000;

/**
 * 일정 시간 동안 사용자 활동이 없으면 onIdle 콜백을 호출한다.
 * onWarn + warnBeforeMs를 지정하면 만료 전 미리 경고를 보낼 수 있다.
 * syncKey 를 지정하면 다른 탭의 활동도 이 탭의 활동으로 보고 타이머를 리셋한다.
 *
 * @returns reset - 타이머를 즉시 리셋하는 함수 (세션 연장 등에 사용)
 */
export function useIdleTimer(
  onIdle: () => void,
  idleMs: number,
  options: IdleTimerOptions = {},
): { reset: () => void } {
  const { onWarn, warnBeforeMs = 0, enabled = true, onActivity, syncKey } = options;

  const idleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const warnTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onIdleRef = useRef(onIdle);
  const onWarnRef = useRef(onWarn);
  const onActivityRef = useRef(onActivity);
  const lastSyncWriteRef = useRef(0);

  useEffect(() => { onIdleRef.current = onIdle; }, [onIdle]);
  useEffect(() => { onWarnRef.current = onWarn; }, [onWarn]);
  useEffect(() => { onActivityRef.current = onActivity; }, [onActivity]);

  const reset = useCallback(() => {
    onActivityRef.current?.();

    if (idleTimerRef.current) clearTimeout(idleTimerRef.current);
    if (warnTimerRef.current) clearTimeout(warnTimerRef.current);

    if (onWarnRef.current && warnBeforeMs > 0) {
      const warnDelay = idleMs - warnBeforeMs;
      if (warnDelay > 0) {
        warnTimerRef.current = setTimeout(() => {
          onWarnRef.current?.();
        }, warnDelay);
      }
    }

    idleTimerRef.current = setTimeout(() => {
      onIdleRef.current();
    }, idleMs);
  }, [idleMs, warnBeforeMs]);

  // claude 수정 (2026-12-18): 이 탭의 활동은 리셋 + 다른 탭에 알림(force 면 간격 제한 무시 — 세션 연장 버튼).
  // 다른 탭에서 온 알림은 리셋만 하고 다시 기록하지 않는다(탭끼리 주고받기 반복 방지)
  const resetAndShare = useCallback((force = false) => {
    reset();
    if (!syncKey) return;
    const now = Date.now();
    if (!force && now - lastSyncWriteRef.current < IDLE_SYNC_WRITE_INTERVAL_MS) return;
    lastSyncWriteRef.current = now;
    try { localStorage.setItem(syncKey, String(now)); } catch { /* 저장소를 못 쓰면 탭 공유만 빠진다 */ }
  }, [reset, syncKey]);

  const resetFromUser = useCallback(() => resetAndShare(false), [resetAndShare]);
  const resetAndShareNow = useCallback(() => resetAndShare(true), [resetAndShare]);

  useEffect(() => {
    if (!enabled) {
      if (idleTimerRef.current) clearTimeout(idleTimerRef.current);
      if (warnTimerRef.current) clearTimeout(warnTimerRef.current);
      return;
    }

    reset();

    const handleStorage = (e: StorageEvent) => {
      if (syncKey && e.key === syncKey && e.newValue) reset();
    };

    IDLE_EVENTS.forEach((event) =>
      window.addEventListener(event, resetFromUser, { passive: true })
    );
    window.addEventListener('storage', handleStorage);

    return () => {
      if (idleTimerRef.current) clearTimeout(idleTimerRef.current);
      if (warnTimerRef.current) clearTimeout(warnTimerRef.current);
      IDLE_EVENTS.forEach((event) =>
        window.removeEventListener(event, resetFromUser)
      );
      window.removeEventListener('storage', handleStorage);
    };
  }, [enabled, reset, resetFromUser, syncKey]);

  return { reset: resetAndShareNow };
}
