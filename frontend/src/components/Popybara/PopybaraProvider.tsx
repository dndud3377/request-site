// claude 수정 (2026-12-10): 포피바라를 앱 전역에 한 번만 띄우기 위한 컨텍스트 신설 — 숨김 상태와 의뢰서 화면 정보(단계·결재 경로·오류)를 나눠 담는다
import React, { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { GuideFeatureKey } from '../../types';
import { EMPTY_POPYBARA_FORM_SNAPSHOT, PopybaraFormSnapshot, PopybaraFormTarget } from './formSnapshot';
import { usePopybaraHidden } from './usePopybaraHidden';
import { RoutePreviewState } from './useRoutePreview';

/** '다음'·상신 검증에서 오류가 났다는 알림 — id 가 바뀔 때마다 한 번 반응한다. */
export interface PopybaraErrorEvent {
  id: number;
  messages: string[];
}

/** 의뢰서 작성 화면이 포피바라에 넘기는 정보. 다른 화면에서는 없다(null). */
export interface PopybaraRequestContext {
  step: number;
  lastStep: number;
  /** 단계 이름(1단계부터 순서대로). */
  stepLabels: string[];
  requestPurpose: string;
  /** STEP1 필수 칸 중 비어 있는 칸의 이름. */
  missingRequired: string[];
  /** J/O-ayer 요청 기준으로 계산한 요청 목적(판정 불가면 ''). */
  expectedPurpose: string;
  route: RoutePreviewState;
  errorEvent: PopybaraErrorEvent | null;
  /** 오류 칸을 찾는 선택자(의뢰서 화면의 scrollToFirstError 와 같은 값). */
  errorTargetSelector: string;
  onOpenFeatureGuide: (featureKey: GuideFeatureKey, title: string) => void;
  // claude 수정 (2026-12-13): 작성 중 의뢰서 원인 분석·상신 전 검토 — 질문할 때 입력값 글을 만들고, 답의 [#번호] 버튼으로 그 칸·행에 간다
  /** 지금 입력값으로 번호 붙인 의뢰서 글·이동 대상을 만든다(질문할 때 부른다). */
  getFormSnapshot: () => PopybaraFormSnapshot;
  /** 그 단계로 가서 칸·행을 찾아 보여 준다. */
  goToFormTarget: (target: PopybaraFormTarget) => void;
}

/** 화면이 바뀔 때마다 새로 만들어지는 함수 항목 — 내용 비교에서 빼고 ref 로 최신 것을 부른다. */
type RequestCallbacks = Pick<PopybaraRequestContext, 'onOpenFeatureGuide' | 'getFormSnapshot' | 'goToFormTarget'>;

// claude 수정 (2026-12-11): 결재 현황에서 열어 둔 의뢰서 id 등록(setApprovalDocId) 추가 — 포피바라 질문에 결재 상태를 함께 보낸다
interface ControlValue {
  hidden: boolean;
  setHidden: (hidden: boolean) => void;
  setRequest: (request: PopybaraRequestContext | null) => void;
  setApprovalDocId: (id: number | null) => void;
}

const NOOP_CONTROL: ControlValue = {
  hidden: true,
  setHidden: () => undefined,
  setRequest: () => undefined,
  setApprovalDocId: () => undefined,
};

// 숨김·등록 함수(자주 안 바뀜)와 의뢰서 정보(입력마다 바뀜)를 따로 둔다 —
// 의뢰서 화면은 앞의 것만 읽으므로 자기가 보낸 정보 때문에 다시 그려지지 않는다.
const ControlContext = createContext<ControlValue>(NOOP_CONTROL);
const RequestContext = createContext<PopybaraRequestContext | null>(null);
const ApprovalDocContext = createContext<number | null>(null);

export const PopybaraProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [hidden, setHidden] = usePopybaraHidden();
  const [request, setRequest] = useState<PopybaraRequestContext | null>(null);
  const [approvalDocId, setApprovalDocId] = useState<number | null>(null);
  const control = useMemo(() => ({ hidden, setHidden, setRequest, setApprovalDocId }), [hidden, setHidden]);
  return (
    <ControlContext.Provider value={control}>
      <RequestContext.Provider value={request}>
        <ApprovalDocContext.Provider value={approvalDocId}>{children}</ApprovalDocContext.Provider>
      </RequestContext.Provider>
    </ControlContext.Provider>
  );
};

/** 숨김 상태와 숨김 설정. */
export function usePopybaraControl(): Pick<ControlValue, 'hidden' | 'setHidden'> {
  const { hidden, setHidden } = useContext(ControlContext);
  return { hidden, setHidden };
}

/** 지금 등록된 의뢰서 화면 정보(포피바라 위젯이 읽는다). */
export function usePopybaraRequestState(): PopybaraRequestContext | null {
  return useContext(RequestContext);
}

/**
 * 의뢰서 화면이 자기 정보를 포피바라에 등록한다. 값이 실제로 바뀔 때만 다시 보내고,
 * 화면을 떠나면(언마운트) 지운다. null 을 주면 등록하지 않는다(가이드 투어 미리보기 등).
 */
export function usePopybaraRequest(request: PopybaraRequestContext | null): void {
  const { setRequest } = useContext(ControlContext);
  const latestRef = useRef(request);
  latestRef.current = request;
  // claude 수정 (2026-12-13): 함수 항목(가이드 열기·입력값 글 만들기·칸 이동)을 모두 ref 로 최신 것을 부르는 고정 함수로 넘긴다
  const callbacks = useMemo<RequestCallbacks>(() => ({
    onOpenFeatureGuide: (featureKey: GuideFeatureKey, title: string) => latestRef.current?.onOpenFeatureGuide(featureKey, title),
    getFormSnapshot: () => latestRef.current?.getFormSnapshot() ?? EMPTY_POPYBARA_FORM_SNAPSHOT,
    goToFormTarget: (target: PopybaraFormTarget) => latestRef.current?.goToFormTarget(target),
  }), []);
  // 배열·객체는 렌더마다 새로 만들어지므로 내용으로 비교한다(함수는 ref 로 최신 것을 부른다).
  const key = request
    ? JSON.stringify({ ...request, onOpenFeatureGuide: undefined, getFormSnapshot: undefined, goToFormTarget: undefined })
    : '';

  useEffect(() => {
    const current = latestRef.current;
    setRequest(current ? { ...current, ...callbacks } : null);
  }, [key, setRequest, callbacks]);

  useEffect(() => () => setRequest(null), [setRequest]);
}

/** 결재 현황에서 지금 열어 둔 의뢰서 id(포피바라 위젯이 읽는다). 없으면 null. */
export function usePopybaraApprovalDocState(): number | null {
  return useContext(ApprovalDocContext);
}

/**
 * 결재 현황 화면이 상세 창에 열어 둔 의뢰서 id 를 포피바라에 등록한다. 창을 닫으면(null) 지우고,
 * 화면을 떠나면(언마운트) 지운다. 서버가 볼 권한을 다시 확인하므로 id 만 넘긴다.
 */
export function usePopybaraApprovalDocument(docId: number | null): void {
  const { setApprovalDocId } = useContext(ControlContext);
  useEffect(() => {
    setApprovalDocId(docId);
  }, [docId, setApprovalDocId]);
  useEffect(() => () => setApprovalDocId(null), [setApprovalDocId]);
}
