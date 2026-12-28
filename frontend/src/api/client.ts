import {
  RequestDocument,
  ChangeRoutePayload,
  RejectionSnapshot,
  WithdrawSnapshot,
  ReviewItem,
  VOC,
  VocComment,
  UserRoleWithNull,
  Stats,
  Line,
  CreateDocumentInput,
  UpdateDocumentInput,
  CreateVocInput,
  AgentType,
  StepInfo,
  LayerStepOption,
  ExternalBbDataItem,
  PhotoStepOption,
  AdminNotice,
  CreateNoticeInput,
  UpdateNoticeInput,
  Guide,
  CreateGuideInput,
  UserInfo,
  UserWithRole,
  MailLinesResponse,
  VocMailResponse,
  SubmitMailResponse,
  CreateUserInput,
  UserForAssignment,
  DuplicateCheckParams,
  DuplicateCheckResponse,
  RoutePreviewParams,
  RoutePreviewResponse,
  PopybaraAskParams,
  PopybaraCancelResponse,
  PopybaraJobStatus,
  PopybaraAskResponse,
  UserGroup,
  AvailableGroupMember,
  UserRole,
  AddressBook,
  AddressBookAddMembersResult,
  NotifierRef,
  AnnualDesignRuleStats,
  UnclassifiedTargets,
  ProcessDesignRuleOverride,
  DocumentDesignRuleOverride,
  ValidationSystemValue,
  ExtraLayerMatch,
  PartialShotValue,
  PartialShotUpdateResponse,
  LayerFilterSet,
  LayerFilterSaveResult,
  LayerFilterPreview,
  MapInfo,
  NumCheckConfig,
  LayerNpKeywords,
  PersonalMarkCategory,
  PersonalFilterPreset,
  PersonalFilterPresetInput,
  CommentPhrase,
  CommentPhraseContext,
  PersonalLayerFilterKind,
  PersonalLayerFilterResponse,
  PhotoStepChangeListResponse,
  PhotoStepChangeTableType,
  LayerDriftResponse,
} from '../types';

// ===== JWT 토큰 관리 =====

const TOKEN_KEY = 'approval_system_token';

export function getToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}

export function setToken(token: string): void {
  localStorage.setItem(TOKEN_KEY, token);
}

export function clearToken(): void {
  localStorage.removeItem(TOKEN_KEY);
}

// ===== HTTP 기본 클라이언트 =====

const BASE_URL = '/api';
const IS_DEV_MODE = process.env.REACT_APP_AUTH_MODE === 'dev';

// claude 수정 (2026-12-17): 로그인 만료 시 ADFS 로 자동 이동하던 redirectToSSO 를 없애고, 이 이벤트로
// AuthContext 가 앱 로그인 화면(LoginPage)을 보여 주게 한다(사용자 결정 — 자동 SSO 이동의 무한 반복 위험도 함께 없어진다)
export const SESSION_EXPIRED_EVENT = 'approval_system:session-expired';

const HTTP_UNAUTHORIZED = 401;
const REFRESH_PATH = '/auth/refresh/';

// 여러 요청이 동시에 401 을 받아도 refresh 는 한 번만 부르고 결과를 함께 기다린다
let refreshInFlight: Promise<boolean> | null = null;

function refreshAccessToken(): Promise<boolean> {
  if (!refreshInFlight) {
    refreshInFlight = fetch(`${BASE_URL}${REFRESH_PATH}`, { method: 'POST', credentials: 'include' })
      .then((res) => res.ok)
      .catch(() => false)
      .finally(() => { refreshInFlight = null; });
  }
  return refreshInFlight;
}

// claude 수정 (2026-12-17): 토큰 만료(401) 시 refresh 쿠키로 조용히 재발급 후 같은 요청을 한 번 재시도하고,
// refresh 도 실패하면 SESSION_EXPIRED_EVENT 로 로그인 화면을 띄운다 — 전에는 만료가 403 으로 와서 사용자가 'HTTP 403' 토스트만 봤다(사용자 문의)
// /auth/oidc/ 경로는 제외 (콜백 루프 방지), /auth/dev-login/ 제외 (dev 전용), /auth/refresh/ 자체는 재발급 재시도 안 함
async function fetchWithAuthRetry(path: string, init: RequestInit): Promise<Response> {
  const res = await fetch(`${BASE_URL}${path}`, init);
  if (
    res.status !== HTTP_UNAUTHORIZED ||
    IS_DEV_MODE ||
    path.startsWith('/auth/oidc/') ||
    path.startsWith('/auth/dev-login/')
  ) {
    return res;
  }

  if (path !== REFRESH_PATH && await refreshAccessToken()) {
    const retried = await fetch(`${BASE_URL}${path}`, init);
    if (retried.status !== HTTP_UNAUTHORIZED) return retried;
  }

  window.dispatchEvent(new Event(SESSION_EXPIRED_EVENT));
  return new Promise<Response>(() => {}); // 로그인 화면으로 바뀌므로 resolve 안 함(에러 토스트가 겹쳐 뜨지 않게)
}

async function request<T>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string>),
  };

  if (IS_DEV_MODE) {
    const token = getToken();
    if (token) headers['Authorization'] = `Bearer ${token}`;
  }

  const res = await fetchWithAuthRetry(path, {
    ...options,
    headers,
    credentials: 'include',
  });

  if (!res.ok) {
    let errMsg = `HTTP ${res.status}`;
    try {
      const body = await res.json();
      const detail = body.error || body.detail;
      errMsg = detail ? `HTTP ${res.status}: ${detail}` : errMsg;
    } catch {
      //
    }
    throw new Error(errMsg);
  }

  if (res.status === 204) return undefined as T;
  return res.json() as Promise<T>;
}

function get<T>(path: string) {
  return request<T>(path);
}

function post<T>(path: string, data?: unknown) {
  return request<T>(path, { method: 'POST', body: data ? JSON.stringify(data) : undefined });
}

function patch<T>(path: string, data?: unknown) {
  return request<T>(path, { method: 'PATCH', body: data ? JSON.stringify(data) : undefined });
}

// ===== 인증 API =====

export const authAPI = {
  me: () =>
    get<{ user: UserInfo }>('/auth/me/'),
  refresh: () =>
    post<{ success: boolean; user: UserInfo }>('/auth/refresh/'),
  // claude 수정 (2026-10-14): 백엔드가 주지 않는 nonce_jwt 타입과 미사용 oidcCallback 제거
  oidcLogin: () =>
    get<{ redirect_url: string }>('/auth/oidc/login/'),
  oidcLogout: () =>
    post<{ message: string; logout_url: string }>('/auth/oidc/logout/'),
  devLogin: (username: string) =>
    post<{ access: string; refresh: string; user: unknown }>('/auth/dev-login/', { username }),
};

// ===== 의뢰서 API =====

