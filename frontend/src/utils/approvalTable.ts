// 결재 현황 테이블 계산 헬퍼 — ApprovalPage 와 HomePage(최근 의뢰 현황)가 동일한 표를 그리도록 공유한다.
import type { TFunction } from 'i18next';
import { RequestDocument, ApprovalStepFrontend, AgentType, AdiCdTargetSummary, isPlRole } from '../types';
import { formatDate } from './date';
import { MAP_DELETE_EDIT_PURPOSE, ADI_CD_CHANGE_PURPOSE } from '../pages/RequestPage/constants';

/* ===================== 결재 현황 목록 컬럼 분리(2026-08) =====================
 * '제목' 한 칸에 몰아 쓰던 라인·목적·MAP 목적·조합법/제품/조리법을 각자 컬럼으로 보여주기 위해
 * detail 값을 읽는다. 제목 문자열 조립 규칙(RequestPage/index.tsx buildEnrichedForm)과 같은
 * 출처를 그대로 읽을 뿐 별도로 저장하지 않는다.
 * 목록 응답은 서버가 추려 보낸 detail_summary 를, 그 밖(상세 조회·반려 스냅샷·투어 시드)은
 * additional_notes(JSON 전체)를 판다(2026-09, 목록 응답에서 대용량 JSON 제거).
 * -------------------------------------------------------------------------- */

/** MAP 목적 필터·정렬에서 'ADI CD 변경'처럼 map_type 자체가 없는 문서를 가리키는 값 */
export const MAP_PURPOSE_NA = '__NA__';

/** 요청 목적 필터 체크박스에 추가하는 가상 옵션 — 체크하면 layer_drift_detected 인 문서만 남긴다 */
export const LAYER_DRIFT_FILTER_OPTION = '변경 감지';

/** 결재 진행중 상태 — backend layer_drift.IN_PROGRESS_STATUSES 와 같아야 한다 */
const LAYER_DRIFT_IN_PROGRESS_STATUSES = ['submitted', 'under_review', 'pause'];

/**
 * '변경 감지' 뱃지를 보여줄지 — 완료(approved)/반려(rejected)로 넘어간 문서는 감지값이 남아 있어도 숨긴다.
 * 단 변경 감지로 자동 반려된 문서는 반려 사유를 알 수 있도록 반려 후에도 보인다(재상신하면 사라진다).
 */
export const isLayerDriftVisible = (doc: RequestDocument): boolean =>
  (!!doc.layer_drift_detected && LAYER_DRIFT_IN_PROGRESS_STATUSES.includes(doc.status))
  || !!doc.layer_drift_auto_rejected;

// claude 수정 (2026-11-13): System R agent 코드 상수
/** System R — 2구역에서 R 과 병렬로 MAP 정보를 시스템이 검증하는 단계(담당자 없음) */
export const SYSTEM_R_AGENT = 'RS';

// claude 수정 (2026-11-22): 철회·중단 확인 대상이 '관여한 팀'만으로 바뀌어(대기중 팀 제외), 대상이 0팀이면 서버가 즉시 처리한다 —
// 모달에서 '바로 삭제/중단된다'고 미리 알리기 위해 서버와 같은 규칙으로 대상 존재 여부를 판정한다.
// claude 수정 (2026-12-01): 후결자 분리 — R 후결자(RA)와 제품 후결자(PA)를 각각의 팀·확인 대상으로 본다
/** 철회·중단 확인 대상 판정에 쓰는 2·3구역 팀 agent — 백엔드 `_ZONE_MAIN_AGENTS` 와 같다 */
// claude 수정 (2026-12-28): Q(P 다음 단계) 추가
const ZONE_MAIN_AGENTS: AgentType[] = ['R', 'P', 'Q', 'J', 'O', 'E', 'RA', 'PA'];
/** 후결자(R 후결자·제품 후결자) — 자동 지정이어도 항상 확인 대상(2026-11-22 사용자 결정) */
const POST_APPROVER_AGENTS: AgentType[] = ['RA', 'PA'];
/** 3구역 병렬 단계 진입 판정에 쓰는 agent(일반·Only MAP) */
const PARALLEL_ENTRY_AGENTS: AgentType[] = ['P', 'O', 'E', 'RA', 'PA'];

// claude 수정 (2026-11-30): 관여 판정을 서버 `_step_was_involved` 와 같게 — 담당자·처리자·관여 이력 중 하나라도 있어야 관여
/**
 * 그 단계에 사람이 판정·관여한 흔적이 있는가 — 담당자(검토중·지정) / 처리자(MASTER·팀원 대신 처리) /
 * `was_involved`(합의 뒤 내용 변경으로 대기중이 된 J/O). 변경 감지 자동 반려처럼 사람이 처리하지 않은 단계는 관여가 아니다.
 */
const wasStepInvolved = (s: ApprovalStepFrontend): boolean =>
  !!s.assignee_loginid || !!s.acted_by_loginid || !!s.was_involved;
/** 중단 확인 대상이 되는 단계 상태 — 진행 중 + 이미 합의(백엔드 `_PAUSE_TARGET_ACTIONS`) */
const PAUSE_TARGET_ACTIONS: ApprovalStepFrontend['action'][] = ['pending', 'approved'];

/** 1구역 agent — 백엔드 `RequestDocument.PAUSE_ZONE_1_AGENTS` 와 같다 */
const ZONE_1_AGENTS: AgentType[] = ['PL', 'SA'];

// claude 수정 (2026-12-01): 후결자 분리 — 고정/추가 판정을 loginid 비교 대신 agent(RA/PA)로 한다
/**
 * 진행 중 문서의 철회(`forWithdraw=true`)·중단(`false`) 요청 시 확인할 팀이 하나라도 있는가.
 * - 중단(2026-11-30, 백엔드 `_pause_target_steps`): 지금 진행 중인 단계가 속한 구역의 현재 회차 단계(System R 제외) 중
 *   관여한 진행 중·합의 단계. 이전 회차 관여 여부는 보지 않는다.
 * - 철회(백엔드 `_involved_pending_steps`): 현재 회차 pending 단계(System R 제외) 중
 *   담당자가 있거나 후결자(RA·PA)이거나, 같은 팀이 이전 회차에 관여한 단계
 * - 철회는 추가로(백엔드 `_in_progress_withdraw_target_steps`, 2026-11-22 — 이 문서에 한 번이라도 관여한 팀 전부):
 *   최신 회차 PL·SA 중 담당자 있는 단계, 2·3구역 팀(R·P·Q·J·O·E·RA·PA) 중 어느 회차든 관여한 단계
 * 화면 안내용 판정이며, 실제 처리는 서버가 최종 판단한다.
 */
