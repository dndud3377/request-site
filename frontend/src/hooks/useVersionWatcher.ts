// claude 수정 (2026-12-04): 무중단 배포 — 새 화면 버전이 배포되면, 사용자가 다음에 메뉴를 이동할 때 조용히 새 버전으로 다시 불러온다.
import { useEffect, useRef } from 'react';
import { useLocation } from 'react-router-dom';
import { FrontendVersionInfo } from '../types';

/** 배포 때 빌드 결과물에 함께 생성되는 버전 파일(frontend/Dockerfile). */
export const VERSION_FILE_PATH = '/version.json';
/** 탭이 보이는 동안 새 버전을 확인하는 주기. */
export const VERSION_CHECK_INTERVAL_MS = 60 * 1000;

function isVersionInfo(value: unknown): value is FrontendVersionInfo {
  return typeof value === 'object' && value !== null
    && typeof (value as { buildId?: unknown }).buildId === 'string';
}

/**
 * 서버의 /version.json 을 주기적으로 확인해 지금 실행 중인 화면(번들)과 다른 빌드가 배포됐는지 감지한다.
 *
 * - 감지만 해 두고, 실제 다시 불러오기는 **다음 메뉴 이동(pathname 변경) 직후**에 한다.
 *   메뉴 이동은 원래 화면 상태를 비우는 동작이라 작성 중인 입력이 추가로 사라지지 않고,
 *   이동하면서 넘긴 location.state(예: editDocId)는 브라우저 history 에 남아 다시 불러온 뒤에도 유지된다.
 * - 같은 화면 안의 쿼리(?tab= 등)만 바뀌는 경우는 다시 불러오지 않는다.
 * - 빌드 식별자가 비어 있으면(로컬 npm start, 배포 스크립트를 거치지 않은 빌드) 아무것도 하지 않는다.
 * - 확인 실패(네트워크 오류·배포 중 일시 오류)는 화면에 알리지 않고 다음 주기에 다시 확인한다.
 */
export function useVersionWatcher(): void {
  const { pathname } = useLocation();
  const updateReadyRef = useRef(false);
  const prevPathnameRef = useRef(pathname);
  const currentBuildId = process.env.REACT_APP_BUILD_ID ?? '';

  useEffect(() => {
    if (!currentBuildId) return undefined;
    let cancelled = false;

    const checkVersion = async (): Promise<void> => {
      if (updateReadyRef.current || document.visibilityState !== 'visible') return;
      try {
        const res = await fetch(`${VERSION_FILE_PATH}?t=${Date.now()}`, { cache: 'no-store' });
        if (!res.ok) return;
        const body: unknown = await res.json();
        if (cancelled || !isVersionInfo(body) || !body.buildId) return;
        if (body.buildId !== currentBuildId) updateReadyRef.current = true;
      } catch {
        // 일시 오류는 무시하고 다음 주기에 다시 확인한다.
      }
    };

    const onVisibilityChange = (): void => {
      if (document.visibilityState === 'visible') void checkVersion();
    };

    const timer = window.setInterval(() => { void checkVersion(); }, VERSION_CHECK_INTERVAL_MS);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [currentBuildId]);

  useEffect(() => {
    if (prevPathnameRef.current === pathname) return;
    prevPathnameRef.current = pathname;
    if (updateReadyRef.current) window.location.reload();
  }, [pathname]);
}