// claude 수정 (2026-12-18): 결재 현황 로딩 속도 개선 — 완료 문서를 쓰지 않는 화면(결재 현황·홈·목록 엑셀)은 서버에서 빼고 받는다
/** 목록 조회에서 완료(approved) 문서를 서버가 빼고 보내게 하는 파라미터(backend `RequestDocumentViewSet.filter_queryset`). */
export const EXCLUDE_APPROVED_LIST_PARAMS: Readonly<Record<string, string>> = { exclude_status: 'approved' };

const listDocuments = async (params?: Record<string, string>) => {
  const qs = params ? '?' + new URLSearchParams(params).toString() : '';
  const data = await get<{ results: RequestDocument[]; count: number } | RequestDocument[]>(
    `/documents/${qs}`
  );
  if (Array.isArray(data)) {
    return { data: { results: data, count: data.length } };
  }
  return { data };
};

const getDocument = async (id: number) => {
  const data = await get<RequestDocument>(`/documents/${id}/`);
  return { data };
};

/** '변경 감지' 배지 클릭 시 상세 diff 조회 — 캐시된 값(스케줄러 10분 주기 갱신)을 그대로 받는다. */
const getLayerDrift = async (id: number): Promise<LayerDriftResponse> =>
  get<LayerDriftResponse>(`/documents/${id}/layer-drift/`);

const createDocument = async (input: CreateDocumentInput) => {
  const data = await post<RequestDocument>('/documents/', input);
  return { data };
};

const updateDocument = async (id: number, input: UpdateDocumentInput) => {
  const data = await patch<RequestDocument>(`/documents/${id}/`, input);
  return { data };
};

const submitDocument = async (id: number, designatedPlLoginids: string[]) => {
  const data = await post<{ message: string; email_sent: boolean; document: RequestDocument }>(
    `/documents/${id}/submit/`,
    { designated_pl_loginids: designatedPlLoginids }
  );
  return { data };
};

const resubmitDocument = async (id: number, designatedPlLoginids: string[]) => {
  const data = await post<{ message: string; document: RequestDocument }>(
    `/documents/${id}/resubmit/`,
    { designated_pl_loginids: designatedPlLoginids }
  );
  return { data };
};

// claude 수정 (2026-11-04): 중복 상신 차단 — 상신 모달을 열기 전 같은 요청서(라인·제품·process_id)가 있는지 확인
/** 상신 전 중복 확인. 반려/검토중/중단 상태의 같은 요청서가 있으면 그 문서를 돌려준다. */
const duplicateCheck = async (params: DuplicateCheckParams) => {
  const query = new URLSearchParams({
    line: params.line,
    partid_selection: params.partid_selection,
    process_id: params.process_id,
    request_purpose: params.request_purpose,
  });
  if (params.exclude_id) query.append('exclude_id', String(params.exclude_id));
  const data = await get<DuplicateCheckResponse>(`/documents/duplicate-check/?${query.toString()}`);
  return { data };
};

// claude 수정 (2026-12-10): 포피바라 결재 경로 미리보기 — 구역 규칙은 백엔드(preview_route_zones)가 계산한다
/** 작성 중인 의뢰서 내용으로 결재 경로 구역 구성을 미리 계산한다(저장하지 않는다). */
const routePreview = async (params: RoutePreviewParams) => {
  const data = await post<RoutePreviewResponse>('/documents/route-preview/', params);
  return { data };
};

/** 의뢰자 재상신(중단요청 없이) — PL 검토(+SA 합의) 단계에서만 가능. can_requester_resubmit 참고. */
const requesterResubmitDocument = async (id: number, designatedPlLoginids: string[]) => {
  const data = await post<{ message: string; document: RequestDocument }>(
    `/documents/${id}/requester-resubmit/`,
    { designated_pl_loginids: designatedPlLoginids }
  );
  return { data };
};

/** 이력 바로 등록 (MASTER 전용) — 결재 경로를 타지 않고 draft → approved.
 *  날짜는 모두 'YYYY-MM-DD' 형식이다. */
const directApproveDocument = async (id: number, submittedAt: string, approvedAt: string) => {
  const data = await post<{ message: string; document: RequestDocument }>(
    `/documents/${id}/direct-approve/`,
    { submitted_at: submittedAt, approved_at: approvedAt }
  );
  return { data };
};

// claude 수정 (2026-11-11): stepId 를 주면 그 단계를 처리(MASTER 가 대신할 팀 선택), 없으면 기존과 동일
const peerApprove = async (docId: number, comment?: string, stepId?: number) => {
  const data = await post<{ message: string; status: string }>(
    `/documents/${docId}/peer-approve/`,
    { comment: comment ?? '', ...(stepId === undefined ? {} : { step_id: stepId }) }
  );
  return { data };
};

// claude 수정 (2026-11-11): stepId 를 주면 그 단계를 처리(MASTER 가 대신할 팀 선택), 없으면 기존과 동일
const peerReject = async (docId: number, comment?: string, stepId?: number) => {
  const data = await post<{ message: string; status: string }>(
    `/documents/${docId}/peer-reject/`,
    { comment: comment ?? '', ...(stepId === undefined ? {} : { step_id: stepId }) }
  );
  return { data };
};

// 영업/기술지원 합의자(SA) — PL 검토와 병렬인 단계. 담당자 본인만 처리할 수 있다.
// claude 수정 (2026-11-11): stepId 를 주면 그 단계를 처리(MASTER 가 대신할 팀 선택), 없으면 기존과 동일
const salesAgree = async (docId: number, comment?: string, stepId?: number) => {
  const data = await post<{ message: string; status: string }>(
    `/documents/${docId}/sales-agree/`,
    { comment: comment ?? '', ...(stepId === undefined ? {} : { step_id: stepId }) }
  );
  return { data };
};

// claude 수정 (2026-11-11): stepId 를 주면 그 단계를 처리(MASTER 가 대신할 팀 선택), 없으면 기존과 동일
const salesReject = async (docId: number, comment?: string, stepId?: number) => {
  const data = await post<{ message: string; status: string }>(
    `/documents/${docId}/sales-reject/`,
    { comment: comment ?? '', ...(stepId === undefined ? {} : { step_id: stepId }) }
  );
  return { data };
};

const peerSubmit = async (docId: number, comment?: string) => {
  const data = await post<{ message: string; status: string }>(
    `/documents/${docId}/peer-submit/`,
    { comment: comment ?? '' }
  );
  return { data };
};

const changeRoute = async (docId: number, payload: ChangeRoutePayload) => {
  const data = await post<{ message: string; document: RequestDocument }>(
    `/documents/${docId}/change-route/`,
    payload
  );
  return { data };
};

// ===== 철회 =====
// 철회가 확정되면 의뢰서는 완전히 삭제된다(복구 불가). 진행 중(under_review) 문서는
// 즉시 삭제되지 않고 현재 단계 전원의 확인을 받는 '철회 요청'이 만들어진다 —
// 응답의 deleted 로 두 경우를 구분한다(true = 이미 삭제됨).
const withdrawDocument = async (id: number, reason: string) => {
  const data = await post<{ message: string; deleted: boolean; document?: RequestDocument }>(
    `/documents/${id}/withdraw/`,
    { reason }
  );
  return { data };
};

