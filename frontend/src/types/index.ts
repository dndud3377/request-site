// ===== Auth / Role Types =====

// 역할 타입 (null 제외 - 기본)
// PL_GL = 해외 제품 담당자. 권한은 PL 과 동일하고 **조회 범위만** 다르다 —
// 해외 의뢰서(RequestDocument.is_overseas)와 본인이 올린 문서만 본다.
// 국내 PL 의 조회 범위는 그대로라 격리는 단방향이다(국내 → 해외 O, 해외 → 국내 X).
// claude 수정 (2026-12-28): TE_Q 추가 — TE_P 와 같은 P팀으로 권한이 모두 같다(P·Q 단계를 함께 담당)
export type UserRole = 'PL' | 'PL_GL' | 'TE_R' | 'TE_P' | 'TE_Q' | 'TE_J' | 'TE_O' | 'TE_E' | 'MASTER' | 'NONE';

// 제품 담당자 계열 역할 — 지정 PL·영업합의자·후결자 후보가 되는 역할이다.
export const PL_ROLES: UserRole[] = ['PL', 'PL_GL'];

/** 이 역할이 제품 담당자(국내·해외 공통)인가 — PL 전용 기능의 판정에 쓴다. */
export const isPlRole = (role: string | null | undefined): boolean =>
  role === 'PL' || role === 'PL_GL';

/** 해당 지역 의뢰서의 결재선 후보가 될 수 있는 역할 (백엔드 UserProfile.pl_role_for 와 동일 규칙) */
export const plRoleFor = (isOverseas: boolean | undefined): UserRole =>
  isOverseas ? 'PL_GL' : 'PL';

// null 을 포함한 역할 타입
export type UserRoleWithNull = UserRole | null | 'NONE';

export interface MockUser {
  id: number;
  username: string;
  name: string;
  role: UserRoleWithNull;
  department: string;
  email: string;
}

export interface UserInfo {
  id: number;
  username: string;
  name: string;
  role: UserRoleWithNull;
  department: string;
  email: string;
}


export interface Line {
  id: number;
  name: string;
  order: number;
}

// ===== 변경 현황 (api_photosteps* 동기화 변경 이력) =====

export type PhotoStepChangeTableType = 'MF' | 'OV' | 'CD';

export interface PhotoStepChangeRow {
  stepseq: string;
  descript: string;
  recipeid: string;
  areaname: string;
  eqptype: string;
  layerid: string;
  updated: string;
}

export interface PhotoStepChangeGroup {
  sync_run_id: string;
  line: string;
  table_type: PhotoStepChangeTableType;
  processid: string;
  detected_at: string;
  added: PhotoStepChangeRow[];
  removed: PhotoStepChangeRow[];
}

export interface PhotoStepChangeListResponse {
  count: number;
  page: number;
  page_size: number;
  truncated: boolean;
  results: PhotoStepChangeGroup[];
}


export type Status =
  | 'draft'
  | 'submitted'
  | 'under_review'
  | 'pause'
  | 'approved'
  | 'rejected';

// claude 수정 (2026-12-21): MASTER 가 결재를 유지한 채 내용만 고칠 수 있는 문서 상태(진행 중·중단)
export const MASTER_EDIT_STATUSES: readonly Status[] = ['under_review', 'pause'];

// claude 수정 (2026-11-04): 중복 상신 차단 — GET /documents/duplicate-check/ 응답 타입 신설
/** 새로 상신하려는 내용과 같은(라인·제품·process_id) 반려/검토중/중단 문서. */
export interface DuplicateDocument {
  id: number;
  title: string;
  status: Extract<Status, 'rejected' | 'under_review' | 'pause'>;
  requester_name: string;
  /** 호출자가 결재 현황에서 이 문서를 열 수 있는지(해외 PL 은 국내 문서를 못 연다). */
  can_open: boolean;
}

export interface DuplicateCheckResponse {
  duplicate: DuplicateDocument | null;
}

// claude 수정 (2026-12-10): 포피바라 결재 경로 미리보기(POST /documents/route-preview/) 요청·응답 타입
/** 결재 경로 미리보기 요청 — 작성 중인 의뢰 상세와 J-ayer 행(st·pp 만 쓰인다). */
export interface RoutePreviewParams {
  detail: object;
  jayerRows: { st: string; pp: string }[];
  post_approver_count: number;
}

/** 결재 경로 미리보기 응답 — 구역 순서대로 agent 코드 목록(빈 배열 = 이번 경로에 없는 구역). */
export interface RoutePreviewResponse {
  zones: string[][];
}

// claude 수정 (2026-12-10): 포피바라 질문 답변(POST /popybara/ask/) 요청·응답 타입
export interface PopybaraAskParams {
  question: string;
  /** 지금 작성 단계 이름(화면 이름만). */
  step_label: string;
  /** 요청 목적 이름(화면 이름만). */
  request_purpose: string;
  // claude 수정 (2026-12-11): X 에이전트를 건너뛰고 LLM 으로 바로 답받기(X 실패·사용자 중단 후)
  /** true 면 X 에이전트를 건너뛰고 사내 LLM 으로 답한다. */
  skip_agent?: boolean;
  // claude 수정 (2026-12-13): 질문은 늘 X 먼저 — X 접수에 실패하면 LLM 대신 agent_failed(서버에 X 가 없으면 바로 LLM)
  /** true 면 X 접수에 실패했을 때 LLM 으로 넘기지 않고 `{mode: 'agent_failed'}` 를 받는다. */
  agent_only?: boolean;
  // claude 수정 (2026-12-11): 포피바라 5단계 — 채팅 기억·화면 오류·열람 의뢰서를 LLM 근거로 함께 보낸다
  /** 이번 채팅의 이전 질문·답(오래된 것부터). 새 채팅이면 빈 배열. */
  history?: PopybaraChatTurn[];
  /** 의뢰서 화면에서 가장 최근 '다음'·상신 때 난 검증 오류 문구. */
  error_messages?: string[];
  /** 결재 현황에서 열어 둔 의뢰서 id(서버가 볼 권한을 확인한 뒤 결재 상태를 요약한다). */
  document_id?: number;
  // claude 수정 (2026-12-13): 작성 중 의뢰서 원인 분석·상신 전 검토 — 입력값 글·검토 여부·과거 반려 당시 의뢰서용 칸 이름표
  /** 의뢰서 화면의 작성 중 의뢰서 글('[#번호] 단계 · 칸 이름: 값' 줄, 사람 정보 제외). */
  form_text?: string;
  /** true 면 상신 전 검토 — 서버가 과거 사람 반려 이력을 함께 보내 반려될 수 있는 부분을 짚게 한다. */
  review?: boolean;
  /** 검토 때 과거 반려 당시 의뢰서를 같은 칸 이름으로 바꾸는 이름표. */
  field_labels?: PopybaraFieldLabels;
}

/** 칸 이름표 — 의뢰 상세(detail)와 J-ayer·O-ayer·뼈찜 표 열마다 {키: 화면 이름}. */
export interface PopybaraFieldLabels {
  detail: Record<string, string>;
  jayer: Record<string, string>;
  oayer: Record<string, string>;
  bb: Record<string, string>;
}

/** 채팅 기록 한 줄 — 사용자 질문(user) 또는 포피바라 답(assistant). */
export interface PopybaraChatTurn {
  role: 'user' | 'assistant';
  content: string;
}

export interface PopybaraAskGuide {
  id: number;
  title: string;
  feature_key: GuideFeatureKey | null;
  /** 본문 앞부분(HTML 을 뺀 글자). */
  snippet: string;
}

// claude 수정 (2026-12-11): X 에이전트 접수 응답(mode 'agent')과 LLM 응답(mode 'llm')으로 나눔
// claude 수정 (2026-12-11): 근거가 없어도 LLM 을 부르게 바뀜 + 채팅 기록이 길어 앞부분을 뺐는지(history_trimmed)
/** 사내 LLM 응답. answer 가 null 이면 LLM 미설정·실패 — 화면은 가이드 목록(있으면)만 보여 준다. */
export interface PopybaraLlmResponse {
  mode: 'llm';
  source: 'llm';
  answer: string | null;
  llm_used: boolean;
  /** 채팅 기록이 길어 가장 오래된 대화를 빼고 보냈다. */
  history_trimmed: boolean;
  guides: PopybaraAskGuide[];
}

/** X 에이전트가 질문을 접수했다 — job 으로 결과를 조회한다. */
export interface PopybaraAgentAccepted {
  mode: 'agent';
  job: string;
}

// claude 수정 (2026-12-13): agent_only 질문을 X 가 받지 못함(LLM 으로 넘기지 않음)
export interface PopybaraAgentFailed {
  mode: 'agent_failed';
}

export type PopybaraAskResponse = PopybaraLlmResponse | PopybaraAgentAccepted | PopybaraAgentFailed;

/** X 작업 조회 결과 — running: 분석 중 / done: 답 / fallback: 실패·빈 답·구현 노출(화면이 LLM 으로 분석할지 묻는다). */
export type PopybaraJobStatus =
  | { status: 'running' }
  | { status: 'done'; answer: string; source: 'agent' }
  | { status: 'fallback' };

export interface PopybaraCancelResponse {
  interrupted: boolean;
}