export const hasInvolvedConfirmTarget = (steps: ApprovalStepFrontend[], forWithdraw: boolean): boolean => {
  const maxRound = steps.reduce((m, s) => Math.max(m, s.round ?? 1), 0);
  const pending = steps.filter(
    (s) => (s.round ?? 1) === maxRound && s.action === 'pending' && s.agent !== SYSTEM_R_AGENT
  );
  // claude 수정 (2026-11-30): 중단은 이번 회차·이번 구역에서 관여한 단계(진행 중 + 이미 합의)가 확인 대상
  if (!forWithdraw) {
    const zones = new Set(pending.map((s) => s.zone_index ?? null));
    const pendingAgents = new Set(pending.map((s) => s.agent));
    return steps.some((s) => (s.round ?? 1) === maxRound
      && s.agent !== SYSTEM_R_AGENT
      && PAUSE_TARGET_ACTIONS.includes(s.action)
      && (s.zone_index != null ? zones.has(s.zone_index) : pendingAgents.has(s.agent))
      && wasStepInvolved(s));
  }
  const priorInvolvedAgents = new Set(
    steps.filter((s) => (s.round ?? 1) < maxRound && wasStepInvolved(s)).map((s) => s.agent)
  );
  const hasCurrent = pending.some(
    (s) => wasStepInvolved(s) || POST_APPROVER_AGENTS.includes(s.agent) || priorInvolvedAgents.has(s.agent)
  );
  if (hasCurrent) return true;

  return steps.some((s) => wasStepInvolved(s) && (
    ZONE_MAIN_AGENTS.includes(s.agent)
    || (ZONE_1_AGENTS.includes(s.agent) && (s.round ?? 1) === maxRound)
  ));
};

export interface DocDetailFields {
  line: string;
  /** 요청 목적 대분류(신규/차용/기타 등) */
  purpose: string;
  /** 기타 목적 세부 항목(Overlay 변경 등) — purpose 가 '기타'일 때만 값이 있다 */
  otherPurpose: string[];
  /** ADI CD 변경 문서는 map_type 자체가 없어 항상 빈 문자열이다 */
  mapType: string;
  isAdiCd: boolean;
  processSelection: string;
  partidSelection: string;
  processId: string;
  /** ADI CD 변경의 '동일 변경 적용 대상' 전체(첫 대상 + 추가 대상). ADI CD 변경이 아니면 빈 배열 */
  adiTargets: AdiCdTargetSummary[];
}

/** 대상의 제품 이름/조리법이 비어 있을 때 그룹 표시에 쓰는 자리표시 */
const ADI_TARGET_EMPTY_LABEL = '-';

/** buildAdiCdTargets 가 읽는 detail 의 모양 — 상세 조회(DetailFormState)·additional_notes JSON 둘 다 맞는다 */
interface AdiCdTargetSource {
  partid_selection?: string;
  process_id?: string;
  adi_cd_extra_targets?: Array<{ partid_selection?: string; process_id?: string }>;
}

/**
 * '동일 변경 적용 대상' 전체(첫 대상 + 추가 대상) — 백엔드 RequestDocument.adi_cd_targets_from_detail 과
 * 같은 규약이다(제품 이름·조리법이 모두 빈 행은 싣지 않는다). 요청 목적 판정은 호출하는 쪽이 한다.
 */
export const buildAdiCdTargets = (detail: AdiCdTargetSource): AdiCdTargetSummary[] => {
  const extras = Array.isArray(detail.adi_cd_extra_targets) ? detail.adi_cd_extra_targets : [];
  return [detail, ...extras]
    .map((row) => ({ partid_selection: row.partid_selection ?? '', process_id: row.process_id ?? '' }))
    .filter((row) => row.partid_selection || row.process_id);
};

export interface AdiCdTargetGroup {
  processId: string;
  products: string[];
}

/**
 * 대상을 조리법 기준으로 묶는다 — 조리법은 처음 나온 순서, 제품은 입력 순서를 그대로 유지한다.
 * 조리법이 같고 제품 이름이 다른 경우가 흔하므로 조리법을 묶음 기준으로 둔다. 같은 제품이 다른
 * 조리법에도 있으면 각 묶음에 한 번씩 나온다(대상은 하나도 빠지지 않는다).
 */
export const groupAdiTargetsByProcessId = (targets: AdiCdTargetSummary[]): AdiCdTargetGroup[] => {
  const groups: AdiCdTargetGroup[] = [];
  targets.forEach((target) => {
    const processId = target.process_id || ADI_TARGET_EMPTY_LABEL;
    const product = target.partid_selection || ADI_TARGET_EMPTY_LABEL;
    const group = groups.find((g) => g.processId === processId);
    if (group) group.products.push(product);
    else groups.push({ processId, products: [product] });
  });
  return groups;
};

const EMPTY_DETAIL_FIELDS: DocDetailFields = {
  line: '', purpose: '', otherPurpose: [], mapType: '', isAdiCd: false,
  processSelection: '', partidSelection: '', processId: '', adiTargets: [],
};

/** 결재 현황 목록의 라인/목적/MAP 목적/제품(조합법-제품-조리법) 컬럼용 값 — JSON 파싱 실패 시 빈 값 */
export const getDocDetailFields = (doc: RequestDocument): DocDetailFields => {
  // 목록 응답(결재 현황·홈)은 additional_notes 대신 서버가 추려 보낸 detail_summary 를 싣는다.
  const summary = doc.detail_summary;
  if (summary) {
    return {
      line: summary.line,
      purpose: summary.request_purpose,
      otherPurpose: summary.other_purpose,
      mapType: summary.map_type,
      isAdiCd: summary.request_purpose === ADI_CD_CHANGE_PURPOSE,
      processSelection: summary.process_selection,
      partidSelection: summary.partid_selection,
      processId: summary.process_id,
      // 백엔드보다 프론트가 먼저 배포된 짧은 구간에는 이 필드가 없을 수 있어 빈 배열로 받는다.
      adiTargets: summary.adi_cd_targets ?? [],
    };
  }
  // 상세 조회 응답·반려 스냅샷·투어 시드는 종전대로 additional_notes(JSON 전체)를 판다.
  try {
    const parsed = JSON.parse(doc.additional_notes ?? '{}');
    const d = parsed?.detail ?? {};
    const purpose: string = d.request_purpose ?? '';
    return {
      line: d.line ?? '',
      purpose,
      otherPurpose: Array.isArray(d.other_purpose) ? d.other_purpose : [],
      mapType: d.map_type ?? '',
      isAdiCd: purpose === ADI_CD_CHANGE_PURPOSE,
      processSelection: d.process_selection ?? '',
      partidSelection: d.partid_selection ?? '',
      processId: d.process_id ?? '',
      adiTargets: purpose === ADI_CD_CHANGE_PURPOSE ? buildAdiCdTargets(d) : [],
    };
  } catch {
    return EMPTY_DETAIL_FIELDS;
  }
};

/** 요청 목적이 'MAP 삭제' 인가 — PagedDetailView 의 isOnlyMap/isMapDeleteEdit 과 동일한 판정 방식 */
const isMapDeleteEditDoc = (doc: RequestDocument): boolean =>
  getDocDetailFields(doc).purpose === MAP_DELETE_EDIT_PURPOSE;

/** MAP 목적 필터·정렬 키 — ADI CD 변경 문서는 MAP_PURPOSE_NA 로 통일한다 */
export const getMapPurposeKey = (detail: DocDetailFields): string =>
  detail.isAdiCd ? MAP_PURPOSE_NA : detail.mapType;