// claude 수정 (2026-11-11): stepId 를 주면 그 단계를 확인(MASTER 가 대신 확인할 팀을 선택), 없으면 agent 기준
const confirmWithdraw = async (docId: number, agent: AgentType, stepId?: number) => {
  const data = await post<{ message: string; deleted: boolean; document?: RequestDocument }>(
    `/documents/${docId}/confirm-withdraw/`,
    stepId === undefined ? { agent } : { agent, step_id: stepId }
  );
  return { data };
};

const rejectWithdraw = async (docId: number) => {
  const data = await post<{ message: string; document: RequestDocument }>(
    `/documents/${docId}/reject-withdraw/`
  );
  return { data };
};

const cancelWithdraw = async (docId: number) => {
  const data = await post<{ message: string; document: RequestDocument }>(
    `/documents/${docId}/cancel-withdraw/`
  );
  return { data };
};

// 임시저장 공유 그룹 지정/해제 — groupId=null 이면 해제(작성자 본인·MASTER 만 호출 가능)
const setSharedGroup = async (id: number, groupId: number | null) => {
  const data = await post<{ message: string; document: RequestDocument }>(
    `/documents/${id}/set-shared-group/`,
    { group_id: groupId }
  );
  return { data };
};

/** 내 개인 마킹(범주)을 설정/해제한다. categoryId 가 null 이면 표시를 없앤다. */
const setDocumentMark = async (id: number, categoryId: number | null) => {
  const data = await post<{ category: number | null }>(`/documents/${id}/mark/`, { category: categoryId });
  return { data };
};

const deleteDocument = async (id: number) => {
  const data = await post<{ message: string }>(`/documents/${id}/delete/`);
  return { data };
};

// claude 수정 (2026-11-11): stepId 를 주면 그 단계를 처리(MASTER 가 대신할 팀 선택), 없으면 기존과 동일
const approveStep = async (
  docId: number,
  agent: AgentType,
  comment?: string,
  approverName?: string,
  reviewerLoginids?: string[],
  stepId?: number
) => {
  const data = await post<{ message: string; status: string }>(
    `/documents/${docId}/approve-step/`,
    {
      agent, comment: comment ?? '', approver_name: approverName ?? '',
      // claude 수정 (2026-12-28): Q 단계도 합의와 함께 검토자(QV)를 지정한다
      // P/Q/E 담당자 합의 시 검토자(PV/QV/EV, 다중)를 함께 지정 — 별도 API 없이 한 번에 처리
      ...((agent === 'P' || agent === 'Q' || agent === 'E') && reviewerLoginids?.length ? { reviewer_loginids: reviewerLoginids } : {}),
      ...(stepId === undefined ? {} : { step_id: stepId }),
    }
  );
  return { data };
};

// claude 수정 (2026-11-11): stepId 를 주면 그 단계를 처리(MASTER 가 대신할 팀 선택), 없으면 기존과 동일
const rejectStep = async (docId: number, agent: AgentType, comment?: string, stepId?: number) => {
  const data = await post<{ message: string; status: string }>(
    `/documents/${docId}/reject-step/`,
    { agent, comment: comment ?? '', ...(stepId === undefined ? {} : { step_id: stepId }) }
  );
  return { data };
};

/**
 * 진행 중 문서의 Validation System 값을 상신자 본인이 변경한다.
 * MASK(E) 담당자가 이미 합의한 뒤라면 백엔드가 변경 사실을 E step 의견에 기록한다(되감지 않는다).
 */
const updateValidationSystem = async (docId: number, value: ValidationSystemValue) => {
  const data = await post<{ message: string }>(
    `/documents/${docId}/validation-system/`,
    { value }
  );
  return { data };
};

// claude 수정 (2026-12-28): XXXXXX '정규' 탭 매칭 저장
/** P팀이 고른 J-ayer ↔ XXXXXX 매칭을 저장한다. picks = {J-ayer 행 key: XXXXXX 행 key | ''(대상 없음)} — 바꾼 행만 보낸다. */
const updateExtraMatch = async (docId: number, picks: Record<string, string>) => {
  const data = await post<{ message: string; extra_layer_match: ExtraLayerMatch }>(
    `/documents/${docId}/extra-match/`,
    { picks }
  );
  return { data };
};

// claude 수정 (2026-11-30): O 합의 뒤에도 변경 가능 — 합의한 O 가 대기중으로 돌아가면 응답 o_reset=true
/**
 * 진행 중 문서의 Partial Shot 계측 필요 값을 상신자 본인이 변경한다.
 * 이번 회차 O 가 합의한 상태에서 바꾸면 서버가 O 를 대기중으로 되돌리고 `o_reset: true` 를 준다.
 */
const updatePartialShot = async (docId: number, value: PartialShotValue) => {
  const data = await post<PartialShotUpdateResponse>(
    `/documents/${docId}/partial-shot/`,
    { value }
  );
  return { data };
};

const assignStep = async (
  docId: number,
  agent: AgentType,
  assigneeLoginid: string,
  assigneeName: string,
  reviewerLoginid?: string
) => {
  const data = await post<{ message: string }>(`/documents/${docId}/assign-step/`, {
    agent,
    assignee_loginid: assigneeLoginid,
    assignee_name: assigneeName,
    // R(RFG) 단계: 검토자(RV) 함께 지정 ('' 이면 검토자 없음)
    ...(agent === 'R' ? { reviewer_loginid: reviewerLoginid ?? '' } : {}),
  });
  return { data };
};

const addPostApprover = async (docId: number, loginid: string) => {
  const data = await post<{ message: string; document: RequestDocument }>(
    `/documents/${docId}/add-post-approver/`,
    { loginid }
  );
  return { data };
};

const removePostApprover = async (docId: number, loginid: string) => {
  const data = await post<{ message: string; document: RequestDocument }>(
    `/documents/${docId}/remove-post-approver/`,
    { loginid }
  );
  return { data };
};

// ===== MASK(E) 검토자(EV) 관리 =====
// 잘못 지정된 검토자를 바로잡기 위한 기능. 후결자 관리와 동일하게 결재 경로 탭이 아니라
// 문서 상세보기 하단 버튼 영역에 노출된다.
const addEvReviewer = async (docId: number, loginid: string) => {
  const data = await post<{ message: string; document: RequestDocument }>(
    `/documents/${docId}/add-ev-reviewer/`,
    { loginid }
  );
  return { data };
};

const removeEvReviewer = async (docId: number, loginid: string) => {
  const data = await post<{ message: string; document: RequestDocument }>(
    `/documents/${docId}/remove-ev-reviewer/`,
    { loginid }
  );
  return { data };
};

