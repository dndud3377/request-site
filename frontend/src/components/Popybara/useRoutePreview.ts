// claude 수정 (2026-12-10): 포피바라 결재 경로 미리보기 훅 신설 — 경로 규칙은 백엔드(route-preview)가 계산하고 여기서는 입력이 멈춘 뒤 한 번만 부른다
import { useEffect, useMemo, useState } from 'react';
import { documentsAPI } from '../../api/client';
import { ROUTE_PREVIEW_DEBOUNCE_MS, ROUTE_PREVIEW_DETAIL_FIELDS } from './constants';

export interface RoutePreviewState {
  zones: string[][] | null;
  loading: boolean;
  error: boolean;
}

type RouteDetailField = (typeof ROUTE_PREVIEW_DETAIL_FIELDS)[number];

interface Input {
  /** 의뢰 상세 — 결재 경로에 영향을 주는 필드만 읽는다. */
  detail: Partial<Record<RouteDetailField, unknown>>;
  jayerRows: { st: string; pp: string }[];
  postApproverCount: number;
  enabled: boolean;
}

/**
 * 결재 경로에 영향을 주는 값(요청 목적·상세 목적·MAP 목적·예외 구역·C가문·J-ayer st/pp·후결자 수)이
 * 바뀌면 잠시 기다렸다가 `POST /documents/route-preview/` 로 구역 구성을 다시 받아 온다.
 * 요청 목적이 비어 있으면 부르지 않는다(zones = null).
 */
export function useRoutePreview({ detail, jayerRows, postApproverCount, enabled }: Input): RoutePreviewState {
  const routeDetail = useMemo(
    () => Object.fromEntries(ROUTE_PREVIEW_DETAIL_FIELDS.map((f) => [f, detail[f] ?? ''])),
    [detail],
  );
  const rows = useMemo(() => jayerRows.map((r) => ({ st: r.st, pp: r.pp })), [jayerRows]);
  const key = JSON.stringify([routeDetail, rows, postApproverCount]);
  const purpose = String(routeDetail.request_purpose || '');
  const [state, setState] = useState<RoutePreviewState>({ zones: null, loading: false, error: false });

  useEffect(() => {
    if (!enabled || !purpose) {
      setState({ zones: null, loading: false, error: false });
      return undefined;
    }
    let cancelled = false;
    setState((prev) => ({ ...prev, loading: true, error: false }));
    const timer = window.setTimeout(async () => {
      try {
        const res = await documentsAPI.routePreview({
          detail: routeDetail, jayerRows: rows, post_approver_count: postApproverCount,
        });
        if (!cancelled) setState({ zones: res.data.zones, loading: false, error: false });
      } catch {
        if (!cancelled) setState({ zones: null, loading: false, error: true });
      }
    }, ROUTE_PREVIEW_DEBOUNCE_MS);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [key, enabled]); // eslint-disable-line react-hooks/exhaustive-deps

  return state;
}