export interface DuplicateCheckParams {
  line: string;
  partid_selection: string;
  process_id: string;
  request_purpose: string;
  /** 상신하려는 문서 자신(이미 저장된 경우). */
  exclude_id?: number | null;
}

// VOC 는 결재가 아니므로 반려 개념이 없다 — 잘못 올린 글도 답변 완료로 마무리한다.
export type VocStatus = 'checking' | 'completed';

// SA = 영업/기술지원 합의자(PL 검토와 병렬, 상신 시 지정했을 때만 존재)
// RA = R 후결자(고정, RFG 팀), PA = 제품 후결자(작성자가 지정한 PL), RS = System R
// claude 수정 (2026-12-28): Q(P 가 끝난 뒤 열리는 QQQ 단계)·QV(Q 검토자) 추가
export type AgentType = 'PL' | 'R' | 'RV' | 'P' | 'PV' | 'Q' | 'QV' | 'J' | 'O' | 'E' | 'EV' | 'RA' | 'PA' | 'SA' | 'RS';
export type StepAction = 'pending' | 'approved' | 'rejected' | 'skip';

// claude 수정 (2026-12-28): 역할 1개 → 담당 단계 여러 개 — TE_P·TE_Q 가 P·Q 단계를 함께 담당한다(백엔드 _ROLE_TO_AGENTS 와 같다)
/** 역할 → 담당 단계 (null 제외) */
export const ROLE_TO_AGENTS: Partial<Record<UserRole, AgentType[]>> = {
  TE_R: ['R'],
  TE_P: ['P', 'Q'],
  TE_Q: ['P', 'Q'],
  TE_J: ['J'],
  TE_O: ['O'],
  TE_E: ['E'],
};

export interface ApprovalStepFrontend {
  id: number;
  agent: AgentType;
  action: StepAction;
  acted_at: string | null;
  comment?: string;
  is_parallel?: boolean;  // J, O 병렬 표시용
  assignee_loginid?: string; // 담당자 loginid
  assignee_name?: string;    // 담당자 이름
  assignee_mail?: string | null; // 담당자 이메일 (결재 경로 탭 표시용)
  // claude 수정 (2026-11-12): 실제 합의·반려 처리자(대신 처리한 MASTER·같은 팀원). 처리한 단계는 담당자 대신 이 사람을 표시한다.
  acted_by_loginid?: string | null;
  acted_by_name?: string;
  acted_by_mail?: string | null;
  // claude 수정 (2026-11-30): 재합의로 대기중이 된 J/O 의 관여 이력 — 철회 확인 대상(관여한 팀) 화면 판정용
  was_involved?: boolean;
  round: number;             // 상신 회차
  created_at?: string | null; // 단계 생성일시 (R 단계의 경우 해당 회차 상신 시각)
  review_started_at?: string | null; // 대기중→검토중 전환 시각(검토중 클릭·지정·지정 PL 변경). 상신 때부터 담당자가 정해진 단계는 null
  due_date?: string | null;   // 완료 기한 (YYYY-MM-DD)
  zone_index?: number | null; // 이 단계가 속한 구역의 0-based 인덱스(1구역=0, 2구역=1, ...). 철회 '이전 회차 도달 구역' 확인 UI에 쓴다.
}

// 결재 경로 변경(change-route) 요청 본문 — 실린 항목만 서버가 처리한다.
// PL·합의자·후결자는 변경 후 최종 loginid 목록(합의 완료자 포함), 통보처는 {loginid, name} 목록.
export interface RouteNotifier {
  loginid: string;
  name: string;
}
export interface ChangeRoutePayload {
  designated_pl_loginids?: string[];
  sales_agreer_loginids?: string[];
  sales_agreer_none_reason?: string; // 합의자가 필수인 문서에서 SA 를 모두 제외할 때 함께 보내는 미지정 사유
  post_approver_loginids?: string[];
  notifiers?: RouteNotifier[];
}

// 결재 중단(PAUSE) 요청 상태
export type PauseState = 'requested' | 'confirmed' | 'rejected' | 'cancelled' | 'resumed';

// 활성 중단 요청 정보 (서버 pause_request 필드)
export interface PauseRequestInfo {
  id: number;
  state: PauseState;
  reason: string;
  requester_loginid?: string | null;
  requester_name: string;
  round: number;
  target_step_ids: number[];   // 요청 시점의 pending 단계 id (전원 확인 대상)
  confirmed_step_ids: number[]; // '중단 확인'된 단계 id
  created_at: string;
}

// 의뢰서 철회 요청 상태 ('확정'은 문서가 삭제되므로 저장되지 않는다)
export type WithdrawState = 'requested' | 'rejected' | 'cancelled';

// 확인 대기 중인 철회 요청 정보 (서버 withdraw_request 필드)
export interface WithdrawRequestInfo {
  id: number;
  state: WithdrawState;
  reason: string;
  requester_loginid?: string | null;
  requester_name: string;
  round: number;
  target_step_ids: number[];    // 요청 시점의 pending 단계 id (전원 확인 시 의뢰서 삭제)
  confirmed_step_ids: number[]; // '철회 확인'된 단계 id
  created_at: string;
}

// ===== Domain Models =====

/** 검토 항목의 검토자 1명 (결재선 ApprovalStep 과 무관 — 결재 경로에는 표시되지 않는다) */
export interface ReviewItemReviewer {
  id: number;
  loginid: string;
  name: string;
  confirmed: boolean;
  confirmed_at: string | null;
}

/**
 * J-ayer 검토 항목. 마스터 목록의 문서별 사본이며, J 단계가 열리는 시점에 채워진다.
 * 결재가 진행 중인 동안에는 다른 문서에서의 추가·제목수정·삭제가 함께 반영된다.
 */
export interface ReviewItem {
  id: number;
  title: string;
  reviewers: ReviewItemReviewer[];
  is_done: boolean;
  created_at: string;
}

/**
 * 결재 현황·홈 목록이 쓰는 detail 값만 담은 요약 — 목록 응답 전용 필드.
 * 목록에는 additional_notes(위저드 상세 JSON 전체)가 실리지 않는다(2026-09, 로딩 속도).
 * 백엔드 `RequestDocumentListSerializer.get_detail_summary` 와 1:1 로 대응한다.
 */
export interface DocDetailSummary {
  line: string;
  request_purpose: string;
  other_purpose: string[];
  map_type: string;
  process_selection: string;
  partid_selection: string;
  process_id: string;
  /** ADI CD 변경의 '동일 변경 적용 대상' 추가 건수(원본 adi_cd_extra_targets 의 길이) */
  adi_cd_extra_count: number;
  /** ADI CD 변경의 '동일 변경 적용 대상' 전체(첫 대상 + 추가 대상). ADI CD 변경이 아니면 빈 배열 */
  adi_cd_targets: AdiCdTargetSummary[];
}

/** 목록 요약에 실리는 '동일 변경 적용 대상' 1건 — AdiCdTarget 에서 편집용 id 를 뺀 값 */
export interface AdiCdTargetSummary {
  partid_selection: string;
  process_id: string;
}

// claude 수정 (2026-10-27): 공유 그룹 멤버가 대신 상신한 회차를 결재 경로에 표시하기 위해 추가
/** 회차별 실제 상신자 (RoundSubmissionSerializer) */
export interface RoundSubmitter {
  round: number;
  submitter_loginid: string | null;
  submitter_name: string;
  submitter_email: string;
  submitted_at: string;
}

// claude 수정 (2026-12-07): 상세 '공정' 탭 적용된 Map Option 회차별 기록(백엔드 RequestDocument.applied_map_option_snapshots, api/applied_map_option.py)
// status 값은 백엔드 map_type.STATUS_MATCHED / STATUS_NO_ENTRY 와 같아야 한다.
export const APPLIED_MAP_OPTION_STATUS_MATCHED = 'matched';
export const APPLIED_MAP_OPTION_STATUS_NO_ENTRY = 'no_entry';
export type AppliedMapOptionSnapshotStatus = typeof APPLIED_MAP_OPTION_STATUS_MATCHED | typeof APPLIED_MAP_OPTION_STATUS_NO_ENTRY;

export interface AppliedMapOptionSnapshot {
  /** matched = MapName 행을 찾아 AAA5 를 읽음(옵션이 0개일 수도 있다) / no_entry = 3구역 진입 시 행 없음 */
  status: AppliedMapOptionSnapshotStatus;
  /** 기록 당시 AAA5 원본 */
  aaa5: string;
  // claude 수정 (2026-12-08): AAA8(숫자 1개)도 같은 키워드 규칙으로 매칭해 options 에 합집합으로 들어간다 — 이전 기록에는 없어 선택 필드
  /** 기록 당시 AAA8 원본 */
  aaa8?: string;
  /** 키워드 규칙으로 매칭된 Map Option 번호(1~11, 오름차순) */
  options: number[];
  partid: string;
  /** 기록 시각(ISO) — 3구역이 열린 시각 */
  captured_at: string;
}

// claude 수정 (2026-11-30): 숫자 확인 잠금 예외 기준값(백엔드 RequestDocument.num_check_baseline 응답)
export interface NumCheckBaseline {
  num_check: string;
  num_check_value: string;
  num_check_images: string[];
}