// ===== J-ayer 검토 항목 =====
// 추가·제목수정·삭제는 마스터와 '결재 중 + 현재 회차 J 단계 대기' 문서에 함께 반영된다.
// 모든 응답은 이 문서의 최신 항목 목록을 돌려주므로 호출부는 그대로 갈아끼우면 된다.

type ReviewItemsResponse = { review_items: ReviewItem[]; message?: string };

const addReviewItem = async (docId: number, title: string) => {
  const data = await post<ReviewItemsResponse>(`/documents/${docId}/review-item-add/`, { title });
  return { data };
};

const renameReviewItem = async (docId: number, itemId: number, title: string) => {
  const data = await post<ReviewItemsResponse>(`/documents/${docId}/review-item-rename/`, {
    item_id: itemId,
    title,
  });
  return { data };
};

const deleteReviewItem = async (docId: number, itemId: number) => {
  const data = await post<ReviewItemsResponse>(`/documents/${docId}/review-item-delete/`, {
    item_id: itemId,
  });
  return { data };
};

const addReviewItemReviewer = async (docId: number, itemId: number, loginid: string) => {
  const data = await post<ReviewItemsResponse>(`/documents/${docId}/review-item-reviewer-add/`, {
    item_id: itemId,
    loginid,
  });
  return { data };
};

const removeReviewItemReviewer = async (docId: number, itemId: number, loginid: string) => {
  const data = await post<ReviewItemsResponse>(`/documents/${docId}/review-item-reviewer-remove/`, {
    item_id: itemId,
    loginid,
  });
  return { data };
};

const confirmReviewItem = async (docId: number, itemId: number, confirmed: boolean) => {
  const data = await post<ReviewItemsResponse>(`/documents/${docId}/review-item-confirm/`, {
    item_id: itemId,
    confirmed,
  });
  return { data };
};

const claimStep = async (docId: number, agent: AgentType) => {
  const data = await post<{ message: string }>(`/documents/${docId}/claim-step/`, {
    agent,
  });
  return { data };
};

const unclaimStep = async (docId: number, agent: AgentType) => {
  const data = await post<{ message: string }>(`/documents/${docId}/unclaim-step/`, {
    agent,
  });
  return { data };
};

// ===== 결재 중단(PAUSE) =====

// claude 수정 (2026-11-22): 확인할 관여 팀이 없으면 서버가 즉시 중단(PAUSE)하고 paused: true 를 준다
const requestPause = async (docId: number, reason: string) => {
  const data = await post<{ message: string; document: RequestDocument; paused?: boolean }>(
    `/documents/${docId}/request-pause/`,
    { reason }
  );
  return { data };
};

// claude 수정 (2026-11-11): stepId 를 주면 그 단계를 확인(MASTER 가 대신 확인할 팀을 선택), 없으면 agent 기준
const confirmPause = async (docId: number, agent: AgentType, stepId?: number) => {
  const data = await post<{ message: string; status: string; document: RequestDocument }>(
    `/documents/${docId}/confirm-pause/`,
    stepId === undefined ? { agent } : { agent, step_id: stepId }
  );
  return { data };
};

const rejectPause = async (docId: number) => {
  const data = await post<{ message: string; document: RequestDocument }>(
    `/documents/${docId}/reject-pause/`
  );
  return { data };
};

const resumeDocument = async (docId: number) => {
  const data = await post<{ message: string; status: string; document: RequestDocument }>(
    `/documents/${docId}/resume/`
  );
  return { data };
};

const cancelPause = async (docId: number) => {
  const data = await post<{ message: string; document: RequestDocument }>(
    `/documents/${docId}/cancel-pause/`
  );
  return { data };
};

const documentStats = async () => {
  const data = await get<Stats>('/documents/stats/');
  return { data };
};

const getApprovedDocuments = async (product_name?: string): Promise<{ data: RequestDocument[] }> => {
  const params: Record<string, string> = { status: 'approved' };
  if (product_name) params.product_name = product_name;
  const qs = '?' + new URLSearchParams(params).toString();
  const data = await get<RequestDocument[]>(`/documents/${qs}`);
  return { data: Array.isArray(data) ? data : (data as any).results ?? [] };
};

// ===== 반려 이력 API (이력 조회 '반려' 탭) =====
// 적재는 서버의 반려 액션에서만 일어나므로 여기엔 조회·삭제만 둔다.

const listRejectionSnapshots = async (
  params?: Record<string, string>
): Promise<{ data: RejectionSnapshot[] }> => {
  const qs = params ? '?' + new URLSearchParams(params).toString() : '';
  const data = await get<{ results: RejectionSnapshot[] } | RejectionSnapshot[]>(
    `/rejection-snapshots/${qs}`
  );
  return { data: Array.isArray(data) ? data : data.results ?? [] };
};

/** 반려 이력 1건 삭제 (MASTER 전용 — 서버가 403 으로 막는다) */
const deleteRejectionSnapshot = async (id: number): Promise<void> => {
  await request(`/rejection-snapshots/${id}/`, { method: 'DELETE' });
};

export const rejectionSnapshotsAPI = {
  list: listRejectionSnapshots,
  delete: deleteRejectionSnapshot,
};

// claude 수정 (2026-11-22): 철회 이력 조회(이력 조회 '철회' 탭) — MASTER 전용(그 외 서버 403)
const listWithdrawSnapshots = async (
  params?: Record<string, string>
): Promise<{ data: WithdrawSnapshot[] }> => {
  const qs = params ? '?' + new URLSearchParams(params).toString() : '';
  const data = await get<{ results: WithdrawSnapshot[] } | WithdrawSnapshot[]>(
    `/withdraw-snapshots/${qs}`
  );
  return { data: Array.isArray(data) ? data : data.results ?? [] };
};

export const withdrawSnapshotsAPI = {
  list: listWithdrawSnapshots,
};

/** 홈 화면 연간 디자인룰 그래프 데이터.
 *  year/compare 미지정 시 백엔드가 가장 최근 연도를 기준으로 잡는다. */
const annualDesignRuleStats = async (params: {
  year?: number;
  compare?: number;
  top?: number | 'all';
}): Promise<{ data: AnnualDesignRuleStats }> => {
  const query = new URLSearchParams();
  if (params.year !== undefined) query.append('year', String(params.year));
  if (params.compare !== undefined) query.append('compare', String(params.compare));
  if (params.top !== undefined) query.append('top', String(params.top));
  const qs = query.toString();
  const data = await get<{ data: AnnualDesignRuleStats }>(
    `/documents/annual-design-rule-stats/${qs ? `?${qs}` : ''}`
  );
  return { data: data.data };
};

