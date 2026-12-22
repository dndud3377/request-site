import React, { useEffect, useLayoutEffect, useState, useCallback, useMemo, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate, useLocation } from 'react-router-dom';
import { documentsAPI, EXCLUDE_APPROVED_LIST_PARAMS, usersAPI, userGroupsAPI, layerFilterSetsAPI, markCategoriesAPI, filterPresetsAPI, personalLayerFiltersAPI } from '../api/client';
import { loadPersonalLayerFilters, toPersonalLayerSet } from '../utils/personalLayerFilters';
import StatusBadge from '../components/StatusBadge';
import StageGrid from '../components/StageGrid';
import AdiCdTargetsCell from '../components/AdiCdTargetsCell';
import MapPurposeBadge from '../components/MapPurposeBadge';
import Modal, { ConfirmModal } from '../components/Modal';
import LayerDriftModal from '../components/LayerDriftModal';
import { useToast } from '../components/Toast';
import { useAuth } from '../contexts/AuthContext';
import PagedDetailView, { AcsCheckControl, ReviewItemsPanelProps, PagedDetailViewHandle } from '../components/PagedDetailView';
// claude 수정 (2026-12-21): 합의·반려·중단·철회 사유 '내 문구'
import CommentPhrasePicker from '../components/CommentPhrasePicker';
import { ReviewItemsNotice } from '../components/ReviewItems';
import { canUserAgree, canUserAssign, canUserClaim, canUserUnclaim, REVIEW_AGENT_OF, ROLE_TO_AGENT } from '../components/ApprovalFlow';
import { MarkDot, MarkCategorySettingsModal } from '../components/DocumentMark';
import ApprovalListExportModal from '../components/ApprovalListExportModal';
import {
  SavePresetModal, ManagePresetsModal, FILTER_PRESET_MAX, PresetFilterOptions, PresetFilterState, PresetValues,
  sanitizePresetValues, isPresetActive, hasAnyPresetFilter, buildPresetSummary,
} from '../components/FilterPresetModals';
import RouteChangeModal from '../components/RouteChangeModal';
import { RequestDocument, AgentType, UserRole, UserWithRole, ApprovalStepFrontend, ValidationSystemValue, PartialShotValue, AcsSelections, UserGroup, ReviewItem, LayerFilterSet, LayerFilterPreview, PersonalMarkCategory, PersonalFilterPreset, ColorFilterSet, LayerDriftResponse, isPlRole, plRoleFor, MASTER_EDIT_STATUSES } from '../types';
import { formatDate, formatTime } from '../utils/date';
import ExportAllButton from '../components/ExportAllButton';
import FilterManageModal from './RequestPage/components/FilterManageModal';
import ColorFilterManageModal, { emptyColorDraftWords } from './RequestPage/components/ColorFilterManageModal';
import { emptyDraftWords } from './RequestPage/helpers';
import {
  getDocTableRows, getFinalCompletionDate, getCurrentRound, getLastRejectionInfo,
  hasActiveStageStep, getStagePendingEnteredAt, isMyDocument,
  getDocDetailFields, getMapPurposeKey, getDocSubmittedDate, MAP_PURPOSE_NA,
  LAYER_DRIFT_FILTER_OPTION, isLayerDriftVisible, SYSTEM_R_AGENT, hasInvolvedConfirmTarget,
  isSubmittedByMe, isApprovalTargetForMe, MyFilterUser, getCurrentZoneArrivedAt,
} from '../utils/approvalTable';
import { OPTION_LINE, OPTION_REQUEST_PURPOSE, MAP_TYPE_CLONE, MAP_TYPE_EXISTING, MAP_TYPE_DELETE_REQ } from './RequestPage/constants';
import { TOUR_APPROVAL_DOCS, TOUR_APPROVAL_MY_IDS, TOUR_APPROVAL_DETAIL_DOC, TOUR_APPROVAL_ASSIGN_DOC, TOUR_ASSIGN_MEMBERS, TOUR_REVIEW_ITEM_CANDIDATES, TOUR_PAUSE_REASON } from './approvalTourSeed';
import StepGuideTour, { StepGuideGroup } from '../components/StepGuideTour';
import { canEditAcsCheck, isAcsCheckBlocking, isAcsCheckDone } from '../utils/acsCheck';
import { usePopybaraApprovalDocument } from '../components/Popybara/PopybaraProvider';

// "그룹 지정" 하이라이트 가이드 투어 시연용 — 실제 목록(allDocs/docs)은 건드리지 않고
// 상세 모달(selected)만 이 가짜 임시저장 문서로 띄워서 공유 버튼을 보여준다.
const makeShareGuideDemoDoc = (loginid: string): RequestDocument => ({
  id: -1,
  title: '(가이드 예시) 임시저장 의뢰서',
  requester_name: '나',
  requester_email: '',
  requester_department: '',
  product_name: 'PART_1234',
  reference_materials: '',
  additional_notes: '',
  status: 'draft',
  production_date: null,
  created_at: new Date().toISOString(),
  updated_at: new Date().toISOString(),
  submitted_at: null,
  requester_loginid: loginid,
  can_edit: true,
  shared_group: null,
  shared_group_name: null,
});

// 전체 가이드 상세 모달에서 특정 페이지로 이동하기 위한 페이지 인덱스
// (MASTER 역할 기준 페이지 순서: 0 상세 · 1 R · 2 JOB · 3 OVL · 4 XXXXXX · 5 BB · 6 공정 · 7 기타 · 8 결재 경로)
// claude 수정 (2026-12-07): 기타 앞에 '공정' 페이지가 생겨 결재 경로 인덱스가 7 → 8 로 밀렸다
const TOUR_PAGE_IDX: Record<string, number> = { jayer: 2, route: 8 };

const AGENT_TO_ROLE: Record<string, string> = {
  R: 'TE_R',
  P: 'TE_P',
  J: 'TE_J',
  O: 'TE_O',
  E: 'TE_E',
};

// MAP 목적 필터 드롭다운 옵션 — StepMap 버튼 값(NEW/CLONE/EXISTING) + MAP 삭제 전용 값(삭제) +
// ADI CD 변경처럼 map_type 자체가 없는 문서를 가리키는 MAP_PURPOSE_NA.
const MAP_PURPOSE_OPTIONS = ['NEW', MAP_TYPE_CLONE, MAP_TYPE_EXISTING, MAP_TYPE_DELETE_REQ, MAP_PURPOSE_NA];

// 요청 목적 필터 선택지 — 실제 목적 + 가상 옵션('변경 감지'·'숫자 불일치')
// claude 수정 (2026-11-12): 가상 옵션 '숫자 불일치' 추가 — 필터 드롭다운과 나만의 필터가 같은 목록을 쓰도록 상수로 묶음
const PURPOSE_FILTER_OPTIONS = [...OPTION_REQUEST_PURPOSE, LAYER_DRIFT_FILTER_OPTION];

// claude 수정 (2026-11-09): '나만의 필터'가 다루는 3종의 선택지 — 필터 바 드롭다운 선택지와 같다(여기 없는 저장값은 무시)
const PRESET_FILTER_OPTIONS: PresetFilterOptions = {
  lines: OPTION_LINE,
  purposes: PURPOSE_FILTER_OPTIONS,
  mapPurposes: MAP_PURPOSE_OPTIONS,
};

/** 나만의 필터 목록 불러오기 상태. */
type FilterPresetStatus = 'loading' | 'error' | 'ready';

// claude 수정 (2026-12-17): 도착일 헤더 정렬 추가 — 현재 구역에 오래 머문 문서를 먼저 찾기 위함
type ColSortKey = 'line' | 'purpose' | 'mapType' | 'submitted' | 'zoneArrived';
// claude 수정 (2026-11-09): 필터 바 맨 앞 '나만의 필터' 드롭다운('preset') 추가
type FilterDropdownKey = 'preset' | 'line' | 'purpose' | 'map' | 'date' | 'category';

/** 범주 필터 값 — 문서의 my_mark_category(숫자) 또는 표시 없음('none'). */
type MarkCategoryFilterValue = number | 'none';

// 결재 현황 목록 페이지네이션 — 페이지당 표시 건수
const APPROVAL_LIST_PAGE_SIZE = 10;
// 숫자 페이지 버튼 표시 시 현재 페이지 앞뒤로 보여줄 개수(그 밖은 '…'로 생략)
const APPROVAL_PAGE_WINDOW = 2;
// claude 수정 (2026-12-18): 결재 현황 로딩 속도 개선 — 검색어 입력이 멈춘 뒤 이 시간(ms)이 지나야 목록을 다시 받는다(글자마다 전체 목록 요청 방지)
const SEARCH_DEBOUNCE_MS = 300;
// claude 수정 (2026-11-27): 공유 필터 삭제가 '이미 삭제됨'(404)으로 실패했는지 판별 — api/client request() 는 상태를 메시지 앞에 붙인다
const HTTP_NOT_FOUND_PREFIX = 'HTTP 404';
const isNotFoundError = (err: unknown): boolean => err instanceof Error && err.message.startsWith(HTTP_NOT_FOUND_PREFIX);

// ===== Utils =====
// 결재 현황 테이블 계산 헬퍼는 utils/approvalTable 로 이동(HomePage 최근 의뢰 현황과 공유).

/** 페이지네이션 숫자 버튼 목록. 1·마지막 페이지는 항상 포함하고, 현재 페이지 앞뒤로
 * APPROVAL_PAGE_WINDOW 개만 보여준 뒤 나머지 구간은 'ellipsis' 로 접는다. */
const buildPageNumbers = (current: number, total: number): (number | 'ellipsis')[] => {
  const pages = new Set<number>([1, total]);
  for (let p = current - APPROVAL_PAGE_WINDOW; p <= current + APPROVAL_PAGE_WINDOW; p++) {
    if (p >= 1 && p <= total) pages.add(p);
  }
  const sorted = Array.from(pages).sort((a, b) => a - b);
  const result: (number | 'ellipsis')[] = [];
  let prev = 0;
  for (const p of sorted) {
    if (prev && p - prev > 1) result.push('ellipsis');
    result.push(p);
    prev = p;
  }
  return result;
};

// 중단 요청 '확인' 가능 여부(프론트 가드): MASTER / 담당자 본인 / (미배정 시) 같은 팀
// 철회 요청 확인·거부도 같은 규칙을 쓴다(서버 `_can_confirm_pause` 를 두 액션이 공유).
const canConfirmPauseStep = (
  user: { role?: UserRole | string | null; username?: string },
  step: ApprovalStepFrontend,
): boolean => {
  if (user.role === 'MASTER') return true;
  const loginid = user.username;
  if (step.assignee_loginid) return !!loginid && step.assignee_loginid === loginid;
  const agent = user.role ? ROLE_TO_AGENT[user.role as UserRole] : undefined;
  return agent === step.agent;
};

// claude 수정 (2026-12-01): 후결자 분리 — RA(R 후결자)·PA(제품 후결자)를 각자 agent 안에서만 근사한다
// '이전 회차 도달 구역' 철회 확인 가능 여부 — 그 회차의 담당자 개인이 아니라 '지금 그 팀'이면
// 된다(서버 `_can_confirm_extra_zone` 과 동일 규칙). MASTER 항상 / 같은 팀 누구나. 후결자는
// 역할로 묶이는 팀이 없으므로, 이 문서에서 같은 agent(RA 또는 PA) 담당자로 등장한 적 있는 사람
// 누구나로 근사한다(서버의 `fixed_post_approver_users`/`product_post_approver_users` 기준과 정확히
// 같지는 않다 — 프론트는 하이라이트 힌트일 뿐이고 실제 인가는 서버가 최종 판단한다).
const canConfirmExtraZoneStep = (
  user: { role?: UserRole | string | null; username?: string },
  step: ApprovalStepFrontend,
  allSteps: ApprovalStepFrontend[],
): boolean => {
  if (user.role === 'MASTER') return true;
  const agent = user.role ? ROLE_TO_AGENT[user.role as UserRole] : undefined;
  if (agent === step.agent) return true;
  const loginid = user.username;
  if (!loginid) return false;
  if (step.agent === 'RA' || step.agent === 'PA') {
    return allSteps.some((s) => s.agent === step.agent && s.assignee_loginid === loginid);
  }
  return !!step.assignee_loginid && step.assignee_loginid === loginid;
};

// 어느 구역에도 속하지 않는 단계(zone_index 가 null)를 묶는 그룹 키 — 구역 이름을 붙이지 않는다.
const NO_ZONE_INDEX = -1;

// claude 수정 (2026-11-11): MASTER 가 철회·중단 확인을 대신할 팀을 고르는 창용 — 팀 이름 키와 검토자의 소속 팀
type MasterConfirmKind = 'withdraw' | 'pause';
interface MasterConfirmPick {
  stepId: number;
  teamLabel: string;
}
const AGENT_LABEL_KEY: Record<AgentType, `approval.agent_${AgentType}`> = {
  PL: 'approval.agent_PL', SA: 'approval.agent_SA', R: 'approval.agent_R', RV: 'approval.agent_RV',
  P: 'approval.agent_P', PV: 'approval.agent_PV', J: 'approval.agent_J', O: 'approval.agent_O',
  E: 'approval.agent_E', EV: 'approval.agent_EV', RA: 'approval.agent_RA',
  // claude 수정 (2026-12-01): 제품 후결자(PA) 추가(후결자 분리). RS(2026-11-13) — MASTER 대신 처리 창의 팀 이름
  PA: 'approval.agent_PA', RS: 'approval.agent_RS',
};
// 검토자(RV/PV/EV)는 라벨이 모두 '검토자'라 어느 팀 검토자인지 소속 팀 이름을 붙인다.
const REVIEWER_PARENT_AGENT: Partial<Record<AgentType, AgentType>> = { RV: 'R', PV: 'P', EV: 'E' };

interface WithdrawNeedItem {
  step: ApprovalStepFrontend;
  isCurrentZone: boolean;
  done: boolean;
  mine: boolean;
}

// 철회 확인이 필요한 팀 전체(현재 구역 + 이전 회차 도달 구역) — 목록 칩과 상세 배너가
// 공유한다. 현재 구역 = 최신 회차의 pending 단계, 그 외(더 과거 회차·이미 종료된 단계)는
// '이전 회차 도달 구역'(서버 `confirm_withdraw`/`withdraw` 판정 기준과 동일).
const getWithdrawNeedItems = (
  doc: RequestDocument,
  user: { role?: UserRole | string | null; username?: string },
): WithdrawNeedItem[] => {
  const wr = doc.withdraw_request;
  if (!wr) return [];
  const steps = doc.approval_steps ?? [];
  const maxRound = steps.reduce((m, s) => Math.max(m, s.round), 0);
  return steps
    .filter((s) => wr.target_step_ids.includes(s.id))
    .map((s) => {
      const isCurrentZone = s.round === maxRound && s.action === 'pending';
      const done = wr.confirmed_step_ids.includes(s.id);
      const mine = !done && (isCurrentZone ? canConfirmPauseStep(user, s) : canConfirmExtraZoneStep(user, s, steps));
      return { step: s, isCurrentZone, done, mine };
    });
};

// ===== (ApprovalFlow, PagedDetailView are imported from components/) =====

// ===== Main Page =====

interface FilterTab {
  key: string;
  label: string;
}

// '중단/철회' 필터 탭 키 — 중단(status=pause) 문서와 확인 대기 중인 철회 요청 문서의 합집합.
const PAUSE_WITHDRAW_FILTER = 'pause_withdraw';

const isPausedOrWithdrawing = (d: RequestDocument): boolean =>
  d.status === 'pause' || d.withdraw_request != null;

// claude 수정 (2026-10-27): 내가 속한 나만의 그룹에 공유된 문서(의뢰자 무관)를 모아 보는 '공유' 탭 추가
// '공유' 필터 탭 키 — 공유 그룹이 내가 멤버인 그룹인 문서(서버 플래그 is_shared_with_me).
const SHARED_FILTER = 'shared';

// 공유 그룹을 지정·변경할 수 없는 문서 상태 — 서버 set_shared_group 의 _SHARED_GROUP_LOCKED_STATUSES 와 동일.
const SHARED_GROUP_LOCKED_STATUSES: ReadonlyArray<RequestDocument['status']> = ['approved'];

// claude 수정 (2026-12-07): 홈 '나의 의뢰 현황'이 결재 현황과 같은 표·상세 창·결재 액션을 쓰도록 표시 방식(variant) 추가
// 'page' = /approval 결재 현황 화면, 'home' = 홈 '나의 의뢰 현황'(검색·탭·필터 바·페이지 넘김 없이 최대 5건)
export type ApprovalPageVariant = 'page' | 'home';

interface ApprovalPageProps {
  variant?: ApprovalPageVariant;
}

// 홈 '나의 의뢰 현황'에 보여줄 최대 건수 (그 이상은 '전체 보기' 로 결재 현황 MY 탭에서 본다)
const MY_REQUESTS_LIMIT = 5;

// 홈 '나의 의뢰 현황' 필터 — 전체 / 상신함(내가 작성) / 결재함(내가 의뢰자 아닌 담당자로 들어간 문서) /
// 공유(내가 속한 나만의 그룹에 공유된 문서, 의뢰자 무관). 홈 전용 목록 필터라 결재 현황 탭에는 없다.
export type HomeRequestsFilter = 'all' | 'submitted' | 'approval' | 'shared';
const HOME_REQUESTS_FILTERS: HomeRequestsFilter[] = ['all', 'submitted', 'approval', 'shared'];

/** 홈 '나의 의뢰 현황' 필터 적용 — '공유'만 MY 판정과 별개이고, 나머지는 MY 판정(isMyDocument) 안에서 좁힌다. */
export const filterHomeRequests = (
  all: RequestDocument[], key: HomeRequestsFilter, user: MyFilterUser,
): RequestDocument[] => {
  if (key === 'shared') return all.filter((d) => !!d.is_shared_with_me);
  const mine = all.filter((d) => isMyDocument(d, user));
  if (key === 'submitted') return mine.filter((d) => isSubmittedByMe(d, user));
  if (key === 'approval') return mine.filter((d) => isApprovalTargetForMe(d, user));
  return mine;
};