/** 결재 현황 목록의 '요청일' 컬럼·정렬·필터 값 — 제목 문자열의 날짜를 파싱하지 않고
 * submittedSortKey 와 동일하게 실제 상신 시각(없으면 작성 시각)을 그대로 쓴다. */
export const getDocSubmittedDate = (doc: RequestDocument): string =>
  doc.submitted_at ?? doc.created_at ?? '';

// claude 수정 (2026-12-01): 후결자 분리 — 고정/추가 구분을 loginid 비교 대신 agent(RA/PA)로 한다
/**
 * 단계 라벨. 검토자·후결자도 '검토자'/'후결자' 가 아니라 **그 단계의 이름**으로 표기한다(2026-08).
 * - `RV`(R단계 검토자) → `RFG` — 담당자든 검토자든 같은 R 단계다.
 * - `RA`(고정 후결자, RFG 팀) → `R 후결자` / `PA`(작성자가 지정한 PL) → `제품 후결자`
 * PV/QV/EV 는 병렬 그리드에서만 나타나고 거기서 이미 담당 단계명을 유지하므로 여기 오지 않는다.
 */
const stageLabel = (agent: string, t: TFunction): string => {
  if (agent === 'PV' || agent === 'QV' || agent === 'EV') return t('approval.stage_reviewer' as any);
  if (agent === 'RV') return t('approval.agent_R' as any);
  if (agent === 'RA') return t('approval.stage_post_fixed' as any);
  if (agent === 'PA') return t('approval.stage_post_extra' as any);
  return t(`approval.agent_${agent}` as any);
};

// claude 수정 (2026-12-28): Q 단계도 P 와 같은 검토중 방식이라 미지정으로 보지 않는다
// O/E/P/Q 는 담당자 지정 불필요(검토중 방식) — 나머지 단계에서 담당자 미지정 시 'unassigned' 반환
export const getDisplayStatus = (doc: RequestDocument): string => {
  if (doc.status !== 'under_review') return doc.status;
  const steps = doc.approval_steps ?? [];
  const maxRound = steps.reduce((m, s) => Math.max(m, s.round ?? 1), 0) || 1;
  const pending = steps.filter((s) => (s.round ?? 1) === maxRound && s.action === 'pending');
  // claude 수정 (2026-11-13): System R(RS)은 담당자가 없는 시스템 단계라 '미지정' 판정에서 뺀다
  const needsAssignment = pending.some(
    (s) => s.agent !== 'O' && s.agent !== 'E' && s.agent !== 'P' && s.agent !== 'Q' && s.agent !== SYSTEM_R_AGENT && !s.assignee_loginid
  );
  return needsAssignment ? 'unassigned' : 'under_review';
};

// claude 수정 (2026-12-28): Q 도입 전에 P 가 끝난 회차 판정(백엔드 RequestDocument.is_q_skipped 와 같은 규칙)
/**
 * Q 없이 진행하는 회차인가. Q 는 P 단계(담당자 + 검토자 전원)가 끝나는 합의와 함께 생기므로,
 * P 단계가 끝났는데 Q 가 없으면 Q 도입 전에 P 가 끝난 회차다. `roundSteps` 는 한 회차의 단계 목록이다.
 */
export const isQSkippedRound = (roundSteps: ApprovalStepFrontend[]): boolean => {
  const pSteps = roundSteps.filter((s) => s.agent === 'P' || s.agent === 'PV');
  return pSteps.some((s) => s.agent === 'P')
    && !roundSteps.some((s) => s.agent === 'Q')
    && pSteps.every((s) => s.action === 'approved');
};

export const getCurrentRound = (doc: RequestDocument): number =>
  (doc.approval_steps ?? []).reduce((m, s) => Math.max(m, s.round ?? 1), 0) || 1;

export interface LastRejectionInfo {
  round: number;
  stageLabel: string;
  rejectedAt?: string;
}

// claude 수정 (2026-12-01): 후결자 분리 — 고정/추가 판정을 loginid 비교 대신 agent(RA/PA)로 한다
/**
 * 재상신된 문서에서 가장 최근에 반려됐던 회차·단계 1건만 반환한다(전체 회차를 나열하지 않는다).
 * 재상신은 항상 직전 회차의 반려로만 일어나므로(round+1) currentRound-1 회차만 보면 된다.
 * 문서가 지금 반려 상태(status='rejected')면 '현재 단계' 칸에 이미 반려가 표시되므로 null.
 */
export const getLastRejectionInfo = (doc: RequestDocument, t: TFunction): LastRejectionInfo | null => {
  if (doc.status === 'rejected') return null;
  const currentRound = getCurrentRound(doc);
  if (currentRound <= 1) return null;
  const prevRound = currentRound - 1;
  const rejectedSteps = (doc.approval_steps ?? []).filter(
    (s) => (s.round ?? 1) === prevRound && s.action === 'rejected'
  );
  if (rejectedSteps.length === 0) return null;
  const label = Array.from(new Set(
    rejectedSteps.map((s) => stageLabel(s.agent, t))
  )).join(' · ');
  const rejectedAt = rejectedSteps
    .map((s) => s.acted_at)
    .filter((v): v is string => !!v)
    .sort()
    .slice(-1)[0];
  return { round: prevRound, stageLabel: label, rejectedAt };
};