export const documentsAPI = {
  list: listDocuments,
  get: getDocument,
  getLayerDrift,
  create: createDocument,
  update: updateDocument,
  submit: submitDocument,
  resubmit: resubmitDocument,
  requesterResubmit: requesterResubmitDocument,
  duplicateCheck,
  routePreview,
  directApprove: directApproveDocument,
  withdraw: withdrawDocument,
  confirmWithdraw,
  rejectWithdraw,
  cancelWithdraw,
  delete: deleteDocument,
  setSharedGroup,
  approveStep,
  rejectStep,
  updateValidationSystem,
  updateExtraMatch,
  updatePartialShot,
  assignStep,
  addPostApprover,
  removePostApprover,
  addEvReviewer,
  removeEvReviewer,
  claimStep,
  unclaimStep,
  addReviewItem,
  renameReviewItem,
  deleteReviewItem,
  addReviewItemReviewer,
  removeReviewItemReviewer,
  confirmReviewItem,
  requestPause,
  confirmPause,
  rejectPause,
  resume: resumeDocument,
  cancelPause,
  peerApprove,
  peerReject,
  salesAgree,
  salesReject,
  peerSubmit,
  changeRoute,
  stats: documentStats,
  getApproved: getApprovedDocuments,
  annualDesignRuleStats,
  setMark: setDocumentMark,
};

// ===== 개인 마킹 범주 API (결재 현황, 다른 사용자와 공유되지 않는 개인 데이터) =====

export const markCategoriesAPI = {
  list: (): Promise<PersonalMarkCategory[]> => get<PersonalMarkCategory[]>('/mark-categories/'),
  create: (name: string, color: PersonalMarkCategory['color']): Promise<PersonalMarkCategory> =>
    post<PersonalMarkCategory>('/mark-categories/', { name, color }),
  update: (
    id: number,
    input: Partial<Pick<PersonalMarkCategory, 'name' | 'color'>>
  ): Promise<PersonalMarkCategory> => patch<PersonalMarkCategory>(`/mark-categories/${id}/`, input),
  delete: (id: number): Promise<void> => request(`/mark-categories/${id}/`, { method: 'DELETE' }),
};

// claude 수정 (2026-11-09): 결재 현황 '나만의 필터' API — 개인 데이터, 다른 사용자와 공유되지 않는다
export const filterPresetsAPI = {
  list: (): Promise<PersonalFilterPreset[]> => get<PersonalFilterPreset[]>('/filter-presets/'),
  create: (input: PersonalFilterPresetInput): Promise<PersonalFilterPreset> =>
    post<PersonalFilterPreset>('/filter-presets/', input),
  update: (id: number, input: PersonalFilterPresetInput): Promise<PersonalFilterPreset> =>
    patch<PersonalFilterPreset>(`/filter-presets/${id}/`, input),
  delete: (id: number): Promise<void> => request(`/filter-presets/${id}/`, { method: 'DELETE' }),
  reorder: (ids: number[]): Promise<PersonalFilterPreset[]> =>
    post<PersonalFilterPreset[]>('/filter-presets/reorder/', { ids }),
};

// claude 수정 (2026-12-21): 사유 입력 창 '내 문구' API — 개인 데이터, 위치(context)별 목록
export const commentPhrasesAPI = {
  list: (context: CommentPhraseContext): Promise<CommentPhrase[]> =>
    get<CommentPhrase[]>(`/comment-phrases/?context=${context}`),
  create: (context: CommentPhraseContext, text: string): Promise<CommentPhrase> =>
    post<CommentPhrase>('/comment-phrases/', { context, text }),
  delete: (id: number): Promise<void> => request(`/comment-phrases/${id}/`, { method: 'DELETE' }),
};

// claude 수정 (2026-11-28): 개인 J/O 필터·색상 필터 API — 종전 localStorage 저장을 서버(본인 것만)로 옮긴다
type PersonalLayerWords<K extends PersonalLayerFilterKind> = PersonalLayerFilterResponse<K>['words'];

export const personalLayerFiltersAPI = {
  list: <K extends PersonalLayerFilterKind>(kind: K, table: 'J' | 'O'): Promise<PersonalLayerFilterResponse<K>[]> =>
    get<PersonalLayerFilterResponse<K>[]>(`/personal-layer-filters/?kind=${kind}&table=${table}`),
  create: <K extends PersonalLayerFilterKind>(
    kind: K, table: 'J' | 'O', label: string, words: PersonalLayerWords<K>,
  ): Promise<PersonalLayerFilterResponse<K>> =>
    post<PersonalLayerFilterResponse<K>>('/personal-layer-filters/', { kind, table, label, words }),
  update: <K extends PersonalLayerFilterKind>(
    id: number, label: string, words: PersonalLayerWords<K>,
  ): Promise<PersonalLayerFilterResponse<K>> =>
    patch<PersonalLayerFilterResponse<K>>(`/personal-layer-filters/${id}/`, { label, words }),
  delete: (id: number): Promise<void> => request(`/personal-layer-filters/${id}/`, { method: 'DELETE' }),
  clear: (kind: PersonalLayerFilterKind, table: 'J' | 'O'): Promise<{ deleted: number }> =>
    post<{ deleted: number }>('/personal-layer-filters/clear/', { kind, table }),
  /** localStorage 에 남아 있던 목록을 순서대로 서버 목록 뒤에 덧붙이고, 그 표의 내 전체 목록을 돌려준다. */
  importItems: <K extends PersonalLayerFilterKind>(
    kind: K, table: 'J' | 'O', items: { label: string; words: PersonalLayerWords<K> }[],
  ): Promise<PersonalLayerFilterResponse<K>[]> =>
    post<PersonalLayerFilterResponse<K>[]>('/personal-layer-filters/import/', { kind, table, items }),
};

// ===== 디자인룰 수동 매핑 API (쓰기는 MASTER 전용) =====

const getUnclassifiedTargets = async (year?: number): Promise<{ data: UnclassifiedTargets }> => {
  const qs = year !== undefined ? `?year=${year}` : '';
  const data = await get<{ data: UnclassifiedTargets }>(`/design-rule-processes/unclassified/${qs}`);
  return { data: data.data };
};

/** 조합법 단위 매핑 — 같은 조합법을 다시 지정하면 서버가 교체(upsert)한다. */
const setProcessDesignRule = async (process: string, design_rule: string) => {
  await post('/design-rule-processes/', { process, design_rule });
};

/** 의뢰서 단위 매핑 — 조합법 매핑보다 우선하며, 재지정 시 교체된다. */
const setDocumentDesignRule = async (document: number, design_rule: string) => {
  await post('/design-rule-documents/', { document, design_rule });
};

/** 조합법 단위 매핑 전체 목록 — "재분류" 탭에서 이미 분류된 것을 다시 고칠 때 쓴다. */
const listProcessDesignRuleOverrides = async (): Promise<ProcessDesignRuleOverride[]> =>
  get<ProcessDesignRuleOverride[]>('/design-rule-processes/');

/** 의뢰서 단위 매핑 전체 목록 — "재분류" 탭에서 이미 분류된 것을 다시 고칠 때 쓴다. */
const listDocumentDesignRuleOverrides = async (): Promise<DocumentDesignRuleOverride[]> =>
  get<DocumentDesignRuleOverride[]>('/design-rule-documents/');