export interface RequestDocument {
  id: number;
  title: string;
  requester_name: string;
  requester_email: string;
  requester_department: string;
  product_name: string;
  reference_materials: string;
  /** 위저드 상세 JSON 전체. **목록 응답에는 실리지 않는다** — 상세 조회·반려 스냅샷·투어 시드에만 있다. */
  additional_notes?: string;
  /** 목록 응답 전용 detail 요약. 상세 조회 응답에는 없다(그쪽은 additional_notes 를 그대로 판다). */
  detail_summary?: DocDetailSummary;
  status: Status;
  production_date: string | null;
  created_at: string;
  updated_at: string;
  submitted_at: string | null;
  designated_pl_loginid?: string | null;
  designated_pl_name?: string;
  approval_steps?: ApprovalStepFrontend[];
  notifier_mails?: Record<string, string>; // 통보처 loginid → 이메일 (결재 경로 탭 표시용)
  // claude 수정 (2026-10-27): 공유 그룹은 상신 이후에도 이어진다(결재 완료 전까지 지정·변경 가능)
  // 공유 그룹 — 작성자가 지정한 그룹 1개. 변경은 set-shared-group 액션으로만 한다(읽기 전용).
  shared_group?: number | null;
  shared_group_name?: string | null;
  is_shared_with_me?: boolean;     // 공유 그룹이 내가 멤버인 그룹인가(의뢰자 무관) — 결재 현황·홈 '공유' 탭 조건
  can_act_as_requester?: boolean;  // 의뢰자 본인·공유 그룹 멤버(MASTER 미포함) — 결재 현황 의뢰자 기능 버튼 노출 기준
  round_submitters?: RoundSubmitter[]; // 회차별 실제 상신자 (상세 응답 전용, 이 기능 이전 회차는 없음)
  // 서버가 요청자 기준으로 계산해 내려주는 권한 플래그 (읽기 전용)
  requester_loginid?: string | null;
  can_edit?: boolean;
  can_withdraw?: boolean;
  can_request_pause?: boolean; // 중단 요청 가능(작성자 본인·공유 그룹 멤버·진행 중·기존 요청 없음)
  can_resume?: boolean;        // 재개 가능(작성자 본인·공유 그룹 멤버·pause 상태)
  can_requester_resubmit?: boolean; // 중단요청 없이 즉시 재상신 가능(작성자 본인·공유 그룹 멤버·PL 검토 단계·R 등 다음 단계 미생성)
  pause_request?: PauseRequestInfo | null; // 활성 중단 요청 (없으면 null)
  withdraw_request?: WithdrawRequestInfo | null; // 확인 대기 중인 철회 요청 (없으면 null)
  post_approver_fixed_loginid?: string | null; // 고정 후결자(.env) loginid — '🔒 고정' 표시/변경 잠금용
  post_approver_fixed_name?: string | null;    // 고정 후결자(.env) 표시 이름 — RA 단계 생성 전 결재 경로 탭 미리보기용
  // claude 수정 (2026-11-05): 요청자 기준 값으로 변경 — MASTER 는 항상 false(MAP 정보 잠금 예외)
  map_info_locked?: boolean;                   // R(+RV)/고정 후결자 합의 이력이 있는 문서 — 편집 화면 MAP 정보·요청 목적·라인~조리법 read-only
  // claude 수정 (2026-11-30): R 이 마지막으로 합의한 회차의 숫자 확인 값 — 잠긴 문서의 숫자 확인 칸 잠금 판정 기준(없으면 null)
  num_check_baseline?: NumCheckBaseline | null;
  review_items?: ReviewItem[];                 // J-ayer 검토 항목 (상세 응답)
  my_pending_review_items?: number;            // 내가 검토자인 미확인 항목 수 (목록 응답, MY 탭 조건)
  my_mark_category?: number | null;            // 내 개인 마킹 범주 id (목록 응답, 표시 없으면 null). 다른 사용자에게는 노출되지 않는다.
  // POP3 완료 알림 메일 제목에 product_name 이 포함된 적이 있는지 (읽기 전용, 서버 스케줄러만 갱신)
  mail_completion_matched?: boolean;
  // claude 수정 (2026-10-29): MAP 목적 'MM/DD 예정' 배지용 — 라인+제품 기준 가장 가까운 미래 예정일(YYYY-MM-DD, 목록 응답 전용, 대상 아니면 null)
  map_scheduled_date?: string | null;
  // J/O-layer 자동 채움 값이 마스터 DB와 달라졌는지 (읽기 전용, 스케줄러 10분 주기 갱신 — docs/REQUEST.md 참고)
  layer_drift_detected?: boolean;
  // 마스터 DB 변경 감지로 자동 반려된 문서인지 (읽기 전용) — 반려 후에도 결재 현황에 '변경 감지' 배지를 유지한다
  layer_drift_auto_rejected?: boolean;
  // claude 수정 (2026-10-28): 상세 모달 XXXXXX 페이지용 — 상신 시점 XXXXXX 스냅샷 행 (상세 응답만, 읽기 전용)
  extra_layer_snapshot?: ExtraLayerSnapshotRow[];
  // claude 수정 (2026-12-28): XXXXXX '정규' 탭 — J-ayer ↔ XXXXXX 매칭 결과 (상세 응답만, 읽기 전용)
  extra_layer_match?: ExtraLayerMatch;
  // 해외 의뢰서 여부 (읽기 전용). 의뢰자 역할로 최초 상신 시 서버가 확정한다.
  // 결재선 후보(지정 PL·영업합의자·후결자) 목록을 어느 역할로 부를지 이 값으로 고른다 — plRoleFor.
  is_overseas?: boolean;
  // 영업/기술지원 합의자 미지정 사유의 회차별 기록 `{"1": "사유"}` (읽기 전용). 결재 경로 탭 SA 행에 표시한다.
  // 해당 회차에 합의자가 없고 예외 구역 값이 기본값과 달랐을 때만 그 회차 키가 있다.
  sales_agreer_none_reasons?: Record<string, string>;
  // 합의자(SA) 지정이 필수인 문서인지 (읽기 전용) — 결재 경로 변경 모달이 미지정 사유 입력칸을 보일지 정한다.
  requires_sales_agreer?: boolean;
  // claude 수정 (2026-12-07): 공정 탭 적용된 Map Option 회차별 기록 `{"1": AppliedMapOptionSnapshot}` (읽기 전용, 3구역 진입 시 서버가 기록). 배포 전 문서는 null 일 수 있다.
  applied_map_option_snapshots?: Record<string, AppliedMapOptionSnapshot> | null;
  // claude 수정 (2026-12-09): 지금 APPLIED_MAP_OPTION_KEYWORDS 에 등록된 Map Option 번호(오름차순, 읽기 전용) — 공정 탭 안내 문구용.
  // applied_map_option_snapshots 의 options 도 서버가 이 규칙으로 다시 매칭해 내려준다. 배포 전 응답에는 없을 수 있다.
  applied_map_option_registered?: number[];
}

/**
 * GET /api/documents/{id}/layer-drift/ 응답. 캐시된 diff를 그대로 반환한다(실시간 재계산 아님).
 * 값 변경은 옛 값 removed + 새 값 added 한 쌍으로 표현한다(변경 현황 `PhotoStepChangeRow`와 같은 관례,
 * 화면도 그 상세보기와 동일한 구성을 쓴다 — `ApprovalPage.tsx` 참고). J/O-layer 표에는 areaname 컬럼이
 * 없어 removed 쪽 areaname은 항상 빈 문자열이다.
 */
export interface LayerDriftStepRow {
  stepseq: string;
  descript: string;
  recipeid: string;
  areaname: string;
  layerid: string;
}

export interface LayerDriftGroup {
  removed: LayerDriftStepRow[];
  added: LayerDriftStepRow[];
}

export interface LayerDriftResponse {
  detected: boolean;
  checked_at: string | null;
  jayer: LayerDriftGroup;
  oayer: LayerDriftGroup;
  extra: LayerDriftGroup;
}

/**
 * 결재 현황에서 개인이 의뢰서에 마킹할 때 쓰는 범주. 다른 사용자와 공유되지 않는다.
 * color 는 공지 작성 에디터(RichTextEditor)의 테마 색상/표준 색상 팔레트에서 고른 hex 값(#RRGGBB)이다.
 */
export interface PersonalMarkCategory {
  id: number;
  name: string;
  color: string;
  order: number;
}

// claude 수정 (2026-11-09): 결재 현황 '나만의 필터' API 응답 타입(/api/filter-presets/)
/**
 * 결재 현황 필터 바의 '나만의 필터' 한 건 — 라인·목적·MAP 목적 선택값 목록을 이름 붙여 저장한 것.
 * 사용자별 개인 데이터라 다른 사용자와 공유되지 않는다. order 는 서버가 정하며 reorder API 로만 바뀐다.
 */
export interface PersonalFilterPreset {
  id: number;
  name: string;
  lines: string[];
  purposes: string[];
  map_purposes: string[];
  order: number;
}

/** 나만의 필터 저장·덮어쓰기 요청 본문(일부만 보내면 그 항목만 바뀐다). */
export type PersonalFilterPresetInput = Partial<Pick<PersonalFilterPreset, 'name' | 'lines' | 'purposes' | 'map_purposes'>>;

// claude 수정 (2026-12-21): 사유 입력 창 '내 문구' API 응답 타입(/api/comment-phrases/)
/** 내 문구를 쓰는 위치 — 합의 의견 / 반려 의견 / 중단 사유 / 철회 사유. 위치마다 목록이 따로 있다. */
export type CommentPhraseContext = 'agree' | 'reject' | 'pause' | 'withdraw';