// 최종 완료 예상일: max(path0_end(R), path1_end, path2_end, path3_end(후결자))
// 단계별 완료예정일은 화면에서 제거했지만(2026-08), 이 '최종 완료예정' 한 칸은 남으므로
// step.due_date 자체는 계속 사용한다.
// claude 수정 (2026-12-01): 후결자 분리 — 고정/추가 판정을 loginid 비교 대신 agent(RA/PA)로 한다
export const getFinalCompletionDate = (doc: RequestDocument): string => {
  // 반려된 문서는 잔여 pending step 의 due_date 가 남아 있어도 진행 예정이 아니다.
  if (doc.status === 'rejected') return '-';
  const maxRound = getCurrentRound(doc);
  const currentSteps = (doc.approval_steps ?? []).filter(s => (s.round ?? 1) === maxRound);
  // 병렬 단계(P/O/E/RA/PA)가 시작돼야 최종 완료예정 산출 가능
  const parallelPresent = currentSteps.some(s => PARALLEL_ENTRY_AGENTS.includes(s.agent));
  if (!parallelPresent) return '-';

  const pStep = currentSteps.find(s => s.agent === 'P');
  const jStep = currentSteps.find(s => s.agent === 'J');
  const oStep = currentSteps.find(s => s.agent === 'O');
  const eStep = currentSteps.find(s => s.agent === 'E');
  const raSteps = currentSteps.filter(s => POST_APPROVER_AGENTS.includes(s.agent));
  // MAP 삭제 경로에서는 R 이 2구역(P·J·O) 완료 후에만 생성되는 3구역이라, 2구역 진행 중에는
  // R 이 아직 없어 path0 후보가 비어 있다(2구역이 끝나 R 이 생성된 뒤에야 후보에 포함된다) —
  // 이 기간의 '최종 완료예정'은 2구역까지만 반영해 실제보다 이르게 보일 수 있다(알려진 한계).
  // 기존 경로(일반·Only MAP)는 R 합의가 끝나야만 parallelPresent 가 되므로 이 값은 항상 없다(영향 없음).
  const rStep = currentSteps.find(s => s.agent === 'R');
  const rvStep = currentSteps.find(s => s.agent === 'RV');

  // path0: R(+RV). due 는 다른 경로와 동일하게 완료 여부와 무관하게 후보에 넣는다.
  const path0Dates = [rStep?.due_date, rvStep?.due_date].filter(Boolean) as string[];
  const path0End = path0Dates.length > 0 ? path0Dates.reduce((a, b) => (a > b ? a : b)) : null;

  // path2: max(J.due, O.due, E.due) — J 는 P 뒤 순차가 아니라 O/E 와 같은 병렬 단계다(2026-08).
  const path2Dates = [jStep?.due_date, oStep?.due_date, eStep?.due_date].filter(Boolean) as string[];
  const path2End = path2Dates.length > 0 ? path2Dates.reduce((a, b) => (a > b ? a : b)) : null;

  // path1: P.due. Q 는 기한이 없어 후보에 넣지 않는다.
  const path1End: string | null = pStep?.due_date ?? null;

  // path3: 후결자(RA·PA) 최대 due
  const raDates = raSteps.map(s => s.due_date).filter(Boolean) as string[];
  const path3End = raDates.length > 0 ? raDates.reduce((a, b) => (a > b ? a : b)) : null;

  const candidates = [path0End, path1End, path2End, path3End].filter(Boolean) as string[];
  if (candidates.length === 0) return '-';
  return formatDate(candidates.reduce((a, b) => (a > b ? a : b)));
};

/* ===================== 병렬 합의 단계 그리드 (2026-08, MAP 삭제 2/3구역 분리는 2026-09) =====
 * 병렬 진입 후에는 경로별로 행을 쪼개지 않고 문서 1건을 표 1행으로 두고,
 * '현재 단계' 칸 안에 3행 2열 고정 그리드를 그린다.
 *
 *   1열                     2열
 *   R 후결자(RA)            PHPSI(P) → QQQ(Q)
 *   JOB(J)                  OVL(O)
 *   MASK(E)                 제품 후결자(PA)
 *
 * claude 수정 (2026-12-28): Q 는 칸을 따로 두지 않고 P 칸에 이어서 `PHPSI → QQQ` 한 줄로 보여준다(StageCell.next).
 * 6칸은 항상 같은 자리에 있고, 이 문서의 결재 경로에 없는 단계는 '해당없음'으로 남는다.
 * (예전에는 존재하는 경로만 행으로 만들어서, 비대상 단계와 이미 끝난 단계가 화면에서 사라졌다.)
 *
 * 'MAP 삭제'는 이 그리드를 2구역(P→Q·J·O)에만 쓴다 — R은 이 그리드의 구성원이 아니라
 * 2구역 완료 후에만 열리는 3구역 단독 관문이라, `getDocTableRows`가 R 이 생성되는
 * 순간 그리드 대신 단독 행(pathKey: 'single')으로 전환해 보여준다(끝난 2구역은 더 이상
 * 표시하지 않는다 — 일반 경로가 R 완료 후 R 을 더 이상 보여주지 않는 것과 대칭).
 * -------------------------------------------------------------------------- */

/** 그리드 칸 상태 — na(경로 밖) / wait(미선점) / review(진행 중) / done(완료) / pause(중단) */
export type StageCellState = 'na' | 'wait' | 'review' | 'done' | 'pause';

/** 그리드 칸 슬롯. GRID_SLOT_ORDER 의 순서가 곧 화면 배치(행 우선, 2열)다. */
// claude 수정 (2026-12-28): P 칸에 이어 붙는 Q 추가(칸 순서 GRID_SLOT_ORDER 에는 없다). R·RS 는 2구역 그리드 칸
export type StageCellSlot = 'P' | 'Q' | 'RA_FIXED' | 'J' | 'E' | 'O' | 'RA_EXTRA' | 'PL' | 'SA' | 'R' | 'RS';

const GRID_SLOT_ORDER: StageCellSlot[] = ['RA_FIXED', 'P', 'J', 'O', 'E', 'RA_EXTRA'];

export interface StageCell {
  slot: StageCellSlot;
  /** 단계명. 담당자가 검토자로 넘어가도 이 라벨은 바뀌지 않는다. */
  label: string;
  /** 표시할 이름. 대기중·완료 칸과 이름을 숨기는 단계(J·O)는 undefined */
  name?: string;
  state: StageCellState;
  /** 중단 '요청중'(확정 전) 대상 단계면 true — 해당 칸에만 칩을 붙인다 */
  pauseRequested?: boolean;
  /** 같은 줄에 `→` 로 이어 보여줄 다음 단계. P 칸(→ Q)에만 있다 */
  next?: StageCell;
}

export interface DocTableRow {
  /** single = 병렬 이전·반려 등 기존 단일 행 / grid = 병렬 합의 단계 3행 2열 */
  pathKey: 'single' | 'grid';
  /** single 행의 현재 단계 텍스트 (grid 행에서는 사용하지 않는다) */
  stageText: string;
  isDone: boolean;
  /** single 행의 대표 상태 (StatusBadge 에 전달, grid 행에서는 사용하지 않는다) */
  pathStatus: string;
  /** grid 행의 칸. 병렬 합의 단계는 GRID_SLOT_ORDER 순서·길이 6, PL 검토 단계는 PL/SA 2칸 */
  cells?: StageCell[];
  /** grid 행의 열 수. 병렬 합의 단계는 2열, PL 검토 단계는 1열(두 줄) */
  gridColumns?: 1 | 2;
  /** single 행에 '중단 요청중' 칩을 붙일지 */
  pauseRequested?: boolean;
}

// 경로별 상태 계산: pending의 assignee 여부에 따라 unassigned / under_review / approved
export const resolvePathStatus = (
  pendingStep: { agent: string; assignee_loginid?: string } | undefined,
  isDone: boolean,
  docStatus: string,
): string => {
  if (docStatus === 'rejected') return 'rejected';
  if (isDone) return 'approved';
  if (!pendingStep) return 'approved';
  return pendingStep.assignee_loginid ? 'under_review' : 'unassigned';
};

// claude 수정 (2026-12-01): 처리자 이름 우선 표시(2026-11-12) + 후결자 분리로 고정 후결자 loginid 인자 제거
const buildStageText = (
  step: { agent: string; assignee_name?: string; assignee_loginid?: string; acted_by_name?: string } | undefined,
  isDone: boolean,
  t: TFunction,
): string => {
  if (isDone) return t('common.status_approved');
  if (!step) return t('common.status_approved');
  const label = stageLabel(step.agent, t);
  // claude 수정 (2026-11-13): System R 은 처리자 이름도 'System R' 이라 이름을 붙이지 않는다(MASTER 수동 처리 포함 — 상세에서 확인)
  if (step.agent === SYSTEM_R_AGENT) return label;
  const name = step.acted_by_name || step.assignee_name;
  return name ? `${label}(${name})` : label;
};