/** 조합법 매핑 해제 — 되돌아갈 곳(마스터 값/미분류)은 판정 우선순위에 달렸다. */
const deleteProcessDesignRuleOverride = async (id: number): Promise<void> => {
  await request(`/design-rule-processes/${id}/`, { method: 'DELETE' });
};

/** 의뢰서 매핑 해제 — 되돌아갈 곳(조합법 매핑/미분류)은 판정 우선순위에 달렸다. */
const deleteDocumentDesignRuleOverride = async (id: number): Promise<void> => {
  await request(`/design-rule-documents/${id}/`, { method: 'DELETE' });
};

export const designRuleMappingsAPI = {
  unclassified: getUnclassifiedTargets,
  setProcess: setProcessDesignRule,
  setDocument: setDocumentDesignRule,
  listProcessOverrides: listProcessDesignRuleOverrides,
  listDocumentOverrides: listDocumentDesignRuleOverrides,
  deleteProcessOverride: deleteProcessDesignRuleOverride,
  deleteDocumentOverride: deleteDocumentDesignRuleOverride,
};

// ===== VOC API =====

const listVocs = async (params?: Record<string, string>) => {
  const qs = params ? '?' + new URLSearchParams(params).toString() : '';
  const data = await get<{ results: VOC[]; count: number } | VOC[]>(`/voc/${qs}`);
  if (Array.isArray(data)) {
    return { data: { results: data, count: data.length } };
  }
  return { data };
};

const createVoc = async (input: CreateVocInput) => {
  const data = await post<VOC>('/voc/', input);
  return { data };
};

const getVoc = async (id: number) => {
  const data = await get<VOC>(`/voc/${id}/`);
  return { data };
};

const updateVocStatus = async (id: number, status: VOC['status']) => {
  const data = await patch<VOC>(`/voc/${id}/update-status/`, { status });
  return { data };
};

const updateVocResponse = async (id: number, response: string) => {
  const data = await patch<VOC>(`/voc/${id}/`, { response });
  return { data };
};

const addVocComment = async (id: number, comment: {
  author_name: string;
  // 로그인 직후 등 역할이 아직 정해지지 않은 상태(null)도 그대로 보낼 수 있어야 한다.
  author_role: UserRoleWithNull;
  is_submitter: boolean;
  content: string;
}) => {
  const data = await post<VOC>(`/voc/${id}/comment/`, comment);
  return { data };
};

const deleteVoc = async (id: number) => {
  await request(`/voc/${id}/`, { method: 'DELETE' });
};

export const vocAPI = {
  list: listVocs,
  create: createVoc,
  get: getVoc,
  updateStatus: updateVocStatus,
  updateResponse: updateVocResponse,
  addComment: addVocComment,
  delete: deleteVoc,
};

// ===== 라인 API =====

export const linesAPI = {
  list: (): Promise<Line[]> => get<Line[]>('/lines/'),
};

// ===== 변경 현황 API =====

export interface PhotoStepChangesQuery {
  line?: string;
  tableType?: PhotoStepChangeTableType;
  search?: string;
  page?: number;
  pageSize?: number;
}

export const changeStatusAPI = {
  list: (query: PhotoStepChangesQuery = {}): Promise<PhotoStepChangeListResponse> => {
    const params = new URLSearchParams();
    if (query.line) params.set('line', query.line);
    if (query.tableType) params.set('table_type', query.tableType);
    if (query.search) params.set('search', query.search);
    if (query.page) params.set('page', String(query.page));
    if (query.pageSize) params.set('page_size', String(query.pageSize));
    const qs = params.toString();
    return get<PhotoStepChangeListResponse>(`/photostep-changes/${qs ? `?${qs}` : ''}`);
  },
};

// ===== 결재 상세페이지 J/O-layer 공유 필터 API =====

// claude 수정 (2026-11-27): 공유 필터 자동 적용 전환 — 저장 전 미리보기 추가, 추가·수정 응답에 일괄 적용 결과(applied) 포함
export const layerFilterSetsAPI = {
  list: (table: 'J' | 'O'): Promise<LayerFilterSet[]> =>
    get<LayerFilterSet[] | { results: LayerFilterSet[] }>(`/layer-filter-sets/?table=${table}`)
      .then((data) => (Array.isArray(data) ? data : data.results ?? [])),
  create: (table: 'J' | 'O', label: string, words: LayerFilterSet['words']): Promise<LayerFilterSaveResult> =>
    post<LayerFilterSaveResult>('/layer-filter-sets/', { table, label, words }),
  update: (id: number, label: string, words: LayerFilterSet['words']): Promise<LayerFilterSaveResult> =>
    patch<LayerFilterSaveResult>(`/layer-filter-sets/${id}/`, { label, words }),
  // claude 수정 (2026-11-28): 수정 미리보기는 수정 중인 필터 id 를 보내 그 필터의 옛 키워드 대신 새 키워드로 계산한다
  preview: (table: 'J' | 'O', words: LayerFilterSet['words'], id: number | null = null): Promise<LayerFilterPreview> =>
    post<LayerFilterPreview>('/layer-filter-sets/preview/', id === null ? { table, words } : { table, words, id }),
  delete: (id: number): Promise<void> => request(`/layer-filter-sets/${id}/`, { method: 'DELETE' }),
};

// ===== 공지사항 API =====

const listNotices = async () => {
  const data = await get<AdminNotice[]>('/notices/');
  return { data };
};

const latestNotice = async () => {
  const data = await get<AdminNotice | null>('/notices/latest/');
  return { data: data ?? null };
};

const getNotice = async (id: number) => {
  const data = await get<AdminNotice>(`/notices/${id}/`);
  return { data };
};

const createNotice = async (input: CreateNoticeInput) => {
  const data = await post<AdminNotice>('/notices/', input);
  return { data: data ?? null };
};

const updateNotice = async (id: number, input: UpdateNoticeInput) => {
  const data = await patch<AdminNotice>(`/notices/${id}/`, input);
  return { data: data ?? null };
};

const deleteNotice = async (id: number) => {
  await request(`/notices/${id}/`, { method: 'DELETE' });
  return { data: undefined };
};

export const noticesAPI = {
  list: listNotices,
  latest: latestNotice,
  get: getNotice,
  create: createNotice,
  update: updateNotice,
  delete: deleteNotice,
};

// ===== 가이드 API =====

const listGuides = async (params?: { guide_type?: string; feature_key?: string; search?: string }) => {
  const filtered = params
    ? Object.fromEntries(Object.entries(params).filter(([, v]) => v !== undefined && v !== ''))
    : {};
  const qs = Object.keys(filtered).length > 0 ? '?' + new URLSearchParams(filtered as Record<string, string>).toString() : '';
  const data = await get<{ results: Guide[]; count: number } | Guide[]>(`/guides/${qs}`);
  if (Array.isArray(data)) {
    return { data: { results: data, count: data.length } };
  }
  return { data };
};