/** 내 문구 한 건 — 본인만 보고 다른 사용자와 공유되지 않는다. 저장 순서(id 순)대로 보인다. */
export interface CommentPhrase {
  id: number;
  context: CommentPhraseContext;
  text: string;
}

/**
 * 반려 이력 1건 — 반려가 확정된 순간의 의뢰서를 통째로 얼려 둔 것.
 * 이력 조회 '반려' 탭의 행 하나에 대응한다. 재상신·승인으로 원본 문서가 바뀌어도,
 * 원본이 삭제돼도 이 레코드는 그대로 남는다(회차마다 1건씩 누적).
 */
export interface RejectionSnapshot {
  id: number;
  source_document_id: number;   // 원본 의뢰서 id (문서가 삭제돼도 유지)
  title: string;
  product_name: string;
  requester_name: string;
  requester_department: string;
  requester_loginid: string;
  submitted_at: string | null;
  additional_notes: string;                 // 반려 시점 상세 폼·표 전체 JSON
  approval_steps: ApprovalStepFrontend[];   // 반려 시점 결재 단계
  round: number;                            // 몇 회차에서 반려됐는지
  rejected_at: string;
  rejected_agent: string;
  rejected_by_name: string;
  rejected_by_loginid: string;
  reject_comment: string;
  layer_drift_detected: boolean;            // 마스터 DB 변경 감지 자동 반려로 쌓인 이력이면 true (목록 제목 옆 뱃지 표시용)
  layer_drift: LayerDriftResponse | null;   // 반려 시점의 변경 감지 diff (뱃지 클릭 시 모달). 자동 반려 이력이 아니면 null
}

// claude 수정 (2026-11-22): 철회 이력(이력 조회 '철회' 탭, MASTER 전용) — 백엔드 WithdrawSnapshotSerializer 와 1:1
/** 철회 이력의 삭제 경로 — 백엔드 WithdrawSnapshot.PATH_* 와 같은 값 */
// claude 수정 (2026-11-23): 'draft'(임시저장 즉시 삭제) 제거 — 임시저장은 이력을 남기지 않는다
export type WithdrawDeletePath = 'no_target' | 'confirmed' | 'master' | 'delete_api';

/** 철회 확인 기록 1건(누가 어느 팀 단계를 확인했는지) */
export interface WithdrawConfirmation {
  step_id: number;
  agent: AgentType;
  round: number;
  loginid: string;
  name: string;
  at: string;
}

export interface WithdrawSnapshot {
  id: number;
  source_document_id: number;               // 원본 의뢰서 id (문서는 삭제됨)
  title: string;
  product_name: string;
  requester_name: string;
  requester_department: string;
  requester_loginid: string;
  submitted_at: string | null;
  status_at_delete: RequestDocument['status']; // 삭제 당시 문서 상태
  additional_notes: string;                 // 삭제 직전 상세 폼·표 전체 JSON
  approval_steps: ApprovalStepFrontend[];   // 삭제 직전 결재 단계
  round: number;
  delete_path: WithdrawDeletePath;
  reason: string;
  requested_by_name: string;
  requested_by_loginid: string;
  requested_at: string | null;
  confirmations: WithdrawConfirmation[];
  deleted_by_name: string;
  deleted_by_loginid: string;
  deleted_at: string;
}

export type CreateDocumentInput = Omit<
  RequestDocument,
  'id' | 'status' | 'created_at' | 'updated_at' | 'submitted_at' | 'approval_steps'
>;

export type UpdateDocumentInput = Partial<CreateDocumentInput>;

// claude 수정 (2026-11-23): VOC @멘션 — 에디터 추천 목록 항목. id 는 서버가 읽는 멘션 표식(team:TE_R / user:<loginid>)
export type VocMentionKind = 'team' | 'user';
export interface VocMentionItem {
  /** 멘션 노드 data-id 로 저장되는 값. 서버(VOCViewSet)가 이 값으로 태그 대상을 확정한다. */
  id: string;
  /** 본문에 '@라벨' 로 보이는 이름(팀 이름 또는 사용자 이름). */
  label: string;
  kind: VocMentionKind;
  /** 추천 목록 보조 표시(사용자: loginid·부서). 팀은 빈 문자열. */
  detail: string;
}

export interface VocComment {
  id: number;
  author_name: string;
  author_role: UserRole;
  is_submitter: boolean;
  content: string;
  created_at: string;
}

// claude 수정 (2026-11-20): 유형(category)·페이지(page) 폐지 → 등록 시점 작성자 팀(submitter_role)
export interface VOC {
  id: number;
  title: string;
  /** 등록 시점 작성자 팀(역할). 서버가 확정하므로 응답 전용. 작성자 계정이 없던 옛 VOC 는 빈 문자열. */
  submitter_role: UserRole | '';
  submitter_name: string;
  submitter_email: string;
  /** 제출자 계정 PK. 등록 시 서버가 확정하므로 응답 전용이다. */
  submitter?: number | null;
  /**
   * 제출자 계정의 loginid. "내 VOC" 판정은 id 가 아니라 이 값으로 한다 —
   * 개발 모드의 목 사용자 id 는 DB 의 실제 user.id 와 어긋날 수 있다.
   */
  submitter_loginid: string;
  content: string;
  comments: VocComment[];
  status: VocStatus;
  created_at: string;
}

export type CreateVocInput = Omit<
  VOC, 'id' | 'comments' | 'status' | 'created_at' | 'submitter' | 'submitter_loginid' | 'submitter_role'
>;

/** VOC 목록 팀 필터(?team=). 이 7개 외 역할(MASTER·NONE·PL_GL)은 'etc'(기타)로 묶인다 — 서버 VOC.TEAM_FILTER_ROLES 와 동일. */
export type VocTeamFilter = 'PL' | 'TE_R' | 'TE_P' | 'TE_Q' | 'TE_J' | 'TE_O' | 'TE_E' | 'etc';

export type AddVocCommentInput = {
  content: string;
};

export interface Stats {
  total: number;
  by_status: Record<string, number>;
}

// ===== Detail Form Types =====

export interface FlowChartRow {
  id: string;
  location: string;
  product_name: string;
  process_id: string;
  step_from: string;
  step_to: string;
  // claude 수정 (2026-10-15): Step 으로 고른 Layer 의 stepseq(행 사이 순서 검증용). 이 필드 도입 전 문서에는 없다.
  step_from_seq?: string;
  step_to_seq?: string;
}

// claude 수정 (2026-10-15): /form-options/layer-ids/ 응답 항목 — 같은 layerid 가 stepseq 마다 한 항목씩 온다.
export interface LayerStepOption {
  layerid: string;
  stepseq: string;
}

export interface FilterSet {
  id: string;
  label: string;
  words: { sp: string[]; sd: string[]; pp: string[] };
}

/** J/O-layer 공유 필터 — 개인별(FilterSet)과 달리 서버에 저장되고, 의뢰서 작성·진행 중 문서에 항상 자동 적용된다. */
export interface LayerFilterSet {
  id: number;
  table: 'J' | 'O';
  label: string;
  words: { sp: string[]; sd: string[]; pp: string[] };
  created_at: string;
  updated_at: string;
}

// claude 수정 (2026-11-27): 공유 필터 자동 적용 전환 — 일괄 적용 결과·저장 전 미리보기 응답 타입
/** 공유 필터를 진행 중 문서에 일괄 적용한 결과(바뀐 문서 수·행 수). */
export interface LayerFilterApplied {
  document_count: number;
  row_count: number;
}

/** 공유 필터 추가·수정 응답 — 저장된 필터 + 진행 중 문서 일괄 적용 결과. */
export interface LayerFilterSaveResult extends LayerFilterSet {
  applied: LayerFilterApplied;
}

// claude 수정 (2026-11-30): 미리보기에 바뀌는 행의 바뀌기 전 값(rows)이 추가됐다 — 저장 전 직접 확인용
/** 공유 필터 미리보기에서 바뀌는 행 하나 — no 는 표의 1부터 행 번호, 나머지는 바뀌기 **전** 값. */
export interface LayerFilterPreviewRow {
  no: number;
  sp: string;
  sd: string;
  pp: string;
  st: string;
  new_or_copy: string;
}

/** 공유 필터를 저장하면 바뀔 진행 중 문서 미리보기(POST /layer-filter-sets/preview/). */
export interface LayerFilterPreview extends LayerFilterApplied {
  documents: { id: number; title: string; status: Status; row_count: number; rows: LayerFilterPreviewRow[] }[];
}

/** 키워드 하나 + 그 키워드에 지정된 색상. */
export interface ColorFilterKeyword {
  word: string;
  color: string;
}

/**
 * 결재 상세페이지 J/O-layer "색상 적용" — LayerFilterSet(데이터를 실제로 바꾸는 공유 필터)과
 * 달리, 매칭된 셀의 배경색만 바꾸는 개인별(localStorage) 목록. 키워드마다 색을 따로 지정할 수
 * 있어 words 값이 문자열이 아니라 {word, color} 배열이다.
 */
export interface ColorFilterSet {
  id: string;
  label: string;
  words: { sp: ColorFilterKeyword[]; sd: ColorFilterKeyword[]; pp: ColorFilterKeyword[] };
}

