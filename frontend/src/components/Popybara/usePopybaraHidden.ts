// claude 수정 (2026-12-10): 포피바라 숨김 상태 훅 신설 — 모든 사용자에게 기본으로 보이고, 숨기면 이 브라우저에서 기억한다
import { useCallback, useState } from 'react';
import { POPYBARA_HIDDEN_STORAGE_KEY, POPYBARA_HIDDEN_VALUE } from './constants';

function readHidden(): boolean {
  try {
    return localStorage.getItem(POPYBARA_HIDDEN_STORAGE_KEY) === POPYBARA_HIDDEN_VALUE;
  } catch {
    return false;
  }
}

/** [숨김 여부, 숨김 설정] — 설정값은 localStorage 에 저장돼 새로고침·다음 방문에도 유지된다. */
export function usePopybaraHidden(): [boolean, (hidden: boolean) => void] {
  const [hidden, setHiddenState] = useState<boolean>(readHidden);
  const setHidden = useCallback((next: boolean) => {
    setHiddenState(next);
    try {
      if (next) localStorage.setItem(POPYBARA_HIDDEN_STORAGE_KEY, POPYBARA_HIDDEN_VALUE);
      else localStorage.removeItem(POPYBARA_HIDDEN_STORAGE_KEY);
    } catch {
      // 저장소를 쓸 수 없는 환경(사생활 보호 모드 등)에서는 이번 화면에서만 숨긴다.
    }
  }, []);
  return [hidden, setHidden];
}