const getGuide = async (id: number) => {
  const data = await get<Guide>(`/guides/${id}/`);
  return { data };
};

const createGuide = async (input: CreateGuideInput) => {
  const data = await post<Guide>('/guides/', input);
  return { data };
};

const updateGuide = async (id: number, input: Partial<CreateGuideInput>) => {
  const data = await patch<Guide>(`/guides/${id}/`, input);
  return { data };
};

const deleteGuide = async (id: number) => {
  await request(`/guides/${id}/`, { method: 'DELETE' });
  return { data: null };
};

// claude 수정 (2026-12-10): 포피바라 질문 답변 — 가이드 글을 근거로 사내 LLM 이 답한다(미설정·실패면 가이드 목록만)
const askPopybara = async (params: PopybaraAskParams) => {
  const data = await post<PopybaraAskResponse>('/popybara/ask/', params);
  return { data };
};

// claude 수정 (2026-12-11): X 에이전트 작업 결과 조회·중단(job 은 서명된 작업 id)
const getPopybaraJob = async (job: string) => {
  const data = await get<PopybaraJobStatus>(`/popybara/ask/${encodeURIComponent(job)}/`);
  return { data };
};

const cancelPopybaraJob = async (job: string) => {
  const data = await post<PopybaraCancelResponse>(`/popybara/ask/${encodeURIComponent(job)}/cancel/`);
  return { data };
};

export const popybaraAPI = {
  ask: askPopybara,
  job: getPopybaraJob,
  cancel: cancelPopybaraJob,
};

export const guidesAPI = {
  list: listGuides,
  get: getGuide,
  create: createGuide,
  update: updateGuide,
  delete: deleteGuide,
};

// ===== 사용자 관리 API =====

const listUsers = async (role?: string): Promise<{ data: UserWithRole[] }> => {
  const path = role ? `/users/?role=${role}` : '/users/';
  const data = await get<{ results: UserWithRole[]; count: number } | UserWithRole[]>(path);
  if (Array.isArray(data)) return { data };
  return { data: (data as { results: UserWithRole[] }).results };
};

// claude 수정 (2026-11-23): VOC @멘션 추천용 사용자 검색 — 이름·loginid·부서(UserViewSet search_fields)
const searchUsers = async (query: string): Promise<{ data: UserWithRole[] }> => {
  const data = await get<{ results: UserWithRole[]; count: number } | UserWithRole[]>(
    `/users/?search=${encodeURIComponent(query)}`,
  );
  if (Array.isArray(data)) return { data };
  return { data: data.results };
};

const createUser = async (input: CreateUserInput): Promise<{ data: UserWithRole }> => {
  const data = await post<UserWithRole>('/users/', input);
  return { data };
};

const deleteUser = async (id: number): Promise<void> => {
  await request(`/users/${id}/`, { method: 'DELETE' });
};

const getUsersForAssignment = async (role?: string): Promise<{ data: UserForAssignment[] }> => {
  const path = role ? `/users/for-assignment/?role=${encodeURIComponent(role)}` : '/users/for-assignment/';
  const data = await get<UserForAssignment[]>(path);
  return { data: Array.isArray(data) ? data : [] };
};

const assignRole = async (userId: number, role: UserRole): Promise<{ data: UserWithRole }> => {
  const data = await post<UserWithRole>(`/users/${userId}/assign-role/`, { role });
  return { data };
};

/**
 * 메일 수신 설정 변경 (본인 또는 MASTER 만 가능).
 * receiveAll=true 면 '전체 받기'로 전환되고 개별 라인 선택은 비워진다.
 */
const updateMailLines = async (
  userId: number,
  receiveAll: boolean,
  lines: string[] = [],
): Promise<{ data: MailLinesResponse }> => {
  const data = await patch<MailLinesResponse>(`/users/${userId}/mail-lines/`, {
    receive_all: receiveAll,
    lines,
  });
  return { data };
};

/**
 * VOC 등록 알림 메일 수신 설정 변경(MASTER 전용, 본인 또는 MASTER 만 가능).
 */
const updateVocMail = async (
  userId: number,
  receiveVocMail: boolean,
): Promise<{ data: VocMailResponse }> => {
  const data = await patch<VocMailResponse>(`/users/${userId}/voc-mail/`, {
    receive_voc_mail: receiveVocMail,
  });
  return { data };
};

/**
 * 상신 알림 메일 수신 설정 변경(TE_P 전용, 본인 또는 MASTER 만 가능).
 */
const updateSubmitMail = async (
  userId: number,
  receiveSubmitMail: boolean,
): Promise<{ data: SubmitMailResponse }> => {
  const data = await patch<SubmitMailResponse>(`/users/${userId}/submit-mail/`, {
    receive_submit_mail: receiveSubmitMail,
  });
  return { data };
};

export const usersAPI = {
  list: listUsers,
  search: searchUsers,
  create: createUser,
  remove: deleteUser,
  forAssignment: getUsersForAssignment,
  assignRole: assignRole,
  updateMailLines: updateMailLines,
  updateVocMail: updateVocMail,
  updateSubmitMail: updateSubmitMail,
};

// ===== 나만의 그룹 API =====

const listUserGroups = async (): Promise<UserGroup[]> => {
  const data = await get<UserGroup[]>('/user-groups/');
  return Array.isArray(data) ? data : [];
};

const getUserGroup = async (id: number): Promise<UserGroup> => {
  return get<UserGroup>(`/user-groups/${id}/`);
};

const createUserGroup = async (name: string): Promise<UserGroup> => {
  return post<UserGroup>('/user-groups/', { name });
};

const renameUserGroup = async (id: number, name: string): Promise<UserGroup> => {
  return patch<UserGroup>(`/user-groups/${id}/`, { name });
};

const deleteUserGroup = async (id: number): Promise<void> => {
  await request(`/user-groups/${id}/`, { method: 'DELETE' });
};

const getAvailableGroupMembers = async (groupId: number): Promise<AvailableGroupMember[]> => {
  const data = await get<AvailableGroupMember[]>(`/user-groups/${groupId}/available-members/`);
  return Array.isArray(data) ? data : [];
};

const addGroupMember = async (groupId: number, userId: number): Promise<UserGroup> => {
  return post<UserGroup>(`/user-groups/${groupId}/add-member/`, { user_id: userId });
};

const removeGroupMember = async (groupId: number, userId: number): Promise<UserGroup> => {
  return post<UserGroup>(`/user-groups/${groupId}/remove-member/`, { user_id: userId });
};

export const userGroupsAPI = {
  list: listUserGroups,
  get: getUserGroup,
  create: createUserGroup,
  rename: renameUserGroup,
  delete: deleteUserGroup,
  availableMembers: getAvailableGroupMembers,
  addMember: addGroupMember,
  removeMember: removeGroupMember,
};

// ===== 주소록(통보처 프리셋) API =====

const listAddressBooks = async (): Promise<AddressBook[]> => {
  const data = await get<AddressBook[]>('/address-books/');
  return Array.isArray(data) ? data : [];
};