// claude 수정 (2026-11-28): 개인 J/O 필터·색상 필터를 서버에 저장 — /api/personal-layer-filters/ 응답 타입
/** 개인 필터 종류 — 'filter' = 의뢰서 STEP3/4 개인 필터(FilterSet), 'color' = 결재 상세 색상 적용(ColorFilterSet). */
export type PersonalLayerFilterKind = 'filter' | 'color';

/** /api/personal-layer-filters/ 한 건. 본인 것만 내려오며 id 순(추가한 순서)이다. kind 에 따라 words 칸의 원소 형식이 다르다. */
export interface PersonalLayerFilterResponse<K extends PersonalLayerFilterKind = PersonalLayerFilterKind> {
  id: number;
  kind: K;
  table: 'J' | 'O';
  label: string;
  words: K extends 'color' ? ColorFilterSet['words'] : FilterSet['words'];
  created_at: string;
}

export interface JayerRow {
  id: string;
  updated: string;      // 'YYYYMMDD HH:MM' 형식
  sortOrder: number;
  process_id: string;
  sp: string;
  sd: string;
  pp: string;
  layerid: string;      // Layer 컬럼
  st: string;           // 'O' | 'X' | ''
  new_or_copy: string;  // '신규' | '차용' | '기등록' | 'layer삭제' | '미진행' | ''
  product_name: string;
  step: string;
  item_id: string;
  loaded?: boolean;     // 자동채움/병합으로 불러온 행 — 불러온 컬럼(LOADED_LOCK_COLS) 읽기전용
}

export interface OayerRow {
  id: string;
  updated: string;      // 'YYYYMMDD HH:MM' 형식
  sortOrder: number;
  process_id: string;
  sp: string;
  sd: string;
  pp: string;
  layerid: string;      // Layer 컬럼 (Step2와 동일)
  st: string;
  new_or_copy: string;
  product_name: string;
  step: string;
  loaded?: boolean;     // 자동채움/병합으로 불러온 행 — 불러온 컬럼(LOADED_LOCK_COLS) 읽기전용
}

// claude 수정 (2026-10-28): 상신 시점 XXXXXX 스냅샷 한 행 — backend layer_drift._row_dict 형식 그대로
export interface ExtraLayerSnapshotRow {
  line: string;
  process: string;
  processid: string;
  stepseq: string;
  descript: string;
  recipeid: string;
  areaname: string;
  layerid: string;
  updated: string;
}

// claude 수정 (2026-12-28): XXXXXX '정규' 탭 매칭 — backend extra_match.detail_payload 형식 그대로
/** auto=1:1 자동 / done=P팀 확정 / need=P팀 확인 필요 / none=대상 없음 */
export type ExtraMatchStatus = 'auto' | 'done' | 'need' | 'none';

export interface ExtraMatchExtraRow {
  key: string;
  layer: string;
  sp: string;
  sd: string;
  pp: string;
}

/** 매칭 대상 J-ayer 행 */
export interface ExtraMatchRow extends ExtraMatchExtraRow {
  options: string[];    // 같은 Layer 의 XXXXXX 행 key
  pick: string;         // 짝지은 XXXXXX 행 key ('' = 없음)
  status: ExtraMatchStatus;
  changed: boolean;     // 고른 뒤 내용이 바뀌어 다시 확인해야 하는 행
}

// claude 수정 (2026-12-30): P 합의 뒤 바뀐 매칭 표시용 — backend extra_match._changes_after_confirm 형식 그대로
/** P 합의 당시의 짝 (extra null = 대상 없음) */
export interface ExtraMatchPair {
  jayer: ExtraMatchExtraRow;
  extra: ExtraMatchExtraRow | null;
}

export interface ExtraMatchChanges {
  count: number;
  by: string;                                    // 마지막으로 바꾼 사람
  at: string | null;
  rows: Record<string, ExtraMatchPair | null>;   // 바뀐 행 key → 당시 짝 (null = 당시에 없던 행)
  removed: ExtraMatchPair[];                     // 매칭 대상에서 빠진 행(ST 'X' 등)
}

export interface ExtraLayerMatch {
  enabled: boolean;     // 키워드(.env)가 설정돼 있는지 — false 면 '정규' 탭이 없다
  keywords: string[];
  rows: ExtraMatchRow[];
  extras: ExtraMatchExtraRow[];
  changes?: ExtraMatchChanges | null;   // P 합의 당시와 달라진 매칭. 없으면 null
  confirmed: boolean;   // P팀 최종 합의로 확정됐는지
  can_edit: boolean;
}

// claude 수정 (2026-10-28): 상세 모달 XXXXXX 표의 한 행 — 스냅샷을 J-layer 앞 6개 컬럼 이름으로 옮긴 표시용 행
export interface ExtraLayerRow {
  id: string;           // 스냅샷에는 id 가 없어 화면에서 붙인 임시 id(회차끼리 겹치지 않는다)
  updated: string;
  process_id: string;
  sp: string;
  sd: string;
  layerid: string;
  pp: string;
}

export interface BbTableRow {
  id: string;
  sourceJayerRowId?: string;  // 어떤 J-ayer 행에서 왔는지 추적
  sortOrder: number;
  disabled: boolean;
  process_id: string;
  ss: string;
  sd: string;
  bb_process_id: string;
  bb_name: string;
  bb_layer: string;
  bb_ss: string;
  bb_step: string;
  remark: string;
  entryId?: string;   // 출처 bb_entry의 안정 id — 탭별 색상/매핑 식별(위치 비의존)
  entryIdx?: number;  // [레거시 호환] 구버전 저장 문서의 출처 탭 인덱스 — entryId 없을 때 색상 fallback
}

/**
 * Validation System 판정 — 'YES'(대상) | 'NO'(비대상) | 'NA'(해당없음) | ''(미선택).
 * 'NA' 는 J-layer 에 판정 키워드가 하나도 없어 판정이 성립하지 않는 상태로,
 * 이때는 E(MASK) 단계도 결재 경로에 포함되지 않는다.
 * '' 는 판정 키워드가 있어 대상/비대상을 골라야 하는데 상신자가 아직 고르지 않은 상태다.
 * (2026-08) 예전에는 키워드가 있으면 'YES' 가 자동 선택됐지만, 판정은 상신자가 직접
 * 내려야 하므로 미선택으로 두고 J-layer → O-layer 단계 이동을 막는다.
 */
export type ValidationSystemValue = 'YES' | 'NO' | 'NA' | '';

/** Partial Shot 계측 필요 값(Step3.tsx 의 'O'/'X' 토글과 동일). */
export type PartialShotValue = 'O' | 'X';
// claude 수정 (2026-11-30): Partial Shot 변경 응답 — 이번 회차 합의한 O 가 대기중으로 돌아갔으면 o_reset=true
export interface PartialShotUpdateResponse {
  message: string;
  o_reset?: boolean;
}

export interface DetailFormState {
  // 항상 표시
  request_purpose: string;
  line: string;
  process_selection: string;
  partid_selection: string;
  customer_name: string;
  // claude 수정 (2026-11-30): 고객/업체명 옆 자유 입력 '모델명' 추가 — 상단 '제품 이름'(partid)과 별개 값
  model_name: string;
  customer_requirement: string;
  product_manager: string;

  // 복사 선택 시
  other_purpose: string[];
  source_line: string;
  source_partid: string;
  change_purpose_note: string;
  flow_chart: FlowChartRow[];

  // 제품 이름 선택 시
  process_id: string;

  map_type: string;
  map_change: string;
  map_value_x: string;
  map_value_y: string;
  map_reason: string;
  /**
   * 'MAP 삭제' 요청 목적 전용 이유(RichTextEditor 의 HTML 문자열).
   * map_type 이 EDIT_REQ/DELETE_REQ 일 때만 쓰이며, 둘 사이를 오가도 값은 유지되고 라벨만 바뀐다.
   * ⚠️ C가문 지도편차 사유인 map_reason 과는 별개 필드다.
   */
  map_change_reason: string;

  // Exclusive Area
  ea_change: string;
  ea_value: string;

  // Backbone
  bb_zone: string;
  bb_entries: Array<{ id: string; location: string; product: string; process_id: string }>;

  only_prodc: string;
  /**
   * PY 적용 여부 — C가문(only_prodc='Yes') 일 때만 노출되는 필수 선택 항목.
   * CLONE/EXISTING(MAP 등록)으로 다른 C가문 하위 입력이 잠겨도 이 항목은 잠기지 않는다.
   */
  py_apply: '' | 'O' | 'X';
  /**
   * C가문(only_prodc='Yes') 의 '제품 해당 위치'.
   * '' 는 미선택(게이트 — 하위 입력 전체 잠금)이고, 'only_top'/'only_bottom' 은
   * 그 리전 하나만 사용하는 스코프라 나머지 리전을 초기화·잠금·필수해제한다.
   */
  prodc_scope: '' | 'top' | 'middle' | 'bottom' | 'only_top' | 'only_bottom';
  prodc_top_line: string;
  prodc_top_process: string;
  prodc_top_product: string;
  prodc_middle_use: string;
  prodc_middle_line: string;
  prodc_middle_process: string;
  prodc_middle_product: string;
  prodc_bottom_line: string;
  prodc_bottom_process: string;
  prodc_bottom_product: string;

  map_change_top: string;
  map_value_x_top: string;
  map_value_y_top: string;
  map_change_bottom: string;
  map_value_x_bottom: string;
  map_value_y_bottom: string;