export default function ApprovalPage({ variant = 'page' }: ApprovalPageProps): React.ReactElement {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const location = useLocation();
  const addToast = useToast();
  const { currentUser } = useAuth();

  // claude 수정 (2026-12-07): 홈 '나의 의뢰 현황'으로 쓰일 때 — 주소(?embed·?filter·?id)는 결재 현황 화면 것이라 읽지 않는다
  const isHome = variant === 'home';
  const [homeFilter, setHomeFilter] = useState<HomeRequestsFilter>('all');

  // 전체 가이드 투어 모드: /approval?embed=tour — 샘플 데이터로 결재 현황을 시연한다.
  const isTourMode = !isHome && new URLSearchParams(location.search).get('embed') === 'tour';
  // 투어에서 제목을 '실제로 클릭'하는 모습을 보여주기 위한 가짜 커서
  const [tourCursor, setTourCursor] = useState<{ x: number; y: number } | null>(null);
  const [tourClicking, setTourClicking] = useState(false);

  const [docs, setDocs] = useState<RequestDocument[]>([]);
  const [allDocs, setAllDocs] = useState<RequestDocument[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  // 초기 탭은 `?filter=my` 로 지정할 수 있다 — 홈 '나의 의뢰 현황'의 '전체 보기' 가 이 경로로 온다.
  // 쿼리 파라미터로 받으면 새로고침·링크 공유에도 탭이 유지된다.
  const [filter, setFilter] = useState(
    () => (isHome ? '' : new URLSearchParams(location.search).get('filter') ?? '')
  );
  const [search, setSearch] = useState('');
  // claude 수정 (2026-12-18): 결재 현황 로딩 속도 개선 — 서버 목록 조회는 입력이 SEARCH_DEBOUNCE_MS 동안 멈춘 검색어로만 한다
  const [debouncedSearch, setDebouncedSearch] = useState('');
  useEffect(() => {
    if (search === debouncedSearch) return undefined;
    const timer = setTimeout(() => setDebouncedSearch(search), SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [search, debouncedSearch]);
  // 양산일 3단 정렬(오름차순→내림차순→원래 상태). 필터 탭 전환 시 자동 해제.
  const [prodDateSort, setProdDateSort] = useState<'asc' | 'desc' | null>(null);
  // 라인/목적/MAP 목적/요청일 컬럼 헤더 클릭 정렬. 양산일 정렬과는 배타적으로 동작한다(하나만 활성).
  const [colSort, setColSort] = useState<{ key: ColSortKey; dir: 'asc' | 'desc' } | null>(null);
  // 필터 바(라인/목적/MAP 목적 체크박스, 요청일 기간). 필터 탭 전환 시 정렬과 함께 자동 해제.
  const [lineFilter, setLineFilter] = useState<Set<string>>(new Set());
  const [purposeFilter, setPurposeFilter] = useState<Set<string>>(new Set());
  const [mapFilter, setMapFilter] = useState<Set<string>>(new Set());
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [markCategoryFilter, setMarkCategoryFilter] = useState<Set<MarkCategoryFilterValue>>(new Set());
  const [openFilterDropdown, setOpenFilterDropdown] = useState<FilterDropdownKey | null>(null);
  const filterBarRef = useRef<HTMLDivElement>(null);

  // 개인 마킹 범주 — 다른 사용자와 공유되지 않는 내 전용 데이터. 결재 현황 진입 시 한 번만 받는다.
  const [markCategories, setMarkCategories] = useState<PersonalMarkCategory[]>([]);
  const [markSettingsOpen, setMarkSettingsOpen] = useState(false);
  const [listExportOpen, setListExportOpen] = useState(false);

  useEffect(() => {
    markCategoriesAPI.list().then(setMarkCategories).catch(() => { /* 실패해도 마킹 없이 화면은 그대로 쓸 수 있다 */ });
  }, []);

  // claude 수정 (2026-11-09): '나만의 필터' — 라인·목적·MAP 목적 조합을 서버에 사용자별로 저장해 두고 한 번에 적용한다.
  // 둘러보기(embed=tour) 화면에서는 드롭다운을 숨기므로 불러오지 않는다.
  const [filterPresets, setFilterPresets] = useState<PersonalFilterPreset[]>([]);
  const [filterPresetStatus, setFilterPresetStatus] = useState<FilterPresetStatus>('loading');
  const [presetSaveOpen, setPresetSaveOpen] = useState(false);
  const [presetManageOpen, setPresetManageOpen] = useState(false);
  const loadFilterPresets = useCallback(async () => {
    setFilterPresetStatus('loading');
    try {
      setFilterPresets(await filterPresetsAPI.list());
      setFilterPresetStatus('ready');
    } catch {
      setFilterPresetStatus('error');
    }
  }, []);
  // 홈(나의 의뢰 현황)에는 필터 바가 없어 불러오지 않는다.
  useEffect(() => {
    if (!isTourMode && !isHome) loadFilterPresets();
  }, [isTourMode, isHome, loadFilterPresets]);
  const presetFilterState: PresetFilterState = useMemo(
    () => ({ lines: lineFilter, purposes: purposeFilter, mapPurposes: mapFilter }),
    [lineFilter, purposeFilter, mapFilter],
  );
  const activeFilterPreset = useMemo(
    () => filterPresets.find((p) => isPresetActive(p, PRESET_FILTER_OPTIONS, presetFilterState)) ?? null,
    [filterPresets, presetFilterState],
  );

  const handleMarkChange = useCallback((doc: RequestDocument, categoryId: number | null) => {
    const prev = doc.my_mark_category ?? null;
    const applyLocally = (val: number | null) => {
      setAllDocs((list) => list.map((d) => (d.id === doc.id ? { ...d, my_mark_category: val } : d)));
      setDocs((list) => list.map((d) => (d.id === doc.id ? { ...d, my_mark_category: val } : d)));
    };
    applyLocally(categoryId);
    documentsAPI.setMark(doc.id, categoryId).catch(() => {
      applyLocally(prev);
      addToast(t('common.process_error'), 'error');
    });
  }, [addToast, t]);

  const handleCreateCategory = useCallback((name: string, color: PersonalMarkCategory['color']) => {
    markCategoriesAPI.create(name, color)
      .then((cat) => setMarkCategories((list) => [...list, cat]))
      .catch(() => addToast(t('common.process_error'), 'error'));
  }, [addToast, t]);

  // 입력 중에는 화면만 즉시 갱신 — 서버 저장은 onBlur(handleRenameCategoryCommit)에서 한다.
  const handleRenameCategoryLocal = useCallback((id: number, name: string) => {
    setMarkCategories((list) => list.map((c) => (c.id === id ? { ...c, name } : c)));
  }, []);

  const handleRenameCategoryCommit = useCallback((id: number, name: string, previousName: string) => {
    markCategoriesAPI.update(id, { name }).catch(() => {
      setMarkCategories((list) => list.map((c) => (c.id === id ? { ...c, name: previousName } : c)));
      addToast(t('common.process_error'), 'error');
    });
  }, [addToast, t]);

  const handleRecolorCategory = useCallback((id: number, color: PersonalMarkCategory['color']) => {
    const prevColor = markCategories.find((c) => c.id === id)?.color;
    setMarkCategories((list) => list.map((c) => (c.id === id ? { ...c, color } : c)));
    markCategoriesAPI.update(id, { color }).catch(() => {
      if (prevColor) setMarkCategories((list) => list.map((c) => (c.id === id ? { ...c, color: prevColor } : c)));
      addToast(t('common.process_error'), 'error');
    });
  }, [markCategories, addToast, t]);

  const handleDeleteCategory = useCallback((id: number) => {
    const deletedCategory = markCategories.find((c) => c.id === id);
    const affectedDocIds = new Set(
      [...allDocs, ...docs].filter((d) => d.my_mark_category === id).map((d) => d.id)
    );
    const hadFilter = markCategoryFilter.has(id);

    setMarkCategories((list) => list.filter((c) => c.id !== id));
    setMarkCategoryFilter((prev) => {
      if (!prev.has(id)) return prev;
      const next = new Set(prev);
      next.delete(id);
      return next;
    });
    // 이 범주로 마크돼 있던 문서는 서버가 SET_NULL 로 자동으로 표시 없음 처리한다 — 화면도 맞춰 지운다.
    setAllDocs((list) => list.map((d) => (d.my_mark_category === id ? { ...d, my_mark_category: null } : d)));
    setDocs((list) => list.map((d) => (d.my_mark_category === id ? { ...d, my_mark_category: null } : d)));

    markCategoriesAPI.delete(id).catch(() => {
      // 서버 삭제가 실패했는데 화면만 지워진 채로 남지 않도록 범주·필터·문서 마킹을 모두 되돌린다.
      if (deletedCategory) setMarkCategories((list) => [...list, deletedCategory]);
      if (hadFilter) setMarkCategoryFilter((prev) => new Set(prev).add(id));
      setAllDocs((list) => list.map((d) => (affectedDocIds.has(d.id) ? { ...d, my_mark_category: id } : d)));
      setDocs((list) => list.map((d) => (affectedDocIds.has(d.id) ? { ...d, my_mark_category: id } : d)));
      addToast(t('common.process_error'), 'error');
    });
  }, [markCategories, allDocs, docs, markCategoryFilter, addToast, t]);
  // 전체 export(제목 옆 버튼) — 상세 정보/MAP 정보 탭을 화면 그대로 캡처하는 핸들.
  const pagedDetailViewRef = useRef<PagedDetailViewHandle>(null);
  // claude 수정 (2026-11-09): 탭 전환 시 필터 바(라인/목적/MAP 목적/요청일)는 유지하고 정렬만 초기화 — 탭마다 필터를 다시 거는 번거로움 제거
  useEffect(() => {
    setProdDateSort(null);
    setColSort(null);
  }, [filter]);
  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (filterBarRef.current && !filterBarRef.current.contains(e.target as Node)) {
        setOpenFilterDropdown(null);
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);
  // 목록 페이지네이션 — 필터 탭·검색어·컬럼 필터가 바뀌면 항상 1페이지로 돌아간다(검색 결과가
  // 몇 페이지 뒤에 있든 즉시 보이도록).
  const [listPage, setListPage] = useState(1);
  useEffect(() => { setListPage(1); }, [filter, search, lineFilter, purposeFilter, mapFilter, dateFrom, dateTo]);
  const [selected, setSelected] = useState<RequestDocument | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  // claude 수정 (2026-12-11): 상세 창에 열어 둔 의뢰서를 포피바라에 알린다 — 질문하면 서버가 권한 확인 후 결재 상태를 요약해 LLM 에 보낸다(투어 샘플 제외)
  usePopybaraApprovalDocument(modalOpen && selected && !isTourMode ? selected.id : null);
  const [processing, setProcessing] = useState(false);
  const [pageIdx, setPageIdx] = useState(0);

  // 결재 상세페이지 J/O-layer 공유 필터(팀 전체가 관리하는 목록 — 의뢰서 작성 화면의
  // 개인별 필터와는 별개). TE_J/TE_O/MASTER 로그인 시에만 조회해 두면 된다.
  const [jayerLayerFilterSets, setJayerLayerFilterSets] = useState<LayerFilterSet[]>([]);
  const [oayerLayerFilterSets, setOayerLayerFilterSets] = useState<LayerFilterSet[]>([]);
  const [jayerFilterManageOpen, setJayerFilterManageOpen] = useState(false);
  const [oayerFilterManageOpen, setOayerFilterManageOpen] = useState(false);
  const [jayerFilterNewDraft, setJayerFilterNewDraft] = useState<{ label: string; words: { sp: string[]; sd: string[]; pp: string[] } }>({ label: '', words: emptyDraftWords() });
  const [oayerFilterNewDraft, setOayerFilterNewDraft] = useState<{ label: string; words: { sp: string[]; sd: string[]; pp: string[] } }>({ label: '', words: emptyDraftWords() });
  // 팀 전체가 공유하는 필터라 삭제는(개별/전체 모두) 확인 후 진행한다.
  const [layerFilterDeleteConfirm, setLayerFilterDeleteConfirm] = useState<{ table: 'J' | 'O'; id: number; label: string } | null>(null);
  const [layerFilterAllDeleteConfirm, setLayerFilterAllDeleteConfirm] = useState<'J' | 'O' | null>(null);
  // 공유 필터 미리보기·저장이 서버에서 실패했을 때 사유를 그대로 보여주는 공통 안내 모달
  const [layerFilterErrorNotice, setLayerFilterErrorNotice] = useState<string | null>(null);
  // claude 수정 (2026-11-27): 공유 필터 자동 적용 전환 — 저장 전 "진행 중 N건·M행이 바뀝니다" 미리보기 확인창
  // resolve 는 FilterManageModal 의 onAdd/onEdit Promise 를 끝낸다(true=저장됨, false=취소·실패).
  const [sharedFilterSaveConfirm, setSharedFilterSaveConfirm] = useState<{
    table: 'J' | 'O';
    filterId: number | null;
    label: string;
    words: LayerFilterSet['words'];
    preview: LayerFilterPreview;
    resolve: (saved: boolean) => void;
  } | null>(null);
  const [sharedFilterSaving, setSharedFilterSaving] = useState(false);
  // claude 수정 (2026-11-30): 미리보기 확인창에서 바뀌는 행 상세를 펼친 의뢰서 id(창을 새로 열 때마다 모두 접는다)
  const [sharedFilterPreviewExpanded, setSharedFilterPreviewExpanded] = useState<Set<number>>(new Set());

  useEffect(() => {
    if (currentUser.role === 'TE_J' || currentUser.role === 'MASTER') {
      layerFilterSetsAPI.list('J').then(setJayerLayerFilterSets).catch(() => {});
    }
    if (currentUser.role === 'TE_O' || currentUser.role === 'MASTER') {
      layerFilterSetsAPI.list('O').then(setOayerLayerFilterSets).catch(() => {});
    }
  }, [currentUser.role]);

  // ===== 결재 상세페이지 J/O-layer "색상 적용" — 위 공유 필터(LayerFilterSet, 데이터를 실제로
  // 바꿈)와 달리 매칭된 셀의 배경색만 바꾸는 개인별 기능. 목록은 서버에 본인 것만 저장한다
  // (/api/personal-layer-filters/, kind='color'). 켜짐 상태는 저장하지 않는다. =====
  const [jayerColorFilterSets, setJayerColorFilterSets] = useState<ColorFilterSet[]>([]);
  const [oayerColorFilterSets, setOayerColorFilterSets] = useState<ColorFilterSet[]>([]);
  // 지금 화면에 켜져 있는(체크된) 색상 필터 id — 문서를 바꿔 열면 초기화된다.
  const [activeJayerColorFilterIds, setActiveJayerColorFilterIds] = useState<Set<string>>(new Set());
  const [activeOayerColorFilterIds, setActiveOayerColorFilterIds] = useState<Set<string>>(new Set());
  const [jayerColorFilterManageOpen, setJayerColorFilterManageOpen] = useState(false);
  const [oayerColorFilterManageOpen, setOayerColorFilterManageOpen] = useState(false);
  const [jayerColorFilterNewDraft, setJayerColorFilterNewDraft] = useState<{ label: string; words: ColorFilterSet['words'] }>({ label: '', words: emptyColorDraftWords() });
  const [oayerColorFilterNewDraft, setOayerColorFilterNewDraft] = useState<{ label: string; words: ColorFilterSet['words'] }>({ label: '', words: emptyColorDraftWords() });
  const [colorFilterDeleteConfirm, setColorFilterDeleteConfirm] = useState<{ table: 'J' | 'O'; id: string; label: string } | null>(null);
  const [colorFilterAllDeleteConfirm, setColorFilterAllDeleteConfirm] = useState<'J' | 'O' | null>(null);
  // 색상 표시 초기화 확인 — 데이터를 바꾸지 않으므로 저장된 필터·키워드는 그대로 두고
  // 켜져 있는 표시(activeXayerColorFilterIds)만 비운다.
  const [colorFilterResetConfirm, setColorFilterResetConfirm] = useState<'J' | 'O' | null>(null);

  // claude 수정 (2026-11-28): localStorage → 서버 목록 조회. 이 PC 에 남은 옛 목록은 서버로 자동 이전(성공 시 localStorage 삭제).
  // 툴바를 볼 수 있는 역할(J: TE_J·MASTER, O: TE_O·MASTER)만 불러오고, 가이드 투어 화면에서는 부르지 않는다.
  useEffect(() => {
    if (isTourMode) return undefined;
    let cancelled = false;
    const tables: { table: 'J' | 'O'; setter: (v: ColorFilterSet[]) => void }[] = [];
    if (currentUser.role === 'MASTER' || currentUser.role === 'TE_J') tables.push({ table: 'J', setter: setJayerColorFilterSets });
    if (currentUser.role === 'MASTER' || currentUser.role === 'TE_O') tables.push({ table: 'O', setter: setOayerColorFilterSets });
    tables.forEach(async ({ table, setter }) => {
      try {
        const { sets, migrated, migrateFailed } = await loadPersonalLayerFilters('color', table);
        if (cancelled) return;
        setter(sets);
        if (migrated > 0) addToast(t('request.personal_filter_migrated', { count: migrated }), 'info');
        if (migrateFailed) addToast(t('request.personal_filter_migrate_error'), 'warning');
      } catch {
        if (!cancelled) addToast(t('request.personal_filter_load_error'), 'error');
      }
    });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentUser.role, isTourMode]);

  // 열려 있는 문서를 바꾸면 이전 문서에서 켜둔 색상 표시는 끈다(문서별 상태가 아니라
  // "지금 보고 있는 화면"의 표시 상태이므로).
  useEffect(() => {
    setActiveJayerColorFilterIds(new Set());
    setActiveOayerColorFilterIds(new Set());
  }, [selected?.id]);

  // 합의/반려 comment 모달
  const [commentModalOpen, setCommentModalOpen] = useState(false);
  // isPeer = PL 검토 단계(peer-approve/reject), isSalesAgreer = 영업/기술지원 합의자(sales-agree/reject).
  // 둘 다 아니면 일반 단계(approve-step/reject-step).
  // claude 수정 (2026-11-11): masterPick — MASTER 가 대신 합의·반려할 단계를 창에서 고르는 경우(masterActStepId 로 단계 지정)
  const [pendingAction, setPendingAction] = useState<{ type: 'agree' | 'reject'; agent: AgentType; isPeer?: boolean; isSalesAgreer?: boolean; masterPick?: boolean } | null>(null);
  const [masterActStepId, setMasterActStepId] = useState<number | null>(null);
  const [reviewerLoadError, setReviewerLoadError] = useState(false);
  const [commentInput, setCommentInput] = useState('');

  // 중단 요청 사유 입력 모달
  const [pauseReasonModalOpen, setPauseReasonModalOpen] = useState(false);
  const [pauseReasonInput, setPauseReasonInput] = useState('');

  // 지정하기 UI (모달 footer)
  const [assigningOpen, setAssigningOpen] = useState(false);
  const [assigningUserId, setAssigningUserId] = useState('');
  const [assigningReviewerId, setAssigningReviewerId] = useState(''); // R단계 검토자('' = 검토자 없음)

  // 후결자 관리 UI (작성자/MASTER — 고정 후결자 제외, 칩 목록 + 검색 추가)
  const [paAddOpen, setPaAddOpen] = useState(false);
  const [paSearchQuery, setPaSearchQuery] = useState('');
  const [paCandidates, setPaCandidates] = useState<UserWithRole[]>([]);

  // MASK 검토자(EV) 관리 UI (TE_E 팀원/MASTER — 칩 목록 + 검색 추가, 후결자 관리와 동일한 패턴)
  const [evAddOpen, setEvAddOpen] = useState(false);
  const [evSearchQuery, setEvSearchQuery] = useState('');
  const [evCandidates, setEvCandidates] = useState<UserWithRole[]>([]);

  const [assignDropdownOpen, setAssignDropdownOpen] = useState(false);
  const [assignReviewerDropdownOpen, setAssignReviewerDropdownOpen] = useState(false); // R단계 검토자 드롭다운
  const [teamMembers, setTeamMembers] = useState<UserWithRole[]>([]);
  const [loadingMembers, setLoadingMembers] = useState(false);

  // 결재 경로 변경 모달 (상신 때 지정한 PL·합의자·후결자·통보처 수정)
  const [routeModalOpen, setRouteModalOpen] = useState(false);

  // 검토자 선택 UI (P/E 담당자 본인 — 합의 버튼과 함께 노출, R 담당자지정 드롭다운과 동일한 스타일)
  // 드롭다운에서 이름을 클릭하면 바로 추가되고(별도 '추가'/'확인' 버튼 없음), '합의' 클릭 시 그 순간
  // 선택돼 있는 검토자 지정 + 담당자 합의가 한 번의 요청으로 함께 처리된다.
  const [reviewerCandidates, setReviewerCandidates] = useState<UserWithRole[]>([]);
  // 검토 항목의 검토자 후보 (J 권한자 = TE_J + MASTER). 상세 모달을 열 때 1회 적재.
  const [reviewItemCandidates, setReviewItemCandidates] = useState<UserWithRole[]>([]);
  const [reviewerSelectedIds, setReviewerSelectedIds] = useState<string[]>([]);
  const [reviewerDropdownOpen, setReviewerDropdownOpen] = useState(false);
  // claude 수정 (2026-12-22): ACS check 에서 고르는 중인 값 — 어느 문서·회차를 보고 고른 것인지 함께 들고 있어, 재상신으로 표가 바뀌면 버려진다
  const [acsDraft, setAcsDraft] = useState<{ docId: number; round: number; selections: AcsSelections } | null>(null);

  const handleLoadTeamMembers = async (agent: AgentType): Promise<UserWithRole[]> => {
    // 투어: 실제 API 대신 샘플 팀 인원을 반환(실제 지정 UI와 동일하게 select 채움)
    if (isTourMode) return TOUR_ASSIGN_MEMBERS;
    const role = AGENT_TO_ROLE[agent];
    if (!role) return [];
    const res = await usersAPI.list(role);
    return res.data;
  };

  const applyClientFilter = useCallback((all: RequestDocument[]): RequestDocument[] => {
    if (isHome) return filterHomeRequests(all, homeFilter, currentUser);
    if (isTourMode) {
      if (filter === 'my') return all.filter(d => TOUR_APPROVAL_MY_IDS.has(d.id));
      return all;
    }
    if (filter === 'draft') return all.filter(d => d.status === 'draft');
    if (filter === 'rejected') return all.filter(d => d.status === 'rejected');
    if (filter === PAUSE_WITHDRAW_FILTER) return all.filter(isPausedOrWithdrawing);
    if (filter === SHARED_FILTER) return all.filter((d) => !!d.is_shared_with_me);
    // MY 판정은 홈 '나의 의뢰 현황'과 공유한다(utils/approvalTable.isMyDocument).
    if (filter === 'my') return all.filter((d) => isMyDocument(d, currentUser));
    if (filter.startsWith('agent_')) {
      const agent = filter.replace('agent_', '');
      return all.filter((d) => hasActiveStageStep(d, agent));
    }
    return all;
  }, [filter, currentUser, isTourMode, isHome, homeFilter]);

  const getTabCount = useCallback((key: string, base: RequestDocument[]): number => {
    if (isTourMode) {
      if (key === '') return base.length;
      if (key === 'my') return base.filter(d => TOUR_APPROVAL_MY_IDS.has(d.id)).length;
      return 0;
    }
    if (key === '') return base.length;
    if (key === 'draft') return base.filter(d => d.status === 'draft').length;
    if (key === 'rejected') return base.filter(d => d.status === 'rejected').length;
    if (key === PAUSE_WITHDRAW_FILTER) return base.filter(isPausedOrWithdrawing).length;
    if (key === SHARED_FILTER) return base.filter((d) => !!d.is_shared_with_me).length;
    if (key === 'my') return base.filter(d => isMyDocument(d, currentUser)).length;
    if (key.startsWith('agent_')) {
      const agent = key.replace('agent_', '');
      return base.filter(d => hasActiveStageStep(d, agent)).length;
    }
    return 0;
  }, [currentUser, isTourMode]);

  // fetchDocs 는 검색어가 바뀔 때마다 재실행되는데, 응답이 요청 순서와
  // 다르게 도착할 수 있다(느린 "전체 목록" 요청이 빠른 "검색" 요청보다 늦게 도착 등).
  // 시퀀스 토큰으로 "가장 최근에 보낸 요청"의 응답만 반영하고 나머지는 버린다.
  const fetchSeqRef = useRef(0);
  // claude 수정 (2026-11-27): 모달 핸들러는 누른 시점의 클로저를 쥐고 있어, 처리 API 가 도는 사이 검색어·탭이 바뀌면
  // refreshAndSelect 가 옛 값으로 목록을 덮는다 — 재조회 시점의 최신 검색어·탭 필터를 ref 로 읽는다.
  const searchRef = useRef(search);
  searchRef.current = search;
  const applyClientFilterRef = useRef(applyClientFilter);
  applyClientFilterRef.current = applyClientFilter;

  // claude 수정 (2026-12-18): 결재 현황 로딩 속도 개선 — 탭(filter) 전환은 받은 목록을 다시 거르기만 하고(아래 effect) 서버 재조회는 검색어가 바뀔 때만 한다.
  // 완료 문서는 서버가 빼고 보낸다(EXCLUDE_APPROVED_LIST_PARAMS). 아래 approved 거름은 새 프론트가 옛 서버(파라미터 무시)와 붙는 배포 전환 구간용으로 남긴다.
  const fetchDocs = useCallback(() => {
    if (isTourMode) {
      setAllDocs(TOUR_APPROVAL_DOCS);
      setError(false);
      setLoading(false);
      return;
    }
    const seq = ++fetchSeqRef.current;
    setLoading(true);
    setError(false);
    const params: Record<string, string> = { ...EXCLUDE_APPROVED_LIST_PARAMS };
    if (debouncedSearch) params.search = debouncedSearch;
    documentsAPI
      .list(params)
      .then((r) => {
        if (seq !== fetchSeqRef.current) return; // 이미 더 최신 요청이 나간 뒤 도착한 응답 — 무시
        const data = r.data;
        let all: RequestDocument[] = Array.isArray(data) ? data : (data as any).results ?? [];
        // 결재 현황: approved 제외
        all = all.filter((d) => d.status !== 'approved');
        setAllDocs(all);
      })
      .catch(() => {
        if (seq !== fetchSeqRef.current) return;
        setError(true); setAllDocs([]);
      })
      .finally(() => {
        if (seq !== fetchSeqRef.current) return;
        setLoading(false);
      });
  }, [debouncedSearch, isTourMode]);

  useEffect(() => { fetchDocs(); }, [fetchDocs]);

  // claude 수정 (2026-12-18): 결재 현황 로딩 속도 개선 — 탭·홈 필터를 바꾸거나 목록이 갱신되면 이미 받은 목록(allDocs)에서 다시 거른다(서버 재조회 없음).
  // 그려지기 전에 반영해 탭을 누른 순간 이전 탭 목록이 한 프레임 보이지 않게 layout effect 를 쓴다.
  useLayoutEffect(() => {
    setDocs(applyClientFilter(allDocs));
  }, [allDocs, applyClientFilter]);

  // 메일 딥링크(?id=) — 해당 문서를 직접 조회해 상세 모달을 열고, 배경 목록도 그
  // 문서 제목으로 자동 검색되게 한다(필터 탭은 검색과 충돌하지 않도록 전체로 리셋).
  useEffect(() => {
    if (isTourMode || isHome) return;
    const id = new URLSearchParams(location.search).get('id');
    if (!id) return;
    documentsAPI.get(Number(id))
      .then((res) => {
        setSelected(res.data);
        setPageIdx(0);
        setModalOpen(true);
        setFilter('');
        setSearch(res.data.title);
      })
      .catch(() => { /* 존재하지 않거나 접근 불가한 문서 — 조용히 무시 */ });
  }, [location.search, isTourMode, isHome]);

  // 전체 가이드(투어) 명령 수신: MY 필터 → 제목 클릭(커서)으로 상세 열기 → J-ayer export → 결재 경로 탭
  useEffect(() => {
    if (!isTourMode) return;
    let activeTok: { cancelled: boolean } | null = null;
    let paused = false;
    const rawSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
    // 일시정지를 반영하는 sleep — paused 동안 멈췄다가 재생 시 이어서 진행한다.
    const sleep = async (ms: number) => {
      let elapsed = 0;
      while (elapsed < ms) {
        if (paused) { await rawSleep(60); continue; }
        await rawSleep(60);
        elapsed += 60;
      }
    };

    // 커서를 의뢰 제목으로 이동(스크롤로 보이게) → 눌러서 상세 모달을 연다.
    const runOpenDetail = async (tok: { cancelled: boolean }) => {
      setTourCursor(null);
      setTourClicking(false);
      // 이전에 열린 모달(예: 지정하기 시연)이 있으면 닫고 목록으로 돌아간다.
      setModalOpen(false);
      setAssigningOpen(false);
      await sleep(400); if (tok.cancelled) return;
      const el = document.querySelector('[data-tour="approval-doc-title"]') as HTMLElement | null;
      if (el) { el.scrollIntoView({ block: 'center', inline: 'nearest' }); await sleep(320); if (tok.cancelled) return; }
      const r = el?.getBoundingClientRect();
      if (r) setTourCursor({ x: r.left + r.width * 0.5, y: r.top + r.height * 0.5 });
      await sleep(650); if (tok.cancelled) return;
      setTourClicking(true);
      el?.classList.add('tour-pressed');
      await sleep(300); if (tok.cancelled) return;
      setTourClicking(false);
      el?.classList.remove('tour-pressed');
      setSelected(TOUR_APPROVAL_DETAIL_DOC);
      setPageIdx(0);
      setModalOpen(true);
      await sleep(300);
      setTourCursor(null);
    };

    // 커서를 선택자 요소로 이동시키고 눌림 애니메이션을 재생하는 공용 헬퍼
    const cursorPress = async (selector: string, tok: { cancelled: boolean }): Promise<HTMLElement | null> => {
      const el = document.querySelector(selector) as HTMLElement | null;
      if (el) { el.scrollIntoView({ block: 'center', inline: 'nearest' }); await sleep(320); if (tok.cancelled) return null; }
      const r = el?.getBoundingClientRect();
      if (r) setTourCursor({ x: r.left + r.width * 0.5, y: r.top + r.height * 0.5 });
      await sleep(550); if (tok.cancelled) return null;
      setTourClicking(true);
      el?.classList.add('tour-pressed');
      await sleep(300); if (tok.cancelled) return null;
      setTourClicking(false);
      el?.classList.remove('tour-pressed');
      return el;
    };

    // 문서 C(지정 대기) 상세를 열고 → 실제 지정 UI(드롭다운 버튼→항목→확인)로 담당자를 배정하는 모습까지 시연한다.
    // 각 단계는 실제 DOM 클릭(el.click())을 호출해 운영과 동일한 onClick 동작을 그대로 탄다.
    const runOpenAssign = async (tok: { cancelled: boolean }) => {
      setTourCursor(null);
      setTourClicking(false);
      setModalOpen(false);
      setAssigningOpen(false);
      setAssigningUserId('');
      setAssignDropdownOpen(false);
      await sleep(300); if (tok.cancelled) return;
      setSelected(TOUR_APPROVAL_ASSIGN_DOC);
      setPageIdx(0);
      setModalOpen(true);
      await sleep(700); if (tok.cancelled) return;
      // ① '지정하기' 클릭 → 실제 onClick(후보 로드 + 지정 UI 노출)
      const assignBtn = await cursorPress('[data-tour="assign-btn"]', tok); if (tok.cancelled) return;
      assignBtn?.click();
      await sleep(700); if (tok.cancelled) return;
      // ② 드롭다운 버튼 클릭 → 후보 목록 펼침
      const ddBtn = await cursorPress('[data-tour="assign-select"]', tok); if (tok.cancelled) return;
      ddBtn?.click();
      await sleep(600); if (tok.cancelled) return;
      // ③ 후보 항목(첫 번째 인원) 클릭 → 선택
      const opt = await cursorPress('[data-tour="assign-option"]', tok); if (tok.cancelled) return;
      opt?.click();
      await sleep(600); if (tok.cancelled) return;
      // ④ '확인' 클릭 → 해당 단계에 담당자 배정(투어 로컬 반영)
      const ok = await cursorPress('[data-tour="assign-confirm"]', tok); if (tok.cancelled) return;
      ok?.click();
      await sleep(300);
      setTourCursor(null);
    };

    // 상세(문서 A) J-ayer 페이지의 '이력 확인' 버튼을 실제로 눌러 변경 전/후 모달을 연다.
    const runOpenRowDiff = async (tok: { cancelled: boolean }) => {
      await sleep(300); if (tok.cancelled) return;
      const btn = document.querySelector('[data-tour="jayer-hist-btn"]') as HTMLElement | null;
      btn?.scrollIntoView({ block: 'center', inline: 'nearest' });
      await sleep(280); if (tok.cancelled) return;
      btn?.click();
    };

    // 문서 A 상세(다시 열지 않았다면 열고)에서 '중단 요청'을 실제로 눌러 사유를 입력·제출한다.
    // 되감기(seek)로 이 phase에 바로 진입해도 항상 같은 상태에서 시작하도록 문서 A의
    // 중단 요청 상태를 매번 초기화한다.
    const runOpenPause = async (tok: { cancelled: boolean }) => {
      setTourCursor(null);
      setTourClicking(false);
      setPauseReasonModalOpen(false);
      setPauseReasonInput('');
      // 이전 phase(이력 비교 모달 등)에서 열려 있던 상세 모달을 완전히 닫았다가 다시 열어,
      // PagedDetailView 내부 상태(이력 비교 모달 등)까지 항상 깨끗하게 초기화한다.
      setModalOpen(false);
      await sleep(300); if (tok.cancelled) return;
      const resetPause = (d: RequestDocument): RequestDocument =>
        d.id !== TOUR_APPROVAL_DETAIL_DOC.id ? d : { ...d, can_request_pause: true, pause_request: null, status: 'under_review' };
      setAllDocs((prev) => prev.map(resetPause));
      setDocs((prev) => prev.map(resetPause));
      setSelected(resetPause(TOUR_APPROVAL_DETAIL_DOC));
      setPageIdx(0);
      setModalOpen(true);
      await sleep(500); if (tok.cancelled) return;
      // ① '중단 요청' 클릭 → 실제 onClick(사유 입력 모달 오픈)
      const openBtn = await cursorPress('[data-tour="pause-request-btn"]', tok); if (tok.cancelled) return;
      openBtn?.click();
      await sleep(500); if (tok.cancelled) return;
      // ② 사유 타이핑 연출
      for (let i = 0; i <= TOUR_PAUSE_REASON.length; i += 1) {
        if (tok.cancelled) return;
        setPauseReasonInput(TOUR_PAUSE_REASON.slice(0, i));
        await sleep(45);
      }
      await sleep(450); if (tok.cancelled) return;
      // ③ 제출 → 실제 onClick(submitRequestPause, 투어에서는 로컬 반영)
      const submitBtn = await cursorPress('[data-tour="pause-request-submit"]', tok); if (tok.cancelled) return;
      submitBtn?.click();
      await sleep(300);
      setTourCursor(null);
    };

    // 확인 대상 담당자 중 1명이 '중단 확인'을 누르는 모습을 시연한다(병렬 단계는 전원 확인 전까지 대기 유지).
    const runConfirmPause = async (tok: { cancelled: boolean }) => {
      await sleep(300); if (tok.cancelled) return;
      const btn = await cursorPress('[data-tour="pause-confirm-btn"]', tok); if (tok.cancelled) return;
      btn?.click();
      await sleep(300);
      setTourCursor(null);
    };

    const onMsg = (e: MessageEvent) => {
      if (e.origin !== window.location.origin) return;
      const d = e.data;
      if (!d || d.type !== 'guide-tour-cmd') return;
      if (d.cmd === 'pause') { paused = true; return; }
      if (d.cmd === 'resume') { paused = false; return; }
      if (activeTok) activeTok.cancelled = true;
      const tok = { cancelled: false };
      activeTok = tok;
      switch (d.cmd) {
        case 'tour-reset':
          setModalOpen(false);
          setFilter('');
          setTourCursor(null);
          setTourClicking(false);
          break;
        case 'my-filter':
          setFilter('my');
          break;
        case 'all-filter':
          setFilter('');
          break;
        case 'open-detail':
          runOpenDetail(tok);
          break;
        case 'open-assign':
          runOpenAssign(tok);
          break;
        case 'open-rowdiff':
          runOpenRowDiff(tok);
          break;
        case 'open-pause':
          runOpenPause(tok);
          break;
        case 'confirm-pause':
          runConfirmPause(tok);
          break;
        case 'page-jayer':
          setPageIdx(TOUR_PAGE_IDX.jayer);
          // 검토 항목 서브탭을 보고 있었다면 표로 되돌린다(다음 시연이 표 위 버튼을 쓴다).
          (async () => {
            await sleep(260); if (tok.cancelled) return;
            (document.querySelector('[data-tour="ri-subtab-table"]') as HTMLElement | null)?.click();
          })();
          break;
        // JOB 탭의 '검토 항목' 서브탭을 커서로 눌러 연다(서브탭 상태는 PagedDetailView 안에 있다).
        case 'page-review-items':
          setPageIdx(TOUR_PAGE_IDX.jayer);
          (async () => {
            await sleep(400); if (tok.cancelled) return;
            const el = await cursorPress('[data-tour="ri-subtab"]', tok); if (tok.cancelled) return;
            el?.click();
            await sleep(300);
            setTourCursor(null);
          })();
          break;
        case 'page-route':
          setPageIdx(TOUR_PAGE_IDX.route);
          break;
        default:
          break;
      }
    };
    window.addEventListener('message', onMsg);
    return () => {
      window.removeEventListener('message', onMsg);
      if (activeTok) activeTok.cancelled = true;
    };
  }, [isTourMode]);

  const tabBaseLabels: { key: string; baseLabel: string }[] = [
    { key: '', baseLabel: t('approval.filter_all') },
    { key: 'my', baseLabel: t('approval.filter_my') },
    { key: SHARED_FILTER, baseLabel: t('approval.filter_shared') },
    { key: 'agent_PL', baseLabel: t('approval.filter_agent_PL') },
    { key: 'agent_R', baseLabel: t('approval.filter_agent_R') },
    { key: 'agent_P', baseLabel: t('approval.filter_agent_P') },
    { key: 'agent_J', baseLabel: t('approval.filter_agent_J') },
    { key: 'agent_O', baseLabel: t('approval.filter_agent_O') },
    { key: 'agent_E', baseLabel: t('approval.filter_agent_E') },
    { key: PAUSE_WITHDRAW_FILTER, baseLabel: t('approval.filter_pause_withdraw') },
    { key: 'draft', baseLabel: t('approval.filter_draft') },
    { key: 'rejected', baseLabel: t('approval.filter_rejected') },
  ];
  const filterTabs: FilterTab[] = tabBaseLabels.map(({ key, baseLabel }) => {
    const count = getTabCount(key, allDocs);
    return { key, label: count > 0 ? `${baseLabel}(${count})` : baseLabel };
  });

  const toggleProdDateSort = () => {
    setColSort(null);
    setProdDateSort((prev) => (prev === null ? 'asc' : prev === 'asc' ? 'desc' : null));
  };

  // 라인/목적/MAP 목적/요청일 헤더 클릭 정렬. 양산일 정렬을 끄고 3단으로 순환한다(오름차순→내림차순→해제).
  const toggleColSort = (key: ColSortKey) => {
    setProdDateSort(null);
    setColSort((prev) => {
      if (!prev || prev.key !== key) return { key, dir: 'asc' };
      if (prev.dir === 'asc') return { key, dir: 'desc' };
      return null;
    });
  };

  const colSortIndicator = (key: ColSortKey) => {
    if (colSort?.key !== key) return <span style={{ color: 'var(--text-muted)' }}> ⇅</span>;
    return colSort.dir === 'asc' ? ' ▲' : ' ▼';
  };

  // 필터 바: 라인/목적/MAP 목적 체크박스 + 요청일 기간. docs(검색·탭 필터 적용 후)에 추가로 적용한다.
  const filteredDocs = useMemo(() => {
    if (
      lineFilter.size === 0 && purposeFilter.size === 0 && mapFilter.size === 0
      && !dateFrom && !dateTo && markCategoryFilter.size === 0
    ) {
      return docs;
    }
    return docs.filter((d) => {
      const detail = getDocDetailFields(d);
      if (lineFilter.size > 0 && !lineFilter.has(detail.line)) return false;
      if (purposeFilter.size > 0) {
        const matchesPurpose = purposeFilter.has(detail.purpose);
        const matchesDrift = purposeFilter.has(LAYER_DRIFT_FILTER_OPTION) && isLayerDriftVisible(d);
        if (!matchesPurpose && !matchesDrift) return false;
      }
      if (mapFilter.size > 0 && !mapFilter.has(getMapPurposeKey(detail))) return false;
      const submitted = getDocSubmittedDate(d).slice(0, 10);
      if (dateFrom && (!submitted || submitted < dateFrom)) return false;
      if (dateTo && (!submitted || submitted > dateTo)) return false;
      if (markCategoryFilter.size > 0 && !markCategoryFilter.has(d.my_mark_category ?? 'none')) return false;
      return true;
    });
  }, [docs, lineFilter, purposeFilter, mapFilter, dateFrom, dateTo, markCategoryFilter]);

  // 목록 정렬: 컬럼 헤더 정렬 켜짐 > 양산일 정렬 켜짐 > 단계별 필터(진입 순서) > 기본(상신일 오래된 순)
  const sortedDocs = useMemo(() => {
    const list = [...filteredDocs];
    if (colSort) {
      const { key, dir } = colSort;
      const sortValue = (d: RequestDocument): string => {
        if (key === 'submitted') return getDocSubmittedDate(d);
        if (key === 'zoneArrived') return getCurrentZoneArrivedAt(d);
        const detail = getDocDetailFields(d);
        if (key === 'line') return detail.line;
        if (key === 'purpose') return detail.purpose;
        return getMapPurposeKey(detail);
      };
      list.sort((a, b) => {
        const cmp = sortValue(a).localeCompare(sortValue(b), 'ko');
        return dir === 'asc' ? cmp : -cmp;
      });
      return list;
    }
    if (prodDateSort) {
      const withDate = list.filter((d) => !!d.production_date);
      const withoutDate = list.filter((d) => !d.production_date);
      withDate.sort((a, b) => {
        const cmp = (a.production_date as string).localeCompare(b.production_date as string);
        return prodDateSort === 'asc' ? cmp : -cmp;
      });
      return [...withDate, ...withoutDate]; // 미입력은 방향 무관 항상 맨 아래
    }
    if (filter.startsWith('agent_')) {
      const agent = filter.replace('agent_', '');
      list.sort((a, b) => getStagePendingEnteredAt(a, agent).localeCompare(getStagePendingEnteredAt(b, agent)));
      return list;
    }
    const baseDate = (d: RequestDocument): string => d.submitted_at ?? d.created_at ?? '';
    list.sort((a, b) => baseDate(a).localeCompare(baseDate(b)));
    return list;
  }, [filteredDocs, colSort, prodDateSort, filter]);

  const totalListPages = Math.max(1, Math.ceil(sortedDocs.length / APPROVAL_LIST_PAGE_SIZE));
  // 홈(나의 의뢰 현황)은 페이지 넘김 없이 필터 결과의 앞쪽 최대 5건만 보여준다.
  const pagedDocs = useMemo(
    () => (isHome
      ? sortedDocs.slice(0, MY_REQUESTS_LIMIT)
      : sortedDocs.slice((listPage - 1) * APPROVAL_LIST_PAGE_SIZE, listPage * APPROVAL_LIST_PAGE_SIZE)),
    [sortedDocs, listPage, isHome],
  );
  // 결재 처리 등으로 목록이 줄어 지금 보던 페이지가 사라지면 마지막 페이지로 보정한다.
  useEffect(() => {
    if (listPage > totalListPages) setListPage(totalListPages);
  }, [listPage, totalListPages]);

  const openDetail = async (doc: RequestDocument) => {
    if (isTourMode) {
      setSelected(doc);
    } else {
      try {
        const detailResult = await documentsAPI.get(doc.id);
        setSelected(detailResult.data);
      } catch {
        setSelected(doc);
      }
    }
    setPageIdx(0);
    setAssigningOpen(false);
    setAssigningUserId('');
    setTeamMembers([]);
    setRouteModalOpen(false);
    setAcsDraft(null);
    setReviewerSelectedIds([]);
    setReviewerCandidates([]);
    setReviewerDropdownOpen(false);
    setPaAddOpen(false);
    setPaSearchQuery('');
    setPaCandidates([]);
    // 검토 항목 검토자 후보는 J 권한자에게만 필요하다.
    if (!isTourMode && (currentUser.role === 'TE_J' || currentUser.role === 'MASTER')) {
      try {
        const [teJ, masters] = await Promise.all([usersAPI.list('TE_J'), usersAPI.list('MASTER')]);
        setReviewItemCandidates([...teJ.data, ...masters.data]);
      } catch {
        setReviewItemCandidates([]);
      }
    } else {
      setReviewItemCandidates([]);
    }
    setModalOpen(true);
  };

  // claude 수정 (2026-10-27): 의뢰자 기능 노출을 서버 플래그(can_act_as_requester — 공유 그룹 멤버 포함) 기준으로 판정
  // 서버 플래그가 없는 투어 시드 문서를 위해 의뢰자 본인 비교를 함께 둔다. MASTER 는 포함하지 않는다(버튼별로 따로 본다).
  const actsAsRequester = (doc: RequestDocument): boolean =>
    !!doc.can_act_as_requester
    || (!!doc.requester_loginid && doc.requester_loginid === currentUser.username);

  /**
   * Validation System 수정 창.
   * 상신자 본인·공유 그룹 멤버(또는 MASTER)이고, 진행 중이며, MASK(E) 검토가 끝나기 전까지 열려 있다.
   * 백엔드 _stage_reviewers_complete 와 같은 규칙 — E 담당자 합의 + EV 중 1명 합의로 닫힌다.
   */
  const canEditValidationSystem = (doc: RequestDocument | null): boolean => {
    if (!doc || isTourMode) return false;
    if (doc.status !== 'under_review' && doc.status !== 'pause') return false;
    const isOwner = currentUser.role === 'MASTER' || actsAsRequester(doc);
    if (!isOwner) return false;
    const steps = doc.approval_steps ?? [];
    const maxRound = steps.reduce((m, st) => Math.max(m, st.round), 1);
    const eStep = steps.find((st) => st.agent === 'E' && st.round === maxRound);
    if (!eStep || eStep.action !== 'approved') return true;
    const evSteps = steps.filter((st) => st.agent === 'EV' && st.round === maxRound);
    // EV 는 1명만 합의해도 MASK 검증이 끝난다(OR) — 백엔드 _stage_reviewers_complete 와 같은 규칙.
    // EV 가 하나도 없으면 백엔드는 '담당자 합의만으로 완료'(하위호환)로 보므로 창도 닫혀야 한다.
    if (evSteps.length === 0) return false;
    return evSteps.every((st) => st.action !== 'approved');
  };

  /**
   * Partial Shot 수정 창.
   * 상신자 본인·공유 그룹 멤버(또는 MASTER)이고, 진행 중(검토중·중단)일 때 열린다.
   * claude 수정 (2026-11-30): O 합의 이력 잠금(partial_shot_locked) 폐지 — 합의한 O 는 값이 바뀌면 서버가 대기중으로 되돌린다.
   */
  const canEditPartialShot = (doc: RequestDocument | null): boolean => {
    if (!doc || isTourMode) return false;
    if (doc.status !== 'under_review' && doc.status !== 'pause') return false;
    return currentUser.role === 'MASTER' || actsAsRequester(doc);
  };

  /**
   * 결재 상세페이지 J/O-layer 공유 필터 '필터 관리' 버튼(과 색상 적용 툴바) 노출 여부.
   * table='J' 는 TE_J/MASTER, table='O' 는 TE_O/MASTER. 문서가 under_review/pause 이고
   * 해당 단계(J 또는 O)가 이번 회차에 아직 합의되지 않았을 때만 보인다.
   */
  const canUseLayerFilter = (doc: RequestDocument | null, table: 'J' | 'O'): boolean => {
    if (!doc || isTourMode) return false;
    const allowedRole = table === 'J' ? 'TE_J' : 'TE_O';
    if (currentUser.role !== 'MASTER' && currentUser.role !== allowedRole) return false;
    if (doc.status !== 'under_review' && doc.status !== 'pause') return false;
    const round = getCurrentRound(doc);
    const step = (doc.approval_steps ?? []).find((s) => s.agent === table && (s.round ?? 1) === round);
    return !step || step.action !== 'approved';
  };

  // claude 수정 (2026-11-27): 문서별 적용·초기화를 없애고, 필터 추가·수정 저장 시 미리보기 확인 → 진행 중 문서 일괄 적용으로 바꾼다
  /**
   * 공유 필터 저장 요청 — 먼저 미리보기(바뀔 진행 중 문서·행 수)를 받아 확인창을 띄운다.
   * 돌려주는 Promise 는 확인창에서 저장이 끝나면 true, 취소·실패면 false 로 끝난다(FilterManageModal 이 입력 유지 여부를 정한다).
   */
  const requestSharedFilterSave = async (
    table: 'J' | 'O', filterId: number | null, label: string, words: LayerFilterSet['words'],
  ): Promise<boolean> => {
    try {
      const preview = await layerFilterSetsAPI.preview(table, words, filterId); // claude 수정 (2026-11-28): 공유 필터 전체 기준 미리보기
      return await new Promise<boolean>((resolve) => {
        setSharedFilterPreviewExpanded(new Set());
        setSharedFilterSaveConfirm({ table, filterId, label, words, preview, resolve });
      });
    } catch (err) {
      setLayerFilterErrorNotice(err instanceof Error ? err.message : t('common.process_error'));
      return false;
    }
  };

  const cancelSharedFilterSave = () => {
    sharedFilterSaveConfirm?.resolve(false);
    setSharedFilterSaveConfirm(null);
  };

  const confirmSharedFilterSave = async () => {
    const req = sharedFilterSaveConfirm;
    if (!req) return;
    setSharedFilterSaving(true);
    try {
      const saved = req.filterId === null
        ? await layerFilterSetsAPI.create(req.table, req.label, req.words)
        : await layerFilterSetsAPI.update(req.filterId, req.label, req.words);
      const { applied, ...filterSet } = saved;
      const setter = req.table === 'J' ? setJayerLayerFilterSets : setOayerLayerFilterSets;
      setter((prev) => (req.filterId === null
        ? [...prev, filterSet]
        : prev.map((f) => (f.id === filterSet.id ? filterSet : f))));
      addToast(t('approval.layer_filter_applied_toast', { docs: applied.document_count, rows: applied.row_count }), 'info');
      setSharedFilterSaveConfirm(null);
      req.resolve(true);
      if (selected) await refreshAndSelect(selected.id);
    } catch (err) {
      setSharedFilterSaveConfirm(null);
      req.resolve(false);
      setLayerFilterErrorNotice(err instanceof Error ? err.message : t('common.process_error'));
    } finally {
      setSharedFilterSaving(false);
    }
  };

  // claude 수정 (2026-11-27): 공유 필터 개별·전체 삭제 오류 처리 — 다른 팀원이 먼저 지운 필터(404)는 안내만 하고,
  // 그 밖의 실패는 서버 사유를 안내 모달로 보여 준다. 성공·실패와 관계없이 끝나면 서버 목록을 다시 불러와 화면을 맞춘다.
  const reloadSharedFilterSets = async (table: 'J' | 'O') => {
    try {
      const sets = await layerFilterSetsAPI.list(table);
      (table === 'J' ? setJayerLayerFilterSets : setOayerLayerFilterSets)(sets);
    } catch (err) {
      setLayerFilterErrorNotice(err instanceof Error ? err.message : t('common.process_error'));
    }
  };

  const confirmSharedFilterDelete = async () => {
    if (!layerFilterDeleteConfirm) return;
    const { table, id } = layerFilterDeleteConfirm;
    setLayerFilterDeleteConfirm(null);
    try {
      await layerFilterSetsAPI.delete(id);
    } catch (err) {
      if (isNotFoundError(err)) addToast(t('approval.layer_filter_already_deleted'), 'info');
      else setLayerFilterErrorNotice(err instanceof Error ? err.message : t('common.process_error'));
    }
    await reloadSharedFilterSets(table);
  };

  /** 전체 삭제 — 하나가 실패해도 나머지는 계속 지운다(allSettled). 404 만 있으면 안내, 다른 실패가 있으면 첫 사유를 모달로. */
  const confirmSharedFilterAllDelete = async () => {
    const table = layerFilterAllDeleteConfirm;
    if (!table) return;
    setLayerFilterAllDeleteConfirm(null);
    const sets = table === 'J' ? jayerLayerFilterSets : oayerLayerFilterSets;
    const results = await Promise.allSettled(sets.map((fs) => layerFilterSetsAPI.delete(fs.id)));
    const reasons = results.flatMap((r) => (r.status === 'rejected' ? [r.reason as unknown] : []));
    const failure = reasons.find((reason) => !isNotFoundError(reason));
    if (failure !== undefined) {
      setLayerFilterErrorNotice(failure instanceof Error ? failure.message : t('common.process_error'));
    } else if (reasons.length > 0) {
      addToast(t('approval.layer_filter_already_deleted'), 'info');
    }
    await reloadSharedFilterSets(table);
  };

  // ===== 결재 상세페이지 J/O-layer "색상 적용" =====
  // 노출 조건은 위 공유 필터와 완전히 동일(canUseLayerFilter 그대로 재사용) — 데이터를 바꾸지
  // 않는 순수 표시 기능이지만, 같은 툴바에 나란히 있으므로 같은 조건에서만 보이게 한다.

  const toggleColorFilter = (table: 'J' | 'O', id: string) => {
    const setter = table === 'J' ? setActiveJayerColorFilterIds : setActiveOayerColorFilterIds;
    setter((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };

  const handleResetColorFilter = (table: 'J' | 'O') => setColorFilterResetConfirm(table);

  const confirmResetColorFilter = () => {
    const table = colorFilterResetConfirm;
    if (!table) return;
    (table === 'J' ? setActiveJayerColorFilterIds : setActiveOayerColorFilterIds)(new Set());
    setColorFilterResetConfirm(null);
    addToast(t('request.color_filter_reset_toast'), 'info');
  };

  // claude 수정 (2026-11-28): 추가·수정·삭제·전체 삭제를 localStorage 대신 서버 API 로 저장한다(실패 시 화면 목록은 그대로, 에러 토스트)
  const colorSetter = (table: 'J' | 'O') => (table === 'J' ? setJayerColorFilterSets : setOayerColorFilterSets);

  const addColorFilter = async (table: 'J' | 'O', label: string, words: ColorFilterSet['words']): Promise<boolean> => {
    try {
      const created = await personalLayerFiltersAPI.create('color', table, label, words);
      colorSetter(table)((prev) => [...prev, toPersonalLayerSet(created)]);
      return true;
    } catch {
      addToast(t('request.personal_filter_save_error'), 'error');
      return false;
    }
  };

  const editColorFilter = async (table: 'J' | 'O', filterId: string, label: string, words: ColorFilterSet['words']): Promise<boolean> => {
    try {
      const updated = toPersonalLayerSet(await personalLayerFiltersAPI.update<'color'>(Number(filterId), label, words));
      colorSetter(table)((prev) => prev.map((f) => (f.id === filterId ? updated : f)));
      return true;
    } catch {
      addToast(t('request.personal_filter_save_error'), 'error');
      return false;
    }
  };

  const confirmColorFilterDelete = async () => {
    if (!colorFilterDeleteConfirm) return;
    const { table, id, label } = colorFilterDeleteConfirm;
    try {
      await personalLayerFiltersAPI.delete(Number(id));
    } catch {
      setColorFilterDeleteConfirm(null);
      addToast(t('request.personal_filter_delete_error'), 'error');
      return;
    }
    colorSetter(table)((prev) => prev.filter((f) => f.id !== id));
    (table === 'J' ? setActiveJayerColorFilterIds : setActiveOayerColorFilterIds)((prev) => {
      if (!prev.has(id)) return prev;
      const next = new Set(prev);
      next.delete(id);
      return next;
    });
    setColorFilterDeleteConfirm(null);
    addToast(t('request.color_filter_delete_toast', { label }), 'info');
  };

  const confirmColorFilterAllDelete = async () => {
    if (!colorFilterAllDeleteConfirm) return;
    const table = colorFilterAllDeleteConfirm;
    try {
      await personalLayerFiltersAPI.clear('color', table);
    } catch {
      setColorFilterAllDeleteConfirm(null);
      addToast(t('request.personal_filter_delete_error'), 'error');
      return;
    }
    colorSetter(table)([]);
    (table === 'J' ? setActiveJayerColorFilterIds : setActiveOayerColorFilterIds)(new Set());
    setColorFilterAllDeleteConfirm(null);
    addToast(t('request.color_filter_all_delete_toast'), 'info');
  };

  const handleValidationSystemChange = async (value: ValidationSystemValue) => {
    if (!selected) return;
    try {
      await documentsAPI.updateValidationSystem(selected.id, value);
      addToast(t('approval.validation_system_updated'), 'success');
      await refreshAndSelect(selected.id);
    } catch {
      addToast(t('common.process_error'), 'error');
    }
  };

  const handlePartialShotChange = async (value: PartialShotValue) => {
    if (!selected) return;
    try {
      // claude 수정 (2026-11-30): 합의한 O 가 대기중으로 돌아갔으면 그 사실을 알린다
      const res = await documentsAPI.updatePartialShot(selected.id, value);
      addToast(t(res.data.o_reset ? 'approval.partial_shot_updated_o_reset' : 'approval.partial_shot_updated'), 'success');
      await refreshAndSelect(selected.id);
    } catch {
      addToast(t('common.process_error'), 'error');
    }
  };

  // claude 수정 (2026-12-22): XXXXXX 탭 ACS check — 고를 수 있는 사람(P 담당자·검토자·MASTER)에게만 버튼과 선택 모드를 연다
  const startAcsCheck = (doc: RequestDocument): void =>
    setAcsDraft({ docId: doc.id, round: getCurrentRound(doc), selections: { ...(isAcsCheckDone(doc) ? doc.acs_check?.selections : undefined) } });

  const handleSaveAcsCheck = async (docId: number, round: number, selections: AcsSelections): Promise<void> => {
    setProcessing(true);
    try {
      await documentsAPI.saveAcsCheck(docId, round, selections);
      setAcsDraft(null);
      addToast(t('approval.acs_saved'), 'success');
      await refreshAndSelect(docId);
    } catch (err) {
      addToast(err instanceof Error ? err.message : t('common.process_error'), 'error');
    } finally {
      setProcessing(false);
    }
  };

  const buildAcsCheckControl = (doc: RequestDocument | null): AcsCheckControl | undefined => {
    if (!doc || isTourMode || !canEditAcsCheck(doc, (step) => canUserAgree(currentUser, step))) return undefined;
    const round = getCurrentRound(doc);
    const draft = acsDraft && acsDraft.docId === doc.id && acsDraft.round === round ? acsDraft.selections : null;
    return {
      draft,
      saving: processing,
      onStart: () => startAcsCheck(doc),
      onPick: (layerid, index) => setAcsDraft((prev) => prev && { ...prev, selections: { ...prev.selections, [layerid]: index } }),
      onCancel: () => setAcsDraft(null),
      onSave: () => { if (draft) handleSaveAcsCheck(doc.id, round, draft); },
    };
  };

  // ===== J-ayer 검토 항목 =====

  /** 현재 회차의 J 단계 (없으면 undefined) */
  const currentJStep = (doc: RequestDocument): ApprovalStepFrontend | undefined => {
    const round = getCurrentRound(doc);
    return (doc.approval_steps ?? []).find((s) => s.agent === 'J' && (s.round ?? 1) === round);
  };

  /**
   * 검토 항목 패널 props. 백엔드 review_items.can_edit_items / can_confirm_items 와 같은 규칙이다.
   * 반환값이 undefined 면 서브탭 자체가 뜨지 않는다(J 권한이 없거나 J 단계가 없는 문서).
   */
  const buildReviewItemsProps = (doc: RequestDocument | null): ReviewItemsPanelProps | undefined => {
    if (!doc) return undefined;
    // 전체 가이드: 시드 항목을 읽기 전용으로 보여준다(J 단계가 아직 미선점이라 실제 화면과 같은 잠금 안내).
    if (isTourMode) {
      const noop = (): void => undefined;
      return {
        items: doc.review_items ?? [],
        canEdit: false,
        canConfirm: false,
        currentLoginid: currentUser.username,
        candidates: TOUR_REVIEW_ITEM_CANDIDATES,
        notice: 'unclaimed',
        claimerName: '',
        onAdd: noop,
        onRename: noop,
        onDelete: noop,
        onAddReviewer: noop,
        onRemoveReviewer: noop,
        onConfirm: noop,
      };
    }
    const isJ = currentUser.role === 'TE_J' || currentUser.role === 'MASTER';
    if (!isJ) return undefined;
    const items = doc.review_items ?? [];
    const jStep = currentJStep(doc);
    if (!jStep && items.length === 0) return undefined;

    const inProgress = doc.status === 'under_review' || doc.status === 'pause';
    const stageOpen = inProgress && !!jStep && jStep.action === 'pending' && !!jStep.assignee_loginid;

    let notice: ReviewItemsNotice;
    if (doc.status === 'rejected') notice = 'rejected';
    else if (jStep && jStep.action !== 'pending') notice = 'approved';
    else if (!jStep || !jStep.assignee_loginid) notice = 'unclaimed';
    else notice = 'edit';

    return {
      items,
      canEdit: stageOpen,
      canConfirm: stageOpen,
      currentLoginid: currentUser.username,
      candidates: reviewItemCandidates,
      notice,
      claimerName: jStep?.assignee_name ?? '',
      onAdd: (title) => runReviewItemAction(() => documentsAPI.addReviewItem(doc.id, title)),
      onRename: (itemId, title) => runReviewItemAction(() => documentsAPI.renameReviewItem(doc.id, itemId, title)),
      onDelete: (itemId) => {
        if (!window.confirm(t('request.ri_delete_confirm'))) return;
        runReviewItemAction(() => documentsAPI.deleteReviewItem(doc.id, itemId));
      },
      onAddReviewer: (itemId, loginid) => runReviewItemAction(() => documentsAPI.addReviewItemReviewer(doc.id, itemId, loginid)),
      onRemoveReviewer: (itemId, loginid) => runReviewItemAction(() => documentsAPI.removeReviewItemReviewer(doc.id, itemId, loginid)),
      onConfirm: (itemId, confirmed) => runReviewItemAction(() => documentsAPI.confirmReviewItem(doc.id, itemId, confirmed)),
    };
  };

  /** 검토 항목 변경 공통 처리 — 응답의 최신 목록으로 갈아끼우고 목록(MY 조건)도 새로 받는다. */
  const runReviewItemAction = async (
    call: () => Promise<{ data: { review_items: ReviewItem[]; message?: string } }>,
  ): Promise<void> => {
    if (!selected) return;
    setProcessing(true);
    try {
      const res = await call();
      setSelected({ ...selected, review_items: res.data.review_items });
      if (res.data.message) addToast(res.data.message, 'success');
      await refreshAndSelect(selected.id);
    } catch (err) {
      addToast(err instanceof Error ? err.message : t('common.process_error'), 'error');
    } finally {
      setProcessing(false);
    }
  };

  // claude 수정 (2026-11-27): 모달 안 동작(검토중·반려·지정 등) 뒤 재조회가 검색어를 빠뜨려 검색이 풀리던 문제 — 현재 검색어로 다시 받고, fetchDocs 와 같은 시퀀스 토큰으로 더 최신 요청이 나간 뒤 도착한 응답은 버린다
  const refreshAndSelect = async (docId: number) => {
    const seq = ++fetchSeqRef.current;
    // claude 수정 (2026-12-18): 결재 현황 로딩 속도 개선 — 재조회도 완료 문서를 서버에서 빼고 받는다
    const params: Record<string, string> = { ...EXCLUDE_APPROVED_LIST_PARAMS };
    if (searchRef.current) params.search = searchRef.current;
    let newDocs: RequestDocument[] = [];
    try {
      const listResult = await documentsAPI.list(params);
      const listData = listResult.data;
      newDocs = Array.isArray(listData) ? listData : (listData as any).results ?? [];
      newDocs = newDocs.filter((d) => d.status !== 'approved');
      if (seq === fetchSeqRef.current) {
        setAllDocs(newDocs);
        setDocs(applyClientFilterRef.current(newDocs));
      }
    } finally {
      // 시퀀스를 올리면서 진행 중이던 fetchDocs 응답이 버려졌을 수 있다 — 로딩 표시가 남지 않게 여기서 끈다.
      if (seq === fetchSeqRef.current) setLoading(false);
    }
    const freshDoc = await documentsAPI.get(docId).then(r => r.data).catch(() => newDocs.find(d => d.id === docId));
    if (freshDoc) setSelected(freshDoc);
  };

  // 합의/반려 버튼 클릭 → comment 모달 열기
  const triggerAgree = (agent: AgentType, isPeer = false, isSalesAgreer = false) => {
    setPendingAction({ type: 'agree', agent, isPeer, isSalesAgreer });
    setCommentInput('');
    setCommentModalOpen(true);
  };

  const triggerReject = (agent: AgentType, isPeer = false, isSalesAgreer = false) => {
    setPendingAction({ type: 'reject', agent, isPeer, isSalesAgreer });
    setCommentInput('');
    setCommentModalOpen(true);
  };

  // claude 수정 (2026-11-11): MASTER 팀 선택(masterPick)이면 고른 단계의 agent 로 API 를 고르고 step_id 를 함께 보낸다
  const handleConfirmAction = async () => {
    if (!selected || !pendingAction) return;
    const picked = pendingAction.masterPick
      ? getMasterActCandidates(selected).find((s) => s.id === masterActStepId)
      : undefined;
    if (pendingAction.masterPick && !picked) return;
    const agent = picked ? picked.agent : pendingAction.agent;
    const isSalesAgreer = picked ? agent === 'SA' : pendingAction.isSalesAgreer;
    const isPeer = picked ? agent === 'PL' : pendingAction.isPeer;
    const stepId = picked?.id;
    const pickedToast = picked
      ? t(pendingAction.type === 'agree' ? 'approval.master_act_done_agree' : 'approval.master_act_done_reject',
        { team: picked.assignee_name ? `${stepTeamLabel(picked)} (${picked.assignee_name})` : stepTeamLabel(picked) })
      : undefined;
    setCommentModalOpen(false);
    setProcessing(true);
    try {
      if (isSalesAgreer) {
        if (pendingAction.type === 'agree') {
          await documentsAPI.salesAgree(selected.id, commentInput || undefined, stepId);
          addToast(pickedToast ?? t('approval.agree_success', { agent: t(AGENT_LABEL_KEY.SA) }), 'success');
          setModalOpen(false);
          fetchDocs();
        } else {
          await documentsAPI.salesReject(selected.id, commentInput || undefined, stepId);
          addToast(pickedToast ?? t('approval.reject_success'), 'error');
          await refreshAndSelect(selected.id);
        }
      } else if (isPeer) {
        if (pendingAction.type === 'agree') {
          await documentsAPI.peerApprove(selected.id, commentInput || undefined, stepId);
          addToast(pickedToast ?? t('approval.agree_success', { agent: t(AGENT_LABEL_KEY.PL) }), 'success');
          setModalOpen(false);
          fetchDocs();
        } else {
          await documentsAPI.peerReject(selected.id, commentInput || undefined, stepId);
          addToast(pickedToast ?? t('approval.reject_success'), 'error');
          await refreshAndSelect(selected.id);
        }
      } else if (pendingAction.type === 'agree') {
        // P/E 담당자 합의 시, 지금 선택돼 있는 검토자(PV/EV)를 함께 지정한다(별도 확인 없이 한 번에 처리).
        const reviewerLoginids = REVIEW_AGENT_OF[agent] ? reviewerSelectedIds : undefined;
        await documentsAPI.approveStep(selected.id, agent, commentInput || undefined, currentUser.name, reviewerLoginids, stepId);
        addToast(pickedToast ?? t('approval.agree_success', { agent: t(AGENT_LABEL_KEY[agent]) }), 'success');
        setModalOpen(false);
        fetchDocs();
      } else {
        await documentsAPI.rejectStep(selected.id, agent, commentInput || undefined, stepId);
        addToast(pickedToast ?? t('approval.reject_success'), 'error');
        await refreshAndSelect(selected.id);
      }
    } catch {
      addToast(t('common.process_error'), 'error');
    } finally {
      setProcessing(false);
      setPendingAction(null);
      setReviewerSelectedIds([]);
      setReviewerDropdownOpen(false);
    }
  };

  const handlePeerSubmitNav = (doc: RequestDocument) => {
    setModalOpen(false);
    navigate('/request', { state: { peerReviewDocId: doc.id } });
  };

  // 결재 경로 변경 저장 성공 후: 모달을 닫고 문서를 다시 불러온다. 실패 처리는 모달이 직접 한다.
  const handleRouteChanged = async (docId: number) => {
    setRouteModalOpen(false);
    addToast(t('approval.route_changed_toast'), 'success');
    await refreshAndSelect(docId);
  };

  const handleClaim = async (agent: AgentType) => {
    if (!selected) return;
    setProcessing(true);
    try {
      await documentsAPI.claimStep(selected.id, agent);
      await refreshAndSelect(selected.id);
      addToast(t('approval.claim_success'), 'success');
    } catch {
      addToast(t('common.process_error'), 'error');
    } finally {
      setProcessing(false);
    }
  };

  const handleUnclaim = async (agent: AgentType) => {
    if (!selected) return;
    setProcessing(true);
    try {
      await documentsAPI.unclaimStep(selected.id, agent);
      await refreshAndSelect(selected.id);
      addToast(t('approval.unclaim_success'), 'success');
    } catch {
      addToast(t('common.process_error'), 'error');
    } finally {
      setProcessing(false);
    }
  };

  // ===== 결재 중단(PAUSE) =====
  const handleRequestPauseClick = () => {
    setPauseReasonInput('');
    setPauseReasonModalOpen(true);
  };

  const submitRequestPause = async () => {
    if (!selected || !pauseReasonInput.trim()) return;
    if (isTourMode) {
      // 투어: 실제 API 대신 로컬 상태로 중단 요청을 반영(대상은 요청 시점의 pending 단계 전체)
      const reason = pauseReasonInput.trim();
      const apply = (d: RequestDocument): RequestDocument =>
        d.id !== selected.id ? d : {
          ...d,
          can_request_pause: false,
          pause_request: {
            id: 1,
            state: 'requested',
            reason,
            requester_name: d.requester_name,
            round: 1,
            target_step_ids: (d.approval_steps ?? []).filter((s) => s.action === 'pending').map((s) => s.id),
            confirmed_step_ids: [],
            created_at: new Date().toISOString(),
          },
        };
      setAllDocs((prev) => prev.map(apply));
      setDocs((prev) => prev.map(apply));
      setSelected((prev) => (prev ? apply(prev) : prev));
      setPauseReasonModalOpen(false);
      addToast(t('approval.pause_requested_toast'), 'success');
      return;
    }
    setProcessing(true);
    try {
      // claude 수정 (2026-11-22): 확인할 관여 팀이 없으면 서버가 바로 중단(PAUSE)한다(paused: true)
      const r = await documentsAPI.requestPause(selected.id, pauseReasonInput.trim());
      setPauseReasonModalOpen(false);
      addToast(t(r.data.paused ? 'approval.pause_immediate_toast' : 'approval.pause_requested_toast'), 'success');
      await refreshAndSelect(selected.id);
    } catch {
      addToast(t('common.process_error'), 'error');
    } finally {
      setProcessing(false);
    }
  };

  // claude 수정 (2026-11-11): pick(단계 id·팀 이름)을 주면 그 단계를 확인하고 '어느 팀 대신 확인했는지' 알린다(MASTER 팀 선택)
  const handleConfirmPause = async (agent: AgentType, pick?: MasterConfirmPick) => {
    if (!selected) return;
    if (isTourMode) {
      // 투어: 실제 API 대신 로컬 상태로 해당 단계만 확인 처리(병렬 대상 전원이 확인해야 최종 'pause' 전이됨을 그대로 반영)
      const apply = (d: RequestDocument): RequestDocument => {
        if (d.id !== selected.id || !d.pause_request) return d;
        const target = (d.approval_steps ?? []).find((s) => s.agent === agent && s.action === 'pending');
        const confirmed = target
          ? Array.from(new Set([...d.pause_request.confirmed_step_ids, target.id]))
          : d.pause_request.confirmed_step_ids;
        const allConfirmed = d.pause_request.target_step_ids.every((id) => confirmed.includes(id));
        return {
          ...d,
          status: allConfirmed ? 'pause' : d.status,
          pause_request: { ...d.pause_request, confirmed_step_ids: confirmed, state: allConfirmed ? 'confirmed' : d.pause_request.state },
        };
      };
      setAllDocs((prev) => prev.map(apply));
      setDocs((prev) => prev.map(apply));
      setSelected((prev) => (prev ? apply(prev) : prev));
      addToast(t('approval.pause_confirm_progress_toast'), 'success');
      return;
    }
    setProcessing(true);
    try {
      const r = await documentsAPI.confirmPause(selected.id, agent, pick?.stepId);
      setMasterConfirmKind(null);
      if (r.data.status === 'pause') {
        addToast(t('approval.pause_confirmed_toast'), 'success');
        setModalOpen(false);
        fetchDocs();
      } else {
        addToast(
          pick ? t('approval.master_confirm_done_toast', { team: pick.teamLabel }) : t('approval.pause_confirm_progress_toast'),
          'success',
        );
        await refreshAndSelect(selected.id);
      }
    } catch {
      addToast(t('common.process_error'), 'error');
    } finally {
      setProcessing(false);
    }
  };

  const handleCancelPause = async () => {
    if (!selected) return;
    setProcessing(true);
    try {
      await documentsAPI.cancelPause(selected.id);
      addToast(t('approval.pause_cancelled_toast'), 'success');
      await refreshAndSelect(selected.id);
    } catch {
      addToast(t('common.process_error'), 'error');
    } finally {
      setProcessing(false);
    }
  };

  const handleRejectPause = async () => {
    if (!selected) return;
    setProcessing(true);
    try {
      await documentsAPI.rejectPause(selected.id);
      addToast(t('approval.pause_rejected_toast'), 'success');
      await refreshAndSelect(selected.id);
    } catch {
      addToast(t('common.process_error'), 'error');
    } finally {
      setProcessing(false);
    }
  };

  const handleResumeNav = (doc: RequestDocument) => {
    setModalOpen(false);
    navigate('/request', { state: { editDocId: doc.id } });
  };

  const handleAssign = async (agent: AgentType, loginid: string, userName: string, reviewerLoginid?: string) => {
    if (!selected) return;
    if (isTourMode) {
      // 투어: 실제 API 대신 로컬 상태로 해당 단계에 담당자 배정 결과를 반영
      const apply = (d: RequestDocument): RequestDocument =>
        d.id !== selected.id ? d : {
          ...d,
          approval_steps: (d.approval_steps ?? []).map((s) =>
            s.agent === agent && s.action === 'pending' && !s.assignee_loginid
              ? { ...s, assignee_name: userName, assignee_loginid: loginid }
              : s),
        };
      setAllDocs((prev) => prev.map(apply));
      setDocs((prev) => prev.map(apply));
      setSelected((prev) => (prev ? apply(prev) : prev));
      addToast(t('approval.assign_success'), 'success');
      return;
    }
    setProcessing(true);
    try {
      await documentsAPI.assignStep(selected.id, agent, loginid, userName, reviewerLoginid);
      await refreshAndSelect(selected.id);
    } catch {
      addToast(t('common.process_error'), 'error');
    } finally {
      setProcessing(false);
    }
  };

  const handleAddPostApprover = async (loginid: string) => {
    if (!selected) return;
    setProcessing(true);
    try {
      await documentsAPI.addPostApprover(selected.id, loginid);
      addToast(t('approval.post_approver_add_success'), 'success');
      setPaSearchQuery('');
      await refreshAndSelect(selected.id);
    } catch {
      addToast(t('common.process_error'), 'error');
    } finally {
      setProcessing(false);
    }
  };

  const handleRemovePostApprover = async (loginid: string) => {
    if (!selected) return;
    setProcessing(true);
    try {
      await documentsAPI.removePostApprover(selected.id, loginid);
      addToast(t('approval.post_approver_remove_success'), 'success');
      await refreshAndSelect(selected.id);
    } catch (err) {
      addToast(err instanceof Error ? err.message : t('common.process_error'), 'error');
    } finally {
      setProcessing(false);
    }
  };

  const handleAddEvReviewer = async (loginid: string) => {
    if (!selected) return;
    setProcessing(true);
    try {
      await documentsAPI.addEvReviewer(selected.id, loginid);
      addToast(t('approval.ev_reviewer_add_success'), 'success');
      setEvSearchQuery('');
      await refreshAndSelect(selected.id);
    } catch (err) {
      addToast(err instanceof Error ? err.message : t('common.process_error'), 'error');
    } finally {
      setProcessing(false);
    }
  };

  const handleRemoveEvReviewer = async (loginid: string) => {
    if (!selected) return;
    setProcessing(true);
    try {
      await documentsAPI.removeEvReviewer(selected.id, loginid);
      addToast(t('approval.ev_reviewer_remove_success'), 'success');
      await refreshAndSelect(selected.id);
    } catch (err) {
      addToast(err instanceof Error ? err.message : t('common.process_error'), 'error');
    } finally {
      setProcessing(false);
    }
  };

  // 철회 모달 상태 (사유 입력 → 철회 요청 또는 즉시 삭제)
  const [withdrawModalOpen, setWithdrawModalOpen] = useState(false);
  const [withdrawDoc, setWithdrawDoc] = useState<RequestDocument | null>(null);
  const [withdrawReasonInput, setWithdrawReasonInput] = useState('');

  // claude 수정 (2026-11-11): MASTER 가 철회·중단 확인을 대신할 팀(단계)을 고르는 창 상태
  const [masterConfirmKind, setMasterConfirmKind] = useState<MasterConfirmKind | null>(null);
  const [masterConfirmStepId, setMasterConfirmStepId] = useState<number | null>(null);

  // '변경 감지' 배지 클릭 시 diff 모달 — layer-drift API 는 캐시된 값을 반환하므로 클릭할 때마다 조회한다.
  const [layerDriftDoc, setLayerDriftDoc] = useState<RequestDocument | null>(null);
  const [layerDriftData, setLayerDriftData] = useState<LayerDriftResponse | null>(null);
  const [layerDriftLoading, setLayerDriftLoading] = useState(false);

  const openLayerDrift = async (doc: RequestDocument) => {
    setLayerDriftDoc(doc);
    setLayerDriftData(null);
    setLayerDriftLoading(true);
    try {
      const data = await documentsAPI.getLayerDrift(doc.id);
      setLayerDriftData(data);
    } catch {
      addToast(t('common.load_error'), 'error');
      setLayerDriftDoc(null);
    } finally {
      setLayerDriftLoading(false);
    }
  };

  // 임시저장 공유 그룹 지정 모달 — 내가 속한 그룹 중 하나를 골라 draft 를 공유한다.
  const [shareModalOpen, setShareModalOpen] = useState(false);
  const [shareDoc, setShareDoc] = useState<RequestDocument | null>(null);
  const [shareGroupId, setShareGroupId] = useState<number | null>(null);
  const [myGroups, setMyGroups] = useState<UserGroup[]>([]);
  const [groupsLoading, setGroupsLoading] = useState(false);

  // claude 수정 (2026-10-27): 임시저장뿐 아니라 상신 이후(진행 중·반려·중단)에도 지정·변경 가능 — 결재 완료만 제외
  // 공유 그룹을 지정할 수 있는 사람 = 의뢰자 본인 또는 MASTER.
  // (공유 그룹 멤버는 수정·상신은 되어도 공유 범위는 못 바꾼다 — 서버 인가와 동일 규칙)
  const canSetSharedGroup = (doc: RequestDocument): boolean =>
    !SHARED_GROUP_LOCKED_STATUSES.includes(doc.status) &&
    (currentUser.role === 'MASTER' || doc.requester_loginid === currentUser.username);

  const handleShareClick = (doc: RequestDocument) => {
    setShareDoc(doc);
    setShareGroupId(doc.shared_group ?? null);
    setShareModalOpen(true);
    setGroupsLoading(true);
    userGroupsAPI.list()
      .then(setMyGroups)
      .catch(() => setMyGroups([]))
      .finally(() => setGroupsLoading(false));
  };

  // "나만의 그룹으로 임시저장 공유하기" 하이라이트 가이드 투어 — 실제 목록은 두고
  // 상세 모달/공유 모달 상태만 열 때 스냅샷해 뒀다가 그룹 전환·종료 시 되돌린다.
  const [shareTourOpen, setShareTourOpen] = useState(false);
  const shareTourBaseRef = useRef<{
    selected: RequestDocument | null;
    modalOpen: boolean;
    pageIdx: number;
    shareModalOpen: boolean;
    shareDoc: RequestDocument | null;
    shareGroupId: number | null;
    myGroups: UserGroup[];
  } | null>(null);

  const openShareTour = () => {
    shareTourBaseRef.current = { selected, modalOpen, pageIdx, shareModalOpen, shareDoc, shareGroupId, myGroups };
    setShareTourOpen(true);
  };

  const restoreShareTourBase = () => {
    const base = shareTourBaseRef.current;
    if (!base) return;
    setSelected(base.selected);
    setModalOpen(base.modalOpen);
    setPageIdx(base.pageIdx);
    setShareModalOpen(base.shareModalOpen);
    setShareDoc(base.shareDoc);
    setShareGroupId(base.shareGroupId);
    setMyGroups(base.myGroups);
  };

  const shareTourGroups: StepGuideGroup[] = [
    {
      selectors: ['[data-tour="approval-share-btn"]'],
      title: t('guide.tour.approvalShare.groups.g1.title'),
      description: t('guide.tour.approvalShare.groups.g1.desc'),
      onEnter: () => {
        setSelected(makeShareGuideDemoDoc(currentUser.username));
        setPageIdx(0);
        setModalOpen(true);
      },
    },
    {
      selectors: ['[data-tour="approval-share-modal"]'],
      title: t('guide.tour.approvalShare.groups.g2.title'),
      description: t('guide.tour.approvalShare.groups.g2.desc'),
      onEnter: () => {
        const demoDoc = makeShareGuideDemoDoc(currentUser.username);
        setSelected(demoDoc);
        setPageIdx(0);
        setModalOpen(true);
        handleShareClick(demoDoc);
      },
    },
  ];

  const handleShareSave = async () => {
    if (!shareDoc) return;
    setProcessing(true);
    try {
      await documentsAPI.setSharedGroup(shareDoc.id, shareGroupId);
      addToast(
        shareGroupId === null ? t('approval.share_group_cleared') : t('approval.share_group_saved'),
        'success',
      );
      setShareModalOpen(false);
      setShareDoc(null);
      fetchDocs();
    } catch {
      addToast(t('common.process_error'), 'error');
    } finally {
      setProcessing(false);
    }
  };

  // claude 수정 (2026-11-09): 반려 문서도 철회 요청 대상 — 관여했던 팀 전원 확인 후 삭제(사유 필수)
  // 결재가 진행 중인 문서는 '현재 단계 전원 확인', 반려 문서는 '관여했던 팀 전원 확인' 절차를 거친다.
  // 임시저장은 확인할 상대가 없어 확인만으로 즉시 삭제된다(사유 없음).
  // MASTER 는 상태와 무관하게 항상 즉시 삭제이므로 확인 절차가 필요 없다(2026-08).
  const needsWithdrawConfirm = (doc: RequestDocument): boolean =>
    currentUser.role !== 'MASTER'
    && (doc.status === 'under_review' || doc.status === 'submitted' || doc.status === 'rejected');

  // claude 수정 (2026-11-22): 진행 중 문서인데 확인할 관여 팀(대기중 팀 제외)이 없으면 서버가 확인 없이 바로 삭제한다 — 모달에서 미리 알린다
  const withdrawDeletesNow = (doc: RequestDocument): boolean =>
    currentUser.role !== 'MASTER'
    && (doc.status === 'under_review' || doc.status === 'submitted')
    && !hasInvolvedConfirmTarget(doc.approval_steps ?? [], true);

  const handleWithdrawClick = (doc: RequestDocument) => {
    setWithdrawDoc(doc);
    setWithdrawReasonInput('');
    setWithdrawModalOpen(true);
  };

  const submitWithdraw = async () => {
    if (!withdrawDoc) return;
    setProcessing(true);
    try {
      const r = await documentsAPI.withdraw(withdrawDoc.id, withdrawReasonInput.trim());
      setWithdrawModalOpen(false);
      if (r.data.deleted) {
        addToast(t('approval.withdraw_success'), 'success');
        setModalOpen(false);
        fetchDocs();
      } else {
        // claude 수정 (2026-11-09): 반려 문서는 '현재 단계'가 아니라 '관여했던 팀'의 확인을 기다린다
        addToast(
          t(withdrawDoc.status === 'rejected' ? 'approval.withdraw_requested_rejected_toast' : 'approval.withdraw_requested_toast'),
          'success',
        );
        await refreshAndSelect(withdrawDoc.id);
      }
    } catch {
      addToast(t('common.process_error'), 'error');
    } finally {
      setProcessing(false);
      setWithdrawDoc(null);
    }
  };

  // claude 수정 (2026-11-11): pick(단계 id·팀 이름)을 주면 그 단계를 확인하고 '어느 팀 대신 확인했는지' 알린다(MASTER 팀 선택)
  const handleConfirmWithdraw = async (agent: AgentType, pick?: MasterConfirmPick) => {
    if (!selected) return;
    setProcessing(true);
    try {
      const r = await documentsAPI.confirmWithdraw(selected.id, agent, pick?.stepId);
      setMasterConfirmKind(null);
      if (r.data.deleted) {
        addToast(t('approval.withdraw_confirmed_toast'), 'success');
        setModalOpen(false);
        fetchDocs();
      } else {
        addToast(
          pick ? t('approval.master_confirm_done_toast', { team: pick.teamLabel }) : t('approval.withdraw_confirm_progress_toast'),
          'success',
        );
        await refreshAndSelect(selected.id);
      }
    } catch {
      addToast(t('common.process_error'), 'error');
    } finally {
      setProcessing(false);
    }
  };

  // claude 수정 (2026-11-11): MASTER 가 철회·중단 확인을 대신할 팀(단계)을 직접 고르는 창 — 같은 agent 가 여럿
  // (다중 PL·PV·EV·RA)이어도 어느 팀 대신 확인하는지 보이고, 고른 단계를 step_id 로 정확히 확인한다.
  const stepTeamLabel = (step: ApprovalStepFrontend): string => {
    const parent = REVIEWER_PARENT_AGENT[step.agent];
    return parent
      ? t('approval.master_confirm_reviewer_of', { team: t(AGENT_LABEL_KEY[parent]) })
      : t(AGENT_LABEL_KEY[step.agent]);
  };

  const getMasterConfirmCandidates = (kind: MasterConfirmKind, doc: RequestDocument): ApprovalStepFrontend[] => {
    if (kind === 'withdraw') {
      return getWithdrawNeedItems(doc, currentUser).filter((item) => item.mine).map((item) => item.step);
    }
    const pr = doc.pause_request;
    if (!pr || pr.state !== 'requested') return [];
    // claude 수정 (2026-11-30): 이미 합의한 단계도 중단 확인 대상이라 pending 조건을 뺀다(대상 목록이 기준)
    return (doc.approval_steps ?? []).filter(
      (s) => pr.target_step_ids.includes(s.id)
        && !pr.confirmed_step_ids.includes(s.id)
        && canConfirmPauseStep(currentUser, s)
    );
  };

  const openMasterConfirm = (kind: MasterConfirmKind) => {
    if (!selected) return;
    const candidates = getMasterConfirmCandidates(kind, selected);
    setMasterConfirmStepId(candidates[0]?.id ?? null);
    setMasterConfirmKind(kind);
  };

  const submitMasterConfirm = async () => {
    if (!selected || !masterConfirmKind) return;
    const step = getMasterConfirmCandidates(masterConfirmKind, selected).find((s) => s.id === masterConfirmStepId);
    if (!step) return;
    const pick: MasterConfirmPick = {
      stepId: step.id,
      teamLabel: step.assignee_name ? `${stepTeamLabel(step)} (${step.assignee_name})` : stepTeamLabel(step),
    };
    if (masterConfirmKind === 'withdraw') {
      await handleConfirmWithdraw(step.agent, pick);
    } else {
      await handleConfirmPause(step.agent, pick);
    }
  };

  // claude 수정 (2026-11-11): MASTER 대신 합의·반려 — 처리할 팀(단계)을 고르는 후보와 선택 처리
  // 후보 = 지금 MASTER 가 처리할 수 있는 현재 회차 대기 단계 전부(PL·SA 포함). 검토자(RV/PV/EV)는
  // 담당자(R/P/E) 합의 후에만 — 상세 하단 [합의] 버튼(actableStep)과 같은 규칙이다.
  const getMasterActCandidates = (doc: RequestDocument): ApprovalStepFrontend[] => {
    if (doc.status !== 'under_review' || doc.withdraw_request != null || doc.pause_request?.state === 'requested') {
      return [];
    }
    const round = getCurrentRound(doc);
    const steps = doc.approval_steps ?? [];
    const mainApproved = (agent: AgentType) =>
      steps.some((s) => s.agent === agent && s.action === 'approved' && (s.round ?? 1) === round);
    return steps.filter((s) => {
      if (s.action !== 'pending' || (s.round ?? 1) !== round) return false;
      const parent = REVIEWER_PARENT_AGENT[s.agent];
      return !parent || mainApproved(parent);
    });
  };

  // 고른 단계가 P/E(합의 시 검토자 지정)면 그 팀 인원을 검토자 후보로 불러온다.
  const loadMasterActReviewers = async (step: ApprovalStepFrontend | undefined, type: 'agree' | 'reject') => {
    setReviewerSelectedIds([]);
    setReviewerCandidates([]);
    setReviewerLoadError(false);
    if (!step || type !== 'agree' || !REVIEW_AGENT_OF[step.agent]) return;
    setLoadingMembers(true);
    try {
      setReviewerCandidates(await handleLoadTeamMembers(step.agent));
    } catch {
      setReviewerLoadError(true);
    } finally {
      setLoadingMembers(false);
    }
  };

  const openMasterAct = (type: 'agree' | 'reject') => {
    if (!selected) return;
    const first = getMasterActCandidates(selected)[0];
    setPendingAction({ type, agent: first?.agent ?? 'PL', masterPick: true });
    setMasterActStepId(first?.id ?? null);
    setCommentInput('');
    setCommentModalOpen(true);
    loadMasterActReviewers(first, type);
  };

  const selectMasterActStep = (step: ApprovalStepFrontend) => {
    setMasterActStepId(step.id);
    if (pendingAction) loadMasterActReviewers(step, pendingAction.type);
  };

  // 팀 선택 창(철회·중단 확인 / 대신 합의·반려) 공용 라디오 목록 — 팀 이름·담당자·구역·회차를 보여 준다.
  const renderStepRadioList = (
    candidates: ApprovalStepFrontend[],
    selectedId: number | null,
    onSelect: (step: ApprovalStepFrontend) => void,
    name: string,
  ): React.ReactElement => (
    <div role="radiogroup" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      {candidates.map((s) => {
        const checked = s.id === selectedId;
        return (
          <label
            key={s.id}
            style={{
              display: 'flex', alignItems: 'center', gap: 10, padding: '8px 12px', cursor: 'pointer',
              borderRadius: 'var(--radius-md)',
              border: `1px solid ${checked ? 'var(--accent)' : 'var(--border)'}`,
              background: checked ? 'var(--accent-light)' : 'transparent',
            }}
          >
            <input type="radio" name={name} checked={checked} onChange={() => onSelect(s)} disabled={processing} />
            <span style={{ fontWeight: 700, minWidth: 110 }}>{stepTeamLabel(s)}</span>
            {/* claude 수정 (2026-11-13): System R 은 사람 팀이 없어 '담당자 미배정 (팀 전체)' 대신 '시스템 판정'으로 표시 */}
            <span style={{ flex: 1, fontSize: '0.85rem', color: 'var(--text-secondary)' }}>
              {s.agent === SYSTEM_R_AGENT
                ? t('approval.master_confirm_system_r')
                : s.assignee_name
                  ? t('approval.master_confirm_assignee', { name: s.assignee_name })
                  : t('approval.master_confirm_unassigned')}
            </span>
            <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
              {s.zone_index != null && `${t('approval.zone_label', { zone: s.zone_index + 1 })} · `}
              {t('approval.master_confirm_round', { round: s.round })}
            </span>
          </label>
        );
      })}
    </div>
  );

  const handleRejectWithdraw = async () => {
    if (!selected) return;
    setProcessing(true);
    try {
      await documentsAPI.rejectWithdraw(selected.id);
      // claude 수정 (2026-11-09): 반려 문서의 철회 거부는 결재가 이어지지 않고 반려 상태로 남는다
      addToast(
        t(selected.status === 'rejected' ? 'approval.withdraw_rejected_keep_rejected_toast' : 'approval.withdraw_rejected_toast'),
        'success',
      );
      await refreshAndSelect(selected.id);
    } catch {
      addToast(t('common.process_error'), 'error');
    } finally {
      setProcessing(false);
    }
  };

  const handleCancelWithdraw = async () => {
    if (!selected) return;
    setProcessing(true);
    try {
      await documentsAPI.cancelWithdraw(selected.id);
      addToast(t('approval.withdraw_cancelled_toast'), 'success');
      await refreshAndSelect(selected.id);
    } catch {
      addToast(t('common.process_error'), 'error');
    } finally {
      setProcessing(false);
    }
  };

  // claude 수정 (2026-11-09): 목록 행에서도 철회 요청을 취소할 수 있게 함(상세 모달 없이 목록만 새로고침)
  const handleCancelWithdrawFromList = async (doc: RequestDocument) => {
    setProcessing(true);
    try {
      await documentsAPI.cancelWithdraw(doc.id);
      addToast(t('approval.withdraw_cancelled_toast'), 'success');
      fetchDocs();
    } catch {
      addToast(t('common.process_error'), 'error');
    } finally {
      setProcessing(false);
    }
  };

  // 철회 요청 취소 가능 여부 — 요청한 본인 또는 MASTER(서버 `can_cancel_withdraw` 와 동일 기준)
  const canCancelWithdrawOf = (doc: RequestDocument): boolean => {
    const req = doc.withdraw_request;
    return !!req
      && (currentUser.role === 'MASTER' || (!!req.requester_loginid && req.requester_loginid === currentUser.username));
  };

  const handleEditResubmit = (doc: RequestDocument) => {
    setModalOpen(false);
    navigate('/request', { state: { editDocId: doc.id } });
  };

  // claude 수정 (2026-12-21): MASTER 결재 유지 수정 — 편집 화면을 'MASTER 수정 모드'로 연다(상신·재개 없이 내용만 저장)
  const handleMasterEditNav = (doc: RequestDocument) => {
    setModalOpen(false);
    navigate('/request', { state: { editDocId: doc.id, masterEdit: true } });
  };

  const isPL = isPlRole(currentUser.role);
  const isMaster = currentUser.role === 'MASTER';
  const isNone = currentUser.role === 'NONE';

  // ===== 필터 바(라인/목적/MAP 목적/요청일) =====
  const mapPurposeLabel = (v: string): string => (v === MAP_PURPOSE_NA ? t('approval.step_na') : v);

  const toggleFilterValue = (setFn: React.Dispatch<React.SetStateAction<Set<string>>>, value: string) => {
    setFn((prev) => {
      const next = new Set(prev);
      if (next.has(value)) next.delete(value); else next.add(value);
      return next;
    });
  };

  const resetColumnFilters = () => {
    setLineFilter(new Set());
    setPurposeFilter(new Set());
    setMapFilter(new Set());
    setDateFrom('');
    setDateTo('');
    setMarkCategoryFilter(new Set());
  };

  // claude 수정 (2026-11-09): '나만의 필터' 적용·저장·관리 — 적용은 3종 교체, ✓ 항목 다시 클릭은 3종 해제(상신일·분류는 유지)
  const presetSummaryOf = (preset: PresetValues): string => buildPresetSummary(preset, PRESET_FILTER_OPTIONS, {
    line: t('approval.col_line'),
    purpose: t('approval.col_purpose'),
    map: t('approval.col_map_purpose'),
    all: t('approval.preset_value_all'),
    missing: t('approval.preset_missing_value'),
    mapValue: mapPurposeLabel,
  });

  const currentPresetValues = () => ({
    lines: Array.from(lineFilter),
    purposes: Array.from(purposeFilter),
    map_purposes: Array.from(mapFilter),
  });

  const applyFilterPreset = (preset: PersonalFilterPreset) => {
    if (activeFilterPreset?.id === preset.id) {
      setLineFilter(new Set());
      setPurposeFilter(new Set());
      setMapFilter(new Set());
    } else {
      const valid = sanitizePresetValues(preset, PRESET_FILTER_OPTIONS);
      setLineFilter(new Set(valid.lines));
      setPurposeFilter(new Set(valid.purposes));
      setMapFilter(new Set(valid.map_purposes));
    }
    setOpenFilterDropdown(null);
  };

  const handleSaveFilterPreset = async (name: string): Promise<boolean> => {
    try {
      const created = await filterPresetsAPI.create({ name, ...currentPresetValues() });
      setFilterPresets((list) => [...list, created]);
      addToast(t('approval.preset_saved', { name: created.name }), 'success');
      return true;
    } catch {
      addToast(t('common.process_error'), 'error');
      return false;
    }
  };

  const handleRenameFilterPreset = async (id: number, name: string): Promise<boolean> => {
    try {
      const updated = await filterPresetsAPI.update(id, { name });
      setFilterPresets((list) => list.map((p) => (p.id === id ? updated : p)));
      return true;
    } catch {
      addToast(t('common.process_error'), 'error');
      return false;
    }
  };

  const handleOverwriteFilterPreset = async (id: number) => {
    try {
      const updated = await filterPresetsAPI.update(id, currentPresetValues());
      setFilterPresets((list) => list.map((p) => (p.id === id ? updated : p)));
      addToast(t('approval.preset_overwritten', { name: updated.name }), 'success');
    } catch {
      addToast(t('common.process_error'), 'error');
    }
  };

  const handleMoveFilterPreset = async (id: number, direction: -1 | 1) => {
    const prev = filterPresets;
    const idx = prev.findIndex((p) => p.id === id);
    const target = idx + direction;
    if (idx < 0 || target < 0 || target >= prev.length) return;
    const next = [...prev];
    [next[idx], next[target]] = [next[target], next[idx]];
    setFilterPresets(next);
    try {
      setFilterPresets(await filterPresetsAPI.reorder(next.map((p) => p.id)));
    } catch {
      setFilterPresets(prev);
      addToast(t('common.process_error'), 'error');
    }
  };

  const handleDeleteFilterPreset = async (id: number) => {
    const target = filterPresets.find((p) => p.id === id);
    try {
      await filterPresetsAPI.delete(id);
      setFilterPresets((list) => list.filter((p) => p.id !== id));
      if (target) addToast(t('approval.preset_deleted', { name: target.name }), 'success');
    } catch {
      addToast(t('common.process_error'), 'error');
    }
  };

  const renderFilterPresetPopover = (): React.ReactNode => {
    const hasCurrent = hasAnyPresetFilter(presetFilterState);
    const isFull = filterPresets.length >= FILTER_PRESET_MAX;
    let saveHint = '';
    if (!hasCurrent) saveHint = t('approval.preset_save_hint_empty');
    else if (isFull) saveHint = t('approval.preset_limit', { max: FILTER_PRESET_MAX });
    const ready = filterPresetStatus === 'ready';
    return (
      <div className="column-filter-popover preset-popover">
        {filterPresetStatus === 'loading' && <div className="preset-status">{t('approval.preset_loading')}</div>}
        {filterPresetStatus === 'error' && (
          <div className="preset-status error">
            {t('approval.preset_load_error')}
            <button type="button" className="btn btn-secondary btn-sm" onClick={loadFilterPresets}>{t('common.retry')}</button>
          </div>
        )}
        {ready && filterPresets.length === 0 && <div className="preset-empty">{t('approval.preset_empty')}</div>}
        {ready && filterPresets.map((preset) => {
          const active = activeFilterPreset?.id === preset.id;
          return (
            <button
              key={preset.id}
              type="button"
              className={`preset-item${active ? ' active' : ''}`}
              onClick={() => applyFilterPreset(preset)}
            >
              <span className="preset-item-check">{active ? '✓' : ''}</span>
              <span>
                <span className="preset-item-name">{preset.name}</span>
                <span className="preset-item-summary">{presetSummaryOf(preset)}</span>
              </span>
            </button>
          );
        })}
        <div className="column-filter-popover-divider" />
        <button
          type="button"
          className="preset-action"
          disabled={!ready || !!saveHint}
          onClick={() => { setOpenFilterDropdown(null); setPresetSaveOpen(true); }}
        >
          + {t('approval.preset_save')}
          {ready && saveHint && <span className="preset-action-hint">{saveHint}</span>}
        </button>
        <button
          type="button"
          className="preset-action"
          disabled={!ready}
          onClick={() => { setOpenFilterDropdown(null); setPresetManageOpen(true); }}
        >
          ⚙ {t('approval.preset_manage')}
        </button>
      </div>
    );
  };

  const toggleMarkCategoryFilter = (value: MarkCategoryFilterValue) => {
    setMarkCategoryFilter((prev) => {
      const next = new Set(prev);
      if (next.has(value)) next.delete(value); else next.add(value);
      return next;
    });
  };

  const applyDatePreset = (days: number) => {
    const to = new Date();
    const from = new Date(to);
    from.setDate(from.getDate() - days);
    setDateTo(to.toISOString().slice(0, 10));
    setDateFrom(from.toISOString().slice(0, 10));
  };

  const renderFilterSummary = (
    label: string, selected: Set<string>, labelFn: (v: string) => string = (v) => v,
  ): React.ReactNode => {
    if (selected.size === 0) return <>{label} <span className="caret">▾</span></>;
    const arr = Array.from(selected);
    const summary = arr.length === 1
      ? labelFn(arr[0])
      : t('approval.filter_summary_more', { first: labelFn(arr[0]), count: arr.length - 1 });
    return <>{label}: {summary} <span className="count">{selected.size}</span> <span className="caret">▾</span></>;
  };

  const renderCheckboxPopover = (
    options: readonly string[],
    selected: Set<string>,
    setFn: React.Dispatch<React.SetStateAction<Set<string>>>,
    labelFn: (v: string) => string = (v) => v,
  ): React.ReactNode => (
    <div className="column-filter-popover">
      <button type="button" className="column-filter-popover-all" onClick={() => setFn(new Set(options))}>
        {t('approval.filter_select_all')}
      </button>
      <button type="button" className="column-filter-popover-all" onClick={() => setFn(new Set())}>
        {t('approval.filter_select_none')}
      </button>
      <div className="column-filter-popover-divider" />
      {options.map((opt) => (
        <label key={opt} className="column-filter-popover-item">
          <input type="checkbox" checked={selected.has(opt)} onChange={() => toggleFilterValue(setFn, opt)} />
          {labelFn(opt)}
        </label>
      ))}
    </div>
  );

  const hasColumnFilter = lineFilter.size > 0 || purposeFilter.size > 0 || mapFilter.size > 0
    || !!dateFrom || !!dateTo || markCategoryFilter.size > 0;

  return (
    <div className={isHome ? undefined : 'container page'} style={isHome ? { marginBottom: 32 } : undefined}>
      {/* claude 수정 (2026-12-07): 홈 '나의 의뢰 현황' 머리글 — 제목 + 전체/상신함/결재함/공유 탭(건수) + '전체 보기 →' */}
      {isHome ? (
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16 }}>
          <h2 className="section-title">{t('home.my_requests_title')}</h2>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <div className="filter-tabs">
              {HOME_REQUESTS_FILTERS.map((key) => {
                const count = filterHomeRequests(allDocs, key, currentUser).length;
                return (
                  <button
                    key={key}
                    type="button"
                    className={`filter-tab ${homeFilter === key ? 'active' : ''}`}
                    onClick={() => setHomeFilter(key)}
                  >
                    {count > 0 ? `${t(`home.filter_${key}`)}(${count})` : t(`home.filter_${key}`)}
                  </button>
                );
              })}
            </div>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => navigate('/approval?filter=my')}
            >
              {t('home.view_all')} →
            </button>
          </div>
        </div>
      ) : (
        <>
          <div className="page-header">
            <h1 style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              {t('approval.title')}
              <span
                role="button"
                tabIndex={0}
                onClick={(e) => { e.stopPropagation(); openShareTour(); }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openShareTour(); }
                }}
                className={`guide-video-badge${shareTourOpen ? ' active' : ''}`}
                style={{ fontSize: '0.7rem' }}
              >
                {t('guide.video_btn')}
              </span>
            </h1>
            <p>{t('approval.subtitle')}</p>
          </div>


          <div className="toolbar">
            <div className="search-box">
              <span className="search-icon">🔍</span>
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={t('approval.search_placeholder')}
              />
            </div>
            <div className="filter-tabs">
              {filterTabs.map((tab) => (
                <button
                  key={tab.key}
                  data-tour={tab.key === 'my' ? 'approval-my-tab' : undefined}
                  className={`filter-tab ${filter === tab.key ? 'active' : ''}`}
                  onClick={() => setFilter(tab.key)}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          <div className="column-filter-bar" ref={filterBarRef}>
            <span className="column-filter-bar-label">{t('approval.filter_bar_label')}</span>

            {/* claude 수정 (2026-11-09): '나만의 필터' 드롭다운 — 적용 중이면 강조색 + 필터 이름 표시 */}
            {!isTourMode && (
              <div className="column-filter-anchor">
                <button
                  type="button"
                  className={`column-filter-btn${activeFilterPreset ? ' active' : ''}`}
                  onClick={() => setOpenFilterDropdown((k) => (k === 'preset' ? null : 'preset'))}
                >
                  ⭐ {activeFilterPreset ? activeFilterPreset.name : t('approval.preset_btn')} <span className="caret">▾</span>
                </button>
                {openFilterDropdown === 'preset' && renderFilterPresetPopover()}
              </div>
            )}

            <div className="column-filter-anchor">
              <button
                type="button"
                className={`column-filter-btn${lineFilter.size ? ' active' : ''}`}
                onClick={() => setOpenFilterDropdown((k) => (k === 'line' ? null : 'line'))}
              >
                {renderFilterSummary(t('approval.col_line'), lineFilter)}
              </button>
              {openFilterDropdown === 'line' && renderCheckboxPopover(OPTION_LINE, lineFilter, setLineFilter)}
            </div>

            <div className="column-filter-anchor">
              <button
                type="button"
                className={`column-filter-btn${purposeFilter.size ? ' active' : ''}`}
                onClick={() => setOpenFilterDropdown((k) => (k === 'purpose' ? null : 'purpose'))}
              >
                {renderFilterSummary(t('approval.col_purpose'), purposeFilter)}
              </button>
              {openFilterDropdown === 'purpose' && renderCheckboxPopover(PURPOSE_FILTER_OPTIONS, purposeFilter, setPurposeFilter)}
            </div>

            <div className="column-filter-anchor">
              <button
                type="button"
                className={`column-filter-btn${mapFilter.size ? ' active' : ''}`}
                onClick={() => setOpenFilterDropdown((k) => (k === 'map' ? null : 'map'))}
              >
                {renderFilterSummary(t('approval.col_map_purpose'), mapFilter, mapPurposeLabel)}
              </button>
              {openFilterDropdown === 'map' && renderCheckboxPopover(MAP_PURPOSE_OPTIONS, mapFilter, setMapFilter, mapPurposeLabel)}
            </div>

            <div className="column-filter-anchor">
              <button
                type="button"
                className={`column-filter-btn${dateFrom || dateTo ? ' active' : ''}`}
                onClick={() => setOpenFilterDropdown((k) => (k === 'date' ? null : 'date'))}
              >
                {dateFrom || dateTo
                  ? `${dateFrom || '…'} ~ ${dateTo || '…'}`
                  : t('approval.col_submitted')} <span className="caret">▾</span>
              </button>
              {openFilterDropdown === 'date' && (
                <div className="column-filter-popover">
                  <div className="column-filter-date-row">
                    <input
                      type="date"
                      aria-label={t('approval.filter_date_from')}
                      value={dateFrom}
                      onChange={(e) => setDateFrom(e.target.value)}
                    />
                    <span style={{ color: 'var(--text-disabled)', fontSize: '0.78rem' }}>~</span>
                    <input
                      type="date"
                      aria-label={t('approval.filter_date_to')}
                      value={dateTo}
                      onChange={(e) => setDateTo(e.target.value)}
                    />
                  </div>
                  <div className="column-filter-date-presets">
                    <button type="button" className="column-filter-date-preset-btn" onClick={() => applyDatePreset(7)}>
                      {t('approval.filter_preset_7')}
                    </button>
                    <button type="button" className="column-filter-date-preset-btn" onClick={() => applyDatePreset(30)}>
                      {t('approval.filter_preset_30')}
                    </button>
                    <button
                      type="button"
                      className="column-filter-date-preset-btn"
                      onClick={() => { setDateFrom(''); setDateTo(''); }}
                    >
                      {t('approval.filter_all')}
                    </button>
                  </div>
                </div>
              )}
            </div>

            <div className="column-filter-anchor">
              <button
                type="button"
                className={`column-filter-btn${markCategoryFilter.size ? ' active' : ''}`}
                onClick={() => setOpenFilterDropdown((k) => (k === 'category' ? null : 'category'))}
              >
                {t('approval.col_category')} <span className="caret">▾</span>
              </button>
              {openFilterDropdown === 'category' && (
                <div className="column-filter-popover">
                  <button
                    type="button"
                    className="column-filter-popover-all"
                    onClick={() => setMarkCategoryFilter(new Set<MarkCategoryFilterValue>([...markCategories.map((c) => c.id), 'none']))}
                  >
                    {t('approval.filter_select_all')}
                  </button>
                  <button type="button" className="column-filter-popover-all" onClick={() => setMarkCategoryFilter(new Set())}>
                    {t('approval.filter_select_none')}
                  </button>
                  <div className="column-filter-popover-divider" />
                  {markCategories.map((cat) => (
                    <label key={cat.id} className="column-filter-popover-item">
                      <input
                        type="checkbox"
                        checked={markCategoryFilter.has(cat.id)}
                        onChange={() => toggleMarkCategoryFilter(cat.id)}
                      />
                      <span className="legend-swatch" style={{ background: cat.color }} />
                      {cat.name}
                    </label>
                  ))}
                  <div className="column-filter-popover-divider" />
                  <label className="column-filter-popover-item">
                    <input
                      type="checkbox"
                      checked={markCategoryFilter.has('none')}
                      onChange={() => toggleMarkCategoryFilter('none')}
                    />
                    <span className="legend-swatch legend-swatch-none" />
                    {t('approval.category_none')}
                  </label>
                </div>
              )}
            </div>

            <button type="button" className="column-filter-btn" onClick={() => setMarkSettingsOpen(true)}>
              ⚙ {t('approval.category_settings_btn')}
            </button>

            {!isTourMode && (
              <button type="button" className="column-filter-btn" onClick={() => setListExportOpen(true)}>
                ⬇ {t('approval.export_list_btn')}
              </button>
            )}

            {hasColumnFilter && (
              <button type="button" className="column-filter-reset" onClick={resetColumnFilters}>
                {t('common.reset')}
              </button>
            )}

            <span className="column-filter-count">
              {t('approval.filter_count', { total: docs.length, count: sortedDocs.length })}
            </span>
          </div>
        </>
      )}

      {loading ? (
        <div className="empty-state"><p>{t('common.loading')}</p></div>
      ) : error ? (
        <div className="empty-state">
          <div className="empty-state-icon">⚠️</div>
          <p>{t('common.load_error')}</p>
          <button className="btn" onClick={fetchDocs}>{t('common.retry')}</button>
        </div>
      ) : sortedDocs.length === 0 ? (
        <div className="empty-state">
          <div className="empty-state-icon">{isHome ? '📭' : '📋'}</div>
          <p>{isHome ? t('home.my_requests_empty') : t('approval.no_data')}</p>
        </div>
      ) : (
        <div className="table-wrapper">
          <table className="table">
            <thead>
              <tr>
                <th
                  className="sortable-col"
                  onClick={() => toggleColSort('line')}
                  title={t('approval.col_production_date_sort_hint' as never)}
                >
                  {t('approval.col_line')}{colSortIndicator('line')}
                </th>
                <th
                  className="sortable-col"
                  onClick={() => toggleColSort('purpose')}
                  title={t('approval.col_production_date_sort_hint' as never)}
                >
                  {t('approval.col_purpose')}{colSortIndicator('purpose')}
                </th>
                <th
                  className="sortable-col"
                  onClick={() => toggleColSort('mapType')}
                  title={t('approval.col_production_date_sort_hint' as never)}
                >
                  {t('approval.col_map_purpose')}{colSortIndicator('mapType')}
                </th>
                <th>{t('approval.col_product_combo')}</th>
                <th
                  className="sortable-col"
                  onClick={() => toggleColSort('submitted')}
                  title={t('approval.col_production_date_sort_hint' as never)}
                >
                  {t('approval.col_submitted')}{colSortIndicator('submitted')}
                </th>
                {/* claude 수정 (2026-12-17): 도착일 헤더도 상신일과 같은 3단 정렬(오름차순→내림차순→해제) */}
                <th
                  className="sortable-col"
                  onClick={() => toggleColSort('zoneArrived')}
                  title={t('approval.col_production_date_sort_hint' as never)}
                >
                  {t('approval.col_zone_arrived')}{colSortIndicator('zoneArrived')}
                </th>
                <th>{t('approval.col_requester')}</th>
                <th>{t('approval.col_current_stage')}</th>
                <th>{t('approval.col_final_completion')}</th>
                <th
                  onClick={toggleProdDateSort}
                  style={{ cursor: 'pointer', userSelect: 'none' }}
                  title={t('approval.col_production_date_sort_hint' as never)}
                >
                  {t('approval.col_production_date')}
                  {prodDateSort === 'asc' ? ' ▲' : prodDateSort === 'desc' ? ' ▼' : (
                    <span style={{ color: 'var(--text-muted)' }}> ⇅</span>
                  )}
                </th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {pagedDocs.map((doc) => {
                // 병렬 진입 후에도 문서 1건은 표 1행이다 — 경로별 행 분리·rowSpan 병합은 없어졌고,
                // 현재 단계 칸 안의 3행 2열 그리드가 6개 경로를 모두 보여준다(docs/APPROVAL.md §3.3).
                const row = getDocTableRows(doc, t)[0];
                const isPaused = doc.status === 'pause';
                const lastRejection = getLastRejectionInfo(doc, t);
                const detail = getDocDetailFields(doc);
                const comboText = [detail.processSelection, detail.partidSelection, detail.processId]
                  .filter(Boolean).join(' · ') || '-';
                // ADI CD 변경은 '동일 변경 적용 대상' 전체를 조리법 기준으로 묶어 '조리법 | 제품 이름' 표로 보여준다.
                const hasAdiTargets = detail.isAdiCd && detail.adiTargets.length > 0;
                const comboContent = hasAdiTargets
                  ? <AdiCdTargetsCell combo={detail.processSelection} targets={detail.adiTargets} />
                  : comboText;
                const isTourTitleCell = isTourMode && doc.id === TOUR_APPROVAL_DETAIL_DOC.id;
                return (
                  <tr key={doc.id}>
                    <td><b>{detail.line || '-'}</b></td>
                    <td>
                      <div className="purpose-cell">
                        <span className="purpose-cell-main">{detail.purpose || '-'}</span>
                        {detail.otherPurpose.map((o) => (
                          <span key={o} className="purpose-cell-sub">{o}</span>
                        ))}
                        {isLayerDriftVisible(doc) && (
                          <button
                            type="button"
                            className="badge badge-layer-drift"
                            style={{ cursor: 'pointer', alignSelf: 'flex-start' }}
                            title={t('approval.layer_drift_badge_tooltip')}
                            onClick={() => openLayerDrift(doc)}
                          >
                            {t('approval.layer_drift_badge')}
                          </button>
                        )}
                      </div>
                    </td>
                    {/* claude 수정 (2026-10-29): MAP 목적 값 아래 줄에 '예정 → 완료' 뱃지 1개(MapPurposeBadge) */}
                    <td>
                      <div className="map-purpose-cell">
                        {detail.isAdiCd ? (
                          <span className="map-purpose-na">{t('approval.step_na')}</span>
                        ) : (<span>{detail.mapType || '-'}</span>)}
                        <MapPurposeBadge
                          completed={doc.mail_completion_matched}
                          scheduledDate={doc.map_scheduled_date}
                        />
                      </div>
                    </td>
                    <td>
                      <div style={{ display: 'flex', alignItems: hasAdiTargets ? 'flex-start' : 'center', gap: 4 }}>
                        <MarkDot
                          categories={markCategories}
                          value={doc.my_mark_category ?? null}
                          onChange={(categoryId) => handleMarkChange(doc, categoryId)}
                          onManage={() => setMarkSettingsOpen(true)}
                        />
                        {isNone ? (
                          <span
                            data-tour={isTourTitleCell ? 'approval-doc-title' : undefined}
                            style={{ fontWeight: 600, fontSize: '0.85rem' }}
                          >
                            {comboContent}
                          </span>
                        ) : (
                          <button
                            data-tour={isTourTitleCell ? 'approval-doc-title' : undefined}
                            className="product-combo-link"
                            onClick={() => openDetail(doc)}
                          >
                            {comboContent}
                          </button>
                        )}
                      </div>
                      {lastRejection && (
                        <div style={{ marginTop: 4 }}>
                          <span className="rejection-history-chip">
                            {t('approval.rejection_history_chip', { round: lastRejection.round, stage: lastRejection.stageLabel })}
                          </span>
                        </div>
                      )}
                    </td>
                    <td>
                      <div>{formatDate(getDocSubmittedDate(doc))}</div>
                      <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>{formatTime(getDocSubmittedDate(doc))}</div>
                    </td>
                    {/* claude 수정 (2026-12-14): 현재 구역(2·3구역) 도착 시각 — 상신일과 같은 날짜/시:분 두 줄, 1구역·임시저장은 '-' */}
                    <td>
                      <div>{formatDate(getCurrentZoneArrivedAt(doc))}</div>
                      <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>{formatTime(getCurrentZoneArrivedAt(doc))}</div>
                    </td>
                    <td>
                      <div>{doc.requester_name}</div>
                      <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>{doc.requester_department}</div>
                    </td>
                    <td
                      style={{ fontWeight: 500 }}
                      data-tour={isTourMode && doc.id === TOUR_APPROVAL_DETAIL_DOC.id ? 'approval-stage' : undefined}
                    >
                      {row.cells ? (
                        <StageGrid cells={row.cells} columns={row.gridColumns} />
                      ) : (
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                          <StatusBadge status={row.pathStatus} />
                          <span style={{ color: row.isDone ? 'var(--text-disabled)' : 'var(--text-primary)' }}>{row.stageText}</span>
                          {row.pauseRequested && (
                            <span className="pause-req-chip">⏸ {t('approval.pause_requested_chip')}</span>
                          )}
                        </div>
                      )}
                      {/* 철회 요청중 칩은 단일 행·그리드 표시 양쪽에서 모두 보여야 한다 */}
                      {doc.withdraw_request && (
                        <div style={{ marginTop: 4 }}>
                          <span className="withdraw-req-chip">🗑️ {t('approval.withdraw_requested_chip')}</span>
                          <div className="wr-need-label">{t('approval.withdraw_need_teams_label')}</div>
                          <div className="wr-need-list">
                            {getWithdrawNeedItems(doc, currentUser).map((item) => (
                              <span
                                key={item.step.id}
                                className={`wr-need-chip ${item.done ? 'done' : item.mine ? 'mine' : ''}`}
                              >
                                {t(`approval.agent_${item.step.agent}` as any)}
                              </span>
                            ))}
                          </div>
                        </div>
                      )}
                    </td>
                    <td>{isPaused ? <span style={{ color: 'var(--text-muted)' }}>{t('approval.filter_pause')}</span> : getFinalCompletionDate(doc)}</td>
                    <td>{doc.production_date ? formatDate(doc.production_date) : '-'}</td>
                    <td>
                      <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                        {/* claude 수정 (2026-11-09): 철회 요청 확인 대기 중에는 수정/재상신 숨김(서버도 400), 반려 문서 철회 버튼 노출 */}
                        {doc.can_edit && !doc.withdraw_request && (doc.status === 'rejected' || doc.status === 'draft') && (
                          <button className="btn btn-primary btn-sm" onClick={() => handleEditResubmit(doc)}>
                            {t('approval.edit_resubmit')}
                          </button>
                        )}
                        {doc.can_requester_resubmit && (
                          <button className="btn btn-primary btn-sm" onClick={() => handleEditResubmit(doc)}>
                            {t('approval.requester_resubmit')}
                          </button>
                        )}
                        {/* claude 수정 (2026-12-07): 홈에만 있던 중단 문서 [▶ 수정] 을 결재 현황 표 행에도 둔다(홈·결재 현황 같은 버튼) */}
                        {doc.can_resume && (
                          <button className="btn btn-primary btn-sm" onClick={() => handleResumeNav(doc)}>
                            {t('approval.resume_edit')}
                          </button>
                        )}
                        {canSetSharedGroup(doc) && (
                          <button className="btn btn-secondary btn-sm" onClick={() => handleShareClick(doc)} disabled={processing}>
                            👥 {doc.shared_group_name ?? t('approval.share_group_btn')}
                          </button>
                        )}
                        {/* claude 수정 (2026-11-09): 철회 요청중이면 [철회] 대신 요청자 본인/MASTER 에게 [철회 요청 취소] (상세 모달과 동일 기준) */}
                        {/* claude 수정 (2026-11-22): 중단 요청 확인 대기 중에는 철회 버튼을 숨긴다(MASTER 제외, 서버도 400) */}
                        {doc.can_withdraw && !doc.withdraw_request && (doc.status === 'under_review' || doc.status === 'draft' || doc.status === 'rejected' || currentUser.role === 'MASTER')
                          && (currentUser.role === 'MASTER' || doc.pause_request?.state !== 'requested') && (
                          <button
                            className="btn btn-secondary btn-sm"
                            data-tour={isTourMode && doc.id === TOUR_APPROVAL_DETAIL_DOC.id ? 'approval-withdraw' : undefined}
                            onClick={() => handleWithdrawClick(doc)}
                            disabled={processing}
                          >
                            {t('approval.withdraw')}
                          </button>
                        )}
                        {canCancelWithdrawOf(doc) && (
                          <button
                            className="btn btn-secondary btn-sm"
                            onClick={() => handleCancelWithdrawFromList(doc)}
                            disabled={processing}
                          >
                            {t('approval.withdraw_cancel')}
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {!isHome && !loading && !error && sortedDocs.length > 0 && totalListPages > 1 && (
        <div className="pagination" role="navigation" aria-label={t('approval.pagination_nav')}>
          <button
            type="button"
            className="pagination-btn"
            onClick={() => setListPage((p) => Math.max(1, p - 1))}
            disabled={listPage === 1}
            aria-label={t('common.prev')}
          >
            ◀
          </button>
          {buildPageNumbers(listPage, totalListPages).map((item, idx) =>
            item === 'ellipsis' ? (
              <span key={`ellipsis-${idx}`} className="pagination-ellipsis">…</span>
            ) : (
              <button
                key={item}
                type="button"
                className={`pagination-btn ${item === listPage ? 'active' : ''}`}
                onClick={() => setListPage(item)}
                aria-current={item === listPage ? 'page' : undefined}
                aria-label={t('approval.pagination_go_to_page', { page: item })}
              >
                {item}
              </button>
            )
          )}
          <button
            type="button"
            className="pagination-btn"
            onClick={() => setListPage((p) => Math.min(totalListPages, p + 1))}
            disabled={listPage === totalListPages}
            aria-label={t('common.next')}
          >
            ▶
          </button>
        </div>
      )}

      {/* 합의/반려 이유 입력 모달 */}
      {/* claude 수정 (2026-11-11): MASTER(masterPick)는 같은 창에서 대신 합의·반려할 팀을 고르고 코멘트를 적는다 */}
      {commentModalOpen && pendingAction && selected && (() => {
        const closeComment = () => { setCommentModalOpen(false); setPendingAction(null); };
        const isAgree = pendingAction.type === 'agree';
        const masterPick = !!pendingAction.masterPick;
        const actCandidates = masterPick ? getMasterActCandidates(selected) : [];
        const pickedStep = actCandidates.find((s) => s.id === masterActStepId);
        const reviewerAgent = isAgree && pickedStep ? REVIEW_AGENT_OF[pickedStep.agent] : undefined;
        const existingReviewers = reviewerAgent
          ? (selected.approval_steps ?? [])
            .filter((s) => s.agent === reviewerAgent && (s.round ?? 1) === getCurrentRound(selected))
            .map((s) => s.assignee_loginid)
            .filter((v): v is string => !!v)
          : [];
        // E(MASK) 합의는 검토자(EV)가 한 명 이상 필요 — 하단 [합의] 버튼의 needsReviewerPick 과 같은 규칙
        const masterNeedsReviewer = pickedStep?.agent === 'E' && isAgree
          && reviewerSelectedIds.length === 0 && existingReviewers.length === 0;
        // claude 수정 (2026-12-22): MASTER 가 P·P 검토자를 대신 합의할 때도 ACS check 가 필요하다(서버와 같은 규칙)
        const masterNeedsAcs = isAgree && isAcsCheckBlocking(selected, pickedStep, reviewerSelectedIds.length > 0 || existingReviewers.length > 0);
        const masterAcsEditing = isAgree && (pickedStep?.agent === 'P' || pickedStep?.agent === 'PV') && !!buildAcsCheckControl(selected)?.draft;
        const reviewerOptions = reviewerCandidates.filter((u) =>
          u.loginid !== pickedStep?.assignee_loginid && !existingReviewers.includes(u.loginid)
        );
        const title = masterPick
          ? t(isAgree ? 'approval.master_act_title_agree' : 'approval.master_act_title_reject')
          : isAgree
            ? t('approval.modal_agree_title', { agent: t(AGENT_LABEL_KEY[pendingAction.agent]) })
            : t('approval.modal_reject_title', { agent: t(AGENT_LABEL_KEY[pendingAction.agent]) });
        return (
          <Modal
            isOpen={commentModalOpen}
            onClose={closeComment}
            title={title}
            size="md"
            topLevel
            footer={
              <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
                <button
                  className={isAgree ? 'btn btn-primary' : 'btn btn-danger'}
                  onClick={handleConfirmAction}
                  disabled={processing || (masterPick && (!pickedStep || masterNeedsReviewer || masterNeedsAcs || masterAcsEditing))}
                >
                  {masterPick
                    ? t(isAgree ? 'approval.master_act_submit_agree' : 'approval.master_act_submit_reject')
                    : t('common.confirm')}
                </button>
                <button className="btn btn-secondary" onClick={closeComment}>
                  {t('common.cancel')}
                </button>
              </div>
            }
          >
            <div>
              {masterPick && (
                <div style={{ marginBottom: 16 }}>
                  <p style={{ margin: '0 0 12px', fontSize: '0.88rem', color: 'var(--text-secondary)' }}>
                    {t(isAgree ? 'approval.master_act_desc_agree' : 'approval.master_act_desc_reject')}
                  </p>
                  {actCandidates.length === 0 ? (
                    <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>{t('approval.master_act_empty')}</p>
                  ) : renderStepRadioList(actCandidates, masterActStepId, selectMasterActStep, 'master-act-step')}
                  {reviewerAgent && pickedStep && (
                    <div style={{ marginTop: 12 }}>
                      <p style={{ margin: '0 0 6px', fontSize: '0.85rem', fontWeight: 700 }}>
                        {t('approval.master_act_reviewer_label', { team: stepTeamLabel(pickedStep) })}
                      </p>
                      {loadingMembers ? (
                        <p style={{ fontSize: '0.82rem', color: 'var(--text-muted)' }}>{t('common.loading')}</p>
                      ) : reviewerLoadError ? (
                        <p style={{ fontSize: '0.82rem', color: 'var(--danger)' }}>{t('approval.master_act_reviewer_load_error')}</p>
                      ) : reviewerOptions.length === 0 ? (
                        <p style={{ fontSize: '0.82rem', color: 'var(--text-muted)' }}>{t('approval.no_team_members')}</p>
                      ) : (
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                          {reviewerOptions.map((u) => (
                            <label key={u.loginid} style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: '0.85rem', cursor: 'pointer' }}>
                              <input
                                type="checkbox"
                                checked={reviewerSelectedIds.includes(u.loginid)}
                                disabled={processing}
                                onChange={(e) => setReviewerSelectedIds((prev) => (
                                  e.target.checked ? [...prev, u.loginid] : prev.filter((x) => x !== u.loginid)
                                ))}
                              />
                              {u.name}
                            </label>
                          ))}
                        </div>
                      )}
                      {masterNeedsReviewer && (
                        <p style={{ margin: '6px 0 0', fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                          {t('approval.reviewer_required_hint')}
                        </p>
                      )}
                    </div>
                  )}
                  {(masterNeedsAcs || masterAcsEditing) && (
                    <p style={{ margin: '6px 0 0', fontSize: '0.78rem', color: 'var(--danger)' }}>
                      {t(masterAcsEditing ? 'approval.acs_editing_hint'
                        : pickedStep?.agent === 'PV' ? 'approval.acs_required_hint_reviewer' : 'approval.acs_required_hint')}
                    </p>
                  )}
                </div>
              )}
              <p style={{ marginBottom: 8, fontSize: '0.9rem', color: 'var(--text-secondary)' }}>
                {isAgree ? t('approval.comment_agree_label') : t('approval.comment_reject_label')}
              </p>
              {/* claude 수정 (2026-12-21): '내 문구' — 저장한 합의/반려 문구를 골라 뒤에 붙인다(둘러보기 화면 제외) */}
              {!isTourMode && (
                <CommentPhrasePicker
                  context={isAgree ? 'agree' : 'reject'}
                  value={commentInput}
                  onChange={setCommentInput}
                  disabled={processing}
                />
              )}
              <textarea
                className="form-control"
                rows={4}
                value={commentInput}
                onChange={(e) => setCommentInput(e.target.value)}
                placeholder={isAgree ? t('approval.comment_agree_placeholder') : t('approval.comment_reject_placeholder')}
                style={{ width: '100%', resize: 'vertical' }}
              />
            </div>
          </Modal>
        );
      })()}

      {/* 중단 요청 사유 입력 모달 */}
      {pauseReasonModalOpen && (
        <Modal
          isOpen={pauseReasonModalOpen}
          onClose={() => setPauseReasonModalOpen(false)}
          title={t('approval.pause_request_modal_title')}
          size="md"
          topLevel
          footer={
            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
              <button
                className="btn btn-pause"
                data-tour={isTourMode ? 'pause-request-submit' : undefined}
                onClick={submitRequestPause}
                disabled={processing || !pauseReasonInput.trim()}
              >
                {t('approval.pause_request_submit')}
              </button>
              <button className="btn btn-secondary" onClick={() => setPauseReasonModalOpen(false)} disabled={processing}>
                {t('common.cancel')}
              </button>
            </div>
          }
        >
          <div>
            <p style={{ marginBottom: 8, fontSize: '0.9rem', color: 'var(--text-secondary)' }}>
              {t('approval.pause_reason_label')} <span style={{ color: 'var(--danger)' }}>*</span>
            </p>
            {/* claude 수정 (2026-12-21): '내 문구' — 저장한 중단 사유를 골라 뒤에 붙인다(둘러보기 화면 제외) */}
            {!isTourMode && (
              <CommentPhrasePicker
                context="pause"
                value={pauseReasonInput}
                onChange={setPauseReasonInput}
                disabled={processing}
              />
            )}
            <textarea
              className="form-control"
              rows={4}
              value={pauseReasonInput}
              onChange={(e) => setPauseReasonInput(e.target.value)}
              placeholder={t('approval.pause_reason_placeholder')}
              style={{ width: '100%', resize: 'vertical' }}
            />
            {/* claude 수정 (2026-11-22): 확인할 관여 팀이 없으면 '바로 중단'됨을 안내(투어는 종전 안내) */}
            <p style={{ marginTop: 6, fontSize: '0.78rem', color: 'var(--text-muted)' }}>
              {t(!isTourMode && selected && !hasInvolvedConfirmTarget(selected.approval_steps ?? [], false)
                ? 'approval.pause_reason_hint_no_target'
                : 'approval.pause_reason_hint')}
            </p>
          </div>
        </Modal>
      )}

      {/* 임시저장 공유 그룹 지정 모달 — 내가 속한 그룹 중 1개(또는 공유 안 함) */}
      {shareModalOpen && shareDoc && (
        <Modal
          isOpen={shareModalOpen}
          onClose={() => { setShareModalOpen(false); setShareDoc(null); }}
          title={t('approval.share_group_title')}
          size="md"
          topLevel
          footer={
            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
              <button className="btn btn-secondary" onClick={() => { setShareModalOpen(false); setShareDoc(null); }} disabled={processing}>
                {t('common.cancel')}
              </button>
              <button className="btn btn-primary" onClick={handleShareSave} disabled={processing || groupsLoading}>
                {processing ? t('common.loading') : t('common.save')}
              </button>
            </div>
          }
        >
          <div data-tour="approval-share-modal">
            <p style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', margin: '0 0 12px' }}>
              {t('approval.share_group_help')}
            </p>
            {groupsLoading ? (
              <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>{t('common.loading')}</p>
            ) : myGroups.length === 0 ? (
              <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>{t('approval.share_group_empty')}</p>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 10px', border: '1px solid var(--border)', borderRadius: 'var(--radius-sm)', cursor: 'pointer' }}>
                  <input
                    type="radio"
                    name="shared-group"
                    checked={shareGroupId === null}
                    onChange={() => setShareGroupId(null)}
                  />
                  <span style={{ fontSize: '0.9rem' }}>{t('approval.share_group_none')}</span>
                </label>
                {myGroups.map((g) => (
                  <label key={g.id} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 10px', border: '1px solid var(--border)', borderRadius: 'var(--radius-sm)', cursor: 'pointer' }}>
                    <input
                      type="radio"
                      name="shared-group"
                      checked={shareGroupId === g.id}
                      onChange={() => setShareGroupId(g.id)}
                    />
                    <span style={{ fontSize: '0.9rem', fontWeight: 600 }}>{g.name}</span>
                    <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                      {t('group.member_count', { count: g.members.length })}
                    </span>
                  </label>
                ))}
              </div>
            )}
          </div>
        </Modal>
      )}

      {/* 철회 모달 — 진행 중 문서는 사유를 받아 철회 요청, 임시저장은 확인만 받아 즉시 삭제한다 */}
      {withdrawModalOpen && withdrawDoc && (
        <Modal
          isOpen={withdrawModalOpen}
          onClose={() => { setWithdrawModalOpen(false); setWithdrawDoc(null); }}
          title={t('approval.withdraw_modal_title')}
          size="md"
          topLevel
          footer={
            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
              <button
                className="btn btn-danger"
                onClick={submitWithdraw}
                disabled={processing || (needsWithdrawConfirm(withdrawDoc) && !withdrawReasonInput.trim())}
              >
                {needsWithdrawConfirm(withdrawDoc) && !withdrawDeletesNow(withdrawDoc)
                  ? t('approval.withdraw_submit')
                  : t('approval.withdraw_submit_immediate')}
              </button>
              <button
                className="btn btn-secondary"
                onClick={() => { setWithdrawModalOpen(false); setWithdrawDoc(null); }}
                disabled={processing}
              >
                {t('common.cancel')}
              </button>
            </div>
          }
        >
          <div>
            <div className="withdraw-warning">⚠️ {t('approval.withdraw_warning')}</div>
            {withdrawDoc.status === 'draft' ? (
              <p style={{ margin: '12px 0 0', fontSize: '0.9rem', color: 'var(--text-secondary)' }}>
                {t('approval.withdraw_confirm_draft_message')}
              </p>
            ) : (
              <>
                <p style={{ margin: '12px 0 8px', fontSize: '0.9rem', color: 'var(--text-secondary)' }}>
                  {t('approval.withdraw_reason_label')}
                  {needsWithdrawConfirm(withdrawDoc) && <span style={{ color: 'var(--danger)' }}> *</span>}
                </p>
                {/* claude 수정 (2026-12-21): '내 문구' — 저장한 철회 사유를 골라 뒤에 붙인다(둘러보기 화면 제외) */}
                {!isTourMode && (
                  <CommentPhrasePicker
                    context="withdraw"
                    value={withdrawReasonInput}
                    onChange={setWithdrawReasonInput}
                    disabled={processing}
                  />
                )}
                {/* claude 수정 (2026-11-09): 반려 문서 철회는 '관여했던 팀' 확인 기준으로 안내(placeholder·hint) */}
                <textarea
                  className="form-control"
                  rows={4}
                  value={withdrawReasonInput}
                  onChange={(e) => setWithdrawReasonInput(e.target.value)}
                  placeholder={t(withdrawDoc.status === 'rejected' ? 'approval.withdraw_reason_placeholder_rejected' : 'approval.withdraw_reason_placeholder')}
                  style={{ width: '100%', resize: 'vertical' }}
                />
                {/* claude 수정 (2026-11-22): 확인할 관여 팀이 없으면 '바로 삭제'됨을 안내 */}
                <p style={{ marginTop: 6, fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                  {t(withdrawDoc.status === 'rejected'
                    ? 'approval.withdraw_reason_hint_rejected'
                    : withdrawDeletesNow(withdrawDoc) ? 'approval.withdraw_reason_hint_no_target' : 'approval.withdraw_reason_hint')}
                </p>
              </>
            )}
          </div>
        </Modal>
      )}

      {/* claude 수정 (2026-11-11): MASTER 전용 — 철회·중단 확인을 대신할 팀(단계)을 한 개 고르는 창 */}
      {masterConfirmKind && selected && (() => {
        const candidates = getMasterConfirmCandidates(masterConfirmKind, selected);
        const closePicker = () => setMasterConfirmKind(null);
        return (
          <Modal
            isOpen
            onClose={closePicker}
            title={t('approval.master_confirm_title')}
            size="md"
            topLevel
            hideFullscreen
            footer={
              <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
                <button
                  className={masterConfirmKind === 'withdraw' ? 'btn btn-danger' : 'btn btn-pause'}
                  onClick={submitMasterConfirm}
                  disabled={processing || !candidates.some((s) => s.id === masterConfirmStepId)}
                >
                  {t('approval.master_confirm_submit')}
                </button>
                <button className="btn btn-secondary" onClick={closePicker} disabled={processing}>
                  {t('common.cancel')}
                </button>
              </div>
            }
          >
            <p style={{ margin: '0 0 12px', fontSize: '0.88rem', color: 'var(--text-secondary)' }}>
              {t(masterConfirmKind === 'withdraw' ? 'approval.master_confirm_desc_withdraw' : 'approval.master_confirm_desc_pause')}
            </p>
            {candidates.length === 0 ? (
              <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>{t('approval.master_confirm_empty')}</p>
            ) : (
              renderStepRadioList(candidates, masterConfirmStepId, (step) => setMasterConfirmStepId(step.id), 'master-confirm-step')
            )}
          </Modal>
        );
      })()}

      {layerDriftDoc && (
        <LayerDriftModal
          data={layerDriftData}
          loading={layerDriftLoading}
          onClose={() => { setLayerDriftDoc(null); setLayerDriftData(null); }}
        />
      )}

      {/* 상세 모달 */}
      <Modal
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        title={selected?.title ?? ''}
        // claude 수정 (2026-11-13): 전체 export 버튼을 공용 ExportAllButton 으로 교체(오류·진행 중·일부 캡처 실패 처리)
        titleExtra={selected && (
          <ExportAllButton
            doc={selected}
            pagedDetailViewRef={pagedDetailViewRef}
            colorFilters={{
              jayerColorFilterSets, activeJayerColorFilterIds,
              oayerColorFilterSets, activeOayerColorFilterIds,
            }}
          />
        )}
        size="xl"
        footer={(() => {
          if (!selected) return null;
          const userAgent = currentUser.role ? ROLE_TO_AGENT[currentUser.role] : undefined;
          // 진행 중(under_review) 문서의 현재 회차 단계만 대상 — 반려/승인된 문서에는 잔여
          // pending step 이 이력으로 남고 재상신 시 이전 회차 step 도 남으므로, 상태·회차를
          // 확인하지 않으면 종료된 문서에서도 합의/반려/검토중/지정하기 버튼이 노출된다.
          const currentRound = getCurrentRound(selected);
          const pendingSteps = selected?.approval_steps?.filter((s) => {
            if (s.action !== 'pending') return false;
            if (selected.status !== 'under_review') return false;
            if ((s.round ?? 1) !== currentRound) return false;
            if (isMaster) return true;
            if (isPL && s.agent === 'PL') return true;
            // 본인이 배정된 단계(RV 검토자·RA 후결자 포함)도 노출
            if (s.assignee_loginid && s.assignee_loginid === currentUser.username) return true;
            return s.agent === userAgent;
          }) ?? [];
          // 철회/중단 요청이 확인 대기 중(requested)이면 결재 진행 액션(지정·합의·검토중·검토중취소)을
          // 전부 숨긴다 — 서버 _blocked_progress_response 의 동결과 대칭이다. 확인 대상 단계뿐 아니라
          // 문서 전체를 얼리는 이유는, 병렬 단계 중 아직 확인 안 된 쪽이 그 사이 합의까지 끝내버리면
          // 중단·철회 요청 자체가 무의미해지기 때문이다(대상이 되지 않은 단계도 동일하게 막는다).
          const progressFrozen = selected?.withdraw_request != null
            || selected?.pause_request?.state === 'requested';
          // 투어 모드에서는 '지정하기' 시연을 위해 R 단계(아직 미지정)를 지정 가능 단계로 본다.
          // 배정 후에는 assignee_loginid가 채워져 자동으로 사라진다(실제 동작과 동일).
          const assignableStep = isTourMode
            ? selected?.approval_steps?.find((s) => s.agent === 'R' && s.action === 'pending' && !s.assignee_loginid)
            : (progressFrozen ? undefined : pendingSteps.find((s) => canUserAssign(currentUser, s)));
          // RV/PV/EV(검토자)는 담당자(R/P/E) 합의 후에만 처리 가능 → 그 전엔 actable 에서 제외
          const mainStepApproved = (mainAgent: string) => (selected?.approval_steps ?? []).some(
            (s) => s.agent === mainAgent && s.action === 'approved' && (s.round ?? 1) === currentRound
          );
          const REVIEW_MAIN_AGENT: Record<string, string> = { RV: 'R', PV: 'P', EV: 'E' };
          const actableStep = progressFrozen ? undefined : pendingSteps.find((s) => {
            if (!canUserAgree(currentUser, s)) return false;
            const mainAgent = REVIEW_MAIN_AGENT[s.agent];
            return !mainAgent || mainStepApproved(mainAgent);
          });
          const isPLStep = actableStep?.agent === 'PL';
          // 영업/기술지원 합의자 — PL 검토와 병렬이지만 전용 API(sales-agree/reject)를 쓴다.
          const isSalesAgreerStep = actableStep?.agent === 'SA';
          // 검토중(claim) 가능 단계: J/O/E/P 중 담당 역할이 아직 미배정인 단계를 선점
          const claimableStep = (isTourMode || progressFrozen) ? undefined : pendingSteps.find((s) => canUserClaim(currentUser, s));
          // 검토중 취소 가능 단계: 내가 선점한 J/O/E/P 단계를 다시 대기중으로 되돌린다.
          const unclaimableStep = (isTourMode || progressFrozen) ? undefined : pendingSteps.find((s) => canUserUnclaim(currentUser, s));
          // 검토자 선택 UI 대상: 지금 '합의'를 누를 수 있는 단계가 P/E일 때 그 단계에 검토자를 함께 지정한다.
          // claude 수정 (2026-11-11): MASTER 는 [합의]/[반려]에서 대신할 팀을 고르는 창을 쓰므로(검토자 선택도 창 안에서) 하단 검토자 UI 를 숨긴다
          const masterActsByPick = isMaster && !isTourMode;
          const reviewerPickStep = (!isTourMode && !masterActsByPick && actableStep && REVIEW_AGENT_OF[actableStep.agent]) ? actableStep : undefined;
          const existingReviewerLoginids = reviewerPickStep
            ? (selected?.approval_steps ?? [])
                .filter((s) => s.agent === REVIEW_AGENT_OF[reviewerPickStep.agent] && (s.round ?? 1) === currentRound)
                .map((s) => s.assignee_loginid)
                .filter((v): v is string => !!v)
            : [];
          // MASK(E) 는 2차 검토자 1명 이상 지정이 필수다 — 아직 아무도 없으면 '합의'를 막는다.
          // (P 단계의 검토자는 선택 사항이라 이 판정에서 제외된다.)
          // existingReviewerLoginids 를 함께 보는 이유: 이 배포 이전에 되감겨 EV step 이
          // 살아남은 문서에서, 후보에서 제외된 그 검토자 때문에 잠기지 않게 한다.
          const needsReviewerPick = reviewerPickStep?.agent === 'E'
            && reviewerSelectedIds.length === 0
            && existingReviewerLoginids.length === 0;
          // claude 수정 (2026-12-22): P·P 검토자는 XXXXXX 중복 Layer 를 고르기(ACS check) 전에는 합의할 수 없다.
          // MASTER 는 [합의] 창에서 고른 단계 기준으로 따로 막는다. 고르다 만 값이 있으면 저장·취소를 먼저 하게 한다.
          const acsControl = buildAcsCheckControl(selected);
          const acsHasReviewer = reviewerSelectedIds.length > 0 || existingReviewerLoginids.length > 0;
          const isAcsStep = !isTourMode && !masterActsByPick && (actableStep?.agent === 'P' || actableStep?.agent === 'PV');
          const acsEditing = isAcsStep && !!acsControl?.draft;
          const needsAcsCheck = isAcsStep && isAcsCheckBlocking(selected, actableStep, acsHasReviewer);
          const openAcsCheck = (): void => {
            pagedDetailViewRef.current?.openExtraTab();
            if (!acsControl?.draft) startAcsCheck(selected);
          };

          // claude 수정 (2026-10-27): 작성자 본인에 더해 공유 그룹 멤버도 결재 경로 변경·중단 요청 취소·후결자 관리 가능
          // 결재 경로 변경 가능 여부: 작성자 본인·공유 그룹 멤버 또는 MASTER, 진행 중(under_review)인 문서.
          // 항목별(PL·합의자 단계 종료, 합의 완료자 잠금 등)·철회/중단 차단은 모달·서버가 판정한다.
          const canChangeRoute = !!selected && !progressFrozen && selected.status === 'under_review'
            && (isMaster || actsAsRequester(selected));

          // 중단(PAUSE) 관련 버튼 노출 계산
          const pr = selected?.pause_request;
          const isPauseRequester = selected
            ? (selected.requester_loginid
                ? actsAsRequester(selected)
                : selected.requester_name === currentUser.name)
            : false;
          // 확인 가능한 대상 단계(요청됨 상태 + target + 미확인 + 확인권한)
          // claude 수정 (2026-11-30): 이미 합의한 단계도 중단 확인 대상이라 pending 조건을 뺀다
          // 투어 모드에서는 시연을 위해 확인 권한(canConfirmPauseStep) 판정을 건너뛴다(지정하기 시연과 동일한 패턴).
          let pauseConfirmAgent: AgentType | undefined;
          if (pr && pr.state === 'requested') {
            const target = (selected?.approval_steps ?? []).find(
              (s) => pr.target_step_ids.includes(s.id)
                && !pr.confirmed_step_ids.includes(s.id)
                && (isTourMode || canConfirmPauseStep(currentUser, s))
            );
            pauseConfirmAgent = target?.agent;
          }

          // 철회 요청 관련 버튼 노출 계산 (확인 인가는 중단 확인과 동일 규칙)
          const wr = selected?.withdraw_request;
          let withdrawConfirmAgent: AgentType | undefined;
          if (wr && selected) {
            // 현재 구역·이전 회차 도달 구역 구분 없이, 내가 아직 확인하지 않은 대상 단계 중 첫 번째
            const target = getWithdrawNeedItems(selected, currentUser).find((item) => item.mine);
            withdrawConfirmAgent = target?.step.agent;
          }
          // 철회 요청 취소는 '요청한 본인'만 — 작성자가 아니라 요청자 기준(서버와 동일)
          const canCancelWithdraw = !!wr
            && (isMaster || (!!wr.requester_loginid && wr.requester_loginid === currentUser.username));

          // 후결자 관리: 작성자 또는 MASTER + under_review + 병렬 단계(R 합의 이후) 진입 후 항상 노출
          // claude 수정 (2026-12-01): 후결자 분리 — 칩은 R 후결자(RA, 잠금)·제품 후결자(PA, 제거 가능)를 agent 로 구분
          const fixedPa = selected?.post_approver_fixed_loginid ?? '';
          const raSteps = (selected?.approval_steps ?? []).filter(
            (s) => s.agent === 'PA' && (s.round ?? 1) === currentRound
          );
          const fixedRaStep = (selected?.approval_steps ?? []).find(
            (s) => s.agent === 'RA' && (s.round ?? 1) === currentRound
          );
          const parallelReached = (selected?.approval_steps ?? []).some(
            (s) => (s.round ?? 1) === currentRound && ['P', 'O', 'E', 'RA', 'PA'].includes(s.agent)
          );
          // claude 수정 (2026-11-22): 철회·중단 요청 확인 대기 중에는 후결자 추가·제거도 숨긴다(서버도 400) — 확인 대상 단계가 사라지지 않게
          const canManagePa = !!selected && !progressFrozen && (isMaster || isPauseRequester) && selected.status === 'under_review' && parallelReached;

          // MASK 검토자(EV) 관리: TE_E 팀원 전원 또는 MASTER + under_review + E 담당자 합의 후 항상 노출.
          // 후결자 관리와 같은 자리·같은 형태(칩 + × 제거 + '+ 검토자 추가')이되, 결재 경로 탭이 아니라
          // 여기(하단 버튼 영역)에서만 편집할 수 있다 — 잘못 지정된 검토자를 바로잡기 위한 기능.
          const evSteps = (selected?.approval_steps ?? []).filter(
            (s) => s.agent === 'EV' && (s.round ?? 1) === currentRound
          );
          // claude 수정 (2026-11-22): 철회·중단 요청 확인 대기 중에는 검토자 추가·제거도 숨긴다(서버도 400)
          const canManageEv = !!selected && !progressFrozen && (isMaster || userAgent === 'E')
            && selected.status === 'under_review' && mainStepApproved('E');

          return (
            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', flexWrap: 'wrap', alignItems: 'center' }}>
              {/* 후결자 관리: 고정 후결자는 잠금 칩(제거 불가), 추가 후결자는 ×로 제거, '+ 후결자 추가'로 검색해 추가 */}
              {canManagePa && (
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                  <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)', fontWeight: 600 }}>
                    {t('approval.post_approver_label')}
                  </span>
                  {fixedRaStep && (
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, border: '1px dashed var(--border)', borderRadius: 20, padding: '3px 10px', fontSize: '0.8rem', color: 'var(--text-muted)', fontWeight: 600 }}>
                      🔒 {fixedRaStep.assignee_name || fixedRaStep.assignee_loginid}
                      <small style={{ fontWeight: 700, color: 'var(--text-disabled)' }}>{t('approval.post_approver_fixed_tag')}</small>
                    </span>
                  )}
                  {raSteps.map((s) => (
                    <span key={s.id} style={{ display: 'inline-flex', alignItems: 'center', gap: 4, background: 'var(--bg-secondary)', border: '1px solid var(--border)', borderRadius: 20, padding: '3px 8px 3px 10px', fontSize: '0.8rem' }}>
                      {s.assignee_name || s.assignee_loginid}
                      {s.action === 'pending' && (
                        <button
                          type="button"
                          disabled={processing}
                          onClick={() => handleRemovePostApprover(s.assignee_loginid || '')}
                          style={{ border: 'none', background: 'none', cursor: 'pointer', color: 'var(--text-muted)', fontSize: '0.85rem', lineHeight: 1, padding: 0 }}
                        >
                          ×
                        </button>
                      )}
                    </span>
                  ))}
                  <div style={{ position: 'relative' }}>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      disabled={processing}
                      onClick={async () => {
                        if (!paAddOpen && paCandidates.length === 0) {
                          setLoadingMembers(true);
                          // 후보는 로그인한 사람이 아니라 **문서의 지역**으로 고른다 —
                          // 해외 의뢰서에는 해외 제품 담당자만 후결자로 올린다.
                          try { const r = await usersAPI.list(plRoleFor(selected?.is_overseas)); setPaCandidates(r.data); } catch { setPaCandidates([]); }
                          setLoadingMembers(false);
                        }
                        setPaAddOpen((o) => !o);
                      }}
                    >
                      + {t('approval.post_approver_add_btn')}
                    </button>
                    {paAddOpen && (
                      <div style={{ position: 'absolute', bottom: 'calc(100% + 4px)', left: 0, width: 240, background: 'var(--bg-modal)', border: '1px solid var(--border)', borderRadius: 'var(--radius-sm)', boxShadow: 'var(--shadow-lg)', zIndex: 9999, padding: 6 }}>
                        <input
                          type="text"
                          className="form-control"
                          placeholder={t('approval.post_approver_search_placeholder')}
                          value={paSearchQuery}
                          onChange={(e) => setPaSearchQuery(e.target.value)}
                          autoFocus
                          autoComplete="off"
                          style={{ fontSize: '0.82rem', padding: '4px 8px', marginBottom: 4 }}
                        />
                        <ul style={{ listStyle: 'none', margin: 0, padding: 0, maxHeight: 200, overflowY: 'auto' }}>
                          {(() => {
                            if (loadingMembers) {
                              return <li style={{ padding: '8px 4px', fontSize: '0.8rem', color: 'var(--text-muted)' }}>{t('common.loading')}</li>;
                            }
                            const excluded = new Set([fixedPa, ...raSteps.map((s) => s.assignee_loginid)]);
                            const q = paSearchQuery.toLowerCase();
                            const options = paCandidates.filter((u) =>
                              !excluded.has(u.loginid) &&
                              (!q || u.name.toLowerCase().includes(q) || u.loginid.toLowerCase().includes(q) || (u.mail ?? '').toLowerCase().includes(q))
                            );
                            if (options.length === 0) {
                              return <li style={{ padding: '8px 4px', fontSize: '0.8rem', color: 'var(--text-muted)' }}>{t('approval.no_team_members')}</li>;
                            }
                            return options.map((u) => (
                              <li
                                key={u.loginid}
                                onMouseDown={(e) => { e.preventDefault(); handleAddPostApprover(u.loginid); setPaAddOpen(false); }}
                                style={{ padding: '6px 8px', cursor: 'pointer', borderRadius: 4 }}
                                onMouseEnter={(ev) => { (ev.currentTarget as HTMLElement).style.background = 'var(--bg-secondary)'; }}
                                onMouseLeave={(ev) => { (ev.currentTarget as HTMLElement).style.background = 'transparent'; }}
                              >
                                <div style={{ fontWeight: 600, fontSize: '0.82rem' }}>{u.name}</div>
                                <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>{u.loginid}{u.mail ? ` · ${u.mail}` : ''}</div>
                              </li>
                            ));
                          })()}
                        </ul>
                      </div>
                    )}
                  </div>
                </div>
              )}
              {/* MASK 검토자(EV) 관리: 합의완료된 검토자는 잠금 칩(제거 불가), 대기중인 검토자는 ×로 제거,
                  '+ 검토자 추가'로 검색해 추가 — 후결자 관리와 동일한 패턴 */}
              {canManageEv && (
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                  <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)', fontWeight: 600 }}>
                    {t('approval.ev_reviewer_label')}
                  </span>
                  {evSteps.map((s) => (
                    <span key={s.id} style={{ display: 'inline-flex', alignItems: 'center', gap: 4, background: 'var(--bg-secondary)', border: s.action === 'approved' ? '1px dashed var(--border)' : '1px solid var(--border)', borderRadius: 20, padding: '3px 8px 3px 10px', fontSize: '0.8rem', color: s.action === 'approved' ? 'var(--text-muted)' : 'var(--text-primary)' }}>
                      {s.assignee_name || s.assignee_loginid}
                      {s.action === 'approved' ? (
                        <span title={t('approval.ev_reviewer_locked_hint') as string}>🔒</span>
                      ) : (
                        <button
                          type="button"
                          disabled={processing}
                          onClick={() => handleRemoveEvReviewer(s.assignee_loginid || '')}
                          style={{ border: 'none', background: 'none', cursor: 'pointer', color: 'var(--text-muted)', fontSize: '0.85rem', lineHeight: 1, padding: 0 }}
                        >
                          ×
                        </button>
                      )}
                    </span>
                  ))}
                  <div style={{ position: 'relative' }}>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      disabled={processing}
                      onClick={async () => {
                        if (!evAddOpen && evCandidates.length === 0) {
                          setLoadingMembers(true);
                          const members = await handleLoadTeamMembers('E');
                          setEvCandidates(members);
                          setLoadingMembers(false);
                        }
                        setEvAddOpen((o) => !o);
                      }}
                    >
                      + {t('approval.ev_reviewer_add_btn')}
                    </button>
                    {evAddOpen && (
                      <div style={{ position: 'absolute', bottom: 'calc(100% + 4px)', left: 0, width: 240, background: 'var(--bg-modal)', border: '1px solid var(--border)', borderRadius: 'var(--radius-sm)', boxShadow: 'var(--shadow-lg)', zIndex: 9999, padding: 6 }}>
                        <input
                          type="text"
                          className="form-control"
                          placeholder={t('approval.ev_reviewer_search_placeholder')}
                          value={evSearchQuery}
                          onChange={(e) => setEvSearchQuery(e.target.value)}
                          autoFocus
                          autoComplete="off"
                          style={{ fontSize: '0.82rem', padding: '4px 8px', marginBottom: 4 }}
                        />
                        <ul style={{ listStyle: 'none', margin: 0, padding: 0, maxHeight: 200, overflowY: 'auto' }}>
                          {(() => {
                            if (loadingMembers) {
                              return <li style={{ padding: '8px 4px', fontSize: '0.8rem', color: 'var(--text-muted)' }}>{t('common.loading')}</li>;
                            }
                            const eStep = (selected?.approval_steps ?? []).find(
                              (s) => s.agent === 'E' && (s.round ?? 1) === currentRound
                            );
                            const excluded = new Set([
                              eStep?.assignee_loginid ?? '',
                              ...evSteps.map((s) => s.assignee_loginid ?? ''),
                            ]);
                            const q = evSearchQuery.toLowerCase();
                            const options = evCandidates.filter((u) =>
                              !excluded.has(u.loginid) &&
                              (!q || u.name.toLowerCase().includes(q) || u.loginid.toLowerCase().includes(q) || (u.mail ?? '').toLowerCase().includes(q))
                            );
                            if (options.length === 0) {
                              return <li style={{ padding: '8px 4px', fontSize: '0.8rem', color: 'var(--text-muted)' }}>{t('approval.no_team_members')}</li>;
                            }
                            return options.map((u) => (
                              <li
                                key={u.loginid}
                                onMouseDown={(e) => { e.preventDefault(); handleAddEvReviewer(u.loginid); setEvAddOpen(false); }}
                                style={{ padding: '6px 8px', cursor: 'pointer', borderRadius: 4 }}
                                onMouseEnter={(ev) => { (ev.currentTarget as HTMLElement).style.background = 'var(--bg-secondary)'; }}
                                onMouseLeave={(ev) => { (ev.currentTarget as HTMLElement).style.background = 'transparent'; }}
                              >
                                <div style={{ fontWeight: 600, fontSize: '0.82rem' }}>{u.name}</div>
                                <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>{u.loginid}{u.mail ? ` · ${u.mail}` : ''}</div>
                              </li>
                            ));
                          })()}
                        </ul>
                      </div>
                    )}
                  </div>
                </div>
              )}
              {/* 중단 요청 (작성자·진행 중) */}
              {selected && selected.can_request_pause && (
                <button
                  className="btn btn-pause"
                  data-tour={isTourMode ? 'pause-request-btn' : undefined}
                  onClick={handleRequestPauseClick}
                  disabled={processing}
                >
                  {t('approval.pause_request')}
                </button>
              )}
              {/* 중단 확인 (현재 단계 담당자/팀) — claude 수정 (2026-11-11): MASTER 는 대신 확인할 팀을 고르는 창을 연다 */}
              {pauseConfirmAgent && (
                <button
                  className="btn btn-pause"
                  data-tour={isTourMode ? 'pause-confirm-btn' : undefined}
                  onClick={() => (isMaster && !isTourMode
                    ? openMasterConfirm('pause')
                    : handleConfirmPause(pauseConfirmAgent as AgentType))}
                  disabled={processing}
                >
                  {t('approval.pause_confirm')}
                </button>
              )}
              {/* 중단 거부 (확인할 수 있는 사람이면 거부도 가능) */}
              {pauseConfirmAgent && (
                <button className="btn btn-secondary" onClick={handleRejectPause} disabled={processing}>
                  {t('approval.pause_reject')}
                </button>
              )}
              {/* 중단 요청 취소 (요청됨 상태 + 작성자) */}
              {pr && pr.state === 'requested' && isPauseRequester && (
                <button className="btn btn-secondary" onClick={handleCancelPause} disabled={processing}>
                  {t('approval.pause_cancel')}
                </button>
              )}
              {/* 재개 (작성자·pause) */}
              {/* claude 수정 (2026-11-30): 누르면 편집 화면으로 이동만 하므로 '▶ 수정 후 재개' → '▶ 수정'(approval.resume_edit). 실제 재개 버튼(RequestPage)은 approval.resume('재상신') */}
              {selected && selected.can_resume && (
                <button className="btn btn-primary" onClick={() => handleResumeNav(selected)} disabled={processing}>
                  {t('approval.resume_edit')}
                </button>
              )}
              {/* claude 수정 (2026-12-21): MASTER 결재 유지 수정 — 진행 중·중단 문서, 철회 요청 확인 대기 중이면 숨김(서버도 400) */}
              {selected && isMaster && !isTourMode && !wr && MASTER_EDIT_STATUSES.includes(selected.status) && (
                <button className="btn btn-secondary" onClick={() => handleMasterEditNav(selected)} disabled={processing}>
                  {t('approval.master_edit')}
                </button>
              )}
              {/* claude 수정 (2026-11-09): 철회 요청 확인 대기 중에는 수정/재상신 숨김(서버도 400), 반려 문서 철회 버튼 노출 */}
              {selected && selected.can_edit && !wr && (selected.status === 'rejected' || selected.status === 'draft') && (
                <button className="btn btn-primary" onClick={() => handleEditResubmit(selected)}>
                  {t('approval.edit_resubmit')}
                </button>
              )}
              {/* 의뢰자 재상신(중단요청 없이): PL 검토(+SA 합의) 단계에서만 노출 */}
              {selected && selected.can_requester_resubmit && (
                <button className="btn btn-primary" onClick={() => handleEditResubmit(selected)}>
                  {t('approval.requester_resubmit')}
                </button>
              )}
              {selected && canSetSharedGroup(selected) && (
                <button
                  className="btn btn-secondary"
                  data-tour="approval-share-btn"
                  onClick={() => handleShareClick(selected)}
                  disabled={processing}
                >
                  👥 {selected.shared_group_name ?? t('approval.share_group_btn')}
                </button>
              )}
              {/* 철회 확인 (현재 단계 담당자/팀) — 전원 확인 시 의뢰서가 삭제된다 */}
              {/* claude 수정 (2026-11-11): MASTER 는 대신 확인할 팀을 고르는 창을 연다 */}
              {withdrawConfirmAgent && (
                <button
                  className="btn btn-danger"
                  onClick={() => (isMaster && !isTourMode
                    ? openMasterConfirm('withdraw')
                    : handleConfirmWithdraw(withdrawConfirmAgent as AgentType))}
                  disabled={processing}
                >
                  {t('approval.withdraw_confirm')}
                </button>
              )}
              {/* 철회 거부 (확인할 수 있는 사람이면 거부도 가능) */}
              {withdrawConfirmAgent && (
                <button className="btn btn-secondary" onClick={handleRejectWithdraw} disabled={processing}>
                  {t('approval.withdraw_reject')}
                </button>
              )}
              {/* 철회 요청 취소 (요청자 본인·확인 완료 전) */}
              {canCancelWithdraw && (
                <button className="btn btn-secondary" onClick={handleCancelWithdraw} disabled={processing}>
                  {t('approval.withdraw_cancel')}
                </button>
              )}
              {/* 철회 요청 중에는 중복 요청을 막기 위해 철회 버튼을 감춘다 */}
              {/* claude 수정 (2026-11-22): 중단 요청 확인 대기 중에는 철회 버튼을 숨긴다(MASTER 제외, 서버도 400) */}
              {selected && selected.can_withdraw && !wr && (selected.status === 'under_review' || selected.status === 'draft' || selected.status === 'rejected' || isMaster)
                && (isMaster || selected.pause_request?.state !== 'requested') && (
                <button className="btn btn-secondary" onClick={() => handleWithdrawClick(selected)} disabled={processing}>
                  {t('approval.withdraw')}
                </button>
              )}
              {/* 결재 경로 변경 */}
              {canChangeRoute && !assigningOpen && (
                <button
                  className="btn btn-secondary"
                  disabled={processing}
                  onClick={() => setRouteModalOpen(true)}
                >
                  {t('approval.change_route')}
                </button>
              )}
              {canChangeRoute && selected && (
                <RouteChangeModal
                  isOpen={routeModalOpen}
                  onClose={() => setRouteModalOpen(false)}
                  doc={selected}
                  onChanged={handleRouteChanged}
                />
              )}
              {assignableStep && !assigningOpen && (
                <button
                  className="btn btn-secondary"
                  data-tour={isTourMode ? 'assign-btn' : undefined}
                  disabled={processing}
                  onClick={async () => {
                    setAssigningOpen(true);
                    setAssigningUserId('');
                    setAssigningReviewerId('');
                    setAssignReviewerDropdownOpen(false);
                    setLoadingMembers(true);
                    const members = await handleLoadTeamMembers(assignableStep.agent);
                    setTeamMembers(members);
                    setLoadingMembers(false);
                  }}
                >
                  {t('approval.assign_btn')}
                </button>
              )}
              {/* 검토중(claim) — J/O/E 단계 선점 */}
              {claimableStep && !assigningOpen && (
                <button
                  className="btn btn-secondary"
                  disabled={processing}
                  onClick={() => handleClaim(claimableStep.agent)}
                >
                  {t('approval.claim')}
                </button>
              )}
              {/* 검토중(claim) 취소 — 내가 선점한 단계를 다시 대기중으로 되돌린다 */}
              {unclaimableStep && !assigningOpen && (
                <button
                  className="btn btn-secondary"
                  disabled={processing}
                  onClick={() => handleUnclaim(unclaimableStep.agent)}
                >
                  {t('approval.unclaim')}
                </button>
              )}
              {/* 단일 담당자 지정 (R·P) */}
              {assignableStep && assigningOpen && (
                <>
                  <div className="assign-dropdown" style={{ position: 'relative' }}>
                    <button
                      type="button"
                      data-tour={isTourMode ? 'assign-select' : undefined}
                      className="btn btn-secondary btn-sm"
                      onClick={() => setAssignDropdownOpen((o) => !o)}
                      style={{ minWidth: 130, display: 'inline-flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}
                    >
                      {assigningUserId ? (
                        <span style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', lineHeight: 1.3 }}>
                          <span style={{ fontWeight: 600 }}>{teamMembers.find((u) => u.loginid === assigningUserId)?.name}</span>
                          <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>{teamMembers.find((u) => u.loginid === assigningUserId)?.deptname}</span>
                        </span>
                      ) : (
                        <span>{t('approval.assign_select_placeholder')}</span>
                      )}
                      <span aria-hidden="true">▾</span>
                    </button>
                    {assignDropdownOpen && (
                      <ul className="assign-dropdown-list">
                        {loadingMembers ? (
                          <li className="assign-dropdown-empty">{t('common.loading')}</li>
                        ) : teamMembers.length === 0 ? (
                          <li className="assign-dropdown-empty">{t('approval.no_team_members')}</li>
                        ) : teamMembers.map((u, i) => (
                          <li
                            key={u.loginid}
                            data-tour={isTourMode && i === 0 ? 'assign-option' : undefined}
                            className="assign-dropdown-item"
                            onClick={() => {
                              setAssigningUserId(u.loginid);
                              setAssignDropdownOpen(false);
                              // 담당자 = 기존 검토자면 검토자 해제(둘은 서로 달라야 함)
                              if (assigningReviewerId === u.loginid) setAssigningReviewerId('');
                            }}
                          >
                            <strong>{u.name}</strong>
                            <span className="assign-dropdown-dept">{u.mail}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                  {/* R(RFG) 단계: 검토자 선택 (담당자 지정과 동일한 드롭다운 — '검토자 없음' 가능, 담당자와 달라야 함) */}
                  {assignableStep.agent === 'R' && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                      <div className="assign-dropdown" style={{ position: 'relative' }}>
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => setAssignReviewerDropdownOpen((o) => !o)}
                          style={{ minWidth: 130, display: 'inline-flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}
                        >
                          {assigningReviewerId ? (
                            <span style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', lineHeight: 1.3 }}>
                              <span style={{ fontWeight: 600 }}>{teamMembers.find((u) => u.loginid === assigningReviewerId)?.name}</span>
                              <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>{teamMembers.find((u) => u.loginid === assigningReviewerId)?.deptname}</span>
                            </span>
                          ) : (
                            <span>{t('approval.assign_reviewer_none')}</span>
                          )}
                          <span aria-hidden="true">▾</span>
                        </button>
                        {assignReviewerDropdownOpen && (
                          <ul className="assign-dropdown-list">
                            <li
                              className="assign-dropdown-item"
                              onClick={() => { setAssigningReviewerId(''); setAssignReviewerDropdownOpen(false); }}
                            >
                              <strong>{t('approval.assign_reviewer_none')}</strong>
                            </li>
                            {teamMembers.filter((u) => u.loginid !== assigningUserId).map((u) => (
                              <li
                                key={u.loginid}
                                className="assign-dropdown-item"
                                onClick={() => { setAssigningReviewerId(u.loginid); setAssignReviewerDropdownOpen(false); }}
                              >
                                <strong>{u.name}</strong>
                                <span className="assign-dropdown-dept">{u.mail}</span>
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                    </div>
                  )}
                  <button
                    data-tour={isTourMode ? 'assign-confirm' : undefined}
                    className="btn btn-primary btn-sm"
                    disabled={!assigningUserId || processing || loadingMembers}
                    onClick={() => {
                      const user = teamMembers.find((u) => u.loginid === assigningUserId);
                      if (user) {
                        handleAssign(assignableStep.agent, user.loginid, user.name, assignableStep.agent === 'R' ? assigningReviewerId : undefined);
                        setAssigningOpen(false);
                        setAssigningUserId('');
                        setAssigningReviewerId('');
                        setAssignDropdownOpen(false);
                        setAssignReviewerDropdownOpen(false);
                      }
                    }}
                  >
                    {t('common.confirm')}
                  </button>
                  <button
                    className="btn btn-secondary btn-sm"
                    onClick={() => { setAssigningOpen(false); setAssigningUserId(''); setAssigningReviewerId(''); setAssignDropdownOpen(false); setAssignReviewerDropdownOpen(false); }}
                  >
                    {t('common.cancel')}
                  </button>
                </>
              )}
              {/* PL 검토 단계 액션 */}
              {actableStep && isPLStep && selected && (
                <>
                  <button className="btn btn-primary" disabled={processing} onClick={() => (masterActsByPick ? openMasterAct('agree') : triggerAgree(actableStep.agent, true))}>
                    {t('approval.agree')}
                  </button>
                  <button className="btn btn-danger" disabled={processing} onClick={() => (masterActsByPick ? openMasterAct('reject') : triggerReject(actableStep.agent, true))}>
                    {t('approval.reject')}
                  </button>
                  <button className="btn btn-secondary" disabled={processing} onClick={() => handlePeerSubmitNav(selected)}>
                    {t('approval.peer_submit')}
                  </button>
                </>
              )}
              {/* 영업/기술지원 합의자 단계 액션 — '수정 후 상신'은 PL 전용이라 여기엔 없다 */}
              {actableStep && isSalesAgreerStep && (
                <>
                  <button className="btn btn-primary" disabled={processing} onClick={() => (masterActsByPick ? openMasterAct('agree') : triggerAgree(actableStep.agent, false, true))}>
                    {t('approval.agree')}
                  </button>
                  <button className="btn btn-danger" disabled={processing} onClick={() => (masterActsByPick ? openMasterAct('reject') : triggerReject(actableStep.agent, false, true))}>
                    {t('approval.reject')}
                  </button>
                </>
              )}
              {/* 일반 단계 액션 */}
              {actableStep && !isPLStep && !isSalesAgreerStep && (
                <>
                  {/* 검토자 선택 (P/E 담당자 본인 — R 담당자지정 드롭다운과 동일한 스타일).
                      드롭다운에서 이름을 클릭하면 바로 추가되고, '합의'를 누르면 그 순간 선택된
                      검토자 지정 + 담당자 합의가 한 번의 요청으로 함께 처리된다. */}
                  {reviewerPickStep && (
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                      {reviewerSelectedIds.map((lid) => {
                        const u = reviewerCandidates.find((c) => c.loginid === lid);
                        return (
                          <span
                            key={lid}
                            style={{ display: 'inline-flex', alignItems: 'center', gap: 4, background: 'var(--bg-secondary)', border: '1px solid var(--border)', borderRadius: 'var(--radius-sm)', padding: '2px 8px', fontSize: '0.82rem' }}
                          >
                            {u?.name ?? lid}
                            <button
                              type="button"
                              onClick={() => setReviewerSelectedIds((prev) => prev.filter((x) => x !== lid))}
                              style={{ border: 'none', background: 'none', cursor: 'pointer', color: 'var(--text-muted)', fontSize: '0.9rem', lineHeight: 1, padding: 0 }}
                            >
                              ×
                            </button>
                          </span>
                        );
                      })}
                      <div className="assign-dropdown" style={{ position: 'relative' }}>
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          disabled={processing}
                          onClick={async () => {
                            if (!reviewerDropdownOpen && reviewerCandidates.length === 0 && !loadingMembers) {
                              setLoadingMembers(true);
                              const members = await handleLoadTeamMembers(reviewerPickStep.agent);
                              setReviewerCandidates(members);
                              setLoadingMembers(false);
                            }
                            setReviewerDropdownOpen((o) => !o);
                          }}
                          style={{ minWidth: 110, display: 'inline-flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}
                        >
                          <span>{t('approval.assign_reviewer_select_placeholder')}</span>
                          <span aria-hidden="true">▾</span>
                        </button>
                        {reviewerDropdownOpen && (
                          <ul className="assign-dropdown-list">
                            {loadingMembers ? (
                              <li className="assign-dropdown-empty">{t('common.loading')}</li>
                            ) : (() => {
                              const options = reviewerCandidates.filter((u) =>
                                u.loginid !== reviewerPickStep.assignee_loginid &&
                                !existingReviewerLoginids.includes(u.loginid) &&
                                !reviewerSelectedIds.includes(u.loginid)
                              );
                              return options.length === 0 ? (
                                <li className="assign-dropdown-empty">{t('approval.no_team_members')}</li>
                              ) : options.map((u) => (
                                <li
                                  key={u.loginid}
                                  className="assign-dropdown-item"
                                  onClick={() => {
                                    setReviewerSelectedIds((prev) => [...prev, u.loginid]);
                                    setReviewerDropdownOpen(false);
                                  }}
                                >
                                  <strong>{u.name}</strong>
                                  <span className="assign-dropdown-dept">{u.mail}</span>
                                </li>
                              ));
                            })()}
                          </ul>
                        )}
                      </div>
                      {needsReviewerPick && (
                        <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                          {t('approval.reviewer_required_hint')}
                        </span>
                      )}
                    </div>
                  )}
                  {(acsEditing || needsAcsCheck) && (
                    <button type="button" className="acs-hint-link" onClick={openAcsCheck}>
                      {t(acsEditing ? 'approval.acs_editing_hint'
                        : actableStep.agent === 'PV' ? 'approval.acs_required_hint_reviewer' : 'approval.acs_required_hint')}
                    </button>
                  )}
                  {isAcsStep && !acsEditing && !needsAcsCheck && !isAcsCheckDone(selected) && (
                    <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>{t('approval.acs_handed_hint')}</span>
                  )}
                  <button
                    className="btn btn-primary"
                    disabled={processing || needsReviewerPick || acsEditing || needsAcsCheck}
                    onClick={() => (masterActsByPick ? openMasterAct('agree') : triggerAgree(actableStep.agent))}
                  >
                    {t('approval.agree')}
                  </button>
                  <button
                    className="btn btn-danger"
                    disabled={processing}
                    onClick={() => (masterActsByPick ? openMasterAct('reject') : triggerReject(actableStep.agent))}
                  >
                    {t('approval.reject')}
                  </button>
                </>
              )}
              <button className="btn btn-secondary" onClick={() => setModalOpen(false)}>
                {t('common.close')}
              </button>
            </div>
          );
        })()}
      >
        {selected && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <StatusBadge status={selected.status} />

            {/* 중단 요청/확정 배너 */}
            {selected.pause_request && (
              <div className="pause-banner">
                <div style={{ fontSize: '1.2rem', lineHeight: 1.2 }} aria-hidden="true">⏸</div>
                <div style={{ flex: 1 }}>
                  <p className="pause-banner-title">
                    {selected.status === 'pause'
                      ? t('approval.pause_banner_paused')
                      : t('approval.pause_banner_requested', { name: selected.pause_request.requester_name })}
                  </p>
                  <p className="pause-banner-reason">“{selected.pause_request.reason}”</p>
                  {selected.pause_request.state === 'requested' ? (
                    <>
                      <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)', fontWeight: 700 }}>
                        {t('approval.pause_confirm_status')}
                      </div>
                      <div className="pause-confirm-track">
                        {(selected.approval_steps ?? [])
                          .filter((s) => selected.pause_request!.target_step_ids.includes(s.id))
                          .map((s) => {
                            const done = selected.pause_request!.confirmed_step_ids.includes(s.id);
                            const mine = !done && s.action === 'pending' && canConfirmPauseStep(currentUser, s);
                            const label = t(`approval.agent_${s.agent}` as any);
                            return (
                              <span key={s.id} className={`pause-cf ${done ? 'done' : mine ? 'mine' : ''}`}>
                                <span className="pause-cf-dot" aria-hidden="true" />
                                {label} · {done ? t('approval.pause_cf_done') : mine ? t('approval.pause_cf_mine') : t('approval.pause_cf_wait')}
                              </span>
                            );
                          })}
                      </div>
                    </>
                  ) : (
                    <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                      {t('approval.pause_resume_hint')}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* 철회 요청 배너 — 확인 현황과 '확정 시 삭제' 경고를 함께 보여준다 */}
            {selected.withdraw_request && (
              <div className="pause-banner withdraw-banner">
                <div style={{ fontSize: '1.2rem', lineHeight: 1.2 }} aria-hidden="true">🗑️</div>
                <div style={{ flex: 1 }}>
                  <p className="pause-banner-title">
                    {t('approval.withdraw_banner_requested', { name: selected.withdraw_request.requester_name })}
                  </p>
                  <p className="pause-banner-reason">“{selected.withdraw_request.reason}”</p>
                  <div style={{ fontSize: '0.78rem', fontWeight: 700, marginBottom: 6 }}>
                    ⚠️ {t('approval.withdraw_banner_warning')}
                  </div>
                  {(() => {
                    const needItems = getWithdrawNeedItems(selected, currentUser);
                    const itemsByZone = needItems.reduce<Record<number, WithdrawNeedItem[]>>((acc, item) => {
                      const zi = item.step.zone_index ?? NO_ZONE_INDEX;
                      acc[zi] = acc[zi] ?? [];
                      acc[zi].push(item);
                      return acc;
                    }, {});
                    const zoneIndexes = Object.keys(itemsByZone).map(Number).sort((a, b) => a - b);

                    const renderChip = (item: WithdrawNeedItem) => (
                      <span key={item.step.id} className={`pause-cf ${item.done ? 'done' : item.mine ? 'mine' : ''}`}>
                        <span className="pause-cf-dot" aria-hidden="true" />
                        {t(`approval.agent_${item.step.agent}` as any)} ·{' '}
                        {item.done ? t('approval.pause_cf_done') : item.mine ? t('approval.pause_cf_mine') : t('approval.pause_cf_wait')}
                      </span>
                    );

                    return (
                      <>
                        {/* claude 수정 (2026-11-09): 반려 문서는 '관여했던 팀 전원 확인' 기준으로 안내 */}
                        <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)', fontWeight: 700 }}>
                          {t(selected.status === 'rejected' ? 'approval.withdraw_confirm_status_rejected' : 'approval.withdraw_confirm_status')}
                        </div>
                        {zoneIndexes.map((zi) => (
                          <div className="zone-group" key={zi}>
                            {zi !== NO_ZONE_INDEX && (
                              <span className="zone-group-name">{t('approval.zone_label', { zone: zi + 1 })}</span>
                            )}
                            <div className="pause-confirm-track">{itemsByZone[zi].map(renderChip)}</div>
                          </div>
                        ))}
                      </>
                    );
                  })()}
                </div>
              </div>
            )}

            {/* 페이지 네비게이션 + 의뢰 상세 */}
            <PagedDetailView
              ref={pagedDetailViewRef}
              doc={selected}
              role={isTourMode ? 'MASTER' : (currentUser.role as UserRole)}
              pageIdx={pageIdx}
              setPageIdx={setPageIdx}
              canEditValidationSystem={canEditValidationSystem(selected)}
              onValidationSystemChange={handleValidationSystemChange}
              canEditPartialShot={canEditPartialShot(selected)}
              onPartialShotChange={handlePartialShotChange}
              reviewItems={buildReviewItemsProps(selected)}
              canUseJayerFilter={canUseLayerFilter(selected, 'J')}
              canUseOayerFilter={canUseLayerFilter(selected, 'O')}
              jayerLayerFilterSets={jayerLayerFilterSets}
              oayerLayerFilterSets={oayerLayerFilterSets}
              onOpenJayerFilterManage={() => setJayerFilterManageOpen(true)}
              onOpenOayerFilterManage={() => setOayerFilterManageOpen(true)}
              canUseJayerColorFilter={canUseLayerFilter(selected, 'J')}
              canUseOayerColorFilter={canUseLayerFilter(selected, 'O')}
              jayerColorFilterSets={jayerColorFilterSets}
              oayerColorFilterSets={oayerColorFilterSets}
              activeJayerColorFilterIds={activeJayerColorFilterIds}
              activeOayerColorFilterIds={activeOayerColorFilterIds}
              onToggleJayerColorFilter={(id) => toggleColorFilter('J', id)}
              onToggleOayerColorFilter={(id) => toggleColorFilter('O', id)}
              onOpenJayerColorFilterManage={() => setJayerColorFilterManageOpen(true)}
              onOpenOayerColorFilterManage={() => setOayerColorFilterManageOpen(true)}
              onResetJayerColorFilter={() => handleResetColorFilter('J')}
              onResetOayerColorFilter={() => handleResetColorFilter('O')}
              onOpenLayerDrift={isLayerDriftVisible(selected) ? () => openLayerDrift(selected) : undefined}
              acsCheck={buildAcsCheckControl(selected)}
            />
          </div>
        )}
      </Modal>

      {/* J-layer 공유 필터 관리 — TE_J/MASTER 전원이 같은 목록을 본다 */}
      <FilterManageModal
        isOpen={jayerFilterManageOpen}
        onClose={() => { setJayerFilterManageOpen(false); setJayerFilterNewDraft({ label: '', words: emptyDraftWords() }); }}
        title={t('request.jayer_filter_manage')}
        filterSets={jayerLayerFilterSets.map((fs) => ({ id: String(fs.id), label: fs.label, words: fs.words }))}
        newFilter={jayerFilterNewDraft}
        setNewFilter={setJayerFilterNewDraft}
        onAllDelete={() => setLayerFilterAllDeleteConfirm('J')}
        onRequestDelete={(fs) => setLayerFilterDeleteConfirm({ table: 'J', id: Number(fs.id), label: fs.label })}
        onAdd={(label, words) => requestSharedFilterSave('J', null, label, words)}
        onEdit={(filterId, label, words) => requestSharedFilterSave('J', Number(filterId), label, words)}
        notice={t('approval.layer_filter_manage_notice')}
      />

      {/* O-layer 공유 필터 관리 — TE_O/MASTER 전원이 같은 목록을 본다 */}
      <FilterManageModal
        isOpen={oayerFilterManageOpen}
        onClose={() => { setOayerFilterManageOpen(false); setOayerFilterNewDraft({ label: '', words: emptyDraftWords() }); }}
        title={t('request.oayer_filter_manage')}
        filterSets={oayerLayerFilterSets.map((fs) => ({ id: String(fs.id), label: fs.label, words: fs.words }))}
        newFilter={oayerFilterNewDraft}
        setNewFilter={setOayerFilterNewDraft}
        onAllDelete={() => setLayerFilterAllDeleteConfirm('O')}
        onRequestDelete={(fs) => setLayerFilterDeleteConfirm({ table: 'O', id: Number(fs.id), label: fs.label })}
        onAdd={(label, words) => requestSharedFilterSave('O', null, label, words)}
        onEdit={(filterId, label, words) => requestSharedFilterSave('O', Number(filterId), label, words)}
        notice={t('approval.layer_filter_manage_notice')}
      />

      <ConfirmModal
        isOpen={!!layerFilterDeleteConfirm}
        onClose={() => setLayerFilterDeleteConfirm(null)}
        onConfirm={confirmSharedFilterDelete}
        title={t('common.confirm')}
        message={t('request.filter_delete_confirm', { label: layerFilterDeleteConfirm?.label ?? '' })}
        confirmLabel={t('common.delete')}
        danger
        topLevel
      />

      <ConfirmModal
        isOpen={!!layerFilterAllDeleteConfirm}
        onClose={() => setLayerFilterAllDeleteConfirm(null)}
        onConfirm={confirmSharedFilterAllDelete}
        title={t('common.confirm')}
        message={t('request.filter_all_delete_confirm')}
        confirmLabel={t('common.delete')}
        danger
        topLevel
      />


      {/* J-layer 색상 적용 관리 — 개인별(localStorage), 데이터는 바꾸지 않고 표시 색만 관리 */}
      <ColorFilterManageModal
        isOpen={jayerColorFilterManageOpen}
        onClose={() => { setJayerColorFilterManageOpen(false); setJayerColorFilterNewDraft({ label: '', words: emptyColorDraftWords() }); }}
        title={t('request.jayer_color_filter_manage')}
        filterSets={jayerColorFilterSets}
        newFilter={jayerColorFilterNewDraft}
        setNewFilter={setJayerColorFilterNewDraft}
        onAllDelete={() => setColorFilterAllDeleteConfirm('J')}
        onRequestDelete={(fs) => setColorFilterDeleteConfirm({ table: 'J', id: fs.id, label: fs.label })}
        onAdd={(label, words) => addColorFilter('J', label, words)}
        onEdit={(filterId, label, words) => editColorFilter('J', filterId, label, words)}
      />

      {/* O-layer 색상 적용 관리 */}
      <ColorFilterManageModal
        isOpen={oayerColorFilterManageOpen}
        onClose={() => { setOayerColorFilterManageOpen(false); setOayerColorFilterNewDraft({ label: '', words: emptyColorDraftWords() }); }}
        title={t('request.oayer_color_filter_manage')}
        filterSets={oayerColorFilterSets}
        newFilter={oayerColorFilterNewDraft}
        setNewFilter={setOayerColorFilterNewDraft}
        onAllDelete={() => setColorFilterAllDeleteConfirm('O')}
        onRequestDelete={(fs) => setColorFilterDeleteConfirm({ table: 'O', id: fs.id, label: fs.label })}
        onAdd={(label, words) => addColorFilter('O', label, words)}
        onEdit={(filterId, label, words) => editColorFilter('O', filterId, label, words)}
      />

      <ConfirmModal
        isOpen={!!colorFilterDeleteConfirm}
        onClose={() => setColorFilterDeleteConfirm(null)}
        onConfirm={confirmColorFilterDelete}
        title={t('common.confirm')}
        message={t('request.filter_delete_confirm', { label: colorFilterDeleteConfirm?.label ?? '' })}
        confirmLabel={t('common.delete')}
        danger
        topLevel
      />

      <ConfirmModal
        isOpen={!!colorFilterAllDeleteConfirm}
        onClose={() => setColorFilterAllDeleteConfirm(null)}
        onConfirm={confirmColorFilterAllDelete}
        title={t('common.confirm')}
        message={t('request.filter_all_delete_confirm')}
        confirmLabel={t('common.delete')}
        danger
        topLevel
      />

      <ConfirmModal
        isOpen={!!colorFilterResetConfirm}
        onClose={() => setColorFilterResetConfirm(null)}
        onConfirm={confirmResetColorFilter}
        title={t('common.confirm')}
        message={t('request.color_filter_reset_confirm')}
        confirmLabel={t('approval.layer_filter_reset_btn')}
        topLevel
      />

      {/* claude 수정 (2026-11-27): 공유 필터 저장 전 미리보기 확인 — '적용'을 눌러야 저장·진행 중 문서 일괄 적용 */}
      {sharedFilterSaveConfirm && (
        <Modal
          isOpen
          onClose={cancelSharedFilterSave}
          title={t('approval.layer_filter_preview_title', { label: sharedFilterSaveConfirm.label })}
          size="md"
          hideFullscreen
          topLevel
          footer={
            <>
              <button className="btn btn-secondary" onClick={cancelSharedFilterSave} disabled={sharedFilterSaving}>
                {t('common.cancel')}
              </button>
              <button className="btn btn-primary" onClick={confirmSharedFilterSave} disabled={sharedFilterSaving}>
                {sharedFilterSaving ? t('common.loading') : t('approval.layer_filter_preview_confirm_btn')}
              </button>
            </>
          }
        >
          <p style={{ color: 'var(--text-secondary)', lineHeight: 1.7, marginBottom: 10 }}>
            {sharedFilterSaveConfirm.preview.document_count > 0
              ? t('approval.layer_filter_preview_message', {
                docs: sharedFilterSaveConfirm.preview.document_count,
                rows: sharedFilterSaveConfirm.preview.row_count,
              })
              : t('approval.layer_filter_preview_empty')}
          </p>
          {/* claude 수정 (2026-11-30): 의뢰서 행을 누르면 그 아래에 바뀌는 행(바뀌기 전 값)을 펼쳐 저장 전에 직접 확인한다(사용자 요청) */}
          {sharedFilterSaveConfirm.preview.documents.length > 0 && (
            <p style={{ color: 'var(--text-secondary)', fontSize: 12, marginBottom: 6 }}>
              {t('approval.layer_filter_preview_expand_hint')}
            </p>
          )}
          {sharedFilterSaveConfirm.preview.documents.length > 0 && (
            <div style={{ maxHeight: 360, overflowY: 'auto', border: '1px solid var(--border)', borderRadius: 6 }}>
              <table className="table" style={{ width: '100%', fontSize: 12 }}>
                <thead>
                  <tr>
                    <th>{t('approval.layer_filter_preview_col_title')}</th>
                    <th>{t('approval.layer_filter_preview_col_status')}</th>
                    <th style={{ textAlign: 'right' }}>{t('approval.layer_filter_preview_col_rows')}</th>
                  </tr>
                </thead>
                <tbody>
                  {sharedFilterSaveConfirm.preview.documents.map((d) => {
                    const expanded = sharedFilterPreviewExpanded.has(d.id);
                    const toggle = () => setSharedFilterPreviewExpanded((prev) => {
                      const next = new Set(prev);
                      if (next.has(d.id)) next.delete(d.id); else next.add(d.id);
                      return next;
                    });
                    return (
                      <React.Fragment key={d.id}>
                        <tr
                          onClick={toggle}
                          onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle(); } }}
                          tabIndex={0}
                          aria-expanded={expanded}
                          style={{ cursor: 'pointer' }}
                        >
                          <td>{expanded ? '▼' : '▶'} {d.title}</td>
                          <td><StatusBadge status={d.status} /></td>
                          <td style={{ textAlign: 'right' }}>{d.row_count}</td>
                        </tr>
                        {expanded && (
                          <tr>
                            <td colSpan={3} style={{ background: 'var(--bg-secondary)', padding: 6 }}>
                              <table className="table" style={{ width: '100%', fontSize: 11 }}>
                                <thead>
                                  <tr>
                                    <th style={{ textAlign: 'right' }}>{t('approval.layer_filter_preview_col_no')}</th>
                                    <th>{t('request.col_sp')}</th>
                                    <th>{t('request.col_sd')}</th>
                                    <th>{t('request.col_pp')}</th>
                                    <th>{t(sharedFilterSaveConfirm.table === 'J' ? 'request.col_st_j' : 'request.col_st_o')}</th>
                                    <th>{t('request.col_new_or_copy')}</th>
                                  </tr>
                                </thead>
                                <tbody>
                                  {d.rows.map((row) => (
                                    <tr key={row.no}>
                                      <td style={{ textAlign: 'right' }}>{row.no}</td>
                                      <td>{row.sp}</td>
                                      <td>{row.sd}</td>
                                      <td>{row.pp}</td>
                                      <td>{row.st}</td>
                                      <td>{row.new_or_copy}</td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Modal>
      )}

      {layerFilterErrorNotice && (
        <Modal
          isOpen
          onClose={() => setLayerFilterErrorNotice(null)}
          title={t('common.confirm')}
          size="sm"
          hideFullscreen
          topLevel
          footer={
            <button className="btn btn-secondary btn-sm" onClick={() => setLayerFilterErrorNotice(null)}>
              {t('common.close')}
            </button>
          }
        >
          <p style={{ color: 'var(--text-secondary)', lineHeight: 1.7 }}>{layerFilterErrorNotice}</p>
        </Modal>
      )}

      {/* claude 수정 (2026-11-09): '나만의 필터' 저장·관리 창 */}
      <SavePresetModal
        isOpen={presetSaveOpen}
        onClose={() => setPresetSaveOpen(false)}
        presets={filterPresets}
        summary={presetSummaryOf(currentPresetValues())}
        onSave={handleSaveFilterPreset}
      />
      <ManagePresetsModal
        isOpen={presetManageOpen}
        onClose={() => setPresetManageOpen(false)}
        presets={filterPresets}
        summaryOf={presetSummaryOf}
        canOverwrite={hasAnyPresetFilter(presetFilterState)}
        onRename={handleRenameFilterPreset}
        onOverwrite={handleOverwriteFilterPreset}
        onMove={handleMoveFilterPreset}
        onDelete={handleDeleteFilterPreset}
      />
      <MarkCategorySettingsModal
        isOpen={markSettingsOpen}
        onClose={() => setMarkSettingsOpen(false)}
        categories={markCategories}
        onCreate={handleCreateCategory}
        onRename={handleRenameCategoryLocal}
        onRenameCommit={handleRenameCategoryCommit}
        onRecolor={handleRecolorCategory}
        onDelete={handleDeleteCategory}
      />

      <ApprovalListExportModal
        isOpen={listExportOpen}
        onClose={() => setListExportOpen(false)}
        categories={markCategories}
      />

      <StepGuideTour
        isOpen={shareTourOpen}
        title={t('approval.title')}
        groups={shareTourGroups}
        onRestoreBase={restoreShareTourBase}
        onClose={() => setShareTourOpen(false)}
      />

      {/* 전체 가이드 데모: 제목을 실제로 클릭하는 모습을 보여주는 가짜 커서 */}
      {isTourMode && tourCursor && (
        <div className={`tour-jcursor${tourClicking ? ' clicking' : ''}`} style={{ transform: `translate(${tourCursor.x}px, ${tourCursor.y}px)` }}>
          {tourClicking && <span className="tour-jcursor-ripple" />}
          <svg width="22" height="22" viewBox="0 0 22 22">
            <path d="M2 2 L2 17 L6.2 13 L9 19 L11.4 18 L8.6 12 L14 12 Z" fill="#fff" stroke="#1a1a2e" strokeWidth="1.3" strokeLinejoin="round" />
          </svg>
        </div>
      )}
    </div>
  );
}