/** 이름을 ' / ' 로 연결. 이름이 하나도 없으면 undefined */
const joinNames = (steps: ApprovalStepFrontend[]): string | undefined => {
  const names = steps.map(s => s.assignee_name).filter(Boolean) as string[];
  return names.length > 0 ? names.join(' / ') : undefined;
};

interface CellSpec {
  slot: StageCellSlot;
  label: string;
  /** 담당자 단계들 (없으면 이 문서의 경로에 없는 단계 = 해당없음) */
  main: ApprovalStepFrontend[];
  /** 검토자 단계들 (PV/QV/EV/RV) */
  reviewers?: ApprovalStepFrontend[];
  /** 이름을 표시하는 단계인가 — J·O 는 진행 중 이름을 노출하지 않는다(기존 비대칭 규칙 유지) */
  showName: boolean;
  /**
   * 담당자 합의 후 검토자가 남았을 때 어느 이름을 쓸지.
   * 'reviewer'(기본) = 미합의 검토자 이름으로 교체 / 'main' = 담당자 이름 고정
   * MAP 삭제 의 RFG 칸만 'main' 이다.
   */
  nameSource?: 'reviewer' | 'main';
}

/**
 * 칸 하나를 계산한다.
 * - 담당자 단계가 없으면 해당없음
 * - 담당자+검토자 전원 합의면 완료(이름 표시 안 함)
 * - 담당자가 pending 이면 선점 여부로 대기중/검토중
 * - 담당자만 끝나고 검토자가 남았으면 검토중 + (기본) 미합의 검토자 이름
 * 대기중·완료 칸은 이름을 표시하지 않는다.
 */
const buildCell = (spec: CellSpec, pauseTargetIds: number[]): StageCell => {
  const { slot, label, main, showName } = spec;
  const reviewers = spec.reviewers ?? [];
  if (main.length === 0) return { slot, label, state: 'na' };

  const pendingMain = main.filter(s => s.action === 'pending');
  const pendingReviewers = reviewers.filter(s => s.action === 'pending');
  const pendingIds = [...pendingMain, ...pendingReviewers].map(s => s.id);
  const pauseRequested = pendingIds.some(id => pauseTargetIds.includes(id));
  const withChip = (cell: StageCell): StageCell =>
    pauseRequested ? { ...cell, pauseRequested: true } : cell;

  if (pendingMain.length === 0 && pendingReviewers.length === 0) {
    return { slot, label, state: 'done' };
  }

  if (pendingMain.length > 0) {
    // 여럿이 pending 이면(J 다중 배정 등) 한 명이라도 선점됐을 때 검토중으로 본다.
    const assigned = pendingMain.filter(s => s.assignee_loginid);
    if (assigned.length === 0) return withChip({ slot, label, state: 'wait' });
    return withChip({ slot, label, state: 'review', name: showName ? joinNames(assigned) : undefined });
  }

  // 담당자는 합의했고 검토자가 남았다 — 단계명은 그대로 두고 이름만 바꾼다.
  const nameSteps = spec.nameSource === 'main' ? main : pendingReviewers;
  return withChip({ slot, label, state: 'review', name: showName ? joinNames(nameSteps) : undefined });
};

// claude 수정 (2026-12-01): 후결자 분리 — 고정/추가 판정을 loginid 비교 대신 agent(RA/PA)로 한다
/**
 * 병렬 합의 단계의 6칸을 계산한다. 반환 배열은 항상 GRID_SLOT_ORDER 순서·길이 6.
 *
 * 'MAP 삭제'는 2구역(P·J·O)에만 이 그리드를 쓴다 — R은 2구역 완료 후에 열리는 3구역
 * 단독 관문이라 이 그리드에는 아예 나타나지 않고, `getDocTableRows`가 별도의 단일 행으로
 * 보여준다(RA_FIXED·RA_EXTRA 는 MDE에 후결자가 없어 자연히 해당없음으로 남는다).
 */
const buildParallelGrid = (
  doc: RequestDocument,
  currentSteps: ApprovalStepFrontend[],
  t: TFunction,
): StageCell[] => {
  const of = (agent: string) => currentSteps.filter(s => s.agent === agent);

  // R 후결자(RA, .env 고정)와 제품 후결자(PA, 작성자가 지정한 PL)는 agent 로 나뉜다(2026-12-01 분리).
  const fixedRaSteps = of('RA');
  const extraRaSteps = of('PA');

  // 중단 '요청중'(확정 전) 대상 단계에만 칩을 붙인다. 확정(pause)된 문서는 아래에서 전 칸을 덮는다.
  const pauseTargetIds = doc.pause_request?.state === 'requested'
    ? doc.pause_request.target_step_ids
    : [];

  // PL/SA·R/RS 는 병렬 합의 단계가 아니라 그 앞 1·2구역의 칸이라 여기 오지 않는다.
  const specs: Record<Exclude<StageCellSlot, 'PL' | 'SA' | 'R' | 'RS'>, CellSpec> = {
    P: {
      slot: 'P', label: t('approval.agent_P' as any),
      main: of('P'), reviewers: of('PV'), showName: true,
    },
    Q: {
      slot: 'Q', label: t('approval.agent_Q' as any),
      main: of('Q'), reviewers: of('QV'), showName: true,
    },
    // R 후결자는 .env 로 지정하는 RFG 팀 1명이다(라벨 `R 후결자`, 2026-12-01 통일).
    // MAP 삭제는 후결자를 아예 만들지 않아 fixedRaSteps 가 항상 비어 자연히 해당없음이 된다.
    RA_FIXED: {
      slot: 'RA_FIXED', label: t('approval.stage_post_fixed' as any),
      main: fixedRaSteps, showName: true,
    },
    // J·O 는 검토중(claim) 방식이라 진행 중 담당자 이름을 노출하지 않는다(기존 규칙 유지).
    J: { slot: 'J', label: t('approval.agent_J' as any), main: of('J'), showName: false },
    E: {
      slot: 'E', label: t('approval.agent_E' as any),
      main: of('E'), reviewers: of('EV'), showName: true,
    },
    O: { slot: 'O', label: t('approval.agent_O' as any), main: of('O'), showName: false },
    RA_EXTRA: {
      slot: 'RA_EXTRA', label: t('approval.stage_post_extra' as any),
      main: extraRaSteps, showName: true,
    },
  };

  // claude 수정 (2026-12-28): P 칸에 Q 를 이어 붙인다 — P 가 진행 중이라 아직 열리지 않은 Q 는 '대기중',
  // P 가 없는 경로(Only MAP)와 Q 도입 전에 P 가 끝난 회차의 Q 는 '해당없음'이다.
  const qCell: StageCell = specs.Q.main.length === 0 && specs.P.main.length > 0 && !isQSkippedRound(currentSteps)
    ? { slot: 'Q', label: specs.Q.label, state: 'wait' }
    : buildCell(specs.Q, pauseTargetIds);
  return GRID_SLOT_ORDER.map(slot => {
    const cell = buildCell(specs[slot as Exclude<StageCellSlot, 'PL' | 'SA' | 'R' | 'RS'>], pauseTargetIds);
    return slot === 'P' ? { ...cell, next: qCell } : cell;
  });
};