  mshot_change: string;
  // X표시 변경 여부 옆의 CC 존재/미존재 선택(필수). oc(MapInfo.cc_status, 참고용 자동매칭값)와
  // 달리 사용자가 직접 선택해 그대로 상신 데이터에 저장되는 값 — 이후 재계산되지 않는다.
  mshot_change_cc: MapTableCcStatus;
  mshot_image_copy: string;       // C가문 No일 때 단일 이미지
  mshot_image_copy_top: string;   // C가문 Yes일 때 북쪽 이미지
  mshot_image_copy_bottom: string; // C가문 Yes일 때 남쪽 이미지
  // claude 수정 (2026-11-10): '숫자 확인 필수' — 해당 여부(해당 없음/해당 있음, PPPP 판정으로 자동 고정)·숫자 값·사진 경로 목록
  num_check: string;
  num_check_value: string;
  num_check_images: string[];   // num_check_value 가 '<기준값> 이상'일 때만 첨부(2장 이상, 빈 칸은 저장하지 않는다)

  photo_backside: string;
  eds_backside: string;
  inter: string;
  inter_xs: string;
  inter_ys: string;
  in_apply: string;
  inter_select: string;
  tsv: string;
  rf: string;
  fullchip: string;
  split: string;
  st: string;
  ecc: string;
  labelsideshot: string;
  hpkglabelheight: string;

  final_yn: string;
  final_entries: string[];

  // O-ayer 정보 탭
  partial_shot: string;
  // 마지막으로 값을 바꾼 사람과 시각(상신 후 O 단계가 끝나기 전까지 상신자가 직접 수정 가능).
  partial_shot_changed_by?: string;
  partial_shot_changed_at?: string;
  tbvtlv_thickness: string;
  // note: 과거(문자열 자유 입력) 저장분과의 하위 호환 표시용 — 신규 작성은 noteRows(X/Y 좌표 표)만 채운다.
  // claude 수정 (2026-12-01): O팀 요청 — 비고 표에 SD 묶음당 값 하나인 TARGET(필수) 추가. 이전 저장분엔 없어 optional.
  tbvtlv_entries: Array<{ sds: string[]; note?: string; noteRows?: TbvtlvNoteRow[]; target?: string }>;

  // 통보처: 결재 권한 없이 상신·결재완료 시 메일만 받는 인원(loginid로 발송 시점에 이메일 조회)
  notifiers: NotifierRef[];

  // C가문(only_prodc=YES) 추가 후결자 — 상신 시 PL 중 지정. 고정 후결자(.env)는 별도로 항상 포함.
  post_approvers?: NotifierRef[];

  // 영업/기술지원 합의자 — PL 검토와 병렬인 결재 단계. 상신 시 PL 중 지정(다중, 전원 합의).
  // 예외 구역 값을 기본값(일반 300 / C가문 500)과 다르게 바꾼 의뢰서는 지정이 필수이며,
  // 지정하지 않으려면 sales_agreer_none_reason 에 사유를 남긴다.
  sales_agreers?: NotifierRef[];
  sales_agreer_none_reason?: string;

  // Validation System 대상('YES')/비대상('NO'). 판정 주체는 상신자 하나이며,
  // MASK(E) 팀은 값을 바꾸지 않고 확인 후 합의만 한다.
  validation_system: ValidationSystemValue;
  // 상신·재상신 시점의 상신자 값. 이후 상신자가 결재 중에 값을 바꿔도 이 값은 유지돼
  // '상신 시 판단'과 '현재 값'의 차이를 남긴다.
  validation_system_submitted?: ValidationSystemValue;
  // 마지막으로 값을 바꾼 사람과 시각. 판정 주체가 상신자 하나뿐이라 변경 추적 지점이 필요하다.
  validation_system_changed_by?: string;
  validation_system_changed_at?: string;

  // 참조 요청서 Merge 를 완료한 문서. 참조는 의뢰서당 1건만 지정할 수 있어 값이 있으면
  // 선택·Merge 버튼을 잠그고, '재선택' 버튼으로만 해제한다(임시저장 후 재진입해도 유지).
  merge_ref_doc_id: number | null;
  merge_ref_doc_label: string;   // 잠긴 입력에 표시할 문서 제목

  // 참조 요청서를 '있음/없음' 중 무엇으로 확정했는가. 'none' 은 참조 문서 없이 변경전/변경후를
  // 직접 채우는 경우로, merge_ref_doc_id 가 null 인 채로 확정된다.
  merge_ref_mode: MergeRefMode;
  // 확정 여부. 'none' 은 문서 id 가 없어 merge_ref_doc_id 로 판단할 수 없으므로 별도 플래그를 둔다.
  merge_applied: boolean;
  // claude 수정 (2026-10-20): '없음' 변경전/변경후 표를 '확정'했는가 — 확정 시점에 J/O 표의 st 를 정한다.
  // 이 필드 도입 전 문서에는 키가 없다(없으면 미확정).
  merge_confirmed?: boolean;

  // 참조 요청서 Merge 의 변경전/변경후 비교 결과. 확정된 짝과 아직 짝이 없는 행을 나눠 저장해
  // 임시저장 후 재진입에도 화면이 그대로 복원된다(상세 페이지 표시에도 merge_pairs 를 쓴다).
  merge_pairs: MergePair[];
  merge_unmatched_before: MergeUnmatchedRow[];
  merge_unmatched_after: MergeUnmatchedRow[];

  // 요청 목적 'ADI CD 변경' — 변경전/변경후 스텝 표. 같은 인덱스끼리 짝을 이루므로 두 표의
  // 행 개수는 항상 같다(balanceAdiCdRows) — 존재하지 않는 STEP은 '미등록' 행으로 표시한다.
  adi_cd_before: AdiCdStep[];
  adi_cd_after: AdiCdStep[];
  /**
   * 'ADI CD 변경' — 이 변경을 함께 적용할 추가 제품 이름/조리법 조합('동일 변경 적용 대상' 표
   * 2행부터의 값만 저장한다. 1행은 위쪽 필드 partid_selection/process_id를 그대로 쓰므로 여기 없다).
   */
  adi_cd_extra_targets: AdiCdTarget[];
}

/** ADI CD 변경 스텝 표 1행 — STEPSEQ/STEP 설명 2컬럼 고정. */
export interface AdiCdStep {
  id: string;
  step_id: string;
  step_desc: string;
  /** 이 행은 해당 쪽에 등록돼 있지 않다(변경전 미등록 = 새로 생기는 STEP,
   *  변경후 미등록 = 삭제되는 STEP). 체크하면 step_id/step_desc 는 비우고 잠근다.
   *  optional 인 이유: 이 필드 도입 전에 저장된 문서에는 키 자체가 없다(없으면 false). */
  unregistered?: boolean;
}

/** ADI CD 변경 — '동일 변경 적용 대상' 표의 추가 행(2행부터) 1개. */
export interface AdiCdTarget {
  id: string;
  partid_selection: string;
  process_id: string;
}

// ===== 참조 요청서 Merge — BEFORE/AFTER 비교 =====

/** 비교 표에 싣는 행 정보. 이 5개 항목만 보여주고 저장한다. */
export interface MergeRowInfo {
  process_id: string;
  sp: string;
  sd: string;
  pp: string;
  layerid: string;
}

/** 아직 짝이 없어 BEFORE/AFTER 표에 남아 있는 행. id 는 `J_`/`O_` 접두사로 표를 구분한다. */
export interface MergeUnmatchedRow extends MergeRowInfo {
  id: string;
  table: MergeTable;
}

/** J-ayer 끼리, O-ayer 끼리만 비교·매핑한다. */
export type MergeTable = 'J' | 'O';

/** 참조 요청서를 지정했는가('ref'), 참조 없이 직접 채우는가('none'). */
export type MergeRefMode = 'ref' | 'none';

/**
 * 변경전/변경후 한 쌍.
 * before 가 null 이면 '미등록'(참조에 없던 항목이 새로 생김 = added),
 * after 가 null 이면 '미등록'(참조에 있던 항목이 사라짐 = deleted),
 * 양쪽 다 null 이면 아직 아무것도 입력하지 않은 행 = empty(상신 게이트가 막는다).
 * beforeId/afterId 는 매핑 해제 시 원래 표로 되돌리기 위한 출처 행 id 이며,
 * 수기로 추가한 행은 되돌릴 곳이 없으므로 null 이다.
 */
export interface MergePair {
  /** 행 식별자 — 셀 편집·삭제·초기화의 키. 구버전 문서는 로드 시 백필한다. */
  id: string;
  table: MergeTable;
  beforeId: string | null;
  before: MergeRowInfo | null;
  afterId: string | null;
  after: MergeRowInfo | null;
  kind: MergePairKind;
}

/** 판정 — 사용자가 고르지 않고 양쪽 미등록 여부로 매번 계산한다. */
export type MergePairKind = 'changed' | 'added' | 'deleted' | 'empty';

/**
 * '재선택' 롤백용 스냅샷 — Merge 로 3-way 재판정을 반영하기 **직전**의 J/O 표.
 * additional_notes 최상위(detail 형제)에 저장해 임시저장·재진입 후에도 롤백할 수 있다.
 */
export interface MergeSnapshot {
  jayerRows: JayerRow[];
  oayerRows: OayerRow[];
  refDocId: number | null;
  savedAt: string;   // ISO 8601
}