const createAddressBook = async (
  name: string,
  members: NotifierRef[]
): Promise<AddressBook> => {
  return post<AddressBook>('/address-books/', { name, members_input: members });
};

const updateAddressBook = async (
  id: number,
  payload: { name?: string; members?: NotifierRef[] }
): Promise<AddressBook> => {
  const body: Record<string, unknown> = {};
  if (payload.name !== undefined) body.name = payload.name;
  if (payload.members !== undefined) body.members_input = payload.members;
  return patch<AddressBook>(`/address-books/${id}/`, body);
};

const deleteAddressBook = async (id: number): Promise<void> => {
  await request(`/address-books/${id}/`, { method: 'DELETE' });
};

const addAddressBookMembers = async (
  id: number,
  loginids: string[]
): Promise<AddressBookAddMembersResult> => {
  return post<AddressBookAddMembersResult>(`/address-books/${id}/add-members/`, { loginids });
};

export const addressBooksAPI = {
  list: listAddressBooks,
  addMembers: addAddressBookMembers,
  create: createAddressBook,
  update: updateAddressBook,
  delete: deleteAddressBook,
};

// ===== 폼 옵션 API =====

const getOptions = (url: string): Promise<string[]> =>
  get<{ options: string[] }>(url).then((r) => r.options);

const getStepOptions = (url: string): Promise<StepInfo[]> =>
  get<{ options: StepInfo[] }>(url).then((r) => r.options || []);

export const formOptionsAPI = {
  getProcesses: (line: string): Promise<string[]> =>
    getOptions(`/form-options/processes/?line=${encodeURIComponent(line)}`),

  getProducts: (line: string, process?: string, processId?: string): Promise<string[]> => {
    const params = new URLSearchParams({ line });
    if (process) {
      params.append('process', process);
    }
    if (processId) {
      params.append('process_id', processId);
    }
    return getOptions(`/form-options/products/?${params.toString()}`);
  },

  getProcessId: (line: string, product?: string, process?: string): Promise<string[]> => {
    const params = new URLSearchParams({ line });
    if (product) {
      params.append('product', product);
    }
    if (process) {
      params.append('process', process);
    }
    return getOptions(`/form-options/process-id/?${params.toString()}`);
  },

  getJobFileLayer: (line: string, process: string): Promise<StepInfo[]> =>
    getStepOptions(`/form-options/job-file-layer/?line=${encodeURIComponent(line)}&process=${encodeURIComponent(process)}`),

  getOvlLayer: (line: string, process: string): Promise<StepInfo[]> =>
    getStepOptions(`/form-options/ovl-layer/?line=${encodeURIComponent(line)}&process=${encodeURIComponent(process)}`),

  // claude 수정 (2026-10-15): 응답이 layerid 문자열 목록 → {layerid, stepseq} 목록으로 바뀌었다.
  getLayerIds: (line: string, process: string): Promise<LayerStepOption[]> =>
    get<{ options: LayerStepOption[] }>(`/form-options/layer-ids/?line=${encodeURIComponent(line)}&process=${encodeURIComponent(process)}`)
      .then((r) => r.options || []),

  getMapNames: (line: string): Promise<string[]> =>
    getOptions(`/form-options/map-names/?line=${encodeURIComponent(line)}`),

  getMapInfo: (line: string, partid: string): Promise<MapInfo> =>
    get<MapInfo>(`/form-options/map-info/?line=${encodeURIComponent(line)}&partid=${encodeURIComponent(partid)}`),

  // claude 수정 (2026-11-10): '숫자 확인 필수' 사진 첨부 기준값 조회 신설
  getNumCheckConfig: (): Promise<NumCheckConfig> =>
    get<NumCheckConfig>('/form-options/num-check-config/'),

  // claude 수정 (2026-11-16): J/O-ayer '자동 미진행' 키워드 조회 추가
  getLayerNpKeywords: (): Promise<LayerNpKeywords> =>
    get<LayerNpKeywords>('/form-options/layer-np-keywords/'),

  getBarcodeOptions: (product_name: string): Promise<{ label: string; spec: string }[]> =>
    get<{ options: { label: string; spec: string }[] }>(
      `/form-options/barcode/?product_name=${encodeURIComponent(product_name)}`
    ).then((r) => r.options || []),

  getBbExternalData: (entry: { location: string; product: string; process_id: string }): Promise<PhotoStepOption[]> => {
    return get<{ options: PhotoStepOption[] }>(
      `/form-options/bb-external/?location=${encodeURIComponent(entry.location)}&product=${encodeURIComponent(entry.product)}&process_id=${encodeURIComponent(entry.process_id)}`
    ).then((r) => r.options || []);
  },
};

// ===== 이미지 업로드 API =====

export interface UploadImageResult {
  path: string;
  url: string;
  original_name: string;
  size: number;
}

export const uploadImageAPI = {
  upload: (file: File): Promise<UploadImageResult> => {
    const token = getToken();
    const headers: Record<string, string> = {};
    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
    }

    return new Promise((resolve, reject) => {
      const formData = new FormData();
      formData.append('image', file);

      // claude 수정 (2026-12-17): 업로드도 토큰 만료 시 재발급·재시도·SSO 이동을 같이 받도록 fetchWithAuthRetry 사용
      fetchWithAuthRetry('/upload-image/', {
        method: 'POST',
        headers,
        body: formData,
        credentials: 'include',
      })
        .then(async (res) => {
          if (!res.ok) {
            let errMsg = `HTTP ${res.status}`;
            try {
              const body = await res.json();
              errMsg = body.error || JSON.stringify(body);
            } catch {
              //
            }
            throw new Error(errMsg);
          }
          return res.json();
        })
        .then((data: UploadImageResult) => resolve(data))
        .catch((err) => reject(err));
    });
  },
};

// ===== 동영상 업로드 API =====

export interface UploadVideoResult {
  path: string;
  url: string;
  original_name: string;
  size: number;
}

export const uploadVideoAPI = {
  upload: (file: File): Promise<UploadVideoResult> => {
    const token = getToken();
    const headers: Record<string, string> = {};
    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
    }

    return new Promise((resolve, reject) => {
      const formData = new FormData();
      formData.append('video', file);

      // claude 수정 (2026-12-17): 업로드도 토큰 만료 시 재발급·재시도·SSO 이동을 같이 받도록 fetchWithAuthRetry 사용
      fetchWithAuthRetry('/upload-video/', {
        method: 'POST',
        headers,
        body: formData,
        credentials: 'include',
      })
        .then(async (res) => {
          if (!res.ok) {
            let errMsg = `HTTP ${res.status}`;
            try {
              const body = await res.json();
              errMsg = body.error || JSON.stringify(body);
            } catch {
              //
            }
            throw new Error(errMsg);
          }
          return res.json();
        })
        .then((data: UploadVideoResult) => resolve(data))
        .catch((err) => reject(err));
    });
  },
};