/**
 * PL 검토 단계의 2칸(세로 2줄)을 계산한다 — 1줄 PL 지정 검토자 / 2줄 영업·기술지원 합의자.
 * 둘은 병렬이라 한쪽이 끝나도 다른 쪽이 남아 있으면 단계가 이어진다.
 * 합의자를 지정하지 않은 의뢰서는 SA 단계 자체가 없어 '해당없음'으로 남는다.
 */
export const PL_STAGE_SLOT_ORDER: StageCellSlot[] = ['PL', 'SA'];

const buildPlStageGrid = (
  currentSteps: ApprovalStepFrontend[],
  t: TFunction,
  pauseTargetIds: number[],
): StageCell[] => {
  const of = (agent: string) => currentSteps.filter(s => s.agent === agent);
  const specs: Record<'PL' | 'SA', CellSpec> = {
    PL: { slot: 'PL', label: t('approval.agent_PL' as any), main: of('PL'), showName: true },
    SA: { slot: 'SA', label: t('approval.agent_SA' as any), main: of('SA'), showName: true },
  };
  return PL_STAGE_SLOT_ORDER.map(slot => buildCell(specs[slot as 'PL' | 'SA'], pauseTargetIds));
};

// claude 수정 (2026-11-13): 2구역 그리드 신설 — R(→RV) 과 System R(RS) 이 병렬이라 PL 단계처럼 1열 2줄로 그린다
/**
 * 2구역의 2칸(세로 2줄)을 계산한다 — 1줄 RFG(R, 담당자 합의 후 검토자 RV) / 2줄 System R.
 * 한쪽이 끝나도 다른 쪽이 남아 있으면 2구역이 이어진다. RS 는 담당자가 없어 끝날 때까지 '대기중'이다.
 */
export const R_STAGE_SLOT_ORDER: StageCellSlot[] = ['R', SYSTEM_R_AGENT];

const buildRStageGrid = (
  currentSteps: ApprovalStepFrontend[],
  t: TFunction,
  pauseTargetIds: number[],
): StageCell[] => {
  const of = (agent: string) => currentSteps.filter(s => s.agent === agent);
  const specs: Record<'R' | 'RS', CellSpec> = {
    R: { slot: 'R', label: t('approval.agent_R' as any), main: of('R'), reviewers: of('RV'), showName: true },
    RS: { slot: 'RS', label: t('approval.agent_RS' as any), main: of(SYSTEM_R_AGENT), showName: false },
  };
  return R_STAGE_SLOT_ORDER.map(slot => buildCell(specs[slot as 'R' | 'RS'], pauseTargetIds));
};

// claude 수정 (2026-12-28): P 칸에 이어진 Q 도 함께 PAUSE 로 덮는다
/** 중단 확정(pause) 문서: 6칸을 전부 PAUSE 뱃지로 덮고 이름은 표시하지 않는다. */
const toPausedGrid = (cells: StageCell[]): StageCell[] =>
  cells.map(({ slot, label, next }) => ({
    slot, label, state: 'pause' as const,
    ...(next ? { next: { slot: next.slot, label: next.label, state: 'pause' as const } } : {}),
  }));