// 통보자 참조: 화면 표시용 이름 + 메일 발송용 loginid
export interface NotifierRef {
  loginid: string;
  name: string;
}

// TBV/TLV 비고 — X/Y 좌표 표 1행 (사용 여부는 단순 표시용, 검증에 영향 없음)
export interface TbvtlvNoteRow {
  id: string;
  x: string;
  y: string;
  used: 'O' | 'X';
}

// 주소록 구성원(조회 응답): 최신 이름·이메일 + 이메일 등록 여부(무이메일 경고용)
export interface AddressBookMember {
  loginid: string;
  name: string;
  mail: string;
  has_mail: boolean;
}

// 주소록: 통보처로 자주 쓰는 사람 묶음(본인 전용)
export interface AddressBook {
  id: number;
  name: string;
  members: AddressBookMember[];
  member_count: number;
  created_at: string;
  updated_at: string;
}

// POST /address-books/{id}/add-members/ 응답: 검증 통과분(added)과 실패분(not_found) 구분
export interface AddressBookAddMembersResult {
  book: AddressBook;
  added: NotifierRef[];
  not_found: string[];
}

// ===== Change History =====

export interface HistorySnapshot {
  timestamp: string;   // ISO 8601, 재상신 직전 시각
  detail: DetailFormState;
  jayerRows: JayerRow[];
  oayerRows: OayerRow[];
  bbRows: BbTableRow[];
  // claude 수정 (2026-10-28): 직전 회차 XXXXXX 스냅샷 — 이 기능 배포 이전에 쌓인 회차에는 없다
  extraRows?: ExtraLayerSnapshotRow[];
  // claude 수정 (2026-12-21): MASTER 가 결재를 유지한 채 고치기 직전 내용이면 채운다 — 같은 회차 안의 수정이라 회차 번호를 늘리지 않는다
  masterEdit?: HistoryMasterEdit;
}

/** MASTER 의 진행 중·중단 의뢰서 수정 기록 — 이 스냅샷 다음 내용이 MASTER 가 고친 내용이다. */
export interface HistoryMasterEdit {
  name: string;        // 고친 MASTER 이름
  loginid: string;
}

// ===== API Response Wrappers =====
// Pages consume responses as r.data or r.data.results

export interface ApiResponse<T> {
  data: T;
}

export interface ApiListResponse<T> {
  data: { results: T[]; count: number } | T[];
}

// ===== Admin Notice =====

export type NoticeTemplate = 'notice' | 'release_note';
export type ReleaseCategory = 'new' | 'updated' | 'bugfix';

export interface ReleaseItem {
  category: ReleaseCategory;
  content: string;
}

export interface AdminNotice {
  id: number;
  template: NoticeTemplate;
  date: string;          // 'YYYY-MM-DD'
  title: string;
  content: string;       // Notice 타입 전용
  items: ReleaseItem[];  // Release Note 타입 전용
  is_pinned: boolean;
  created_at: string;
  updated_at: string;
}

export type CreateNoticeInput = Omit<AdminNotice, 'id' | 'created_at' | 'updated_at'>;
export type UpdateNoticeInput = Partial<CreateNoticeInput>;

// ===== User Management =====

export interface UserWithRole {
  id: number;
  loginid: string;
  name: string;
  deptname: string;
  role: UserRole;
  mail: string;
  role_assigned_at?: string | null;
  /** '전체 받기' — 켜져 있으면 라인 구분 없이 모든 의뢰서 메일을 받는다(기본값). */
  receive_all_mail?: boolean;
  /** 전체 받기를 껐을 때 메일을 수신할 라인 이름 목록(권한 관리 '이메일 설정'). */
  mail_lines?: string[];
  /** VOC 등록 알림 메일 수신 여부(MASTER 전용, 권한 관리 '이메일 설정'의 VOC 토글). */
  receive_voc_mail?: boolean;
  /** 상신 알림 메일(notify_submitted) 수신 여부(TE_P·TE_Q 전용, 권한 관리 '이메일 설정'의 '상신 받기' 토글). */
  receive_submit_mail?: boolean;
}

/** PATCH /users/{id}/mail-lines/ 응답 */
export interface MailLinesResponse {
  id: number;
  receive_all_mail: boolean;
  mail_lines: string[];
}

/** PATCH /users/{id}/voc-mail/ 응답 */
export interface VocMailResponse {
  id: number;
  receive_voc_mail: boolean;
}

/** PATCH /users/{id}/submit-mail/ 응답 */
export interface SubmitMailResponse {
  id: number;
  receive_submit_mail: boolean;
}

export interface CreateUserInput {
  loginid: string;
  role: UserRole;
}

export interface AssignRoleInput {
  userId: number;
  role: UserRole;
}

// ===== User Groups =====

export interface UserGroupMember {
  id: number;
  loginid: string;
  name: string;
  mail: string;
  deptname: string;
  role: UserRole;
}

export interface UserGroup {
  id: number;
  name: string;
  creator_loginid: string;
  members: UserGroupMember[];
  created_at: string;
}

export interface AvailableGroupMember {
  id: number;
  loginid: string;
  name: string;
  mail: string;
  deptname: string;
}

export interface UserForAssignment {
  id: number;
  username: string;       // DB loginid
  display_name: string;   // DB username (표시 이름)
  department: string;     // DB deptname
  email: string;          // DB mail
  current_role?: UserRole; // MASTER 조회 시에만 포함
}


export interface StepInfo {
  line: string;
  process: string;
  processid: string;
  stepseq: string;
  descript: string;
  recipeid: string;
  layerid: string;
  updated: string;  // 'YYYYMMDDHHMMSS' 형식
}

/** 원본 위치(source_line) + 원본 제품(source_partid) 참고 정보 (MAP 목적 CLONE/EXISTING 전용, 작성 화면 참고용) */
/** CLONE/EXISTING 원본 위치·원본 제품 기준 api_maptable CC 상태 — '' 는 해당없음(원본 위치/제품 미입력). */
export type MapTableCcStatus = '' | 'exists' | 'not_exists';

// claude 수정 (2026-11-11): '숫자 확인 필수' 화면 설정 응답에 이하 기준(lower_threshold) 추가 — 드롭다운 보기 '<image_threshold> 이상' / '<lower_threshold> 이하'
export interface NumCheckConfig {
  /** '이상' 보기의 기준값 — 이 보기를 고르면 사진 첨부 필수(.env NUM_CHECK_IMAGE_THRESHOLD, 기본 13) */
  image_threshold: number;
  /** '이하' 보기의 기준값(.env NUM_CHECK_LOWER_THRESHOLD, 기본 9) */
  lower_threshold: number;
  // claude 수정 (2026-12-26): 숫자 확인을 요구하지 않는 분류(디자인룰)의 조합법 목록 추가
  /** 숫자 확인 제외 분류(.env NUM_CHECK_EXCLUDED_NANO)에 속한 조합법 — 비우면 빈 목록 */
  excluded_processes: string[];
}

// claude 수정 (2026-11-16): J/O-ayer '자동 미진행' 키워드 응답 타입 추가(.env JAYER_/OAYER_AUTO_NP_SD/PP_KEYWORDS)
/** 한 표의 '자동 미진행' 키워드 — SD 또는 PP 가 이 문구를 포함하면(대소문자 무관·부분 일치) ST X + 요청 기준 미진행 */
export interface NpKeywordSet {
  sd: string[];
  pp: string[];
}

/** /api/form-options/layer-np-keywords/ 응답 — 표마다 따로 적용한다(Jayer 키워드는 Oayer 에 적용하지 않는다) */
export interface LayerNpKeywords {
  jayer: NpKeywordSet;
  oayer: NpKeywordSet;
}

export interface MapInfo {
  AAA1: string | null;
  AAA2: string | null;
  AAA3: string | null;
  // claude 수정 (2026-11-12): AAA4 추가 — 화면 표시 없음(자동 반려 비교용 값). 선택 필드라 기존 mock 은 그대로 둔다
  /** AAA4 — '숫자 확인 값'과 비교하는 값(백엔드 자동 반려 판정용). 화면에는 표시하지 않는다. */
  AAA4?: string | null;
  /** oc — AAA1~3 와 동일하게 참고용일 뿐 상신 데이터에는 포함되지 않는다(detail 에 저장 안 함). */
  cc_status: MapTableCcStatus;
}

// ===== Guide =====

export type GuideType = 'feature' | 'info';

// 기능 가이드의 feature_key 목록 (Step별 고정)
export type GuideFeatureKey =
  | 'step1_line_process' | 'step1_request_purpose' | 'step1_other_purpose'
  | 'step1_flow_chart' | 'step1_bb_entry' | 'step1_customer_vendor'
  | 'step1_ref_doc_merge' | 'step1_adi_cd_change'
  | 'step2_map_type' | 'step2_source_location' | 'step2_map_deviation'
  | 'step2_exception_zone' | 'step2_cfamily' | 'step2_rev'
  // claude 수정 (2026-11-10): '숫자 확인 필수' 항목에 가이드를 작성할 수 있도록 기능 키 추가
  | 'step2_xmark' | 'step2_num_check' | 'step2_inter' | 'step2_map_options'
  | 'step3_jayer_table' | 'step3_jayer_filter'
  | 'step4_oayer_table' | 'step4_partial_shot' | 'step4_tbvtlv'
  | 'step5_bb_autofill' | 'step5_bb_mapping' | 'step5_bb_table'
  | 'permission_user_group';