// claude 수정 (2026-12-01): 후결자 분리 — 고정/추가 판정을 loginid 비교 대신 agent(RA/PA)로 한다
export const getDocTableRows = (doc: RequestDocument, t: TFunction): DocTableRow[] => {
  const maxRound = getCurrentRound(doc);
  const currentSteps = (doc.approval_steps ?? []).filter(s => (s.round ?? 1) === maxRound);
  const isMde = isMapDeleteEditDoc(doc);
  // 'MAP 삭제'는 2구역(P·J·O)이 먼저 병렬로 열리고, 셋 다 합의해야 3구역(R)이 열린다 —
  // 일반 경로(R이 먼저 열리고 그 다음 병렬)와 순서가 반대라 병렬 진입 판정을 따로 본다.
  const mdeZone3Open = isMde && currentSteps.some(s => s.agent === 'R');
  // 병렬 단계(P/O/E/RA/PA) 시작 여부. 일반 경로 기준이며, MAP 삭제는 2구역(P·J·O) 존재로 판정한다
  // (3구역이 열린 뒤에도 2구역 step 은 currentSteps 에 남아 있으므로 이 값과 별개로 다룬다).
  const parallelPresent = isMde
    ? currentSteps.some(s => ['P', 'J', 'O'].includes(s.agent))
    : currentSteps.some(s => PARALLEL_ENTRY_AGENTS.includes(s.agent));

  // 중단(PAUSE): 병렬 진입 후면 그리드 전 칸을 PAUSE 로, 그 이전이면 기존 단일 행으로 보여준다.
  if (doc.status === 'pause') {
    // 'MAP 삭제' 3구역(R) 중단: 2구역은 이미 끝났으므로 R 하나만 PAUSE 로 보여준다
    // (2구역 그리드를 함께 보여주면 끝난 단계가 다시 나타나 혼란을 준다).
    if (mdeZone3Open) {
      const pending = currentSteps.filter(s => (s.agent === 'R' || s.agent === 'RV') && s.action === 'pending');
      const stageText = pending.length > 0
        ? pending.map(s => stageLabel(s.agent, t)).join(' / ')
        : '-';
      return [{ pathKey: 'single', stageText, isDone: false, pathStatus: 'pause' }];
    }
    if (parallelPresent) {
      return [{
        pathKey: 'grid',
        stageText: '',
        isDone: false,
        pathStatus: 'pause',
        cells: toPausedGrid(buildParallelGrid(doc, currentSteps, t)),
      }];
    }
    const pending = currentSteps.filter(s => s.action === 'pending');
    const stageText = pending.length > 0
      ? pending.map(s => stageLabel(s.agent, t)).join(' / ')
      : '-';
    return [{ pathKey: 'single', stageText, isDone: false, pathStatus: 'pause' }];
  }

  // 반려: 문서 status 만 rejected 로 바뀌고 잔여 pending step 은 이력으로 남으므로,
  // 아래 진행 중 분기들이 그 잔여 단계를 '아직 진행 중'으로 오판한다(R 반려 후 검토자(RV)
  // 단계로 넘어간 것처럼 보이던 문제). 반려 시점의 단계명은 그대로 보여주되(어느 단계에서
  // 반려됐는지 알 수 있도록) 상태는 항상 rejected 로 고정한다.
  if (doc.status === 'rejected') {
    const rejectedSteps = currentSteps.filter(s => s.action === 'rejected');
    const stageText = rejectedSteps.length > 0
      ? rejectedSteps.map(s => buildStageText(s, false, t)).join(' / ')
      : '-';
    return [{ pathKey: 'single', stageText, isDone: true, pathStatus: 'rejected' }];
  }

  const pauseRequested = doc.pause_request?.state === 'requested';

  // PL 검토 단계 진행 중: R 단계 미생성 상태.
  // (2026-08) PL 지정 검토자와 영업/기술지원 합의자(SA)가 병렬이라 한 줄로는 표현할 수 없어
  // 병렬 합의 단계와 같은 방식의 그리드(1열 2줄)로 그린다. 한쪽이 끝나고 다른 쪽이 남아 있어도
  // 단계는 계속 진행 중이므로 PL·SA 중 하나라도 pending 이면 이 분기를 탄다.
  const plStagePending = currentSteps.some(
    s => (s.agent === 'PL' || s.agent === 'SA') && s.action === 'pending'
  );
  if (plStagePending) {
    const pauseTargetIds = pauseRequested ? (doc.pause_request?.target_step_ids ?? []) : [];
    return [{
      pathKey: 'grid',
      stageText: '',
      isDone: false,
      pathStatus: 'under_review',
      cells: buildPlStageGrid(currentSteps, t, pauseTargetIds),
      gridColumns: 1,
      pauseRequested,
    }];
  }

  // 'MAP 삭제' 3구역(R): 2구역(P·J·O)이 모두 합의돼 R이 열리면, 이제부터는 R 하나만
  // 단독 행으로 보여준다 — 끝난 2구역 그리드는 더 이상 보이지 않는다(일반 경로가 R 완료
  // 후 R을 더 이상 보여주지 않고 3구역 그리드로 넘어가는 것과 대칭되는 전환).
  if (mdeZone3Open) {
    const rStep = currentSteps.find(s => s.agent === 'R')!;
    const rvStep = currentSteps.find(s => s.agent === 'RV');
    if (rStep.action === 'pending') {
      return [{
        pathKey: 'single',
        stageText: buildStageText(rStep, false, t),
        isDone: false,
        pathStatus: rStep.assignee_loginid ? 'under_review' : 'unassigned',
        pauseRequested,
      }];
    }
    if (rvStep && rvStep.action === 'pending') {
      return [{
        pathKey: 'single',
        stageText: buildStageText(rvStep, false, t),
        isDone: false,
        pathStatus: rvStep.assignee_loginid ? 'under_review' : 'unassigned',
        pauseRequested,
      }];
    }
    return [{
      pathKey: 'single',
      stageText: doc.status === 'approved' ? t('common.status_approved') : '-',
      isDone: true,
      pathStatus: doc.status,
    }];
  }

  if (!parallelPresent) {
    // claude 수정 (2026-11-13): System R(RS)이 있는 회차의 2구역은 R ∥ RS 1열 2줄 그리드로 그린다
    // (RS 가 없는 회차 — System R 도입 전에 R 이 생성된 문서 — 는 아래 기존 단일 행 표시를 그대로 쓴다)
    if (currentSteps.some(s => s.agent === SYSTEM_R_AGENT)) {
      const pauseTargetIds = pauseRequested ? (doc.pause_request?.target_step_ids ?? []) : [];
      const cells = buildRStageGrid(currentSteps, t, pauseTargetIds);
      return [{
        pathKey: 'grid',
        stageText: '',
        isDone: cells.every(c => c.state === 'done' || c.state === 'na'),
        pathStatus: doc.status,
        cells,
        gridColumns: 1,
        pauseRequested,
      }];
    }
    // R단계: 담당자(R) → 검토자(RV) 순차. 병렬 진입 이전 구간은 기존 표시를 그대로 유지한다.
    const rStep = currentSteps.find(s => s.agent === 'R');
    const rvStep = currentSteps.find(s => s.agent === 'RV');
    if (rStep && rStep.action === 'pending') {
      return [{
        pathKey: 'single',
        stageText: buildStageText(rStep, false, t),
        isDone: false,
        pathStatus: rStep.assignee_loginid ? 'under_review' : 'unassigned',
        pauseRequested,
      }];
    }
    if (rvStep && rvStep.action === 'pending') {
      return [{
        pathKey: 'single',
        stageText: buildStageText(rvStep, false, t),
        isDone: false,
        pathStatus: rvStep.assignee_loginid ? 'under_review' : 'unassigned',
        pauseRequested,
      }];
    }
    return [{
      pathKey: 'single',
      stageText: doc.status === 'approved' ? t('common.status_approved') : '-',
      isDone: true,
      pathStatus: doc.status,
    }];
  }

  // 병렬 합의 단계 — 3행 2열 그리드 한 행
  const cells = buildParallelGrid(doc, currentSteps, t);
  return [{
    pathKey: 'grid',
    stageText: '',
    isDone: cells.every(c => c.state === 'done' || c.state === 'na'),
    pathStatus: doc.status,
    cells,
  }];
};

/* ===================== '내 차례'(MY) 판정 — 2026-08 공용화 =====================
 * 결재현황 MY 탭과 홈 '나의 의뢰 현황'이 **같은 목록**을 보여주도록 판정을 여기로 옮겼다.
 * -------------------------------------------------------------------------- */

/**
 * '내 차례'·단계별 필터 판정: 진행 중(under_review) 문서의 **현재 회차** pending 단계만 본다.
 * 반려된 문서는 status 만 rejected 로 바뀌고 잔여 pending step 이 이력으로 남으며, 재상신하면
 * 이전 회차 step 도 pending 인 채로 남는다. 이를 걸러내지 않으면 이미 끝난 문서가 계속
 * '내 차례'와 단계 탭(및 탭 카운트)에 잡힌다.
 */
export const hasActivePendingStep = (
  doc: RequestDocument,
  match: (step: ApprovalStepFrontend) => boolean,
): boolean => {
  if (doc.status !== 'under_review') return false;
  const round = getCurrentRound(doc);
  return (doc.approval_steps ?? []).some(
    (s) => s.action === 'pending' && (s.round ?? 1) === round && match(s)
  );
};

/**
 * 결재현황 단계별 필터 탭(agent_PL/R/P/Q/J/O/E)이 하나의 "단계"로 봐야 하는 agent 묶음.
 * R/P/Q/E 는 담당자 합의 후 검토자(RV/PV/QV/EV)만 남아도 화면상 같은 단계로 표시되므로
 * (stageLabel 참고 — RV 도 라벨은 그대로 'RFG') 필터도 담당자 pending 뿐 아니라
 * 검토자 pending 도 같은 단계로 인식해야 한다. J/O 는 검토자 agent 자체가 없다.
 * PL(1구역)은 PL 검토와 영업/기술지원 합의자(SA)가 병렬이라 둘 중 하나라도 pending 이면 같은 단계다.
 * R(2구역)은 System R(RS)이 R 단계 검증의 일부라 R·RV·RS 중 하나라도 pending 이면 같은 단계다.
 */
// claude 수정 (2026-12-28): Q(+QV) 탭 추가. RS 는 R 단계 검증의 일부라 RFG 탭(agent_R)·건수·정렬·다운로드 팀 R 필터에 함께 잡힌다(2026-11-16)
export const STAGE_AGENT_GROUPS: Partial<Record<string, AgentType[]>> = {
  PL: ['PL', 'SA'],
  R: ['R', 'RV', SYSTEM_R_AGENT],
  P: ['P', 'PV'],
  Q: ['Q', 'QV'],
  J: ['J'],
  O: ['O'],
  E: ['E', 'EV'],
};

/** 단계별 필터(agent_*)용 — 담당자 또는 그 단계의 검토자 단계가 pending 이면 해당 단계로 본다. */
export const hasActiveStageStep = (doc: RequestDocument, stageAgent: string): boolean => {
  const group = STAGE_AGENT_GROUPS[stageAgent] ?? [stageAgent as AgentType];
  return hasActivePendingStep(doc, (s) => group.includes(s.agent));
};

/**
 * 단계별 필터 정렬 키 — 그 단계(담당자+검토자 그룹)의 pending 단계 중 가장 이른 진입 시각.
 * hasActiveStageStep 이 참인 문서에서만 값이 있다(필터를 통과하지 못한 문서는 빈 문자열).
 */
export const getStagePendingEnteredAt = (doc: RequestDocument, stageAgent: string): string => {
  const group = STAGE_AGENT_GROUPS[stageAgent] ?? [stageAgent as AgentType];
  const round = getCurrentRound(doc);
  const times = (doc.approval_steps ?? [])
    .filter((s) => s.action === 'pending' && (s.round ?? 1) === round && group.includes(s.agent))
    .map((s) => s.created_at)
    .filter((v): v is string => !!v);
  return times.length > 0 ? times.reduce((min, t) => (t < min ? t : min)) : '';
};

// claude 수정 (2026-12-14): 결재 현황 '도착일' 칸 — 문서가 지금 있는 구역(2·3구역)에 도착한 시각 하나만 구한다(사용자 결정: 구역별 두 줄 → 현재 구역 1개)
/** 도착일을 보여주는 가장 앞 구역의 zone_index(0-based) — 2구역. 1구역(zone_index 0)은 상신일과 같아 보여주지 않는다. */
const ARRIVAL_MIN_ZONE_INDEX = 1;

/**
 * 최신 회차에서 문서가 지금 있는 구역(2구역 이상 중 가장 뒤 구역)에 도착한 시각(ISO).
 * 구역 단계는 그 구역이 열릴 때 만들어지므로, 그 구역에 속한 단계(zone_index — 서버 pause_zones() 기준이라
 * MAP 삭제·ADI CD 변경 등 문서 유형별 구역 구성이 그대로 반영된다)의 created_at 중 가장 이른 값을 쓴다.
 * 1구역 진행 중·임시저장 문서는 빈 문자열(화면에는 '-').
 */
export const getCurrentZoneArrivedAt = (doc: RequestDocument): string => {
  if (doc.status === 'draft') return '';
  const round = getCurrentRound(doc);
  const steps = (doc.approval_steps ?? []).filter(
    (s) => (s.round ?? 1) === round && (s.zone_index ?? -1) >= ARRIVAL_MIN_ZONE_INDEX,
  );
  if (steps.length === 0) return '';
  const currentZone = Math.max(...steps.map((s) => s.zone_index ?? -1));
  const times = steps
    .filter((s) => s.zone_index === currentZone)
    .map((s) => s.created_at)
    .filter((v): v is string => !!v);
  return times.length > 0 ? times.reduce((min, v) => (v < min ? v : min)) : '';
};

/**
 * 검토 항목 때문에 MY 에 떠야 하는 문서인지.
 * 조건: 진행 중 + 현재 회차 J 단계가 대기 + 내가 검토자인 미확인 항목이 1건 이상.
 * 기존 MY 조건(내가 담당자인 pending 단계)과는 OR 로 합쳐진다.
 */
export const hasMyPendingReviewItem = (doc: RequestDocument): boolean =>
  (doc.my_pending_review_items ?? 0) > 0 &&
  hasActivePendingStep(doc, (s) => s.agent === 'J');

export interface MyFilterUser {
  role?: string | null;
  /** loginid */
  username: string;
  name: string;
}

/**
 * MY('내 차례') 판정 — 결재현황 MY 탭과 홈 '나의 의뢰 현황'이 공유한다.
 *
 * - MASTER: 전체
 * - NONE/역할 없음: 없음
 * - PL(국내 PL·해외 PL_GL 공통): **내가 작성한 문서**(상태 무관) OR **내가 담당인 현재 회차 pending 단계가 있는 문서**
 *   ✅ (2026-08) 예전에는 `designated_pl_loginid` 와 PL step 존재만 봐서 ① PL 이 **추가
 *   후결자(RA)로 지정된 문서**가 안 잡히고 ② **이미 합의를 마친 문서도 계속 남아** 있었다.
 *   pending 단계 기준으로 바꿔 둘 다 해결한다(그 대신 반려·임시저장 문서에서 '내가 지정 PL'
 *   이라는 이유만으로 뜨던 건은 빠진다 — 반려는 별도 탭이 있고, MY 는 진행 중 문서만 본다).
 * - TE_*: 내가 담당인 pending 단계가 있는 문서 OR 내가 검토자인 미확인 검토 항목이 있는 문서
 */
export const isMyDocument = (doc: RequestDocument, user: MyFilterUser): boolean => {
  const role = user.role;
  if (role === 'MASTER') return true;
  if (role === 'NONE' || !role) return false;
  if (isPlRole(role)) {
    return doc.requester_name === user.name
      || hasActivePendingStep(doc, (s) => s.assignee_loginid === user.username);
  }
  return hasActivePendingStep(doc, (s) => s.assignee_loginid === user.username)
    || hasMyPendingReviewItem(doc);
};

/** 상신 오래된 순 정렬 키 — submitted_at 없는 draft 는 created_at 으로 대체(결재현황 기본 정렬과 동일) */
export const submittedSortKey = (doc: RequestDocument): string =>
  doc.submitted_at ?? doc.created_at ?? '';

/* ===================== 홈 '나의 의뢰 현황' 상신함/결재함 필터 (2026-09) =====================
 * isMyDocument(MY 판정)의 하위 구분으로, 결재현황 MY 탭에는 영향을 주지 않는 홈 전용 필터다.
 * -------------------------------------------------------------------------- */

/** 내가 상신한(작성자 본인) 문서인가 — 서버가 계산해 내려주는 loginid 로 비교(역할 무관) */
export const isSubmittedByMe = (doc: RequestDocument, user: MyFilterUser): boolean =>
  !!doc.requester_loginid && doc.requester_loginid === user.username;

/**
 * 내가 의뢰자가 아니라 합의해야 하는 사람(담당자·검토항목 검토자)으로 결재 경로에 들어간 문서인가.
 * 내가 작성자이기도 한 문서(예: PL 이 본인 의뢰서에 후결자로도 지정된 경우)는 상신함으로만 분류하고
 * 여기서는 제외한다.
 */
export const isApprovalTargetForMe = (doc: RequestDocument, user: MyFilterUser): boolean => {
  if (isSubmittedByMe(doc, user)) return false;
  return hasActivePendingStep(doc, (s) => s.assignee_loginid === user.username)
    || hasMyPendingReviewItem(doc);
};