export interface Guide {
  id: number;
  guide_type: GuideType;
  feature_key: GuideFeatureKey | null;
  title: string;
  content: string;
  author_name: string;
  author_role: UserRole;
  created_at: string;
  updated_at: string;
}

export interface CreateGuideInput {
  guide_type: GuideType;
  feature_key?: GuideFeatureKey | null;
  title: string;
  content: string;
}

// Step별 기능 목록 상수
export const GUIDE_STEP_FEATURES: Record<number, { key: GuideFeatureKey; labelKey: string }[]> = {
  1: [
    { key: 'step1_line_process',    labelKey: 'guide.feat.step1_line_process' },
    { key: 'step1_request_purpose', labelKey: 'guide.feat.step1_request_purpose' },
    { key: 'step1_other_purpose',   labelKey: 'guide.feat.step1_other_purpose' },
    { key: 'step1_flow_chart',      labelKey: 'guide.feat.step1_flow_chart' },
    { key: 'step1_bb_entry',        labelKey: 'guide.feat.step1_bb_entry' },
    { key: 'step1_customer_vendor', labelKey: 'guide.feat.step1_customer_vendor' },
    { key: 'step1_ref_doc_merge',   labelKey: 'guide.feat.step1_ref_doc_merge' },
    { key: 'step1_adi_cd_change',   labelKey: 'guide.feat.step1_adi_cd_change' },
  ],
  2: [
    { key: 'step2_map_type',        labelKey: 'guide.feat.step2_map_type' },
    { key: 'step2_source_location', labelKey: 'guide.feat.step2_source_location' },
    { key: 'step2_map_deviation',   labelKey: 'guide.feat.step2_map_deviation' },
    { key: 'step2_exception_zone',  labelKey: 'guide.feat.step2_exception_zone' },
    { key: 'step2_cfamily',         labelKey: 'guide.feat.step2_cfamily' },
    { key: 'step2_rev',             labelKey: 'guide.feat.step2_rev' },
    { key: 'step2_xmark',           labelKey: 'guide.feat.step2_xmark' },
    // claude 수정 (2026-11-10): '숫자 확인 필수' 기능 가이드 — 화면 배치 순서대로 X mark 변경 다음에 둔다
    { key: 'step2_num_check',       labelKey: 'guide.feat.step2_num_check' },
    { key: 'step2_inter',           labelKey: 'guide.feat.step2_inter' },
    { key: 'step2_map_options',     labelKey: 'guide.feat.step2_map_options' },
  ],
  3: [
    { key: 'step3_jayer_table',  labelKey: 'guide.feat.step3_jayer_table' },
    { key: 'step3_jayer_filter', labelKey: 'guide.feat.step3_jayer_filter' },
  ],
  4: [
    { key: 'step4_oayer_table',   labelKey: 'guide.feat.step4_oayer_table' },
    { key: 'step4_partial_shot',  labelKey: 'guide.feat.step4_partial_shot' },
    { key: 'step4_tbvtlv',        labelKey: 'guide.feat.step4_tbvtlv' },
  ],
  5: [
    { key: 'step5_bb_autofill', labelKey: 'guide.feat.step5_bb_autofill' },
    { key: 'step5_bb_mapping',  labelKey: 'guide.feat.step5_bb_mapping' },
    { key: 'step5_bb_table',    labelKey: 'guide.feat.step5_bb_table' },
  ],
  // 권한 관리 (의뢰서 Step 이 아닌 별도 페이지)
  6: [
    { key: 'permission_user_group', labelKey: 'guide.feat.permission_user_group' },
  ],
};

export interface ExternalBbDataItem {
  id: string;
  bb_process_id: string;
  bb_name: string;
  bb_step: string;
  bb_ss: string;
  layerid?: string;
  location?: string;  // 라인(bb_entries.location) — bb_name을 [라인] 제품 형식으로 채우기 위함
  entryId?: string;   // 출처 bb_entry의 안정 id — 매핑 시 bb 행에 그대로 복사
}


export interface PhotoStepOption {
  processid: string;
  stepseq: string;
  descript: string;
  layerid: string;  
}


export interface BbAutoFillRange {
  id: string;
  layerFrom: string;      // 시작 Layer
  layerTo: string;        // 종료 Layer
  entryId: string;        // 선택된 bb_entry의 안정 id — 라인+제품을 유일하게 식별
}

/**
 * 자동채움 매칭 후보가 2개 이상이라 사용자가 골라야 하는 J-ayer 행 1건.
 * `candidates`는 layerid 일치 ∪ sp===stepseq 일치 후보를 합친 목록(중복 제거).
 */
export interface BbAutoFillAmbiguousRow {
  jayerRowId: string;
  process_id: string;
  sp: string;
  sd: string;
  layerid: string;
  entryId: string;        // 어느 bb_entry(탭) 범위에서 나온 행인지
  candidates: PhotoStepOption[];
}


// ===== 연간 디자인룰 통계 (홈 화면 그래프) =====

/** 막대 종류 — 'etc'는 상위 N 밖 묶음, 'unclassified'는 디자인룰 판정 실패 묶음. */
export type DesignRuleBucketKind = 'rule' | 'etc' | 'unclassified';

/** 비교 연도 대비 증감 상태. 'new'는 비교 연도 0건이라 %를 낼 수 없는 경우. */
export type DesignRuleDeltaState = 'up' | 'down' | 'flat' | 'new';

/** 요청 목적별 건수. 키는 백엔드 REQUEST_PURPOSES 값. */
export type PurposeBreakdown = Record<string, number>;

export interface DesignRuleBucket {
  /** 서버 저장·매칭에 쓰이는 원본 값. etc/unclassified는 고정 sentinel 키. */
  key: string;
  /** kind==='rule'일 때만 "N나노" 형태의 표시용 라벨. etc/unclassified는 빈 문자열이며 프론트가 i18n 라벨을 붙인다. */
  label: string;
  kind: DesignRuleBucketKind;
  /** 'etc'가 묶은 디자인룰 개수. rule은 1, unclassified는 0. */
  member_count: number;
  count: number;
  compare_count: number | null;
  delta_pct: number | null;
  delta_state: DesignRuleDeltaState | null;
  purposes: PurposeBreakdown;
  compare_purposes: PurposeBreakdown | null;
}

export interface AnnualDesignRuleStats {
  /** 승인 의뢰서가 하나도 없으면 null. */
  year: number | null;
  compare_year: number | null;
  /** null이면 '전체'(기타 묶음 없음). */
  top: number | null;
  available_years: number[];
  /** 요청 목적 표시 순서. */
  purposes: string[];
  buckets: DesignRuleBucket[];
  total: number;
  compare_total: number | null;
}

/** 미분류 사유 — 프론트가 안내 문구를 고르는 데 쓴다.
 * non_numeric: 조합법/의뢰서에 디자인룰이 매칭됐지만 값이 숫자가 아니라 나노 표시를 만들 수 없음. */
export type UnclassifiedReason = 'missing' | 'ambiguous' | 'empty' | 'non_numeric';

export interface UnclassifiedProcess {
  process: string;
  count: number;
  reason: Exclude<UnclassifiedReason, 'empty'>;
  /** reason==='ambiguous'일 때 마스터에 실제로 걸려 있는 후보 디자인룰. */
  candidates: string[];
}

export interface UnclassifiedDocument {
  id: number;
  title: string;
  process_selection: string;
  submitted_at: string;
  reason: UnclassifiedReason;
  /** reason==='ambiguous'일 때 마스터에 실제로 걸려 있는 후보 디자인룰. 그 외엔 빈 배열. */
  candidates: string[];
}

/** 분류 모달 select 후보 — value는 저장용 원본 값, label은 "N나노" 표시용. */
export interface DesignRuleOption {
  value: string;
  label: string;
}

export interface UnclassifiedTargets {
  processes: UnclassifiedProcess[];
  documents: UnclassifiedDocument[];
  design_rules: DesignRuleOption[];
}

/** 조합법 단위 디자인룰 수동 매핑 — "재분류" 탭에서 이미 분류된 것을 다시 고칠 때 쓴다. */
export interface ProcessDesignRuleOverride {
  id: number;
  process: string;
  design_rule: string;
  /** "N나노" 표시용. 숫자가 아니면 원본 값 그대로. */
  design_rule_label: string;
  created_by_name: string;
  created_at: string;
  updated_at: string;
}

/** 의뢰서 단위 디자인룰 수동 매핑 — "재분류" 탭에서 이미 분류된 것을 다시 고칠 때 쓴다. */
export interface DocumentDesignRuleOverride {
  id: number;
  document: number;
  document_title: string;
  design_rule: string;
  /** "N나노" 표시용. 숫자가 아니면 원본 값 그대로. */
  design_rule_label: string;
  created_by_name: string;
  created_at: string;
  updated_at: string;
}

// claude 수정 (2026-12-04): 무중단 배포 — 배포 때 빌드에 함께 생성되는 /version.json 응답(useVersionWatcher 가 읽는다).
/** 현재 서버에 배포된 화면 빌드 식별자. 비어 있으면 버전 감지를 하지 않는다. */
export interface FrontendVersionInfo {
  buildId: string;
}
