import React, { useState, useEffect, useRef, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate, useLocation } from 'react-router-dom';
import { Trans, useTranslation } from 'react-i18next';
import { documentsAPI, linesAPI, formOptionsAPI, uploadImageAPI, guidesAPI, usersAPI, addressBooksAPI, userGroupsAPI, layerFilterSetsAPI, personalLayerFiltersAPI } from '../../api/client';
import { loadPersonalLayerFilters, toPersonalLayerSet } from '../../utils/personalLayerFilters';
import { useToast } from '../../components/Toast';
import { useIdleTimer } from '../../hooks/useIdleTimer';
import { useCellSelection } from '../../hooks/useCellSelection';
import { numberBoundaryMatch } from '../../utils/specMatch';
import { hasRichNoteContent } from '../../utils/richNote';
import Modal, { ConfirmModal } from '../../components/Modal';
import { useAuth } from '../../contexts/AuthContext';
import {
  CreateDocumentInput,
  DetailFormState,
  FlowChartRow,
  LayerStepOption,
  JayerRow,
  OayerRow,
  BbTableRow,
  HistorySnapshot,
  ExtraLayerSnapshotRow,
  RequestDocument,
  ExternalBbDataItem,
  PhotoStepOption,
  BbAutoFillRange,
  BbAutoFillAmbiguousRow,
  FilterSet,
  GuideFeatureKey,
  UserWithRole,
  AddressBook,
  UserGroup,
  TbvtlvNoteRow,
  ValidationSystemValue,
  MergePair,
  MergeRefMode,
  MergeRowInfo,
  MergeSnapshot,
  MergeTable,
  AdiCdStep,
  MapInfo,
  NumCheckConfig,
  NumCheckBaseline,
  LayerNpKeywords,
  LayerFilterSet,
  DuplicateDocument,
  plRoleFor,
  MASTER_EDIT_STATUSES,
} from '../../types';
import StepGuideTour from '../../components/StepGuideTour';
import { useStepGuideTour } from './useStepGuideTour';
import GuideSlidePanel from '../../components/GuideSlidePanel';
import {
  OPTION_LINE,
  CRegion,
  C_REGIONS,
  PRODC_MIDDLE_USED,
  PRODC_MIDDLE_UNUSED,
  ProdcScope,
  genId,
  makeRow,
  makeBbEntry,
  makeJayerRow,
  makeOayerRow,
  makeBbRow,
  INITIAL_DETAIL,
  INITIAL_FORM,
  DETAIL_REQUIRED,
  ONLY_MAP_PURPOSE,
  MAP_DELETE_EDIT_PURPOSE,
  OTHER_PURPOSE_LAB,
  MAP_TYPE_DELETE_REQ,
  isMapDeleteEditType,
  FLOW_LOCATION_DEPENDENT_FIELDS,
  FLOW_NOT_IN_LIST_MSG_KEY,
  FLOW_STEP_SEQ_FIELD,
  FLOW_STEP_ORDER_MSG_KEY,
  EA_NO_CHANGE,
  EA_HAS_CHANGE,
  isEaDefaultValue,
  eaDefaultValue,
  MAP_NO_CHANGE,
  MAP_HAS_CHANGE,
  MAP_TYPE_EXISTING,
  isMapRegisteredType,
  regionMapChangeDefault,
  PRODC_SCOPE_OPTIONS,
  inferProdcScope,
  JAYER_EDITABLE_COLS,
  isBbMirroredCol,
  OAYER_EDITABLE_COLS,
  LOADED_LOCK_COLS,
  isNocSpecial,
  ST_O,
  ST_X,
  isStO,
  isRowInactive,
  AUTO_CHANGE_FLASH_MS,
  AUTO_CHANGE_FLASH_CLASS,
  REF_DOC_BLOCK_SELECTOR,
  FIELD_ERROR_FLASH_CLASS,
  FIELD_ERROR_FLASH_MS,
  ERROR_FLASH_DELAY_MS,
  ERROR_SCROLL_TARGET_SELECTOR,
  ERROR_BOX_TBVTLV_NOTE,
  ERROR_BOX_POST_APPROVER,
  ERROR_BOX_SALES_AGREER,
  ERROR_BOX_ADI_CD_TARGET_DRAFT,
  errorBoxSelector,
  makeTourDetail,
  makeTourJayerRows,
  makeTourOayerRows,
  makeTourBbRows,
  makeTourBbExternalData,
  makeTourAdiCdBefore,
  makeTourAdiCdAfter,
  TOUR_MERGE_PURPOSE,
  TOUR_JAYER_PRODUCT,
  TOUR_JAYER_STEPS,
  TOUR_JAYER_ITEMS,
  VS_TARGET,
  VS_NONTARGET,
  VS_NA,
  VS_UNSELECTED,
  isMergePurposeSelected,
  MERGE_REF_MODE_ENABLED,
  isOverlayPurpose,
  MERGE_UNREGISTERED_ID,
  ADI_CD_CHANGE_PURPOSE,
  ADI_CD_TEMPLATE_ROWS,
  ADI_CD_MAX_ROWS,
  makeAdiCdStep,
  makeAdiCdTarget,
  mapInfoDefaults,
  MERGE_MANUAL_FIELDS,
  TITLE_DEFAULT_LABEL,
  APPROVAL_PATH,
  MAP_TYPE_NEW,
  INTER_YES,
  INTER_NO,
  NUM_CHECK_NONE,
  NUM_CHECK_APPLIES,
  NUM_CHECK_DETAIL_KEYS,
  NUM_CHECK_IMAGE_THRESHOLD_DEFAULT,
  NUM_CHECK_LOWER_THRESHOLD_DEFAULT,
  NUM_CHECK_MIN_IMAGES,
  NOC_BORROW,
  NOC_NEW,
  NOC_NOT_PROCEEDING,
  EMPTY_NP_KEYWORDS,
} from './constants';
import {
  formatUpdatedDate, shouldDisableRow, emptyDraftWords, findNocBorrowViolations, findNocBorrowItemIdViolations, findEmptyStNocViolations,
  requiresBbEntries, findBbEntryViolations, findStNocMismatchViolations, hasOayerTableErrors, errorRedirectStep, autoValidationSystem, computeLayerMerge, MergeStats, computeBeforeAfter,
  parseClipboardTable, decideAdiCdPaste, buildAdiCdRows, validateAdiCdRows, balanceAdiCdRows, AdiCdHeaderMatch,
  validateAdiCdTargets,
  titleDateFromTitle,
  deriveMergeKind, emptyMergePair, emptyMergeRowInfo, normalizeMergeSide, parseMergePasteRows, validateMergePairs, applyMergePaste,
  syncManualPairTable, checkManualPairsAgainstLayers, deriveAutoOtherPurpose, sameOtherPurpose,
  computeRefDocStTargets, isRefDocStApplied, findRefDocNocConflictPairIds,
  sourceCodeFromPartid, computeExpectedRequestPurpose, buildFlowStepTitlePart,
  resolveFlowStepSeq, findFlowStepOrderErrors, FlowStepOrderError,
  layeridFieldConsensus, soleParticipantByLayerid, soleStSyncRowByLayerid, stClearExtra, stChangeExtra, isNocEditable, nocOptionsForSt,
  stPastePatches, stPasteReactivatedIds,
  isInterAutoYesProcess, isNumericValue, sortRowsBySp, isNumCheckRequired, isNumCheckExcludedProcess, isNumCheckImageRequired,
  findAutoBorrowRowIds,
  findAutoNewRowIds,
  matchesNpKeyword, isNpRow, findNpKeywordRowIds,
  matchesSharedFilters, findSharedFilterRowIds,
} from './helpers';
import WizardIndicator from './components/WizardIndicator';
import FilterManageModal from './components/FilterManageModal';
import AdiCdColumnMapModal from './components/AdiCdColumnMapModal';
import Step1 from './components/Step1';
import { BaField, BaSide } from './components/BeforeAfterPanel';
import StepMap from './components/StepMap';
import { NumCheckPasteTarget } from './components/NumCheckImageUpload';
import Step2 from './components/Step2';
import Step3 from './components/Step3';
import Step4 from './components/Step4';
// claude 수정 (2026-12-10): 포피바라가 앱 전역으로 옮겨져 이 화면은 의뢰서 정보만 등록한다
import { PopybaraErrorEvent, usePopybaraControl, usePopybaraRequest } from '../../components/Popybara/PopybaraProvider';
import { useRoutePreview } from '../../components/Popybara/useRoutePreview';
import {
  buildPopybaraFormSnapshot,
  findPopybaraFormTargetElement,
  PopybaraFormTarget,
} from '../../components/Popybara/formSnapshot';

// bb 행의 bb_name(Ref.PART ID)을 "[라인] 제품" 형식으로 만든다(라인 없으면 제품만).
const formatBbName = (location: string, product: string): string =>
  location ? `[${location}] ${product}` : product;

// step 값으로 바코드 후보를 좁혀 item_id 자동값을 결정한다.
// 정확히 1개 매칭이면 그 label, 그 외(0개·2개+)면 '' (드롭다운에서 선택).
const autoMatchItemId = (
  row: { step: string },
  candidates: { label: string; spec: string }[],
): string => {
  const step = row.step?.trim();
  if (!step) return '';
  const matched = candidates.filter((c) => numberBoundaryMatch(c.spec, step));
  return matched.length === 1 ? matched[0].label : '';
};

// product_name 타이핑 시 바코드 후보 조회를 디바운스하는 지연(ms). Impala 백엔드 중복 호출 감소.
const BARCODE_DEBOUNCE_MS = 300;

// 작성 마법사 단계: 1 기본 정보 / 2 MAP 정보 / 3 J-ayer / 4 O-ayer / 5 Backbone
// claude 수정 (2026-12-01): '최신값 다시 불러오기'로 참조 요청서 확정이 풀리면 돌아갈 의뢰 상세 단계 번호
const STEP_DETAIL = 1;
const STEP_MAP_INFO = 2;
// claude 수정 (2026-11-12): 요청 기준 '차용' 자동 변경 관문이 걸리는 J-ayer·O-ayer 단계 번호
const STEP_JAYER = 3;
const STEP_OAYER = 4;
const STEP_LAST = 5;

// 상신 모달 크기 — 지정자·후결자·합의자·통보자를 한 화면에서 다루도록 기존(520px)의 2배로 넓혔다.
// 세로는 공용 `.modal-body { max-height: 82vh }` 안에서만 늘릴 수 있어 최소 높이로 지정한다.
const SUBMIT_MODAL_MAX_WIDTH = '1040px';
const SUBMIT_MODAL_MIN_BODY_HEIGHT = '62vh';
// 특이사항 입력칸 줄 수(기존 3줄 → 넓어진 모달에 맞춰 확대).
const SUBMIT_NOTE_ROWS = 10;

// 오늘 날짜를 <input type="date"> 가 쓰는 'YYYY-MM-DD' 로. toISOString 은 UTC 기준이라 쓰지 않는다.
const todayISO = (): string => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

// 전체 가이드 되감기(seek)용 투어 상태 스냅샷 — 프리뷰가 정주행 중 챕터별로 캡처해 두었다가
// 되감을 때 그대로 복원한다. (mappedJayerRowIds는 직렬화 위해 배열로 보관)
export interface TourSnapshot {
  step: number;
  detail: DetailFormState;
  jayerRows: JayerRow[];
  bbRows: BbTableRow[];
  oayerInfoTab: 'table' | 'info';
  showAutoFillPanel: boolean;
  bbAutoFillRanges: BbAutoFillRange[];
  stagedMappings: Record<string, ExternalBbDataItem>;
  mappedJayerRowIds: string[];
  activeBbTab: number;
  confirmOpen: boolean;
  submitNote: string;
  designees: { loginid: string; name: string }[];
}

// ===== Main Component =====
export default function RequestPage(): React.ReactElement {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const location = useLocation();
  const addToast = useToast();
  const { currentUser } = useAuth();

  // 반려 후 재상신 모드: location.state.editDocId 가 있을 때
  const editDocId: number | null = (location.state as any)?.editDocId ?? null;
  const isEditMode = !!editDocId;

  // 지정 PL 수정 후 상신 모드
  const peerReviewDocId: number | null = (location.state as any)?.peerReviewDocId ?? null;
  const isPeerReviewMode = !!peerReviewDocId;

  // 전체 가이드 투어 모드: /request?embed=tour (&step=N) — 샘플 값이 채워진 읽기 전용 미리보기
  const tourParams = new URLSearchParams(location.search);
  const isTourMode = tourParams.get('embed') === 'tour';
  const initialTourStep = Math.min(5, Math.max(1, parseInt(tourParams.get('step') || '1', 10) || 1));

  const [lineOptions, setLineOptions] = useState<string[]>(OPTION_LINE as unknown as string[]);
  const [processOptions, setProcessOptions] = useState<string[]>([]);
  const [productOptions, setProductOptions] = useState<string[]>([]);
  // 라인+조합법(고정) 범위의 제품 이름 전체 목록 — 조합법 변경 effect에서만 설정되고, 조리법
  // 기준 좁히기의 영향을 받지 않는다. 존재 검증(blur/validate)·입력칸 활성화 여부처럼 "이 제품이
  // 이 조합법 아래 실존하는가"를 판단하는 곳은 이 값을 써야 한다(위 productOptions는 조리법
  // 좁히기·타이핑 중 매칭 실패로 일시적으로 비거나 좁아질 수 있어 존재 검증에 부적합하다).
  const [productOptionsBroad, setProductOptionsBroad] = useState<string[]>([]);
  const [processIdOptions, setProcessIdOptions] = useState<string[]>([]);
  const [topProductOptions, setTopProductOptions] = useState<string[]>([]);
  const [middleProductOptions, setMiddleProductOptions] = useState<string[]>([]);
  const [bottomProductOptions, setBottomProductOptions] = useState<string[]>([]);
  // C가문 리전별 조합법 옵션 — 각 리전의 prodc_{region}_line 에 따라 로드된다.
  const [topProcessOptions, setTopProcessOptions] = useState<string[]>([]);
  const [middleProcessOptions, setMiddleProcessOptions] = useState<string[]>([]);
  const [bottomProcessOptions, setBottomProcessOptions] = useState<string[]>([]);

  // bb_entries 옵션 캐시는 위치(index)가 아니라 항목 id로 키한다(삭제 시 시프트 불필요).
  const [BbProductOptions, setBbProductOptions] = useState<Record<string, string[]>>({});
  const [BbProductidOptions, setBbProductidOptions] = useState<Record<string, string[]>>({});

  // flow_chart 옵션 캐시도 위치(index)가 아니라 행 id로 키한다(중간 행 삭제 시 시프트/깜빡임 방지 — R-12).
  const [FlowProductOptions, setFlowProductOptions] = useState<Record<string, string[]>>({});
  const [FlowProcessIdOptions, setFlowProcessIdOptions] = useState<Record<string, string[]>>({});
  // claude 수정 (2026-10-15): Step 목록은 layerid 와 stepseq 쌍(같은 layerid 가 stepseq 마다 한 항목)이다.
  const [FlowLayerIdOptions, setFlowLayerIdOptions] = useState<Record<string, LayerStepOption[]>>({});

  // ADI CD 변경 '동일 변경 적용 대상' — 표 안 행은 읽기 전용이고, 아직 표에 반영하지 않은
  // "입력 중인 값"만 이 draft 로 관리한다("추가" 버튼을 눌러야 표(adi_cd_extra_targets)로 옮겨간다).
  // 제품 이름·조리법 둘 다 라인+조합법(고정) 범위에서 서로를 좁히는 독립적인 옵션 상태를 쓴다
  // (위쪽 Step1 필드의 productOptions/processIdOptions 는 그 필드 자체의 조리법 선택으로 좁혀질
  // 수 있어 여기서 재사용하면 라인+조합법 전체가 아니게 될 수 있다 — 그래서 분리했다).
  const [adiCdTargetDraft, setAdiCdTargetDraft] = useState<{ partid_selection: string; process_id: string }>({
    partid_selection: '', process_id: '',
  });
  // claude 수정 (2026-12-02): '추가' 실패(미완성·중복) 문구 — 입력칸 아래 빨간 문구 + 테두리. 입력값을 바꾸거나 상신·이력 등록을 누르면 지운다.
  const [adiCdTargetDraftError, setAdiCdTargetDraftError] = useState('');
  const [adiCdTargetDraftProductOptions, setAdiCdTargetDraftProductOptions] = useState<string[]>([]);
  const [adiCdTargetDraftProcessIdOptions, setAdiCdTargetDraftProcessIdOptions] = useState<string[]>([]);

  const [step, setStep] = useState(isTourMode ? initialTourStep : 1);
  const [form] = useState<CreateDocumentInput>(INITIAL_FORM);
  const [detail, setDetail] = useState<DetailFormState>(isTourMode ? makeTourDetail() : INITIAL_DETAIL);
  const [jayerRows, setJayerRows] = useState<JayerRow[]>(isTourMode ? makeTourJayerRows() : []);
  // Validation System: 상신자가 토글을 직접 건드렸는지. true 면 J-layer 가 바뀌어도 값을 건드리지 않는다.
  // 세션 로컬 상태라 detail 에 넣지 않고 저장도 하지 않는다.
  const [vsManuallySet, setVsManuallySet] = useState(false);
  // J-layer 가 바뀌면 Validation System 판정 가능 여부를 다시 본다.
  // - 판정 키워드가 전부 사라지면 판정 자체가 성립하지 않으므로 수동 설정 이력과 무관하게
  //   '해당없음'으로 되돌린다 — 그러지 않으면 '비대상'만 남고 E 단계는 생기지 않는 불일치가 남는다.
  // - 키워드가 있으면 (2026-08) **자동 선택하지 않고 미선택으로 둔다.** 대상/비대상 판정은
  //   상신자가 직접 내려야 하며, 고르기 전에는 validate(3) 이 O-layer 단계로 넘어가지 못하게 막는다.
  useEffect(() => {
    const auto = autoValidationSystem(jayerRows);
    if (auto === VS_NA) {
      setVsManuallySet(false);
      setDetail((prev) => (prev.validation_system === VS_NA ? prev : { ...prev, validation_system: VS_NA }));
      return;
    }
    if (vsManuallySet) return;
    // 직접 고른 적이 없으면 미선택으로 되돌린다. 'NA' 로 잠겨 있던 문서가 키워드를 갖게 된
    // 경우도 여기서 미선택이 되어 상신자에게 선택을 요구한다.
    setDetail((prev) => (prev.validation_system === VS_UNSELECTED ? prev : { ...prev, validation_system: VS_UNSELECTED }));
  }, [jayerRows, vsManuallySet]);
  const [jayerBarcodeCache, setJayerBarcodeCache] = useState<Record<string, { label: string; spec: string }[]>>({});
  // 바코드 후보 조회 경합/부하 방지: 행별 요청 시퀀스 토큰(최신 요청만 반영) + 타이핑 디바운스 타이머
  const barcodeReqSeq = useRef<Record<string, number>>({});
  const barcodeDebounceTimers = useRef<Record<string, ReturnType<typeof setTimeout>>>({});
  // 옵션 조회(연쇄 선택) 경합 방지: 조회 키별 요청 시퀀스 토큰(최신 요청 응답만 반영)
  const optionReqSeq = useRef<Record<string, number>>({});
  // 뼈찜 외부데이터: (항목,값) 조합별 결과 캐시 + 직전 조회 process_id(토스트용)
  const bbExtCache = useRef<Record<string, PhotoStepOption[]>>({});
  const bbExtPrevPid = useRef<Record<string, string>>({});
  const [oayerRows, setOayerRows] = useState<OayerRow[]>(isTourMode ? makeTourOayerRows() : []);
  // claude 수정 (2026-11-12): '다음'·'상신' 때 요청 기준이 '차용'으로 자동 변경된 J/O 행 id — 그 칸을 강조한다(단계를 통과하면 비운다)
  const [autoBorrowJayerIds, setAutoBorrowJayerIds] = useState<Set<string>>(() => new Set());
  const [autoBorrowOayerIds, setAutoBorrowOayerIds] = useState<Set<string>>(() => new Set());
  // claude 수정 (2026-12-21): '다음'·'상신' 때 요청 기준이 '신규'로 자동 변경된 J/O 행 id — '차용'과 같이 그 칸을 강조한다
  const [autoNewJayerIds, setAutoNewJayerIds] = useState<Set<string>>(() => new Set());
  const [autoNewOayerIds, setAutoNewOayerIds] = useState<Set<string>>(() => new Set());
  const [bbRows, setBbRows] = useState<BbTableRow[]>(isTourMode ? makeTourBbRows() : []);
  const [bbExternalData, setBbExternalData] = useState<PhotoStepOption[][]>(isTourMode ? (makeTourBbExternalData() as PhotoStepOption[][]) : []);
  // 전체 가이드 J-ayer 데모: 실제 표 위에 떠 있는 가짜 커서 + Ctrl C/V 칩
  const [tourJCursor, setTourJCursor] = useState<{ x: number; y: number } | null>(null);
  const [tourJChip, setTourJChip] = useState<{ kind: 'copy' | 'paste'; x: number; y: number } | null>(null);
  // BB 적용 버튼을 커서로 '누르는' 순간의 클릭 애니메이션 표시 여부
  const [tourJClicking, setTourJClicking] = useState(false);
  // 가이드 BB 데모에서 최신 핸들러/상태를 stale-closure 없이 호출하기 위한 참조
  const tourRef = useRef<{
    jayerRows: JayerRow[];
    bbExternalData: PhotoStepOption[][];
    handleOpenAutoFillPanel: () => void;
    handleApplyAutoFill: () => void;
    handleStageMapping: (item: ExternalBbDataItem) => void;
    handleApplyMappings: () => void;
  } | null>(null);
  // 되감기(seek) 복원용 현재 투어 상태 스냅샷 참조
  const snapStateRef = useRef<TourSnapshot | null>(null);
  const [bbExternalLoading, setBbExternalLoading] = useState(false);
  const [activeBbTab, setActiveBbTab] = useState(0);
  const [selectedJayerRowId, setSelectedJayerRowId] = useState<string | null>(null);
  const [stagedMappings, setStagedMappings] = useState<Record<string, ExternalBbDataItem>>({});
  const [mappedJayerRowIds, setMappedJayerRowIds] = useState<Set<string>>(new Set());
  const [bbAutoFillRanges, setBbAutoFillRanges] = useState<BbAutoFillRange[]>([]);
  const [showAutoFillPanel, setShowAutoFillPanel] = useState(false);
  // 자동채움 매칭 후보가 2개 이상인 행들 — 확인 모달에서 사용자가 선택할 때까지 보류
  const [bbAutoFillAmbiguous, setBbAutoFillAmbiguous] = useState<BbAutoFillAmbiguousRow[]>([]);
  const [bbAutoFillAmbiguousChoices, setBbAutoFillAmbiguousChoices] = useState<Record<string, number | 'skip'>>({});
  // 애매하지 않아 바로 확정된 행 — 확인 모달에서 "적용" 시 선택 결과와 합쳐 함께 반영
  const [bbAutoFillPendingResolved, setBbAutoFillPendingResolved] = useState<BbTableRow[]>([]);
  const [bbSearchQueries, setBbSearchQueries] = useState<Record<string, string>>({});  // 탭(bb_entry id)별 검색어
  const [bbChecked, setBbChecked] = useState<Set<string>>(new Set());
  const [refDocId, setRefDocId] = useState<number | null>(null);
  const [refDocLabel, setRefDocLabel] = useState<string>('');
  const [refJayerRows, setRefJayerRows] = useState<JayerRow[]>([]);
  const [refOayerRows, setRefOayerRows] = useState<OayerRow[]>([]);
  const [mergeConfirmOpen, setMergeConfirmOpen] = useState(false);
  const [mergePreview, setMergePreview] = useState<{ jayer: MergeStats; oayer: MergeStats } | null>(null);
  // 재선택 롤백용 — Merge 로 3-way 재판정을 반영하기 '직전'의 J/O 표. 문서에도 저장해
  // 임시저장 후 재진입·재상신 이후에도 되돌릴 수 있다.
  const [mergeSnapshot, setMergeSnapshot] = useState<MergeSnapshot | null>(null);
  const [mergeReselectConfirm, setMergeReselectConfirm] = useState(false);
  // claude 수정 (2026-11-30): J/O '최신값 다시 불러오기' 확인 모달 — 대상 표(null=닫힘)
  const [reloadLatestConfirm, setReloadLatestConfirm] = useState<'jayer' | 'oayer' | null>(null);
  // claude 수정 (2026-12-01): 방금 '최신값 다시 불러오기'로 표를 바꿨는가 — 그 변화로 참조 요청서 확정이 풀리면
  // 토스트만 띄우지 않고 STEP1 참조 요청서 블록으로 이동해 빨간 깜빡임을 준다(다른 이유로 풀리면 기존대로 토스트만).
  const reloadReleasePendingRef = useRef(false);
  // 참조 요청서 있음/없음 전환 확인 — 확인해야 초기화와 함께 모드가 바뀐다(취소하면 아무것도 바뀌지 않는다).
  const [mergeModeConfirm, setMergeModeConfirm] = useState<MergeRefMode | null>(null);
  // BEFORE/AFTER 표에서 지금 선택한 행 id ('미등록'은 MERGE_UNREGISTERED_ID). 저장하지 않는 화면 상태.
  const [baSelBefore, setBaSelBefore] = useState<string | null>(null);
  const [baSelAfter, setBaSelAfter] = useState<string | null>(null);
  // 5개 값이 모두 같아 비교 표에서 제외한 건수(요약 표시 전용 — 저장하지 않는다)
  const [baSameCount, setBaSameCount] = useState(0);

  /**
   * 비교 결과·스냅샷·참조 문서 기록을 모두 지운다(J/O 표는 건드리지 않는다).
   * 조리법 변경·Merge 목적 전체 해제·재선택에서 공통으로 쓴다.
   * claude 수정 (2026-10-19): 기본 모드를 신규 문서 기본값(INITIAL_DETAIL)과 맞춘다 — '있음' 잠금 중에는 'none'.
   * claude 수정 (2026-10-20): '없음' 표 확정(merge_confirmed)도 함께 푼다 — 표가 비면 확정할 내용이 없다.
   */
  const clearMergeComparison = (nextMode: MergeRefMode = INITIAL_DETAIL.merge_ref_mode) => {
    setMergeSnapshot(null);
    setBaSelBefore(null);
    setBaSelAfter(null);
    setBaSameCount(0);
    setDetail((prev) => (
      prev.merge_ref_doc_id === null
        && !prev.merge_applied
        && !prev.merge_confirmed
        && prev.merge_ref_mode === nextMode
        && (prev.merge_pairs?.length ?? 0) === 0
        && (prev.merge_unmatched_before?.length ?? 0) === 0
        && (prev.merge_unmatched_after?.length ?? 0) === 0
        ? prev   // 이미 비어 있으면 새 객체를 만들지 않는다(불필요한 리렌더 방지)
        : {
          ...prev,
          merge_ref_doc_id: null,
          merge_ref_doc_label: '',
          merge_ref_mode: nextMode,
          merge_applied: false,
          merge_confirmed: false,
          merge_pairs: [],
          merge_unmatched_before: [],
          merge_unmatched_after: [],
        }
    ));
  };
  const [deleteConfirm, setDeleteConfirm] = useState<{ message: string; onConfirm: () => void } | null>(null);
  const [mapTypeChangeConfirm, setMapTypeChangeConfirm] = useState<{ targetType: string } | null>(null);
  // Only MAP / MAP 삭제 진입·이탈 확인 모달 — 전환 대상 목적을 함께 들고 있는다.
  const [onlyMapConfirm, setOnlyMapConfirm] = useState<{ targetPurpose: string } | null>(null);
  // claude 수정 (2026-10-15): 'Overlay만 변경' 단독 선택 확인 모달 — 누른 항목과 해제될 기존 항목
  const [overlayExclusiveConfirm, setOverlayExclusiveConfirm] = useState<{ clicked: string; conflicts: string[] } | null>(null);
  // ADI CD 변경(기타 목적) — 변경전/변경후 스텝 표
  const [adiCdMapModal, setAdiCdMapModal] = useState<{ side: 'before' | 'after'; grid: string[][]; header: AdiCdHeaderMatch | null; startIndex: number } | null>(null);
  const [adiCdPendingApply, setAdiCdPendingApply] = useState<{ side: 'before' | 'after'; rows: AdiCdStep[]; startIndex: number } | null>(null); // 붙여넣기 범위에 값이 있을 때 겹쳐쓰기 확인
  const [adiCdRemoveConfirm, setAdiCdRemoveConfirm] = useState<{ index: number } | null>(null); // 행 삭제 시 반대쪽에 값이 있을 때 확인
  const [errors, setErrors] = useState<Partial<Record<string, string>>>({});
  const [saving, setSaving] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  // 편집/지정PL 로드 실패 여부. 로드 실패 시 빈 폼으로 기존 문서를 덮어쓰는 것을 막는다(R-10).
  const [loadError, setLoadError] = useState(false);
  // 임시저장/자동저장/상신이 동시에 create()를 호출해 의뢰서가 중복 생성되는 race 방지 가드
  const isPersistingRef = useRef(false);
  // claude 수정 (2026-11-22): 20분 무조작 자동저장 안내를 토스트 대신 화면 가운데 모달로 보여준다
  const [autoSaveNoticeOpen, setAutoSaveNoticeOpen] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  // claude 수정 (2026-10-28): 일반 목적 상신 시 J/O 표가 0행이면 실제 0건이 맞는지 확인받는다 — 비어 있는 표 이름 목록(null=닫힘)
  const [joEmptyConfirm, setJoEmptyConfirm] = useState<string[] | null>(null);
  // claude 수정 (2026-11-04): 중복 상신 차단 — 같은 라인·제품·process_id 의 반려/진행 중 요청서(null=모달 닫힘)
  const [duplicateDoc, setDuplicateDoc] = useState<DuplicateDocument | null>(null);
  const [submitNote, setSubmitNote] = useState('');
  const [savedId, setSavedId] = useState<number | null>(editDocId ?? peerReviewDocId);
  // 편집 대상 문서의 상태 — 'pause' 이면 상신 대신 '재개'(resume) 로 동작한다.
  const [editDocStatus, setEditDocStatus] = useState<string | null>(null);
  // claude 수정 (2026-12-21): MASTER 결재 유지 수정 모드 — 결재 현황 '✏️ 수정 (결재 유지)'로 들어온 진행 중·중단 문서.
  // 상신·재상신·재개 없이 내용만 저장한다(결재 단계·경로는 그대로). 이 모드에서는 중단 문서도 재개 모드가 아니다.
  const isMasterEditMode = isEditMode && currentUser.role === 'MASTER'
    && !!(location.state as { masterEdit?: boolean } | null)?.masterEdit
    && MASTER_EDIT_STATUSES.some((st) => st === editDocStatus);
  const isResumeMode = editDocStatus === 'pause' && !isMasterEditMode;
  // MASTER 수정 저장 확인 창
  const [masterEditConfirmOpen, setMasterEditConfirmOpen] = useState(false);
  // claude 수정 (2026-12-21): 불러온 문서에서 저장 때 그대로 남길 값 — 상신 의견(reference_materials)과 제목 끝 상신일(YYYY-MM-DD).
  // 상신 의견은 임시저장·자동저장·MASTER 결재 유지 저장 모두 지우지 않는다(상신 때만 새 의견으로 바뀐다).
  // 제목 상신일은 MASTER 결재 유지 저장만 그대로 둔다(임시저장·자동저장은 종전대로 오늘 날짜).
  const loadedKeepRef = useRef<{ note: string; titleDate?: string }>({ note: '' });
  // R(+RV) 합의 완료 후 중단된 문서 — StepMap(MAP 정보)을 read-only로 막는다(서버가 계산해 내려줌, 2026-09).
  const [mapInfoLocked, setMapInfoLocked] = useState(false);
  // claude 수정 (2026-11-30): R 이 마지막으로 합의한 회차의 숫자 확인 값(서버 num_check_baseline) — 숫자 확인 칸 잠금 기준
  const [numCheckBaseline, setNumCheckBaseline] = useState<NumCheckBaseline | null>(null);
  // 편집 대상 문서의 지역(국내/해외). 결재선 후보(지정 PL·통보자)를 어느 역할로 부를지 정한다.
  // 새 의뢰서는 아직 문서가 없으므로 작성자 역할로 판정한다 — 공유 그룹 멤버가 남의 임시저장을
  // 대신 상신할 때 로그인 역할로 판단하면 지역이 어긋나 서버 검증(400)에 걸리므로,
  // 편집 모드에서는 **문서 값**(doc.is_overseas)을 우선한다.
  // state 가 아니라 ref 인 이유: 이 값은 상신 모달을 여는 **클릭 핸들러에서만** 읽고 화면에
  // 그리지 않는다(originalRequesterRef 와 같은 성격). state 로 두면 편집 문서 로드 때
  // 불필요한 리렌더가 한 번 더 생긴다.
  const editDocIsOverseasRef = useRef<boolean | null>(null);
  const plCandidateRole = () => plRoleFor(editDocIsOverseasRef.current ?? currentUser.role === 'PL_GL');

  // 이력 바로 등록 (MASTER 전용) — 결재 경로를 타지 않고 상신일·결재 완료일을 직접 지정한다.
  const [directHistoryOpen, setDirectHistoryOpen] = useState(false);
  const [directSubmittedAt, setDirectSubmittedAt] = useState(todayISO());
  const [directApprovedAt, setDirectApprovedAt] = useState(todayISO());
  const [directHistoryError, setDirectHistoryError] = useState('');
  // 노출 조건: MASTER + 아직 결재선이 없는 문서(신규 작성·임시저장 재진입).
  // 반려 재상신·지정 PL 수정·재개는 이미 결재가 진행된 문서라 대상이 아니다.
  const canDirectHistory =
    currentUser.role === 'MASTER' && !isPeerReviewMode &&
    (editDocStatus === null || editDocStatus === 'draft');

  // 동료 PL 지정 (상신 모달) — 다중 지정(전원 합의)
  const [designees, setDesignees] = useState<{ loginid: string; name: string }[]>([]);
  const [designeeSearchQuery, setDesigneeSearchQuery] = useState('');
  const [designeeDropdownOpen, setDesigneeDropdownOpen] = useState(false);
  const [plUserOptions, setPlUserOptions] = useState<UserWithRole[]>([]);
  const designeeContainerRef = useRef<HTMLDivElement>(null);
  const [designeeError, setDesigneeError] = useState('');
  // claude 수정 (2026-12-02): 상신 모달 후결자·영업/기술지원 합의자 미지정 문구 — 토스트만 뜨던 것을 칸 아래 빨간 문구로도 보여 준다
  const [postApproverError, setPostApproverError] = useState('');
  const [salesAgreerError, setSalesAgreerError] = useState('');
  const designeeInputRef = useRef<HTMLInputElement>(null);

  // C가문(only_prodc=YES) 추가 후결자 — 상신 모달에서 PL 중 지정(고정 후결자 1명은 서버가 항상 포함)
  const [postApprovers, setPostApprovers] = useState<{ loginid: string; name: string }[]>([]);
  // claude 수정 (2026-12-10): 포피바라 — 숨김 상태(전역, 브라우저 기억)와 검증 오류 알림. 가이드 투어 미리보기에서는 등록하지 않는다.
  const { hidden: popyHidden } = usePopybaraControl();
  const [popyErrorEvent, setPopyErrorEvent] = useState<PopybaraErrorEvent | null>(null);
  const [postApproverSearch, setPostApproverSearch] = useState('');
  const [postApproverDropdownOpen, setPostApproverDropdownOpen] = useState(false);
  const [postApproverDropdownRect, setPostApproverDropdownRect] = useState<{ top: number; left: number; width: number } | null>(null);
  const postApproverInputRef = useRef<HTMLInputElement>(null);
  const postApproverContainerRef = useRef<HTMLDivElement>(null);

  // 영업/기술지원 합의자 — PL 검토와 병렬인 결재 단계. 상신 모달에서 PL 중 지정한다.
  // 예외 구역 값을 기본값과 다르게 바꾼 의뢰서는 지정(또는 미지정 사유)이 필수다.
  const [salesAgreers, setSalesAgreers] = useState<{ loginid: string; name: string }[]>([]);
  const [salesAgreerSearch, setSalesAgreerSearch] = useState('');
  const [salesAgreerDropdownOpen, setSalesAgreerDropdownOpen] = useState(false);
  const [salesAgreerDropdownRect, setSalesAgreerDropdownRect] = useState<{ top: number; left: number; width: number } | null>(null);
  const salesAgreerInputRef = useRef<HTMLInputElement>(null);
  const salesAgreerContainerRef = useRef<HTMLDivElement>(null);
  // '지정하지 않음' 사유 — 합의자가 필수인데 아무도 지정하지 않을 때 입력한다.
  const [salesAgreerNoneReason, setSalesAgreerNoneReason] = useState('');
  // 합의자 검색/지정 UI 와 '없음' 사유 입력은 상호 배타적이다 — 이 토글로 어느 쪽을 보여줄지 정한다.
  const [salesAgreerNone, setSalesAgreerNone] = useState(false);
  const [dropdownRect, setDropdownRect] = useState<{ top: number; left: number; width: number } | null>(null);

  // 통보자 다중 지정 (상신 모달) — 결재 권한 없이 상신·결재완료 메일만 받는 인원
  const [notifierUserOptions, setNotifierUserOptions] = useState<UserWithRole[]>([]);
  const [notifierSearchQuery, setNotifierSearchQuery] = useState('');
  const [notifierDropdownOpen, setNotifierDropdownOpen] = useState(false);
  const [notifierDropdownRect, setNotifierDropdownRect] = useState<{ top: number; left: number; width: number } | null>(null);
  const notifierInputRef = useRef<HTMLInputElement>(null);
  const notifierContainerRef = useRef<HTMLDivElement>(null);

  // 주소록(통보처 프리셋) — 상신 모달에서 통보처를 세트로 저장/불러오기
  const [addressBooks, setAddressBooks] = useState<AddressBook[]>([]);
  const [abLoadOpen, setAbLoadOpen] = useState(false);
  const [abSaveOpen, setAbSaveOpen] = useState(false);
  const [abSaveMode, setAbSaveMode] = useState<'new' | number>('new'); // 'new' 또는 덮어쓸 기존 주소록 id
  const [abSaveNewName, setAbSaveNewName] = useState('');
  const [abConfirm, setAbConfirm] = useState<{ message: string; onConfirm: () => void } | null>(null);
  // 통보처 불러오기 — 검색 입력 + 포털 드롭다운(주소록 이름 필터)
  const [abLoadQuery, setAbLoadQuery] = useState('');
  const [abLoadRect, setAbLoadRect] = useState<{ top: number; left: number; width: number } | null>(null);
  const abLoadInputRef = useRef<HTMLInputElement>(null);
  // 나만의 그룹 — 상신 모달에서 그룹 멤버 전원을 통보처에 한 번에 '추가'
  const [userGroups, setUserGroups] = useState<UserGroup[]>([]);
  const [groupLoadOpen, setGroupLoadOpen] = useState(false);
  const [groupLoadQuery, setGroupLoadQuery] = useState('');
  const [groupLoadRect, setGroupLoadRect] = useState<{ top: number; left: number; width: number } | null>(null);
  const groupLoadInputRef = useRef<HTMLInputElement>(null);
  const prevParsedRef = useRef<{
    detail: DetailFormState;
    jayerRows: JayerRow[];
    oayerRows: OayerRow[];
    bbRows: BbTableRow[];
    history: HistorySnapshot[];
    // claude 수정 (2026-10-28): 불러온 시점의 XXXXXX 상신 스냅샷 — 재상신 시 직전 회차 이력(extraRows)으로 쌓는다
    extraRows: ExtraLayerSnapshotRow[];
  } | null>(null);
  // 편집/지정PL 모드에서 불러온 원본 의뢰자 — 수정/재상신 시에도 최초 작성자로 고정
  const originalRequesterRef = useRef<{ name: string; email: string; department: string } | null>(null);
  // 투어 모드에선 시드한 값이 라인/조합법 변경 reset 효과로 지워지지 않도록 로드 가드를 켠 채 시작
  const isLoadingEditRef = useRef(isTourMode);
  // claude 수정 (2026-10-15): 조합법 기준 단어 → StepMap 3번(inter) YES 고정 기능의 상태
  // 3번이 조합법 기준 단어로 YES 고정됐는가 — true 면 StepMap 3번 드롭다운을 잠근다.
  const [interAutoLocked, setInterAutoLocked] = useState(false);
  // 사용자가 조합법 또는 MAP 목적을 직접 바꿨는가 — 저장 문서를 다시 열었을 때는 저장값을 그대로
  // 두고, 사용자가 이 둘 중 하나를 바꾼 뒤부터 자동 YES 를 적용한다.
  const interAutoArmedRef = useRef(false);
  // claude 수정 (2026-11-10): '숫자 확인 필수' — 첨부 사진 뒤에 사용자가 '사진 추가'로 늘린 빈 붙여넣기 칸 수(저장하지 않는 화면 상태)
  const [numCheckExtraSlots, setNumCheckExtraSlots] = useState(0);
  // claude 수정 (2026-11-11): '숫자 확인 필수' 드롭다운 기준값 2개(이상/이하) — .env 를 API 로 읽는다(조회 전·실패 시 기본값 13/9)
  const [numCheckConfig, setNumCheckConfig] = useState<NumCheckConfig>({
    image_threshold: NUM_CHECK_IMAGE_THRESHOLD_DEFAULT,
    lower_threshold: NUM_CHECK_LOWER_THRESHOLD_DEFAULT,
    excluded_processes: [],
  });
  // claude 수정 (2026-11-10): 불러온 문서가 '숫자 확인 필수' 도입 전 문서(저장본에 num_check 키 없음)인가 —
  // 참이면 PPPP 판정·자동 전환·필수 검증을 하지 않고, 저장 시 num_check 키들을 보내지 않아 계속 기존 문서로 남긴다.
  const [numCheckLegacy, setNumCheckLegacy] = useState(false);
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const cfg = await formOptionsAPI.getNumCheckConfig();
        if (cancelled) return;
        setNumCheckConfig((prev) => ({
          image_threshold: Number.isFinite(cfg.image_threshold) ? cfg.image_threshold : prev.image_threshold,
          lower_threshold: Number.isFinite(cfg.lower_threshold) ? cfg.lower_threshold : prev.lower_threshold,
          excluded_processes: Array.isArray(cfg.excluded_processes) ? cfg.excluded_processes : prev.excluded_processes,
        }));
      } catch {
        // 조회 실패 시 기본값(13/9)을 그대로 쓴다 — 백엔드 기본값과 같다. 제외 조합법도 빈 목록이라 숫자 확인을 유지한다
      }
    })();
    return () => { cancelled = true; };
  }, []);
  // claude 수정 (2026-11-16): J/O-ayer '자동 미진행' 키워드(.env) — SD·PP 가 키워드를 포함한 행은 '다음'·'상신' 때
  // ST X + 요청 기준 미진행으로 바꾸고 ST·요청 기준을 잠근다. MASTER(사용자 결정)·가이드 투어 미리보기는 예외다.
  const [npKeywords, setNpKeywords] = useState<LayerNpKeywords>(EMPTY_NP_KEYWORDS);
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const words = await formOptionsAPI.getLayerNpKeywords();
        if (cancelled) return;
        setNpKeywords({
          jayer: { sd: words.jayer?.sd ?? [], pp: words.jayer?.pp ?? [] },
          oayer: { sd: words.oayer?.sd ?? [], pp: words.oayer?.pp ?? [] },
        });
      } catch {
        // 조회 실패 시 자동 변경을 하지 않는다 — 서버 상신 검증이 키워드 행을 그대로 막는다
      }
    })();
    return () => { cancelled = true; };
  }, []);
  const npKeywordExempt = currentUser.role === 'MASTER' || isTourMode;
  /** 키워드로 X·미진행이 된 행인가 — 참이면 ST·요청 기준 칸을 바꿀 수 없다(MASTER·투어 제외) */
  const isNpLocked = (table: 'jayer' | 'oayer', row: { sd: string; pp: string; st: string; new_or_copy: string }): boolean =>
    !npKeywordExempt && isNpRow(row) && matchesNpKeyword(row, npKeywords[table]);
  // claude 수정 (2026-11-27): J/O 공유 필터(결재 현황 '필터 관리'에서 TE_J/TE_O/MASTER 가 관리) 자동 적용 —
  // 매칭 행은 '다음'·'상신' 때 ST X + 요청 기준 미진행으로 바꾸고 둘 다 잠근다('자동 미진행'과 같은 결과 — 사용자 결정).
  // 예외(MASTER·가이드 투어)도 '자동 미진행'과 같다.
  const [sharedFilterSets, setSharedFilterSets] = useState<{ jayer: LayerFilterSet[]; oayer: LayerFilterSet[] }>({ jayer: [], oayer: [] });
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [jayer, oayer] = await Promise.all([layerFilterSetsAPI.list('J'), layerFilterSetsAPI.list('O')]);
        if (!cancelled) setSharedFilterSets({ jayer, oayer });
      } catch {
        // 조회 실패 시 자동 적용을 못 한다 — 알리고, 서버 상신 검증이 미적용 행을 그대로 막는다
        if (!cancelled) addToast(t('request.toast_shared_filter_load_error'), 'warning');
      }
    })();
    return () => { cancelled = true; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  /** 공유 필터로 X·미진행이 된 행인가 — 참이면 ST·요청 기준 칸을 바꿀 수 없다(MASTER·투어 제외) */
  const isSharedFilterLocked = (table: 'jayer' | 'oayer', row: { sp: string; sd: string; pp: string; st: string; new_or_copy: string }): boolean =>
    !npKeywordExempt && isNpRow(row) && matchesSharedFilters(row, sharedFilterSets[table]);
  // 직전 판정 결과 — 기준에 해당하다가 해당하지 않게 된 순간에만 NO 로 되돌리기 위해 쓴다.
  const interAutoMatchedRef = useRef(false);
  // 자동 MAP 매칭이 source_line 을 세팅한 직후 1틱 — "원본 위치 변경 → 원본 제품 초기화" 효과가
  // 방금 채운 source_partid 를 지우지 않도록 이번 한 번만 건너뛰게 하는 플래그.
  const autoMapMatchRef = useRef(false);
  // 자동 MAP 매칭이 마지막으로 판별한 Step1 키(라인 + 제품 이름) — 라인/제품이 실제로 바뀐 경우와
  // 요청 목적만 바뀐 경우를 구분한다. 초기값은 첫 렌더의 값이라 마운트 직후엔 '바뀜'으로 보지 않는다.
  const lastAutoMatchKeyRef = useRef(`${INITIAL_DETAIL.line}\n${INITIAL_DETAIL.partid_selection}`);

  const [approvedDocs, setApprovedDocs] = useState<RequestDocument[]>([]);
  const [sourcePartIdOptions, setSourcePartIdOptions] = useState<string[]>([]);
  // 원본 위치+원본 제품 참고 정보(AAA1~3, CLONE/EXISTING 작성 화면 참고용 — 상신 데이터에는 포함 안 함)
  const [mapInfo, setMapInfo] = useState<MapInfo | null>(null);
  const [mapInfoLoading, setMapInfoLoading] = useState(false);

  const [jayerFilterSets, setJayerFilterSets] = useState<FilterSet[]>([]);
  const [oayerFilterSets, setOayerFilterSets] = useState<FilterSet[]>([]);
  const [jayerFilterModalOpen, setJayerFilterModalOpen] = useState(false);
  const [oayerFilterModalOpen, setOayerFilterModalOpen] = useState(false);
  const [jayerNewFilter, setJayerNewFilter] = useState<{ label: string; words: { sp: string[]; sd: string[]; pp: string[] } }>({ label: '', words: emptyDraftWords() });
  const [oayerNewFilter, setOayerNewFilter] = useState<{ label: string; words: { sp: string[]; sd: string[]; pp: string[] } }>({ label: '', words: emptyDraftWords() });
  const [productionDate, setProductionDate] = useState<string>('');
  // 제품 해당 위치 전환 확인 모달(전환하면 지워질 입력이 있을 때만 값이 들어간다)
  const [prodcScopeConfirm, setProdcScopeConfirm] = useState<ProdcScope | null>(null);
  const [finalGds, setFinalGds] = useState<string>('');
  const [oayerInfoTab, setOayerInfoTab] = useState<'table' | 'info'>('table');
  const [tbvtlvSdsSelected, setTbvtlvSdsSelected] = useState<string[]>([]);
  const [tbvtlvNoteRows, setTbvtlvNoteRows] = useState<TbvtlvNoteRow[]>([{ id: genId(), x: '', y: '', used: 'O' }]);
  // claude 수정 (2026-12-01): O팀 요청 — 작성 중인 비고 표의 TARGET(SD 묶음당 값 하나, '+ 추가' 때 항목에 담긴다)
  const [tbvtlvTarget, setTbvtlvTarget] = useState('');
  const [tbvtlvWarnModal, setTbvtlvWarnModal] = useState(false);
  const [bbResetConfirm, setBbResetConfirm] = useState(false);
  const [specialCareConfirm, setSpecialCareConfirm] = useState(false);
  // claude 수정 (2026-10-20): STEP1 '다음' 시 참조 요청서 '없음' 표 미확정 확인 모달
  const [refDocConfirmOpen, setRefDocConfirmOpen] = useState(false);
  // STEP4(O-layer)→STEP5(Backbone) 전환 관문 — Jayer/Oayer '요청 기준'으로 계산한 요청 목적이
  // 현재 값과 다를 때, 계산된 값을 담아 모달을 띄운다. null 이면 닫힘.
  const [purposeMismatchConfirm, setPurposeMismatchConfirm] = useState<string | null>(null);
  // 관문 모달(특이사항·TBV/TLV·요청 목적 확인)이 뜬 시점의 최종 목적지 단계. 탭으로 여러 단계를
  // 건너뛰는 도중 모달이 뜨면 '계속 진행' 후 원래 목적지까지 이어서 가야 하므로 보관한다.
  const [pendingStepTarget, setPendingStepTarget] = useState<number | null>(null);
  // 이번 이동에서 사용자가 이미 확인한 관문. 한 번에 여러 단계를 건너뛰면 step1·step4 관문이
  // 연달아 뜰 수 있는데, 확인 기록이 없으면 두 모달이 서로를 다시 띄워 무한 반복된다.
  const ackedStepGatesRef = useRef<{ specialCare: boolean; tbvtlv: boolean; purposeMismatch: boolean }>({
    specialCare: false, tbvtlv: false, purposeMismatch: false,
  });
  const [filterDeleteConfirm, setFilterDeleteConfirm] = useState<{
    type: 'jayer' | 'oayer';
    filterId: string;
    label: string;
  } | null>(null);
  const [filterAllDeleteConfirm, setFilterAllDeleteConfirm] = useState<'jayer' | 'oayer' | null>(null);
  const [featureGuideKeys, setFeatureGuideKeys] = useState<Set<string>>(new Set());
  const [slidePanel, setSlidePanel] = useState<{ open: boolean; featureKey: GuideFeatureKey; title: string }>({
    open: false, featureKey: 'step1_line_process', title: ''
  });

  // 연쇄 선택 옵션 조회 공용 헬퍼.
  // - matchedOrLoading: 값이 부모 옵션에 "정확히" 존재할 때만 조회(편집/투어 로드 중엔 우회).
  // - fetchOptions: 키별 시퀀스 토큰으로 stale 응답을 버리고 최신 요청 결과만 반영.
  const matchedOrLoading = (opts: string[], value: string): boolean =>
    isLoadingEditRef.current || (!!value && opts.includes(value));
  // claude 수정 (2026-10-15): 흐름도 Step 목록({layerid, stepseq})도 같은 헬퍼로 조회하도록 항목 타입을 제네릭으로 바꿨다.
  const fetchOptions = <T,>(key: string, fetcher: () => Promise<T[]>, apply: (opts: T[]) => void) => {
    const seq = (optionReqSeq.current[key] ?? 0) + 1;
    optionReqSeq.current[key] = seq;
    fetcher()
      .then((opts) => { if (optionReqSeq.current[key] === seq) apply(opts); })
      .catch(() => { if (optionReqSeq.current[key] === seq) apply([]); });
  };
  // 제품이름 옵션 ↔ 조리법 옵션은 서로를 좁히는 두 effect 가 있어(아래), 내용이 같은데도
  // 매번 새 배열 참조로 setState 하면 두 effect 가 서로를 계속 재트리거해 무한 루프가 될 수 있다.
  // 내용이 같으면 이전 참조를 그대로 반환해 React 가 리렌더를 건너뛰게(=effect 재실행 중단) 한다.
  const sameStrArray = (a: string[], b: string[]): boolean =>
    a.length === b.length && a.every((v, i) => v === b[i]);
  const setProductOptionsStable = (opts: string[]) =>
    setProductOptions((prev) => (sameStrArray(prev, opts) ? prev : opts));
  const setProductOptionsBroadStable = (opts: string[]) =>
    setProductOptionsBroad((prev) => (sameStrArray(prev, opts) ? prev : opts));
  const setProcessIdOptionsStable = (opts: string[]) =>
    setProcessIdOptions((prev) => (sameStrArray(prev, opts) ? prev : opts));
  // ADI CD 변경 '동일 변경 적용 대상' draft 전용 — 같은 되먹임 루프 방지가 필요하다.
  const setAdiCdTargetDraftProductOptionsStable = (opts: string[]) =>
    setAdiCdTargetDraftProductOptions((prev) => (sameStrArray(prev, opts) ? prev : opts));
  const setAdiCdTargetDraftProcessIdOptionsStable = (opts: string[]) =>
    setAdiCdTargetDraftProcessIdOptions((prev) => (sameStrArray(prev, opts) ? prev : opts));

  useEffect(() => {
    linesAPI.list()
      .then((lines) => { if (lines.length > 0) setLineOptions(lines.map((l) => l.name)); })
      .catch(() => { /* 폴백 유지 */ });

    // 승인된 문서 목록 로드
    documentsAPI.getApproved()
      .then((r) => {
        setApprovedDocs(r.data);
      })
      .catch(console.error);

    // claude 수정 (2026-11-28): 개인 필터를 localStorage 대신 서버에서 불러온다. 구버전 jayerFilterWords 는 먼저 옛 키
    // (jayerFilterSets)로 바꿔 두고, 옛 키에 남은 목록은 서버로 자동 이전한다(성공 시 localStorage 삭제). 가이드 투어는 부르지 않는다.
    const savedJayerSets = localStorage.getItem('jayerFilterSets');
    if (!savedJayerSets) {
      const oldJayer = localStorage.getItem('jayerFilterWords');
      if (oldJayer) {
        try {
          const w = JSON.parse(oldJayer);
          const migrated: FilterSet[] = [{ id: String(Date.now()), label: '기존 필터', words: { sp: Array.isArray(w.sp) ? w.sp : [], sd: Array.isArray(w.sd) ? w.sd : [], pp: Array.isArray(w.pp) ? w.pp : [] } }];
          localStorage.setItem('jayerFilterSets', JSON.stringify(migrated));
          localStorage.removeItem('jayerFilterWords');
        } catch { /* noop */ }
      }
    }
    const savedOayerSets = localStorage.getItem('oayerFilterSets');
    if (!savedOayerSets) {
      const oldOayer = localStorage.getItem('oayerFilterWords');
      if (oldOayer) {
        try {
          const w = JSON.parse(oldOayer);
          const migrated: FilterSet[] = [{ id: String(Date.now() + 1), label: '기존 필터', words: { sp: Array.isArray(w.sp) ? w.sp : [], sd: Array.isArray(w.sd) ? w.sd : [], pp: Array.isArray(w.pp) ? w.pp : [] } }];
          localStorage.setItem('oayerFilterSets', JSON.stringify(migrated));
          localStorage.removeItem('oayerFilterWords');
        } catch { /* noop */ }
      }
    }
    if (!isTourMode) {
      ([['J', setJayerFilterSets], ['O', setOayerFilterSets]] as const).forEach(async ([table, setter]) => {
        try {
          const { sets, migrated, migrateFailed } = await loadPersonalLayerFilters('filter', table);
          setter(sets);
          if (migrated > 0) addToast(t('request.personal_filter_migrated', { count: migrated }), 'info');
          if (migrateFailed) addToast(t('request.personal_filter_migrate_error'), 'warning');
        } catch {
          addToast(t('request.personal_filter_load_error'), 'error');
        }
      });
    }

    // 기능 가이드 키 목록 로드 — 필드 배지는 글 가이드가 실제로 있는 기능에만 노출한다
    // (빌트인 데모 영상은 스텝 제목 옆 하이라이트 투어 배지 하나로만 안내한다).
    guidesAPI.list({ guide_type: 'feature' })
      .then((r) => {
        const data = r.data;
        const items = Array.isArray(data) ? data : (data as { results: { feature_key: string }[] }).results ?? [];
        const dbKeys = items.map((g: { feature_key: string | null }) => g.feature_key).filter(Boolean) as string[];
        setFeatureGuideKeys(new Set(dbKeys));
      })
      .catch(() => { setFeatureGuideKeys(new Set()); });
  }, []);

  // 라인 변경 → 조합법 fetch + 하위 초기화 (C가문 리전 포함)
  useEffect(() => {
    if (!detail.line) {
      setProcessOptions([]); setProductOptions([]); setProductOptionsBroad([]); setProcessIdOptions([]);
      setTopProductOptions([]); setMiddleProductOptions([]); setBottomProductOptions([]);
      return;
    }
    formOptionsAPI.getProcesses(detail.line)
      .then(setProcessOptions)
      .catch(() => setProcessOptions([]));
    if (!isLoadingEditRef.current) {
      setProductOptions([]);
      setProductOptionsBroad([]);
      setProcessIdOptions([]);
      setTopProductOptions([]); setMiddleProductOptions([]); setBottomProductOptions([]);
      setTopProcessOptions([]); setMiddleProcessOptions([]); setBottomProcessOptions([]);
      setFinalGds('');
      // 제품 이름 옵션 자체가 바뀌므로(라인 기준) '동일 변경 적용 대상' 입력칸도 함께 비운다.
      setAdiCdTargetDraft({ partid_selection: '', process_id: '' });
      setDetail((prev) => ({
        ...prev,
        process_selection: '', partid_selection: '', process_id: '',
        adi_cd_extra_targets: [],
        // 메인 라인 변경 시 C가문 스코프·리전·지도편차·Final 값도 초기화(옛 라인 기준 잔존 방지 — 감사 R-6)
        prodc_scope: '',
        prodc_top_line: '', prodc_top_process: '', prodc_top_product: '',
        prodc_middle_use: '', prodc_middle_line: '', prodc_middle_process: '', prodc_middle_product: '',
        prodc_bottom_line: '', prodc_bottom_process: '', prodc_bottom_product: '',
        map_change_top: regionMapChangeDefault(prev.map_type),
        map_value_x_top: '', map_value_y_top: '',
        map_change_middle: MAP_NO_CHANGE, map_value_x_middle: '', map_value_y_middle: '',
        map_change_bottom: regionMapChangeDefault(prev.map_type),
        map_value_x_bottom: '', map_value_y_bottom: '',
        final_yn: '', final_entries: [],
      }));
    }
  }, [detail.line]); // eslint-disable-line react-hooks/exhaustive-deps

  // C가문 리전별 라인 변경 → 해당 리전 조합법 옵션 fetch (값 리셋은 하지 않음 — 복사/수동변경 핸들러가 담당)
  useEffect(() => {
    const line = detail.prodc_top_line as string;
    if (!line) { setTopProcessOptions([]); return; }
    fetchOptions('prodc-top-process', () => formOptionsAPI.getProcesses(line), setTopProcessOptions);
  }, [detail.prodc_top_line]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const line = detail.prodc_middle_line as string;
    if (!line) { setMiddleProcessOptions([]); return; }
    fetchOptions('prodc-middle-process', () => formOptionsAPI.getProcesses(line), setMiddleProcessOptions);
  }, [detail.prodc_middle_line]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const line = detail.prodc_bottom_line as string;
    if (!line) { setBottomProcessOptions([]); return; }
    fetchOptions('prodc-bottom-process', () => formOptionsAPI.getProcesses(line), setBottomProcessOptions);
  }, [detail.prodc_bottom_line]); // eslint-disable-line react-hooks/exhaustive-deps

  // 원본 위치 변경 → 원본 제품 목록 fetch
  useEffect(() => {
    // 하위 선택값 초기화는 '사용자가 원본 위치를 바꾼 경우'에만 해야 한다.
    // 편집/투어 로드는 저장된 source_line 을 채우는 것뿐이라 여기서 초기화하면
    // 불러온 source_partid 가 지워져 그대로 다시 저장될 때 영구 유실된다
    // (다른 연쇄 초기화 effect 들과 동일한 로드 가드).
    // 자동 MAP 매칭 직후에도 같은 이유로 건너뛴다 — 그 효과가 source_line·source_partid 를
    // 함께 채우는데, 여기서 지우면 자동 채움이 무의미해진다.
    if (!isLoadingEditRef.current && !autoMapMatchRef.current) {
      setDetail((prev) => ({ ...prev, source_partid: '' }));
    }
    autoMapMatchRef.current = false;
    if (!detail.source_line) {
      setSourcePartIdOptions([]);
      return;
    }
    formOptionsAPI.getMapNames(detail.source_line)
      .then(setSourcePartIdOptions)
      .catch(() => setSourcePartIdOptions([]));
  }, [detail.source_line]); // eslint-disable-line react-hooks/exhaustive-deps

  // 원본 위치+원본 제품 참고 정보(AAA1~3, oc) 조회 — CLONE/EXISTING 이고 둘 다 선택됐을 때만.
  // 전부 참고용일 뿐 상신 데이터에 포함되지 않으므로 detail 에는 저장하지 않는다 — CC 존재/미존재
  // 자체는 mshot_change_cc 로 사용자가 직접 선택해 저장한다(자동 반영 없음).
  useEffect(() => {
    if (!isMapRegisteredType(detail.map_type) || !detail.source_line || !detail.source_partid) {
      setMapInfo(null);
      return;
    }
    const seq = (optionReqSeq.current['map-info'] ?? 0) + 1;
    optionReqSeq.current['map-info'] = seq;
    setMapInfoLoading(true);
    formOptionsAPI.getMapInfo(detail.source_line, detail.source_partid)
      .then((info) => {
        if (optionReqSeq.current['map-info'] !== seq) return;
        setMapInfo(info);
      })
      .catch(() => {
        if (optionReqSeq.current['map-info'] !== seq) return;
        setMapInfo(null);
      })
      .finally(() => { if (optionReqSeq.current['map-info'] === seq) setMapInfoLoading(false); });
  }, [detail.map_type, detail.source_line, detail.source_partid]); // eslint-disable-line react-hooks/exhaustive-deps

  // 라인 + 제품 이름(Step1) → 이미 등록된 MAP 이 있으면 map_type 을 EXISTING 으로 자동 선택.
  // Step1 의 라인/제품이 바뀔 때마다 현재 map_type 과 무관하게 새로 판별한다(사용자 결정):
  // 먼저 StepMap 값을 전부 초기화(map_type 포함)한 뒤, 매칭되면 EXISTING 을 채운다 — 매칭이 없으면
  // map_type 은 미선택으로 남는다. 요청 목적만 바뀐 경우는 map_type 이 비어 있을 때만 판별하고
  // 사용자의 선택을 지우지 않는다. 저장 문서 로드 중(isLoadingEditRef)에는 판별하지 않는다.
  useEffect(() => {
    // MAP 삭제 모드는 map_type 버튼 자체가 다르므로(삭제 전용) 제외한다.
    // ADI CD 변경은 MAP 정보 자체를 작성하지 않으므로(StepMap 비노출) 제외한다.
    // (아래에서 선언되는 isMapDeleteEdit/isAdiCdChange 대신 원본 조건을 그대로 써서 선언 순서 문제를 피한다.)
    if (detail.request_purpose === MAP_DELETE_EDIT_PURPOSE || detail.request_purpose === ADI_CD_CHANGE_PURPOSE) return;
    const step1Key = `${detail.line}\n${detail.partid_selection}`;
    const step1Changed = step1Key !== lastAutoMatchKeyRef.current;
    lastAutoMatchKeyRef.current = step1Key;
    if (isLoadingEditRef.current) return;
    if (!step1Changed && detail.map_type) return;
    if (step1Changed) {
      setFinalGds('');
      setDetail((prev) => ({ ...prev, ...mapInfoDefaults() }));
    }
    if (!detail.line || !detail.partid_selection) return;
    const code = sourceCodeFromPartid(detail.partid_selection);
    if (!code) return;
    let cancelled = false;
    formOptionsAPI.getMapNames(detail.line)
      .then((codes) => {
        if (cancelled || !codes.includes(code)) return;
        autoMapMatchRef.current = true;
        setSourcePartIdOptions(codes);
        setDetail((prev) => {
          if (prev.map_type) return prev; // 그 사이 사용자가 이미 선택했으면 덮어쓰지 않는다
          return {
            ...prev,
            map_type: MAP_TYPE_EXISTING,
            source_line: detail.line,
            source_partid: code,
            map_change_top: regionMapChangeDefault(MAP_TYPE_EXISTING),
            map_change_bottom: regionMapChangeDefault(MAP_TYPE_EXISTING),
            ...(prev.ea_change === EA_NO_CHANGE ? { ea_value: eaDefaultValue(prev.only_prodc) } : {}),
          };
        });
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [detail.line, detail.partid_selection, detail.request_purpose]); // eslint-disable-line react-hooks/exhaustive-deps

  // claude 수정 (2026-10-15): 조합법이 기준 단어(INTER_AUTO_YES_PROCESS_PREFIXES)로 시작하고 MAP 목적이 NEW 면 3번을 YES 로 고정
  // - 3번 값도 deps 에 둔다: 제품 이름 변경 등으로 MAP 정보가 초기화돼 NO 가 되면 다시 YES 로 맞춘다.
  // - 기준에 해당하다가 해당하지 않게 되면 NO 로 되돌리고 하위 값(IN 적용·Xs/Ys)을 비운다(StepMap NO 선택과 동일).
  // - CLONE/EXISTING·MAP 목적 미선택은 판정 대상이 아니다(값을 건드리지 않는다).
  useEffect(() => {
    const matched = detail.map_type === MAP_TYPE_NEW && isInterAutoYesProcess(detail.process_selection);
    const wasMatched = interAutoMatchedRef.current;
    interAutoMatchedRef.current = matched;
    if (!interAutoArmedRef.current) return;
    setInterAutoLocked(matched);
    if (matched) {
      if (detail.inter !== INTER_YES) {
        // INTER YES 에서는 EDS Backside 를 쓸 수 없다 — StepMap 의 YES 선택 동작과 같게 미적용으로 되돌린다.
        setDetail((prev) => ({ ...prev, inter: INTER_YES, eds_backside: INITIAL_DETAIL.eds_backside }));
      }
      return;
    }
    if (wasMatched && detail.inter === INTER_YES) {
      setDetail((prev) => ({
        ...prev,
        inter: INTER_NO,
        inter_xs: INITIAL_DETAIL.inter_xs,
        inter_ys: INITIAL_DETAIL.inter_ys,
        in_apply: INITIAL_DETAIL.in_apply,
        inter_select: INITIAL_DETAIL.inter_select,
      }));
    }
  }, [detail.process_selection, detail.map_type, detail.inter]); // eslint-disable-line react-hooks/exhaustive-deps

  // 조합법 변경 → 제품이름 fetch + 하위 초기화
  useEffect(() => {
    if (!detail.line || !detail.process_selection) {
      if (!isLoadingEditRef.current) {
        setProductOptionsStable([]);
        setProductOptionsBroadStable([]);
        setProcessIdOptionsStable([]);
      }
      return;
    }
    // 하위 선택값은 부모 변경 시 즉시 초기화(이전 값과 부모 불일치 방지)
    if (!isLoadingEditRef.current) {
      setProcessIdOptionsStable([]);
      // 제품 이름 옵션 자체가 바뀌므로(조합법 기준) '동일 변경 적용 대상' 입력칸·추가 행도 함께 비운다.
      setAdiCdTargetDraft({ partid_selection: '', process_id: '' });
      setDetail((prev) => (
        prev.partid_selection || prev.process_id || prev.adi_cd_extra_targets.length > 0
          ? { ...prev, partid_selection: '', process_id: '', adi_cd_extra_targets: [] }
          : prev
      ));
    }
    // 제품 조회는 조합법이 옵션에 정확히 존재할 때만(시퀀스 토큰으로 stale 응답 무시)
    if (matchedOrLoading(processOptions, detail.process_selection)) {
      fetchOptions('product', () => formOptionsAPI.getProducts(detail.line, detail.process_selection), setProductOptionsStable);
      // productOptionsBroad는 조리법 좁히기 effect가 절대 건드리지 않는 전용 키로 별도 조회한다
      // ('product' 키를 같이 쓰면 좁히기 effect의 요청과 시퀀스 토큰을 다퉈 이 값이 갱신을 놓칠 수 있다).
      fetchOptions('productBroad', () => formOptionsAPI.getProducts(detail.line, detail.process_selection), setProductOptionsBroadStable);
    } else if (!isLoadingEditRef.current) {
      setProductOptionsStable([]);
      setProductOptionsBroadStable([]);
    }
  }, [detail.process_selection, processOptions]); // eslint-disable-line react-hooks/exhaustive-deps

  // 제품이름 변경 → 조리법 fetch(좁히기, 기존 기능).
  // 제품이름이 비면 조합법 범위의 조리법 전체 목록으로 복원한다 — 아래 '조리법 변경 → 제품이름'
  // effect 와 대칭으로, 조리법을 먼저 고를 수 있게 하기 위함(신규).
  useEffect(() => {
    if (!detail.line || !detail.partid_selection) {
      if (!isLoadingEditRef.current) {
        if (detail.process_selection && matchedOrLoading(processOptions, detail.process_selection)) {
          fetchOptions(
            'processId',
            () => formOptionsAPI.getProcessId(detail.line, undefined, detail.process_selection),
            setProcessIdOptionsStable
          );
        } else {
          setProcessIdOptionsStable([]);
        }
      }
      return;
    }
    // 조리법 조회는 제품이 옵션에 정확히 존재할 때만
    if (matchedOrLoading(productOptions, detail.partid_selection)) {
      const line = detail.line;
      const product = detail.partid_selection;
      fetchOptions('processId', () => formOptionsAPI.getProcessId(line, product), (opts) => {
        setProcessIdOptionsStable(opts);
        // 지금 선택된 조리법이 새 목록에 없을 때만 비운다(제품이 바뀌어 예전 조리법이 안 맞게 된 경우).
        if (!isLoadingEditRef.current) {
          setDetail((prev) => (
            prev.partid_selection === product && prev.process_id && !opts.includes(prev.process_id)
              ? { ...prev, process_id: '' }
              : prev
          ));
        }
      });
    } else if (!isLoadingEditRef.current) {
      setProcessIdOptionsStable([]);
    }
  }, [detail.partid_selection, productOptions]); // eslint-disable-line react-hooks/exhaustive-deps

  // 조리법 변경 → 제품이름 fetch(좁히기, 신규). 위 effect 와 대칭 — 조리법을 먼저 골라도 그에
  // 맞는 제품이름만 보이도록 한다. 조리법이 비면 조합법 범위의 제품이름 전체 목록으로 복원.
  useEffect(() => {
    // 편집/투어 로드 중엔 절대 좁히지 않는다 — 저장된 조리법이 채워지는 순간 이 effect가 (매치
    // 검사를 우회하는 matchedOrLoading 때문에) 곧바로 좁혀버리면, 편집 진입 직후부터 제품이름
    // 후보가 "라인+조합법 전체"가 아니라 그 조리법 하나로 좁아진 채 시작해버린다(다른 제품으로
    // 바꾸려면 조리법을 먼저 바꿔야 하는 문제). 로드가 끝난 뒤 사용자가 실제로 조리법을 바꿀 때만
    // 이 effect가 정상적으로 좁힌다(isLoadingEditRef는 ref라 값이 바뀌어도 이 effect가 다시
    // 실행되진 않지만, 그다음 실제 조리법 변경 시점엔 이미 false라 정상 동작한다).
    if (isLoadingEditRef.current) return;
    if (!detail.line || !detail.process_id) {
      if (detail.process_selection && matchedOrLoading(processOptions, detail.process_selection)) {
        fetchOptions(
          'product',
          () => formOptionsAPI.getProducts(detail.line, detail.process_selection),
          setProductOptionsStable
        );
      } else {
        setProductOptionsStable([]);
      }
      return;
    }
    // 제품 조회는 조리법이 옵션에 정확히 존재할 때만
    if (matchedOrLoading(processIdOptions, detail.process_id)) {
      const line = detail.line;
      const processSelection = detail.process_selection;
      const processId = detail.process_id;
      fetchOptions('product', () => formOptionsAPI.getProducts(line, processSelection, processId), (opts) => {
        setProductOptionsStable(opts);
        // 지금 선택된 제품이름이 새 목록에 없을 때만 비운다(조리법이 바뀌어 예전 제품이 안 맞게 된 경우).
        if (!isLoadingEditRef.current) {
          setDetail((prev) => (
            prev.process_id === processId && prev.partid_selection && !opts.includes(prev.partid_selection)
              ? { ...prev, partid_selection: '' }
              : prev
          ));
        }
      });
    } else {
      setProductOptionsStable([]);
    }
  }, [detail.process_id, processIdOptions]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (isLoadingEditRef.current) return; // 편집/투어 로드 중엔 보존(저장된 J/O/bb 유지)
    // 조리법(process_id)이 비워지면 J/O 원본이 없으므로 bb 매핑 상태를 초기화하고 종료.
    if (!detail.line || !detail.process_id) {
      setBbRows([]);
      setMappedJayerRowIds(new Set());
      setStagedMappings({});
      setSelectedJayerRowId(null);
      return;
    }
    // 유효한(옵션에 존재하는) 조리법일 때만 J/O를 새로 재생성한다.
    // 부분 입력 중(미일치)엔 기존 J/O·매핑을 비우지 않는다(파괴적 동작 방지).
    if (!processIdOptions.includes(detail.process_id)) return;
    // J/O가 새 id로 재생성되므로 고아 bb 행 방지를 위해 매핑 상태 초기화
    setBbRows([]);
    setMappedJayerRowIds(new Set());
    setStagedMappings({});
    setSelectedJayerRowId(null);
    setRefDocId(null);
    setRefDocLabel('');
    setRefJayerRows([]);
    setRefOayerRows([]);
    // 조리법이 바뀌면 J/O 가 통째로 재조회되므로 옛 스냅샷으로 롤백되면 안 된다 → 비교 상태 전부 정리.
    clearMergeComparison();
    // Only MAP·MAP 삭제·ADI CD 변경은 J/O 를 작성하지 않는다 → 자동 재조회 없이 빈 상태로 유지한다.
    // (isStep1OnlyScope 는 이 effect 아래에서 선언되므로 detail 로 직접 판정)
    if (detail.request_purpose === ONLY_MAP_PURPOSE || detail.request_purpose === MAP_DELETE_EDIT_PURPOSE
      || detail.request_purpose === ADI_CD_CHANGE_PURPOSE) {
      setJayerRows([]);
      setOayerRows([]);
      return;
    }
    fetchJobFileLayerAndPopulateJayer(detail.line, detail.process_id);
    fetchOvlLayerAndPopulateOayer(detail.line, detail.process_id);
  }, [detail.process_id, processIdOptions]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    // Merge 사용 목적(Layer 추가/삭제·STEPSEQ 변경·Overlay 변경)을 모두 해제하면 참조·비교 상태를 비운다.
    // (J/O 표는 되돌리지 않는다 — 되돌리려면 '재선택' 버튼을 쓴다)
    if (!isMergePurposeSelected(detail.other_purpose)) {
      setRefDocId(null);
      setRefDocLabel('');
      setRefJayerRows([]);
      setRefOayerRows([]);
      clearMergeComparison();
    }
  }, [detail.other_purpose]); // eslint-disable-line react-hooks/exhaustive-deps

  // claude 수정 (2026-10-19): 참조 요청서 '있음'(Merge) 잠금 중에는 Merge 사용 목적을 고르면 곧바로 '없음'으로 확정해
  // 변경전/변경후 표를 연다(빈 행 1개로 시작). 임시저장·반려된 '있음' 문서도 여기서 '없음'으로 바뀌며,
  // 변경전/변경후 행과 J/O 표는 그대로 두고 매핑 대기 목록만 비운다 — 매핑 표가 숨겨져 풀 수 없는데 상신을 막기 때문이다.
  useEffect(() => {
    if (MERGE_REF_MODE_ENABLED || !isMergePurposeSelected(detail.other_purpose)) return;
    if (detail.merge_ref_mode === 'none' && detail.merge_applied) return;
    setMergeSnapshot(null);
    setBaSelBefore(null);
    setBaSelAfter(null);
    setBaSameCount(0);
    setDetail((prev) => ({
      ...prev,
      merge_ref_doc_id: null,
      merge_ref_doc_label: '',
      merge_ref_mode: 'none',
      merge_applied: true,
      // claude 수정 (2026-10-20): '없음'으로 바뀐 표는 아직 확정 전이다(확정해야 J/O st 가 정해진다)
      merge_confirmed: false,
      merge_pairs: prev.merge_pairs.length > 0 ? prev.merge_pairs.map(syncManualPairTable) : [emptyMergePair()],
      merge_unmatched_before: [],
      merge_unmatched_after: [],
    }));
  }, [detail.other_purpose, detail.merge_ref_mode, detail.merge_applied]);


  useEffect(() => {
    detail.bb_entries.forEach((entry) => {
      if (!entry.location) {
        setBbProductOptions((prev) => ({ ...prev, [entry.id]: [] }));
        setBbProductidOptions((prev) => ({ ...prev, [entry.id]: [] }));
        return;
      }
      formOptionsAPI.getProducts(entry.location)
        .then((opts) => setBbProductOptions((prev) => ({ ...prev, [entry.id]: opts })))
        .catch(() => setBbProductOptions((prev) => ({ ...prev, [entry.id]: [] })));
      setBbProductidOptions((prev) => ({ ...prev, [entry.id]: [] }));
    });
  }, [detail.bb_entries.map(e => e.location).join(',')]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    detail.flow_chart.forEach((entry) => {
      if (!entry.location) {
        setFlowProductOptions((prev) => ({ ...prev, [entry.id]: [] }));
        return;
      }
      formOptionsAPI.getProducts(entry.location)
        .then((opts) => setFlowProductOptions((prev) => ({ ...prev, [entry.id]: opts })))
        .catch(() => setFlowProductOptions((prev) => ({ ...prev, [entry.id]: [] })));
    });
  }, [detail.flow_chart.map(e => e.location).join(',')]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    detail.flow_chart.forEach((entry) => {
      // 제품이 해당 행 옵션에 정확히 일치할 때만 조리법 조회(시퀀스 토큰으로 stale 무시)
      if (entry.location && matchedOrLoading(FlowProductOptions[entry.id] ?? [], entry.product_name)) {
        fetchOptions(
          `flow-pid-${entry.id}`,
          () => formOptionsAPI.getProcessId(entry.location, entry.product_name),
          (opts) => setFlowProcessIdOptions((prev) => ({ ...prev, [entry.id]: opts })),
        );
      } else {
        setFlowProcessIdOptions((prev) => ({ ...prev, [entry.id]: [] }));
      }
    });
  }, [detail.flow_chart.map(e => `${e.location}|${e.product_name}`).join(','), FlowProductOptions]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    detail.flow_chart.forEach((entry) => {
      // 조리법이 해당 행 옵션에 정확히 일치할 때만 Layer 조회
      if (entry.location && matchedOrLoading(FlowProcessIdOptions[entry.id] ?? [], entry.process_id)) {
        fetchOptions(
          `flow-layer-${entry.id}`,
          () => formOptionsAPI.getLayerIds(entry.location, entry.process_id),
          (opts) => setFlowLayerIdOptions((prev) => ({ ...prev, [entry.id]: opts })),
        );
      } else {
        setFlowLayerIdOptions((prev) => ({ ...prev, [entry.id]: [] }));
      }
    });
  }, [detail.flow_chart.map(e => `${e.location}|${e.process_id}`).join(','), FlowProcessIdOptions]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    detail.bb_entries.forEach((entry) => {
      // 제품이 해당 항목 옵션에 정확히 존재할 때만 조리법 조회(시퀀스 토큰으로 stale 무시)
      if (entry.location && matchedOrLoading(BbProductOptions[entry.id] ?? [], entry.product)) {
        fetchOptions(
          `bb-pid-${entry.id}`,
          () => formOptionsAPI.getProcessId(entry.location, entry.product),
          (opts) => setBbProductidOptions((prev) => ({ ...prev, [entry.id]: opts })),
        );
      } else {
        setBbProductidOptions((prev) => ({ ...prev, [entry.id]: [] }));
      }
    });
  }, [detail.bb_entries.map(e => `${e.id}|${e.product}`).join(','), BbProductOptions]); // eslint-disable-line react-hooks/exhaustive-deps

  // ADI CD 변경 '동일 변경 적용 대상' — 라인+조합법(고정) 범위에서 제품 이름 ↔ 조리법을 서로
  // 좁힌다(Step1 상단 필드의 캐스케이드와 동일한 구조, 상태만 독립). 패널이 보일 때만 조회한다.
  const isAdiCdTargetsPanelOpen = detail.request_purpose === ADI_CD_CHANGE_PURPOSE;

  // draft 제품 이름 변경 → draft 조리법 좁히기. 비면 조합법 범위 전체 조리법으로 복원(조리법을
  // 먼저 고를 수 있도록) — 아래 '조리법 변경 → 제품이름' effect 와 대칭.
  useEffect(() => {
    if (!isAdiCdTargetsPanelOpen) return;
    if (!detail.line || !adiCdTargetDraft.partid_selection) {
      if (detail.process_selection) {
        fetchOptions(
          'adi-cd-target-draft-pid',
          () => formOptionsAPI.getProcessId(detail.line, undefined, detail.process_selection),
          setAdiCdTargetDraftProcessIdOptionsStable
        );
      } else {
        setAdiCdTargetDraftProcessIdOptionsStable([]);
      }
      return;
    }
    if (matchedOrLoading(adiCdTargetDraftProductOptions, adiCdTargetDraft.partid_selection)) {
      const line = detail.line;
      const product = adiCdTargetDraft.partid_selection;
      fetchOptions('adi-cd-target-draft-pid', () => formOptionsAPI.getProcessId(line, product), (opts) => {
        setAdiCdTargetDraftProcessIdOptionsStable(opts);
        setAdiCdTargetDraft((prev) => (
          prev.partid_selection === product && prev.process_id && !opts.includes(prev.process_id)
            ? { ...prev, process_id: '' }
            : prev
        ));
      });
    } else {
      setAdiCdTargetDraftProcessIdOptionsStable([]);
    }
  }, [adiCdTargetDraft.partid_selection, adiCdTargetDraftProductOptions, isAdiCdTargetsPanelOpen, detail.line, detail.process_selection]); // eslint-disable-line react-hooks/exhaustive-deps

  // draft 조리법 변경 → draft 제품 이름 좁히기(신규, 위 effect 와 대칭). 비면 조합법 범위 전체
  // 제품 이름으로 복원.
  useEffect(() => {
    if (!isAdiCdTargetsPanelOpen) return;
    if (!detail.line || !adiCdTargetDraft.process_id) {
      if (detail.process_selection) {
        fetchOptions(
          'adi-cd-target-draft-product',
          () => formOptionsAPI.getProducts(detail.line, detail.process_selection),
          setAdiCdTargetDraftProductOptionsStable
        );
      } else {
        setAdiCdTargetDraftProductOptionsStable([]);
      }
      return;
    }
    if (matchedOrLoading(adiCdTargetDraftProcessIdOptions, adiCdTargetDraft.process_id)) {
      const line = detail.line;
      const processSelection = detail.process_selection;
      const processId = adiCdTargetDraft.process_id;
      fetchOptions('adi-cd-target-draft-product', () => formOptionsAPI.getProducts(line, processSelection, processId), (opts) => {
        setAdiCdTargetDraftProductOptionsStable(opts);
        setAdiCdTargetDraft((prev) => (
          prev.process_id === processId && prev.partid_selection && !opts.includes(prev.partid_selection)
            ? { ...prev, partid_selection: '' }
            : prev
        ));
      });
    } else {
      setAdiCdTargetDraftProductOptionsStable([]);
    }
  }, [adiCdTargetDraft.process_id, adiCdTargetDraftProcessIdOptions, isAdiCdTargetsPanelOpen, detail.line, detail.process_selection]); // eslint-disable-line react-hooks/exhaustive-deps

  // bb_entries 외부 데이터 로드: 항목별로 제품·조리법이 옵션에 정확히 일치할 때만 조회한다.
  // (항목,값) 조합 캐시로 변경 없는 항목 재조회를 막고, 시퀀스 토큰으로 stale 응답을 버린다.
  // 토스트(나): 조리법이 새로 유효해진 항목에 대해서만 effect 결과 기준으로 안내(중복 fetch 없음).
  useEffect(() => {
    if (isTourMode) return; // 투어 모드는 시드(makeTourBbExternalData)를 유지 — API 빈 결과로 덮어쓰지 않음
    if (detail.bb_entries.length === 0) return;
    const entries = detail.bb_entries;
    const seq = (optionReqSeq.current['bb-ext'] ?? 0) + 1;
    optionReqSeq.current['bb-ext'] = seq;
    setBbExternalLoading(true);
    Promise.all(entries.map((entry) => {
      const valid = isLoadingEditRef.current || (
        (BbProductOptions[entry.id] ?? []).includes(entry.product) &&
        (BbProductidOptions[entry.id] ?? []).includes(entry.process_id)
      );
      if (!valid || !entry.process_id) return Promise.resolve([] as PhotoStepOption[]);
      const cacheKey = `${entry.id}|${entry.location}|${entry.product}|${entry.process_id}`;
      const cached = bbExtCache.current[cacheKey];
      if (cached) return Promise.resolve(cached);
      return formOptionsAPI.getBbExternalData(entry).then((res) => { bbExtCache.current[cacheKey] = res; return res; });
    }))
      .then((results) => {
        if (optionReqSeq.current['bb-ext'] !== seq) return; // 더 최신 요청이 있으면 무시(stale)
        setBbExternalData(results);
        setActiveBbTab(0);
        entries.forEach((entry, i) => {
          const validNow = !!entry.process_id && (isLoadingEditRef.current || (BbProductidOptions[entry.id] ?? []).includes(entry.process_id));
          if (!validNow) return;
          const changed = bbExtPrevPid.current[entry.id] !== entry.process_id;
          bbExtPrevPid.current[entry.id] = entry.process_id;
          if (changed && !isLoadingEditRef.current) {
            addToast(
              results[i].length > 0 ? t('request.toast_bb_auto_fill', { count: results[i].length }) : t('request.toast_bb_no_data'),
              results[i].length > 0 ? 'info' : 'warning',
            );
          }
        });
      })
      .catch(() => { if (optionReqSeq.current['bb-ext'] === seq) setBbExternalData([]); })
      .finally(() => { if (optionReqSeq.current['bb-ext'] === seq) setBbExternalLoading(false); });
  }, [detail.bb_entries.map(e => `${e.id}|${e.location}|${e.product}|${e.process_id}`).join(','), BbProductOptions, BbProductidOptions]); // eslint-disable-line react-hooks/exhaustive-deps

  // 언마운트 시 진행 중인 바코드 디바운스 타이머 정리(불필요한 setState 방지)
  useEffect(() => {
    const timers = barcodeDebounceTimers.current;
    return () => { Object.values(timers).forEach((tm) => clearTimeout(tm)); };
  }, []);

  // TBV/TLV 항목은 활성 O-layer의 TBV/TLV SD에만 유효하다. 해당 SD 행이 비활성화/삭제/변경되면
  // 그 항목을 영구 삭제하고(R-16), 선택 중이던 draft SD도 정리한다(복원해도 되돌아오지 않음 — 사용자 결정).
  useEffect(() => {
    const activeTbvtlvSds = new Set(
      oayerRows
        .filter((r) => !isRowInactive(r.st) && (r.sd.toUpperCase().includes('TBV') || r.sd.toUpperCase().includes('TLV')))
        .map((r) => r.sd)
    );
    setDetail((prev) => {
      const entries = prev.tbvtlv_entries ?? [];
      if (entries.length === 0) return prev;
      const pruned = entries
        .map((e) => ({ ...e, sds: e.sds.filter((sd) => activeTbvtlvSds.has(sd)) }))
        .filter((e) => e.sds.length > 0);
      let changed = pruned.length !== entries.length;
      if (!changed) {
        for (let i = 0; i < entries.length; i += 1) {
          if (entries[i].sds.length !== pruned[i].sds.length) { changed = true; break; }
        }
      }
      return changed ? { ...prev, tbvtlv_entries: pruned } : prev;
    });
    setTbvtlvSdsSelected((prev) => {
      const next = prev.filter((sd) => activeTbvtlvSds.has(sd));
      return next.length === prev.length ? prev : next;
    });
    // claude 수정 (2026-12-01): 선택 중이던 SD 가 사라져 선택이 풀리면 작성 중 비고도 비운다 —
    // SD 를 고르지 않으면 비고 칸이 잠기므로, 남은 값을 지울 수 없게 되는 것을 막는다(SD 버튼으로 끌 때와 같은 동작).
    if (tbvtlvSdsSelected.length > 0 && tbvtlvSdsSelected.every((sd) => !activeTbvtlvSds.has(sd))) {
      setTbvtlvNoteRows([{ id: genId(), x: '', y: '', used: 'O' }]);
      setTbvtlvTarget('');
    }
  }, [oayerRows]); // eslint-disable-line react-hooks/exhaustive-deps

  // 편집 모드 (반려 재상신 or 지정 PL 수정 후 상신): 기존 문서 데이터 로드
  useEffect(() => {
    const targetDocId = editDocId ?? peerReviewDocId;
    if (!targetDocId) return;
    isLoadingEditRef.current = true;
    // claude 수정 (2026-10-15): 다시 연 문서는 저장된 3번 값을 그대로 둔다(자동 YES 고정 해제)
    interAutoArmedRef.current = false;
    setInterAutoLocked(false);
    documentsAPI.get(targetDocId).then((res) => {
      const doc = res.data;
      setEditDocStatus(doc.status);
      setMapInfoLocked(Boolean(doc.map_info_locked));
      loadedKeepRef.current = { note: doc.reference_materials ?? '', titleDate: titleDateFromTitle(doc.title) };
      setNumCheckBaseline(doc.num_check_baseline ?? null);
      editDocIsOverseasRef.current = Boolean(doc.is_overseas);
      try {
        const parsed = JSON.parse(doc.additional_notes ?? '{}');
        prevParsedRef.current = {
          detail: parsed.detail ?? {},
          jayerRows: parsed.jayerRows ?? [],
          oayerRows: parsed.oayerRows ?? [],
          bbRows: parsed.bbRows ?? [],
          history: parsed.history ?? [],
          extraRows: doc.extra_layer_snapshot ?? [],
        };
        // 원본 의뢰자 보관 — 수정/재상신 시에도 최초 작성자 유지
        originalRequesterRef.current = {
          name: doc.requester_name ?? '',
          email: doc.requester_email ?? '',
          department: doc.requester_department ?? '',
        };
        // 검토자(지정 PL) 프리필: 이전 회차에 지정했던 PL 담당자를 상신 모달에 미리 채운다(수정 가능).
        const plSteps = (doc.approval_steps ?? []).filter((s) => s.agent === 'PL');
        if (plSteps.length > 0) {
          const maxPlRound = Math.max(...plSteps.map((s) => s.round ?? 1));
          const seen = new Set<string>();
          const prevDesignees = plSteps
            .filter((s) => (s.round ?? 1) === maxPlRound && s.assignee_loginid)
            .filter((s) => !seen.has(s.assignee_loginid!) && seen.add(s.assignee_loginid!))
            .map((s) => ({ loginid: s.assignee_loginid!, name: s.assignee_name ?? s.assignee_loginid! }));
          if (prevDesignees.length > 0) setDesignees(prevDesignees);
        }
        if (doc.production_date) setProductionDate(doc.production_date);
        // 구버전 저장 문서의 bb_entries에는 id가 없으므로 로드 시 백필(React key·매핑 식별 안정화).
        // 백필된 항목 목록은 아래 bbRows의 레거시 entryIdx → entryId 링크에도 사용한다.
        const loadedBbEntries: { id: string; location: string; product: string; process_id: string }[] =
          Array.isArray(parsed.detail?.bb_entries)
            ? parsed.detail.bb_entries.map((e: { id?: string; location: string; product: string; process_id: string }) => ({ ...e, id: e.id ?? genId() }))
            : [];
        // 변경전/변경후 표는 같은 인덱스끼리 짝을 이루어야 한다 — 이 규칙 도입 전 문서는 개수가
        // 다를 수 있어 로드 시점에 짧은 쪽을 채워 맞춘다.
        const loadedAdiCd = balanceAdiCdRows(
          parsed.detail?.adi_cd_before ?? [],
          parsed.detail?.adi_cd_after ?? []
        );
        if (parsed.detail) {
          // 구버전 문서는 other_purpose 가 문자열이므로 배열로 정규화(런타임 오류 방지)
          const normalizedOtherPurpose = Array.isArray(parsed.detail.other_purpose)
            ? parsed.detail.other_purpose
            : (parsed.detail.other_purpose ? [parsed.detail.other_purpose] : []);
          // 저장된 값이 실제 선택값(대상/비대상/해당없음)이면 그대로 살린다.
          // 레거시 문서(validation_system 필드 도입 전)는 판정 키워드가 없을 때만 '해당없음'으로
          // 백필하고, 키워드가 있으면 (2026-08) **미선택으로 두어 상신자가 직접 고르게 한다** —
          // 예전처럼 '대상'을 자동 백필하면 사용자가 판단하지 않은 값이 그대로 남는다.
          const savedVs = parsed.detail.validation_system as (ValidationSystemValue | undefined);
          const legacyAuto = autoValidationSystem(Array.isArray(parsed.jayerRows) ? parsed.jayerRows : []);
          const backfilledVs = savedVs === VS_TARGET || savedVs === VS_NONTARGET || savedVs === VS_NA
            ? savedVs
            : (legacyAuto === VS_NA ? VS_NA : VS_UNSELECTED);
          setDetail({ ...parsed.detail, other_purpose: normalizedOtherPurpose, bb_entries: loadedBbEntries, notifiers: parsed.detail.notifiers ?? [], validation_system: backfilledVs,
            // claude 수정 (2026-11-30): '모델명' 도입 전 문서는 값이 없다 → 빈 값 백필(입력 칸이 controlled 로 유지되도록)
            model_name: parsed.detail.model_name ?? '',
            // Merge 잠금 필드 도입 전 문서는 값이 없다 → 미Merge 로 백필한다.
            merge_ref_doc_id: parsed.detail.merge_ref_doc_id ?? null,
            merge_ref_doc_label: parsed.detail.merge_ref_doc_label ?? '',
            // 모드 도입 전 문서는 모두 '참조 있음' 이다. 확정 여부는 참조 문서 id 로 판단한다.
            merge_ref_mode: parsed.detail.merge_ref_mode ?? 'ref',
            merge_applied: parsed.detail.merge_applied ?? (parsed.detail.merge_ref_doc_id != null),
            // claude 수정 (2026-10-20): '없음' 표 확정 도입 전 문서는 값이 없다 → 미확정으로 백필(STEP1 에서 확정해야 넘어간다)
            merge_confirmed: parsed.detail.merge_confirmed ?? false,
            // BEFORE/AFTER 비교 도입 전 문서도 같은 이유로 빈 배열 백필.
            // 행 id 도입 전 문서는 편집 키가 없으므로 로드 시 백필한다.
            // claude 수정 (2026-10-16): '없음' 모드는 구분을 PP 접두사로 맞춰 불러온다(상세보기·내보내기가 저장된 구분을 쓰므로).
            merge_pairs: (parsed.detail.merge_pairs ?? []).map((pair: MergePair) => {
              const loaded: MergePair = { ...pair, id: pair.id ?? genId(), kind: deriveMergeKind(pair.before, pair.after) };
              return parsed.detail.merge_ref_mode === 'none' ? syncManualPairTable(loaded) : loaded;
            }),
            merge_unmatched_before: parsed.detail.merge_unmatched_before ?? [],
            merge_unmatched_after: parsed.detail.merge_unmatched_after ?? [],
            // ADI CD 변경 도입 전 문서는 값이 없다 → 같은 이유로 빈 값 백필.
            // (2026-08) 두 표는 같은 인덱스끼리 짝을 이루어야 하므로, 이 규칙 도입 전에 저장돼
            // 개수가 다를 수 있는 문서는 로드 시점에 짧은 쪽을 채워 맞춘다(값 삭제 없음).
            adi_cd_before: loadedAdiCd.before,
            adi_cd_after: loadedAdiCd.after,
            // '동일 변경 적용 대상' 도입 전 문서는 값이 없다 → 빈 배열 백필.
            adi_cd_extra_targets: parsed.detail.adi_cd_extra_targets ?? [],
            // prodc_scope 도입 전 문서는 값이 없다 → 저장된 리전 값으로 역추론해 백필한다.
            // (백필하지 않으면 '미선택' 게이트에 걸려 기존 C가문 문서의 입력이 잠겨 보인다)
            prodc_scope: parsed.detail.prodc_scope || inferProdcScope(parsed.detail),
            // MAP 삭제 도입 전 문서는 값이 없다 → 빈 문자열 백필(undefined 면 RichTextEditor 가 깨진다).
            map_change_reason: parsed.detail.map_change_reason ?? '',
            // claude 수정 (2026-11-10): '숫자 확인 필수' 도입 전 문서는 값이 없다 → 해당 없음·빈 값 백필
            num_check: parsed.detail.num_check || NUM_CHECK_NONE,
            num_check_value: parsed.detail.num_check_value ?? '',
            num_check_images: Array.isArray(parsed.detail.num_check_images) ? parsed.detail.num_check_images : [],
          });
          // claude 수정 (2026-11-10): 저장본에 num_check 키가 없으면 '숫자 확인 필수' 도입 전 문서 — setDetail 과 같은 렌더에 반영된다
          setNumCheckLegacy(!('num_check' in parsed.detail));
          // 불러온 문서의 값은 이미 확정된 판단이므로 자동 갱신으로 덮어쓰지 않는다.
          setVsManuallySet(true);
          setPostApprovers(Array.isArray(parsed.detail.post_approvers) ? parsed.detail.post_approvers : []);
          // 재상신·수정 시 이전 지정을 그대로 되살린다(작성자가 모달에서 바꿀 수 있다).
          const loadedSalesAgreers = Array.isArray(parsed.detail.sales_agreers) ? parsed.detail.sales_agreers : [];
          const loadedSalesAgreerNoneReason = parsed.detail.sales_agreer_none_reason ?? '';
          setSalesAgreers(loadedSalesAgreers);
          setSalesAgreerNoneReason(loadedSalesAgreerNoneReason);
          setSalesAgreerNone(loadedSalesAgreers.length === 0 && !!loadedSalesAgreerNoneReason.trim());
        }
        // 재선택 롤백용 스냅샷 복원 — 없으면 null(옛 문서는 매핑만 초기화된다).
        setMergeSnapshot(parsed.mergeSnapshot ?? null);
        if (parsed.jayerRows) {
          setJayerRows(parsed.jayerRows.map((r: JayerRow & { disabled?: boolean; manuallyDisabled?: boolean }) => {
            // 옛 문서(loaded 없음)는 Update 날짜로 보정: 날짜는 백엔드 자동채움에서만 채워지므로
            // 수동 행을 잘못 잠그지 않는다.
            const loaded = r.loaded ?? !!r.updated?.trim();
            // 구버전 문서(disabled/manuallyDisabled 로 저장됨)를 불러오면 그 상태를 st='X'로 백필한다
            // — 폐지된 필드값 자체는 무시하고 저장된 값은 이후 저장부터 사라진다.
            const legacyInactive = !!(r.manuallyDisabled ?? r.disabled);
            const st = legacyInactive && !r.st ? ST_X : r.st;
            return { ...r, loaded, st };
          }));
        }
        if (parsed.oayerRows) {
          setOayerRows(parsed.oayerRows.map((r: OayerRow & { disabled?: boolean; manuallyDisabled?: boolean }) => {
            const loaded = r.loaded ?? !!r.updated?.trim();
            const legacyInactive = !!(r.manuallyDisabled ?? r.disabled);
            const st = legacyInactive && !r.st ? ST_X : r.st;
            return { ...r, loaded, st };
          }));
        }
        if (parsed.bbRows) {
          // bb_step → bb_layer 필드명 변경 호환: 구버전 저장 문서 지원
          // - 아주 구버전: bb_step = layerid 값 (bb_layer 없음) → bb_layer로 마이그레이션, 새 bb_step = ''
          // - 중간 버전: bb_layer 있음, bb_step 없음 → bb_step = ''
          // - 현재 버전: 둘 다 있음
          type LegacyBbRow = Omit<BbTableRow, 'bb_layer' | 'bb_step'> & { bb_layer?: string; bb_step?: string };
          setBbRows(parsed.bbRows.map((r: LegacyBbRow) => {
            const hasBbLayer = r.bb_layer != null;
            // 레거시 행(entryId 없음, entryIdx만)은 백필된 항목 id로 링크해 위치 비의존 색상/매핑을 재현한다.
            const entryId = r.entryId ?? (r.entryIdx != null ? loadedBbEntries[r.entryIdx]?.id : undefined);
            return {
              ...r,
              entryId,
              bb_layer: r.bb_layer ?? r.bb_step ?? '',
              bb_step: hasBbLayer ? (r.bb_step ?? '') : '',
            } as BbTableRow;
          }));
          const existingJayerIds = parsed.bbRows
            .map((row: BbTableRow) => row.sourceJayerRowId)
            .filter(Boolean);
          setMappedJayerRowIds(new Set(existingJayerIds));
        }
      } catch {
        // 저장된 JSON 파싱 실패 → 조용히 빈 폼으로 두면 저장/상신 시 기존 문서를 덮어쓸 위험이 있으므로 차단
        isLoadingEditRef.current = false;
        setLoadError(true);
        addToast(t('request.edit_load_failed'), 'error');
      }
    }).catch(() => {
      // 문서 조회(네트워크) 실패 → 동일하게 덮어쓰기 방지
      isLoadingEditRef.current = false;
      setLoadError(true);
      addToast(t('request.edit_load_failed'), 'error');
    });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editDocId, peerReviewDocId]);

  // 전체 가이드 투어: 부모(GuideTourStepPreview)가 보낸 명령 수신 — 실제 상태/핸들러로 시연
  useEffect(() => {
    if (!isTourMode) return;
    let activeTok: { cancelled: boolean } | null = null;
    let paused = false;
    const rawSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
    // 일시정지를 반영하는 sleep — paused 동안에는 경과 시간을 세지 않아 그 자리에서 멈추고, 재생 시 이어서 진행한다.
    const sleep = async (ms: number) => {
      let elapsed = 0;
      while (elapsed < ms) {
        if (paused) { await rawSleep(60); continue; }
        await rawSleep(60);
        elapsed += 60;
      }
    };

    const setJayerCellById = (id: string, field: keyof JayerRow, val: string) =>
      setJayerRows((rows) => rows.map((r) => (r.id === id ? { ...r, [field]: val } : r)));

    const cellRect = (sel: string): DOMRect | null =>
      document.querySelector(sel)?.getBoundingClientRect() ?? null;
    // sel 위치로 커서 이동. scroll=true면 요소를 화면 안으로 스크롤해 잘리지 않게 한다.
    const moveCursor = async (sel: string, scroll = false) => {
      const el = document.querySelector(sel);
      if (el && scroll) { el.scrollIntoView({ block: 'center', inline: 'nearest' }); await sleep(320); }
      const r = el?.getBoundingClientRect();
      if (r) setTourJCursor({ x: r.left + r.width * 0.5, y: r.top + r.height * 0.5 });
      await sleep(480);
    };
    // 커서가 버튼을 '누르는' 연출: 버튼 눌림 효과 + 커서 클릭 리플
    const pressButton = async (sel: string) => {
      const el = document.querySelector(sel);
      setTourJClicking(true);
      el?.classList.add('tour-pressed');
      await sleep(300);
      el?.classList.remove('tour-pressed');
      setTourJClicking(false);
    };
    const showChip = (sel: string, kind: 'copy' | 'paste') => {
      const r = cellRect(sel);
      if (r) setTourJChip({ kind, x: r.right + 8, y: r.top - 6 });
    };

    // J-ayer: 실제 표 위에서 커서 이동 → 1행 입력 → 복사(Ctrl+C) → 아래로 드래그 선택 →
    // 붙여넣기(Ctrl+V) → step·item_id(바코드) 자동 채움까지 직접 연출한다.
    const runJayerAnim = async (tok: { cancelled: boolean }) => {
      const seed = makeTourJayerRows();
      setJayerRows(seed);
      setTourJChip(null);
      jayerCellSel.clearCellSelection();
      await sleep(650); if (tok.cancelled) return;

      await moveCursor('[data-jtour="product_name-0"]'); if (tok.cancelled) return;
      setJayerCellById(seed[0].id, 'product_name', TOUR_JAYER_PRODUCT);
      await sleep(550); if (tok.cancelled) return;

      // 복사
      jayerCellSel.selectCells([{ rowId: seed[0].id, col: 'product_name' }]);
      showChip('[data-jtour="product_name-0"]', 'copy');
      await sleep(950); if (tok.cancelled) return;
      setTourJChip(null);
      await sleep(250); if (tok.cancelled) return;

      // 아래로 드래그 선택
      for (let i = 1; i < seed.length; i += 1) {
        await moveCursor(`[data-jtour="product_name-${i}"]`); if (tok.cancelled) return;
        jayerCellSel.selectCells(seed.slice(1, i + 1).map((r) => ({ rowId: r.id, col: 'product_name' })));
        await sleep(260); if (tok.cancelled) return;
      }

      // 붙여넣기
      showChip(`[data-jtour="product_name-${seed.length - 1}"]`, 'paste');
      await sleep(550); if (tok.cancelled) return;
      for (let i = 1; i < seed.length; i += 1) {
        setJayerCellById(seed[i].id, 'product_name', TOUR_JAYER_PRODUCT);
        await sleep(200); if (tok.cancelled) return;
      }
      setTourJChip(null);
      jayerCellSel.clearCellSelection();
      await sleep(450); if (tok.cancelled) return;

      // step → item_id(바코드) 자동 채움
      for (let i = 0; i < seed.length; i += 1) {
        setJayerCellById(seed[i].id, 'step', TOUR_JAYER_STEPS[i]);
        setJayerCellById(seed[i].id, 'item_id', TOUR_JAYER_ITEMS[i]);
        await sleep(300); if (tok.cancelled) return;
      }
      await sleep(400);
      setTourJCursor(null);
    };

    // BB 자동 채움(설명): 패널 열기만 — 적용은 별도 단계에서 커서로 직접 누른다.
    const runBbAutofillOpen = async (tok: { cancelled: boolean }) => {
      setShowAutoFillPanel(false);
      setBbRows([]);
      setMappedJayerRowIds(new Set());
      setActiveBbTab(0);
      setTourJCursor(null);
      setTourJClicking(false);
      await sleep(500); if (tok.cancelled) return;
      tourRef.current?.handleOpenAutoFillPanel();   // 범위 1개 시드(10~50, BB제품1)
    };

    // BB 자동 채움(적용): 커서를 '적용' 버튼으로 이동(스크롤로 보이게) → 눌러서 BB제품1 3행 생성
    const runBbAutofillApply = async (tok: { cancelled: boolean }) => {
      await sleep(400); if (tok.cancelled) return;
      await moveCursor('[data-bbtour="autofill-apply"]', true); if (tok.cancelled) return;
      await sleep(250); if (tok.cancelled) return;
      await pressButton('[data-bbtour="autofill-apply"]'); if (tok.cancelled) return;
      tourRef.current?.handleApplyAutoFill();        // BB제품1 3행 생성
      await sleep(700);
      setTourJCursor(null);
    };

    // BB 매핑: 커서로 BB제품2 탭 클릭 → 원본 행(Layer 40·50) 선택 → 외부데이터 매핑 → 적용(아래에 BB제품2 행 추가)
    const runBbMapping = async (tok: { cancelled: boolean }) => {
      setTourJCursor(null);
      await sleep(500); if (tok.cancelled) return;
      // 외부 데이터 탭을 커서로 BB제품2로 전환하는 모습
      await moveCursor('[data-bbtour="bbtab-1"]'); if (tok.cancelled) return;
      setActiveBbTab(1);
      await sleep(500); if (tok.cancelled) return;

      const mapOne = async (layer: string): Promise<boolean> => {
        const target = tourRef.current?.jayerRows.find((r) => !isRowInactive(r.st) && r.layerid === layer);
        const ext = tourRef.current?.bbExternalData[1]?.find((s) => s.layerid === layer);
        if (!target || !ext) return false;
        await moveCursor(`[data-bbtour="jrow-${layer}"]`); if (tok.cancelled) return false;
        setSelectedJayerRowId(target.id);
        await sleep(500); if (tok.cancelled) return false;
        await moveCursor(`[data-bbtour="ext-${layer}"]`); if (tok.cancelled) return false;
        tourRef.current?.handleStageMapping({
          id: `tour-ext-${layer}`,
          bb_process_id: ext.processid,
          bb_name: 'BB제품2',
          bb_step: ext.descript,
          bb_ss: ext.stepseq,
          layerid: ext.layerid,
        });
        await sleep(700);
        return true;
      };

      if (!(await mapOne('40'))) return;
      if (tok.cancelled) return;
      await mapOne('50');
      if (tok.cancelled) return;

      await moveCursor('[data-bbtour="map-apply"]', true); if (tok.cancelled) return;
      await sleep(250); if (tok.cancelled) return;     // 적용 버튼 위에서 잠깐 멈춤
      await pressButton('[data-bbtour="map-apply"]'); if (tok.cancelled) return;
      tourRef.current?.handleApplyMappings();          // BB제품2 2행 추가 → 결과표에 두 제품 모두 반영
      await sleep(700);
      setTourJCursor(null);
    };

    const openSubmitDemo = () => {
      setSubmitNote(t('guide.tour.steps.request.flow.submit_note_sample'));
      setDesignees([{ loginid: 'tour-reviewer', name: t('guide.tour.steps.request.flow.submit_designee_sample') }]);
      setConfirmOpen(true);
    };

    // 챕터 되감기(seek) 즉시 복원: 부모(프리뷰)가 정주행 중 캡처해 둔 스냅샷을 주입한다.
    const applySnapshot = (s: TourSnapshot) => {
      setStep(s.step);
      setDetail(s.detail);
      setJayerRows(s.jayerRows);
      setBbRows(s.bbRows);
      setOayerInfoTab(s.oayerInfoTab);
      setShowAutoFillPanel(s.showAutoFillPanel);
      setBbAutoFillRanges(s.bbAutoFillRanges);
      setStagedMappings(s.stagedMappings);
      setMappedJayerRowIds(new Set(s.mappedJayerRowIds));
      setActiveBbTab(s.activeBbTab);
      setConfirmOpen(s.confirmOpen);
      setSubmitNote(s.submitNote);
      setDesignees(s.designees);
      // 임시 커서/칩 오버레이는 항상 정리
      setTourJCursor(null);
      setTourJChip(null);
      setTourJClicking(false);
    };

    const onMsg = (e: MessageEvent) => {
      if (e.origin !== window.location.origin) return;
      const d = e.data;
      if (!d || d.type !== 'guide-tour-cmd') return;
      // 일시정지/재생은 진행 중인 데모를 취소하지 않고 paused 플래그만 토글한다.
      if (d.cmd === 'pause') { paused = true; return; }
      if (d.cmd === 'resume') { paused = false; return; }
      // 스냅샷 요청: 현재 투어 상태를 부모(프리뷰)로 회신한다(진행 중 데모 취소 안 함).
      if (d.cmd === 'snapshot') {
        window.parent?.postMessage(
          { type: 'guide-tour-state', index: d.index, state: snapStateRef.current },
          window.location.origin,
        );
        return;
      }
      if (activeTok) activeTok.cancelled = true;
      const tok = { cancelled: false };
      activeTok = tok;

      switch (d.cmd) {
        case 'step':
          setConfirmOpen(false);
          setShowAutoFillPanel(false);
          setTourJCursor(null);
          setTourJChip(null);
          setTourJClicking(false);
          if (typeof d.step === 'number') setStep(Math.min(5, Math.max(1, d.step)));
          break;
        case 'restore':
          // 부모가 보낸 스냅샷으로 그 챕터의 정확한 상태를 즉시 복원
          if (d.state) applySnapshot(d.state as TourSnapshot);
          break;
        // 참조 요청서 Merge 블록은 Merge 사용 기타 목적을 골라야 열린다.
        case 'merge-demo':
          setDetail((dd) => ({ ...dd, other_purpose: [TOUR_MERGE_PURPOSE] }));
          break;
        // ADI CD 변경 표(행 단위 '미등록' 포함)를 연다. ADI CD 변경은 요청 목적이라 이 값이 켜져 있는
        // 동안은 request_purpose 도 함께 바뀐다 — 다음 'purpose-reset' 에서 시드 값으로 되돌린다.
        case 'adi-demo':
          setDetail((dd) => ({
            ...dd,
            request_purpose: ADI_CD_CHANGE_PURPOSE,
            adi_cd_before: makeTourAdiCdBefore(),
            adi_cd_after: makeTourAdiCdAfter(),
          }));
          break;
        // 기타 목적/ADI CD 변경 시연을 끝내고 Step1 을 시드 상태로 되돌린다(이후 단계에 영향이 없도록).
        case 'purpose-reset':
          setDetail((dd) => ({
            ...dd,
            request_purpose: makeTourDetail().request_purpose,
            other_purpose: [],
            adi_cd_before: [],
            adi_cd_after: [],
          }));
          break;
        // Validation System 은 자동 선택되지 않는다 — 상신자가 직접 '대상'을 고르는 장면.
        case 'vs-select':
          setVsManuallySet(true);
          setDetail((dd) => ({ ...dd, validation_system: VS_TARGET }));
          break;
        case 'map-reset':
          setDetail((dd) => ({
            ...dd,
            map_type: 'NEW',
            only_prodc: 'No',
            py_apply: '',
            final_yn: '',
            final_entries: [],
            map_change: MAP_NO_CHANGE,
            map_value_x: '',
            map_value_y: '',
            map_reason: '',
            ea_change: EA_NO_CHANGE,
            // 바로 위에서 map_type='NEW'·only_prodc='No' 로 되돌리므로 300 이다
            ea_value: eaDefaultValue('No'),
            mshot_change: '없음',
          }));
          break;
        case 'map-deviation':
          setDetail((dd) => ({ ...dd, map_change: '변경 있음', map_value_x: '1.2', map_value_y: '0.8', map_reason: '신규 라인 보정' }));
          break;
        case 'map-exception':
          setDetail((dd) => ({ ...dd, ea_change: '변경 있음', ea_value: '예외구역 A' }));
          break;
        case 'map-xmark':
          setDetail((dd) => ({ ...dd, mshot_change: '추가' }));
          break;
        case 'jayer-anim':
          runJayerAnim(tok);
          break;
        case 'oayer-table':
          setOayerInfoTab('table');
          break;
        case 'oayer-info':
          setOayerInfoTab('info');
          break;
        case 'bb-autofill-open':
          runBbAutofillOpen(tok);
          break;
        case 'bb-autofill-apply':
          runBbAutofillApply(tok);
          break;
        case 'bb-mapping':
          runBbMapping(tok);
          break;
        case 'open-submit':
          openSubmitDemo();
          break;
        case 'submitted':
          setConfirmOpen(false);
          addToast(t('guide.tour.steps.request.flow.submitted_toast'), 'success');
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
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isTourMode]);

  // 동료 PL 지정 드롭다운 외부 클릭 감지
  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (designeeContainerRef.current && !designeeContainerRef.current.contains(e.target as Node)) {
        setDesigneeDropdownOpen(false);
        setDropdownRect(null);
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  // 통보자 지정 드롭다운 외부 클릭 감지
  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (notifierContainerRef.current && !notifierContainerRef.current.contains(e.target as Node)) {
        setNotifierDropdownOpen(false);
        setNotifierDropdownRect(null);
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  // 후결자 지정 드롭다운 외부 클릭 감지
  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (postApproverContainerRef.current && !postApproverContainerRef.current.contains(e.target as Node)) {
        setPostApproverDropdownOpen(false);
        setPostApproverDropdownRect(null);
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  // 영업/기술지원 합의자 지정 드롭다운 외부 클릭 감지
  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (salesAgreerContainerRef.current && !salesAgreerContainerRef.current.contains(e.target as Node)) {
        setSalesAgreerDropdownOpen(false);
        setSalesAgreerDropdownRect(null);
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  // 지정 PL 추가/제거 (다중, 전원 합의)
  const addDesignee = (u: UserWithRole) => {
    setDesignees((prev) =>
      prev.some((d) => d.loginid === u.loginid)
        ? prev
        : [...prev, { loginid: u.loginid, name: `${u.name} (${u.deptname})` }]
    );
    setDesigneeError('');
  };
  const removeDesignee = (loginid: string) => {
    setDesignees((prev) => prev.filter((d) => d.loginid !== loginid));
  };

  // 통보자 추가/제거 — detail.notifiers(폼 상태)에 반영되어 상신 시 함께 저장된다.
  const addNotifier = (u: UserWithRole) => {
    setDetail((prev) =>
      (prev.notifiers ?? []).some((n) => n.loginid === u.loginid)
        ? prev
        : { ...prev, notifiers: [...(prev.notifiers ?? []), { loginid: u.loginid, name: u.name }] }
    );
  };
  const removeNotifier = (loginid: string) => {
    setDetail((prev) => ({ ...prev, notifiers: (prev.notifiers ?? []).filter((n) => n.loginid !== loginid) }));
  };

  // 현재 통보처 중 이메일 미등록(발송 제외) 대상 — 통보처 후보 목록(mail 포함)으로 판별
  const noMailNotifiers = (detail.notifiers ?? []).filter((n) => {
    const u = notifierUserOptions.find((o) => o.loginid === n.loginid);
    return u ? !u.mail : false;
  });

  // 주소록 불러오기 — 현재 통보처를 주소록 구성원으로 '덮어쓰기'
  const applyAddressBook = (book: AddressBook) => {
    setDetail((prev) => ({
      ...prev,
      notifiers: book.members.map((m) => ({ loginid: m.loginid, name: m.name })),
    }));
    setAbLoadOpen(false);
    const noMail = book.members.filter((m) => !m.has_mail).length;
    if (noMail > 0) {
      addToast(t('addressbook.warn_no_mail', { count: noMail }), 'warning');
    }
    addToast(t('addressbook.loaded', { name: book.name }), 'success');
  };
  // 나만의 그룹 불러오기 — 그룹 멤버를 현재 통보처에 '추가'한다.
  // 주소록(loadAddressBook)은 세트 교체가 목적이라 덮어쓰지만, 그룹은 여러 개를 겹쳐
  // 넣을 수 있어야 하므로 append 하고 이미 담긴 사람과 본인은 건너뛴다.
  const loadNotifierGroup = (group: UserGroup) => {
    const existing = new Set((detail.notifiers ?? []).map((n) => n.loginid));
    const added = group.members.filter(
      (m) => m.loginid !== currentUser.username && !existing.has(m.loginid)
    );
    setGroupLoadOpen(false);
    setGroupLoadRect(null);
    setGroupLoadQuery('');
    if (added.length === 0) {
      addToast(t('request.notifier_group_none_added', { name: group.name }), 'warning');
      return;
    }
    setDetail((prev) => ({
      ...prev,
      notifiers: [...(prev.notifiers ?? []), ...added.map((m) => ({ loginid: m.loginid, name: m.name }))],
    }));
    const noMail = added.filter((m) => !m.mail).length;
    if (noMail > 0) {
      addToast(t('addressbook.warn_no_mail', { count: noMail }), 'warning');
    }
    addToast(t('request.notifier_group_loaded', { name: group.name, count: added.length }), 'success');
  };

  const loadAddressBook = (book: AddressBook) => {
    if ((detail.notifiers ?? []).length > 0) {
      setAbConfirm({
        message: t('addressbook.load_overwrite_confirm', { name: book.name, cur: (detail.notifiers ?? []).length, next: book.member_count }),
        onConfirm: () => applyAddressBook(book),
      });
    } else {
      applyAddressBook(book);
    }
  };

  // 주소록으로 저장 — 기존 선택 시 덮어쓰기(확인), 새 이름이면 신규 생성
  const persistAddressBook = async (mode: 'create' | 'update', idOrName: number | string) => {
    const members = (detail.notifiers ?? []).map((n) => ({ loginid: n.loginid, name: n.name }));
    try {
      if (mode === 'update') {
        await addressBooksAPI.update(idOrName as number, { members });
      } else {
        await addressBooksAPI.create(idOrName as string, members);
      }
      setAddressBooks(await addressBooksAPI.list());
      setAbSaveOpen(false);
      setAbSaveNewName('');
      setAbSaveMode('new');
      addToast(t('addressbook.saved'), 'success');
    } catch {
      addToast(t('common.process_error'), 'error');
    }
  };
  const saveAddressBook = () => {
    if ((detail.notifiers ?? []).length === 0) {
      addToast(t('addressbook.empty_save'), 'warning');
      return;
    }
    if (abSaveMode !== 'new') {
      const book = addressBooks.find((b) => b.id === abSaveMode);
      if (!book) return;
      setAbConfirm({
        message: t('addressbook.save_overwrite_confirm', { name: book.name, count: (detail.notifiers ?? []).length }),
        onConfirm: () => persistAddressBook('update', book.id),
      });
      return;
    }
    const name = abSaveNewName.trim();
    if (!name) {
      addToast(t('addressbook.name_required'), 'warning');
      return;
    }
    const dup = addressBooks.find((b) => b.name === name);
    if (dup) {
      setAbConfirm({
        message: t('addressbook.save_overwrite_confirm', { name: dup.name, count: (detail.notifiers ?? []).length }),
        onConfirm: () => persistAddressBook('update', dup.id),
      });
    } else {
      persistAddressBook('create', name);
    }
  };
  // Derived booleans for Step 1 conditional rendering
  const isMapRegistered = isMapRegisteredType(detail.map_type);
  const isOnlyMap = detail.request_purpose === ONLY_MAP_PURPOSE;
  // 'MAP 삭제': Only MAP 과 동일하게 MAP 정보만 작성한다(J/O/Backbone 비움 + Step1 부가항목 잠금).
  const isMapDeleteEdit = detail.request_purpose === MAP_DELETE_EDIT_PURPOSE;
  // Step1 부가 입력(기타 목적·흐름도·Backbone·참조 요청서) 잠금 + STEP3~5 비움 대상 목적.
  const isMapOnlyScope = isOnlyMap || isMapDeleteEdit;
  // '요청 목적 > ADI CD 변경' — MAP 정보까지 포함해 STEP1 의 ADI CD 표 외에는 아무것도 작성하지
  // 않는다(기타 목적도 선택할 수 없다). 다른 요청 목적과 동시 선택은 불가능하다(요청 목적은 단일값).
  const isAdiCdChange = detail.request_purpose === ADI_CD_CHANGE_PURPOSE;
  // Step1 부가 입력을 잠그는 대상 전체(MAP 전용 두 목적 + ADI CD 변경).
  const isStep1OnlyScope = isMapOnlyScope || isAdiCdChange;
  // (2026-08) 이 목적들은 J-ayer·O-ayer·Backbone 을 아예 작성하지 않는다. 예전에는 그 단계들에
  // 들어가 입력까지 할 수 있었지만 저장 시 전부 버려져(빈 배열) 혼란을 줬다 — 이제 단계 자체를
  // 막고 마지막으로 작성하는 단계에서 바로 상신한다.
  // ADI CD 변경은 MAP 정보(2단계)도 작성하지 않으므로 STEP1 에서 바로 상신한다.
  const lastStep = isAdiCdChange ? 1 : (isMapOnlyScope ? STEP_MAP_INFO : STEP_LAST);
  /** 이 의뢰서에서 들어갈 수 없는 단계(인디케이터에 흐리게 표시) */
  const disabledSteps = useMemo(
    () => Array.from({ length: STEP_LAST - lastStep }, (_, i) => lastStep + 1 + i),
    [lastStep],
  );
  // claude 수정 (2026-12-10): 포피바라에 넘길 값 — 결재 경로 미리보기(백엔드 계산)·STEP1 빈 필수 칸·요청 기준으로 계산한 요청 목적
  const popyEnabled = !isTourMode && !popyHidden;
  const popyRoute = useRoutePreview({
    detail, jayerRows, postApproverCount: postApprovers.length, enabled: popyEnabled,
  });
  const popyMissingRequired = useMemo(
    () => (step === 1
      ? DETAIL_REQUIRED.filter((f) => !String(detail[f] ?? '').trim()).map((f) => t(`request.${f}` as never) as string)
      : []),
    [step, detail, t],
  );
  const popyExpectedPurpose = useMemo(
    () => computeExpectedRequestPurpose(jayerRows, oayerRows) ?? '',
    [jayerRows, oayerRows],
  );
  const notifyPopyErrors = (messages: string[]) => setPopyErrorEvent({ id: Date.now(), messages });
  // claude 수정 (2026-10-16): 참조 요청서 '없음' 모드 — 변경전/변경후 표를 지금 J/O 표와 대조한 결과(셀 오류 표시용).
  // '다음'·상신 관문(addBaGateError)도 같은 함수로 다시 계산한다.
  const baManualCheck = useMemo(
    () => (detail.merge_ref_mode === 'none' && detail.merge_applied
      ? checkManualPairsAgainstLayers(detail.merge_pairs ?? [], jayerRows, oayerRows)
      : null),
    [detail.merge_ref_mode, detail.merge_applied, detail.merge_pairs, jayerRows, oayerRows],
  );
  // claude 수정 (2026-10-20): 요청 기준 충돌 오류(merge_noc_conflict — 상신 안전망)가 났을 때 지금도 충돌 중인 변경후 행 — 셀 빨간 표시용.
  // 오류가 난 뒤에만 표시하고, 충돌을 고치면 바로 사라진다. ('확정'은 충돌 행의 요청 기준을 비우고 진행하므로 이 오류를 내지 않는다.)
  const baNocConflictPairIds = useMemo(
    () => new Set(errors.merge_noc_conflict
      ? findRefDocNocConflictPairIds(detail.merge_pairs ?? [], jayerRows, oayerRows)
      : []),
    [errors.merge_noc_conflict, detail.merge_pairs, jayerRows, oayerRows],
  );
  // claude 수정 (2026-10-19): 참조 요청서 '없음' 표의 구분·판정이 정하는 상세 목적(null 이면 자동 선택 안 함).
  // 구분이 O 뿐이면 'Overlay만 변경' 단독이 되어 backend skip_j_stage 로 J 단계가 빠진다. Step1 은 이 값으로 버튼을 잠근다.
  const autoOtherPurpose = useMemo(
    () => (detail.merge_ref_mode === 'none' && detail.merge_applied && isMergePurposeSelected(detail.other_purpose)
      ? deriveAutoOtherPurpose(detail.merge_pairs ?? [], detail.other_purpose)
      : null),
    [detail.merge_ref_mode, detail.merge_applied, detail.merge_pairs, detail.other_purpose],
  );
  useEffect(() => {
    if (!autoOtherPurpose || sameOtherPurpose(autoOtherPurpose, detail.other_purpose)) return;
    setDetail((prev) => ({ ...prev, other_purpose: autoOtherPurpose }));
    if (errors['other_purpose']) setErrors((prev) => ({ ...prev, other_purpose: '' }));
    addToast(t('request.toast_other_purpose_auto', { list: autoOtherPurpose.join(', ') }), 'info');
  }, [autoOtherPurpose]); // eslint-disable-line react-hooks/exhaustive-deps
  // claude 수정 (2026-10-20): 참조 요청서 '없음' 변경전/변경후 표가 켜져 있는 동안 J/O 표의 st 는 표가 정한다 —
  // '확정'을 누르는 순간 변경후 값과 같은 J/O 행은 'O', 나머지는 모두 'X' 가 되고, 표가 켜져 있는 동안 st 를 직접 바꿀 수 없다.
  // 상세 목적을 모두 해제하면 표가 꺼지므로 잠금만 풀린다(st 값은 그대로).
  const refDocStLocked = detail.merge_ref_mode === 'none' && detail.merge_applied && isMergePurposeSelected(detail.other_purpose);
  const refDocStTargets = useMemo(
    () => (refDocStLocked ? computeRefDocStTargets(detail.merge_pairs ?? [], jayerRows, oayerRows) : null),
    [refDocStLocked, detail.merge_pairs, jayerRows, oayerRows],
  );
  // 확정 뒤 J/O 표가 바뀌어(행 추가·삭제, 값 변경) 확정 때 정한 st 와 맞지 않게 되면 확정을 푼다 — STEP1 에서 다시 확정해야 한다.
  // claude 수정 (2026-12-01): '최신값 다시 불러오기'로 풀린 경우엔 STEP1 참조 요청서 블록으로 이동 + 빨간 깜빡임 + 전용 토스트
  useEffect(() => {
    if (!refDocStTargets || !detail.merge_confirmed) return;
    if (isRefDocStApplied(refDocStTargets, jayerRows, oayerRows)) return;
    setDetail((prev) => ({ ...prev, merge_confirmed: false }));
    if (reloadReleasePendingRef.current) {
      reloadReleasePendingRef.current = false;
      addToast(t('request.toast_ba_confirm_released_reload'), 'warning');
      clearAutoBorrowHighlight();
      setStep(STEP_DETAIL);
      flashErrorBlock(REF_DOC_BLOCK_SELECTOR);
      return;
    }
    addToast(t('request.toast_ba_confirm_released'), 'warning');
  }, [refDocStTargets]); // eslint-disable-line react-hooks/exhaustive-deps
  // 위 effect 다음에 실행된다 — 불러오기로 바뀐 표가 한 번 반영되면(확정이 풀렸든 아니든) 표시를 지워,
  // 뒤이은 다른 변경(STEP3 행 추가 등)으로 풀릴 때 이동하지 않게 한다.
  useEffect(() => {
    reloadReleasePendingRef.current = false;
  }, [jayerRows, oayerRows]);
  // StepMap 에서 '수정'/'삭제' 를 고른 상태 — 이유 입력칸만 남기고 나머지 MAP 블록은 숨긴다.
  const isMapReasonMode = isMapDeleteEditType(detail.map_type);
  // '연구소 제품'(Only MAP 전용) — 선택 시 기존 C가문 후결자 기능이 그대로 켜진다.
  const isLabProduct = detail.other_purpose.includes(OTHER_PURPOSE_LAB);
  // 상신 시 후결자 지정이 필수인가 — C가문 또는 연구소 제품.
  // (결재 경로·후결자 생성 로직은 그대로이고, 이 '문을 여는 조건'만 넓힌 것이다)
  // (isProdc 는 아래에서 선언되므로 TDZ 를 피해 detail 로 직접 판정한다)
  const requiresPostApprover = detail.only_prodc === 'Yes' || isLabProduct;
  // 상신 시 영업/기술지원 합의자 지정이 필수인가 — 예외 구역을 '변경 있음'으로 두고
  // 값까지 기본값(일반 300 / C가문 500)과 다르게 바꿨을 때.
  // 백엔드 RequestDocument.requires_sales_agreer 와 같은 기준이어야 한다.
  const requiresSalesAgreer =
    detail.ea_change === EA_HAS_CHANGE
    && !!detail.ea_value?.trim()
    && !isEaDefaultValue(detail.ea_value, detail.only_prodc);
  // 합의자가 필수였다가 필수가 아니게 되는 순간(변경 없음 전환·값을 기본값으로 되돌림·C가문 전환 등)
  // 합의자 블록이 사라지므로, 사용자가 볼 수도 지울 수도 없는 선택값이 상신되지 않게 전부 초기화한다.
  // true→false 전환만 감지한다 — 문서를 불러올 때(false→true 또는 계속 false)는 저장된 지정을 건드리지 않는다.
  const prevRequiresSalesAgreerRef = useRef(requiresSalesAgreer);
  useEffect(() => {
    if (prevRequiresSalesAgreerRef.current && !requiresSalesAgreer) {
      setSalesAgreers([]);
      setSalesAgreerSearch('');
      setSalesAgreerNoneReason('');
      setSalesAgreerNone(false);
    }
    prevRequiresSalesAgreerRef.current = requiresSalesAgreer;
  }, [requiresSalesAgreer]);
  // claude 수정 (2026-12-02): 상신 모달 후결자·합의자 미지정 문구는 지정(또는 사유 입력)하는 즉시 지운다
  useEffect(() => {
    if (postApprovers.length > 0) setPostApproverError('');
  }, [postApprovers.length]);
  useEffect(() => {
    if (salesAgreers.length > 0 || salesAgreerNoneReason.trim()) setSalesAgreerError('');
  }, [salesAgreers.length, salesAgreerNoneReason]);
  // ADI CD 변경 표(STEP1 인라인)를 보여줄지 — 이제 요청 목적 자체이므로 isAdiCdChange 와 같다.
  const isAdiCdSelected = isAdiCdChange;
  const hasMapChange = detail.map_change === '변경 있음';
  const hasEaChange = detail.ea_change === EA_HAS_CHANGE;
  const isProdc = detail.only_prodc === 'Yes';
  // ===== C가문 '제품 해당 위치'(prodc_scope) 파생 판정 =====
  // 게이트: 위치를 고르기 전에는 C가문 하위 입력(판별 정보·지도편차·X표시 이미지)을 전부 잠근다.
  const prodcScopeSet = !!detail.prodc_scope;
  const isOnlyTopScope = detail.prodc_scope === 'only_top';
  const isOnlyBottomScope = detail.prodc_scope === 'only_bottom';
  /** ONLY 스코프에서 '쓰지 않는' 리전인가 — 값 초기화·잠금·필수해제 대상 */
  const prodcRegionOff = (region: CRegion) =>
    (isOnlyTopScope && region !== 'top') || (isOnlyBottomScope && region !== 'bottom');
  /** 게이트 + ONLY 스코프 + CLONE/EXISTING 을 합친 리전 최종 잠금 판정 */
  const prodcLocked = (region: CRegion) =>
    isMapRegistered || !prodcScopeSet || prodcRegionOff(region);
  // claude 수정 (2026-12-29): 지도 편차에 '중간' 추가 — 중간은 사용 여부가 '사용'일 때만 입력할 수 있다
  /** 리전 지도편차가 실제로 '변경 있음'으로 살아있는가(X/Y 입력·필수 판정의 기준) */
  const regionHasMapChange = (region: CRegion, d: DetailFormState = detail) =>
    !prodcRegionOff(region)
    && (region !== 'middle' || d.prodc_middle_use === PRODC_MIDDLE_USED)
    && d[`map_change_${region}`] === MAP_HAS_CHANGE;
  const anyRegionMapChange = C_REGIONS.some((r) => regionHasMapChange(r));
  const mshotDeleteMode = detail.mshot_change === '삭제';
  const mshotEditAddMode = detail.mshot_change === '추가' || detail.mshot_change === '수정';
  // claude 수정 (2026-11-10): '숫자 확인 필수' — PPPP 판정으로 해당 여부 자동 고정 · 숫자 ≥ 기준값이면 사진 필수 · 조건 해제 시 초기화
  // 판정 = MAP 목적 NEW + J/O 의 모든 행(활성·비활성 무관) 중 pp 에 판정 단어 포함(대소문자 무관).
  // claude 수정 (2026-11-10): 도입 전 문서(numCheckLegacy)는 판정하지 않는다 — 자동 전환·안내·필수 검증이 모두 꺼진다
  const numCheckByPp = !numCheckLegacy && isNumCheckRequired(detail.map_type, jayerRows, oayerRows);
  const numCheckImages = detail.num_check_images ?? [];
  // claude 수정 (2026-11-11): 사진 필수 판정을 '숫자 ≥ 기준값' → '이상 보기 선택'으로, 기본 빈 칸을 최소 사진 수(2)만큼으로 변경
  const numCheckImageRequired = detail.num_check === NUM_CHECK_APPLIES
    && isNumCheckImageRequired(detail.num_check_value);
  // 사진 + 빈 칸이 최소 사진 수(NUM_CHECK_MIN_IMAGES)보다 적지 않도록 빈 칸을 보여준다.
  const numCheckBaseEmptySlots = Math.max(0, NUM_CHECK_MIN_IMAGES - numCheckImages.length);
  const numCheckEmptySlots = Math.max(numCheckExtraSlots, numCheckBaseEmptySlots);
  // claude 수정 (2026-11-30): MAP 정보 잠금 중이라도 J/O PP 판정 변화로 '해당 있음'이 된 숫자 확인은 값·사진을 다시 입력할 수 있다
  // 기준은 R 이 마지막으로 합의한 회차의 값(numCheckBaseline) — 그 값이 '해당 있음'이 아니면(R 합의 뒤 PPPP 가 새로 생김)
  // 재상신 전까지 몇 번을 저장해도 계속 연다. 기준값이 없으면(스냅샷 없음) 불러온 저장본 기준 대체 규칙 — 저장본이 '해당 있음'이
  // 아니었거나 덜 채워졌으면 연다. 백엔드 RequestDocument._num_check_change_allowed 와 같은 규칙.
  const savedNumCheckDetail: Partial<DetailFormState> = prevParsedRef.current?.detail ?? {};
  const savedNumCheckIncomplete = !(savedNumCheckDetail.num_check_value ?? '').trim()
    || (isNumCheckImageRequired(savedNumCheckDetail.num_check_value)
      && (savedNumCheckDetail.num_check_images ?? []).length < NUM_CHECK_MIN_IMAGES);
  // claude 수정 (2026-12-26): 숫자 확인 제외 분류(.env NUM_CHECK_EXCLUDED_NANO)의 조합법이면 PPPP 가 있어도 '해당 없음'으로 둔다.
  // 결재가 이어지는 문서의 '해당 있음'은 유지한다 — MAP 잠금 문서는 R 이 합의한 값(기준값, 없으면 다 채워진 저장본),
  // MASTER 결재 유지 수정은 저장된 값. 백엔드 RequestDocument._num_check_change_allowed 와 같은 규칙.
  const savedNumCheckApplies = savedNumCheckDetail.num_check === NUM_CHECK_APPLIES && !savedNumCheckIncomplete;
  const numCheckKeepAgreed = mapInfoLocked && numCheckBaseline
    ? numCheckBaseline.num_check === NUM_CHECK_APPLIES
    : (mapInfoLocked || isMasterEditMode) && savedNumCheckApplies;
  const numCheckExcluded = numCheckByPp && !numCheckKeepAgreed
    && isNumCheckExcludedProcess(detail.process_selection, numCheckConfig.excluded_processes);
  const numCheckActive = numCheckByPp && !numCheckExcluded;
  const numCheckUnlocked = mapInfoLocked && !numCheckLegacy && detail.num_check === NUM_CHECK_APPLIES
    && (numCheckBaseline
      ? numCheckBaseline.num_check !== NUM_CHECK_APPLIES
      : ((savedNumCheckDetail.num_check || NUM_CHECK_NONE) !== NUM_CHECK_APPLIES || savedNumCheckIncomplete));
  // 판정이 바뀌면 해당 여부를 맞춘다: 참 → '해당 있음', 거짓 → '해당 없음' + 숫자·사진 비움
  // (조건부 항목 해제 시 숨은 값까지 비우는 R-2~R-5 규칙). deps 가 numCheckActive·numCheckExcluded 라 전환에서만 실행된다.
  // numCheckExcluded 도 보는 이유: '해당 있음'으로 저장된 문서를 나중에 제외된 분류로 열면 numCheckActive 는 계속 거짓이라
  // 그것만으로는 저장값이 비워지지 않는다.
  // 첫 화면은 항상 거짓(map_type 미선택·J/O 없음)이라 저장 문서를 불러와도 저장값을 지우지 않는다.
  // isLoadingEditRef 로 막지 않는 이유: 그 값은 사용자의 일부 조작에서만 풀려, 불러온 문서에서 요청 목적을
  // Only MAP 으로 바꿔 J/O 가 비는 경우에도 값이 남는다(테스트로 확인).
  useEffect(() => {
    if (numCheckActive) {
      // claude 수정 (2026-11-30): R 이 PPPP 상태로 합의한 문서에서 PPPP 가 빠졌다가(값 삭제) 다시 생기면 R 합의 값을 되살린다
      // (칸은 잠긴 채라 비어 있으면 상신이 막히므로 — 사용자 결정). 값·사진이 이미 있으면 건드리지 않는다.
      setDetail((prev) => {
        const restore = mapInfoLocked && numCheckBaseline?.num_check === NUM_CHECK_APPLIES
          && !prev.num_check_value && (prev.num_check_images ?? []).length === 0;
        if (restore && numCheckBaseline) {
          return {
            ...prev,
            num_check: NUM_CHECK_APPLIES,
            num_check_value: numCheckBaseline.num_check_value,
            num_check_images: [...numCheckBaseline.num_check_images],
          };
        }
        return prev.num_check === NUM_CHECK_APPLIES ? prev : { ...prev, num_check: NUM_CHECK_APPLIES };
      });
      return;
    }
    setNumCheckExtraSlots(0);
    setDetail((prev) => (
      prev.num_check === NUM_CHECK_NONE && !prev.num_check_value && (prev.num_check_images ?? []).length === 0
        ? prev
        : { ...prev, num_check: NUM_CHECK_NONE, num_check_value: '', num_check_images: [] }
    ));
    setErrors((prev) => (prev.num_check_value || prev.num_check_images
      ? { ...prev, num_check_value: '', num_check_images: '' } : prev));
  }, [numCheckActive, numCheckExcluded]); // eslint-disable-line react-hooks/exhaustive-deps
  // '이하'를 고르거나 선택을 비우면 사진 영역이 사라지므로 사진·빈 칸도 비운다. 전환에서만 실행 — 위와 같은 이유로 로드 값은 보존된다.
  useEffect(() => {
    if (numCheckImageRequired) return;
    setNumCheckExtraSlots(0);
    setDetail((prev) => ((prev.num_check_images ?? []).length > 0 ? { ...prev, num_check_images: [] } : prev));
    setErrors((prev) => (prev.num_check_images ? { ...prev, num_check_images: '' } : prev));
  }, [numCheckImageRequired]); // eslint-disable-line react-hooks/exhaustive-deps
  // ===== Step 1 Handlers =====
  const handleDetailChange = (
    e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>
  ) => {
    isLoadingEditRef.current = false; // 사용자 상호작용 시 로드 가드 해제
    const { name, value } = e.target;
    setDetail((prev) => ({ ...prev, [name]: value }));
    if (errors[name]) setErrors((prev) => ({ ...prev, [name]: '' }));
  };

  // 이미지 붙여넣기 핸들러 - 백엔드로 업로드
  // claude 수정 (2026-11-10): 하드코딩 한글 토스트를 i18n 키(request.num_check_upload_done/failed 재사용)로 바꾸고 console.error 제거
  const handleImagePaste = async (e: React.ClipboardEvent<HTMLDivElement>, fieldName: 'mshot_image_copy' | 'mshot_image_copy_top' | 'mshot_image_copy_bottom') => {
    const items = e.clipboardData?.items;
    if (!items) return;

    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      if (item.type.indexOf('image') !== -1) {
        const file = item.getAsFile();
        if (file) {
          try {
            const result = await uploadImageAPI.upload(file);
            setDetail((prev) => ({
              ...prev,
              [fieldName]: result.path
            }));
            addToast(t('request.num_check_upload_done'), 'info');
          } catch {
            addToast(t('request.num_check_upload_failed'), 'error');
          }
          e.preventDefault();
          break;
        }
      }
    }
  };

  // claude 수정 (2026-11-10): '숫자 확인 필수' 사진 붙여넣기·추가·삭제 핸들러 신설
  /** 붙여넣은 이미지를 업로드해 target 순번의 사진을 교체하거나(target=순번) 빈 칸에 새로 추가한다(target=null). */
  const handleNumCheckPaste = async (e: React.ClipboardEvent<HTMLDivElement>, target: NumCheckPasteTarget) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    const file = Array.from(items).find((item) => item.type.startsWith('image'))?.getAsFile();
    if (!file) return;
    e.preventDefault();
    isLoadingEditRef.current = false;
    try {
      const result = await uploadImageAPI.upload(file);
      setDetail((prev) => {
        const current = prev.num_check_images ?? [];
        const next = target === null
          ? [...current, result.path]
          : current.map((path, idx) => (idx === target ? result.path : path));
        return { ...prev, num_check_images: next };
      });
      if (target === null) setNumCheckExtraSlots((prev) => Math.max(0, prev - 1));
      if (errors['num_check_images']) setErrors((prev) => ({ ...prev, num_check_images: '' }));
      addToast(t('request.num_check_upload_done'), 'info');
    } catch {
      addToast(t('request.num_check_upload_failed'), 'error');
    }
  };

  /** '사진 추가' — 빈 붙여넣기 칸을 하나 늘린다. */
  // claude 수정 (2026-11-11): 기본 빈 칸 수를 최소 사진 수(2) 기준으로 계산
  const handleNumCheckAddSlot = () => {
    // 최소 사진 수를 채우려고 보이는 기본 빈 칸을 포함해 하나 더 늘린다.
    setNumCheckExtraSlots((prev) => Math.max(prev, numCheckBaseEmptySlots) + 1);
  };

  /** 첨부된 사진 하나를 지운다. */
  const handleNumCheckRemoveImage = (index: number) => {
    isLoadingEditRef.current = false;
    setDetail((prev) => ({ ...prev, num_check_images: (prev.num_check_images ?? []).filter((_, idx) => idx !== index) }));
  };

  /** 빈 붙여넣기 칸 하나를 지운다(사진 + 빈 칸이 최소 사진 수 이하이면 화면에서 삭제 버튼을 숨긴다). */
  // claude 수정 (2026-11-11): 기본 빈 칸 수를 최소 사진 수(2) 기준으로 계산
  const handleNumCheckRemoveEmptySlot = () => {
    setNumCheckExtraSlots((prev) => Math.max(0, Math.max(prev, numCheckBaseEmptySlots) - 1));
  };

  const handleDetailSet = (name: string, value: string | string[]) => {
    isLoadingEditRef.current = false; // 사용자 상호작용 시 로드 가드 해제
    // claude 수정 (2026-10-15): 사용자가 조합법을 바꾸면 3번 자동 YES 판정을 시작한다
    if (name === 'process_selection') interAutoArmedRef.current = true;
    setDetail((prev) => ({ ...prev, [name]: value }));
    if (errors[name]) setErrors((prev) => ({ ...prev, [name]: '' }));
  };

  // claude 수정 (2026-10-15): 'Overlay만 변경' 단독 규칙 — 확인하면 Overlay만 남기거나, Overlay(구 값 포함)를 빼고 누른 항목을 더한다
  const handleOverlayExclusiveConfirm = () => {
    if (!overlayExclusiveConfirm) return;
    const { clicked } = overlayExclusiveConfirm;
    handleDetailSet(
      'other_purpose',
      isOverlayPurpose(clicked)
        ? [clicked]
        : [...detail.other_purpose.filter((v) => !isOverlayPurpose(v)), clicked]
    );
    setOverlayExclusiveConfirm(null);
  };

  /** 'Only MAP'/'MAP 삭제'/'ADI CD 변경' 전환 시 지워질 값이 하나라도 있는가 (확인 모달 노출 판정) */
  // claude 수정 (2026-12-18): 특이사항이 RichTextEditor HTML 이 되어 빈 태그('<p><br></p>')·이미지만 있는 경우를 판정
  const mapOnlyScopeHasData = (): boolean =>
    detail.other_purpose.length > 0 ||
    hasRichNoteContent(detail.change_purpose_note) ||
    detail.flow_chart.some((r) => Object.entries(r).some(([k, v]) => k !== 'id' && !!String(v ?? '').trim())) ||
    detail.bb_entries.some((e) => !!e.location?.trim() || !!e.product?.trim() || !!e.process_id?.trim()) ||
    refDocId !== null ||
    postApprovers.length > 0;

  /** 'ADI CD 변경' 진입 시에만 추가로 검사 — MAP 정보(StepMap 소유 필드)가 기본값과 다르면 지워진다. */
  const mapInfoHasData = (): boolean => {
    const defaults = mapInfoDefaults();
    return (Object.keys(defaults) as (keyof DetailFormState)[]).some((k) => {
      const cur = detail[k];
      const def = defaults[k];
      if (Array.isArray(cur) || Array.isArray(def)) return (cur as unknown[])?.length > 0;
      return String(cur ?? '') !== String(def ?? '');
    });
  };

  const handleRequestPurposeSelect = (val: string) => {
    if (val === detail.request_purpose) return;
    // Only MAP / MAP 삭제 / ADI CD 변경 으로 바꾸면 Step1 부가항목과 J/O/Bb 가 초기화되므로 확인을 받는다.
    // (지울 값이 아예 없으면 모달 없이 바로 적용 — 기존 Only MAP 동작과 동일한 판단)
    if (val === ONLY_MAP_PURPOSE || val === MAP_DELETE_EDIT_PURPOSE || val === ADI_CD_CHANGE_PURPOSE) {
      const hasData = mapOnlyScopeHasData() || (val === ADI_CD_CHANGE_PURPOSE && mapInfoHasData());
      if (detail.request_purpose && hasData) {
        setOnlyMapConfirm({ targetPurpose: val });
        return;
      }
      applyMapOnlyScope(val);
      return;
    }
    // Only MAP → 다른 목적: '연구소 제품'과 지정 후결자는 Only MAP 전용이라 함께 해제한다.
    // MAP 삭제 → 다른 목적: map_type('삭제' 고정값)과 작성한 삭제 이유도 함께 해제한다.
    if (isMapOnlyScope && (isLabProduct || postApprovers.length > 0 || isMapDeleteEdit)) {
      setOnlyMapConfirm({ targetPurpose: val });
      return;
    }
    // ADI CD 변경 → 다른 목적: 표에 입력한 값이 있으면 확인을 받는다(기존 '해제' 동작과 동일한 판단).
    if (isAdiCdChange && adiCdHasData()) {
      setOnlyMapConfirm({ targetPurpose: val });
      return;
    }
    handleDetailSet('request_purpose', val);
    if (isStep1OnlyScope) refetchJoOnLeaveStep1OnlyScope();
  };

  // claude 수정 (2026-10-28): Only MAP·MAP 삭제·ADI CD 변경 진입 때 비운 J/O 를 일반 목적으로 돌아오면 다시 조회한다
  // (조회는 조리법 변경 effect 에서만 일어나 빈 표로 상신되던 문제). 조건은 그 effect 와 같다 — 라인 + 옵션에 있는 조리법.
  const refetchJoOnLeaveStep1OnlyScope = () => {
    if (!detail.line || !detail.process_id || !processIdOptions.includes(detail.process_id)) return;
    fetchJobFileLayerAndPopulateJayer(detail.line, detail.process_id);
    fetchOvlLayerAndPopulateOayer(detail.line, detail.process_id);
  };

  /**
   * 'Only MAP'/'MAP 삭제'/'ADI CD 변경' 적용 → 라인/조합법/제품/조리법/고객/요구사항/생산일을 제외한 Step1 항목 초기화.
   * 세 목적 모두 최소한 StepMap 정보까지만(또는 그보다 더 적게) 작성하므로 초기화 범위가 겹친다.
   */
  const applyMapOnlyScope = (purpose: string) => {
    setDetail((prev) => ({
      ...prev,
      request_purpose: purpose,
      other_purpose: INITIAL_DETAIL.other_purpose,
      flow_chart: [makeRow()],
      change_purpose_note: INITIAL_DETAIL.change_purpose_note,
      bb_entries: INITIAL_DETAIL.bb_entries.map((e) => ({ ...e })),
      // StepMap 정보까지만 필요 → O-layer 정보 탭(partial_shot/TBV·TLV) 초기화
      partial_shot: INITIAL_DETAIL.partial_shot,
      tbvtlv_thickness: INITIAL_DETAIL.tbvtlv_thickness,
      tbvtlv_entries: [],
      // MAP 삭제 는 후보가 '삭제' 하나뿐이라 자동 고정한다(2026-08).
      // 이유는 새로 입력해야 하므로 비운다. Only MAP 은 기존대로 손대지 않는다.
      // claude 수정 (2026-12-01): 예외 구역도 '변경 없음'+기본값으로 되돌린다 — MAP 삭제 모드는 입력칸을 숨기므로
      // 이전 목적에서 입력한 값이 남으면 사용자가 볼 수도 고칠 수도 없는 영업/기술지원 합의자 지정이 필수가 됐다.
      ...(purpose === MAP_DELETE_EDIT_PURPOSE
        ? {
            map_type: MAP_TYPE_DELETE_REQ,
            map_change_reason: INITIAL_DETAIL.map_change_reason,
            ea_change: EA_NO_CHANGE,
            ea_value: eaDefaultValue(prev.only_prodc),
          }
        : {}),
      // ADI CD 변경은 MAP 정보 자체가 필요 없다 — StepMap 이 아예 렌더되지 않으므로 진입 시
      // 한 번만 초기화하면 이후 사용자가 값을 바꿀 방법이 없다. 변경전/변경후 표는 빈 템플릿으로 시작.
      ...(purpose === ADI_CD_CHANGE_PURPOSE
        ? {
            ...mapInfoDefaults(),
            adi_cd_before: Array.from({ length: ADI_CD_TEMPLATE_ROWS }, () => makeAdiCdStep()),
            adi_cd_after: Array.from({ length: ADI_CD_TEMPLATE_ROWS }, () => makeAdiCdStep()),
            adi_cd_extra_targets: [],
          }
        : {}),
    }));
    setAdiCdTargetDraft({ partid_selection: '', process_id: '' });
    setRefDocId(null);
    setRefDocLabel('');
    setRefJayerRows([]);
    setRefOayerRows([]);
    // 후결자는 '연구소 제품'(Only MAP 전용)에 딸린 값이라 목적을 바꾸면 함께 비운다.
    setPostApprovers([]);
    // StepMap 정보까지만 필요 → J-layer/O-layer/Backbone 표 데이터 비우기
    // (빈 행 1개를 남기면 활성 행으로 취급돼 st/new_or_copy 필수 검증에 걸린다 — bbRows처럼 완전히 비운다)
    setJayerRows([]);
    setOayerRows([]);
    setBbRows([]);
    setBbExternalData([]);
    setMappedJayerRowIds(new Set());
    setStagedMappings({});
    setSelectedJayerRowId(null);
    setBbChecked(new Set());
    setErrors((prev) => ({ ...prev, request_purpose: '', bb_entries: '' }));
  };

  /** Only MAP/MAP 삭제/ADI CD 변경 에서 벗어날 때 — 전용 값만 정리한다
   *  ('연구소 제품'·후결자, MAP 삭제의 map_type·이유, ADI CD 변경전/변경후 표). */
  const applyLeaveMapOnlyScope = (purpose: string) => {
    setDetail((prev) => ({
      ...prev,
      request_purpose: purpose,
      other_purpose: prev.other_purpose.filter((o) => o !== OTHER_PURPOSE_LAB),
      // MAP 삭제 진입 시 자동 고정됐던 map_type('삭제')과 작성한 이유는 다른 목적에서 의미가 없으므로 비운다.
      ...(prev.request_purpose === MAP_DELETE_EDIT_PURPOSE
        ? { map_type: INITIAL_DETAIL.map_type, map_change_reason: INITIAL_DETAIL.map_change_reason }
        : {}),
      ...(prev.request_purpose === ADI_CD_CHANGE_PURPOSE
        ? {
            adi_cd_before: INITIAL_DETAIL.adi_cd_before,
            adi_cd_after: INITIAL_DETAIL.adi_cd_after,
            adi_cd_extra_targets: INITIAL_DETAIL.adi_cd_extra_targets,
          }
        : {}),
    }));
    setAdiCdTargetDraft({ partid_selection: '', process_id: '' });
    setPostApprovers([]);
    setErrors((prev) => ({ ...prev, request_purpose: '' }));
  };

  const handleOnlyMapConfirm = () => {
    if (!onlyMapConfirm) return;
    const target = onlyMapConfirm.targetPurpose;
    // 진입(Only MAP·MAP 삭제·ADI CD 변경)이면 전체 초기화, 이탈이면 전용 값만 정리한다.
    if (target === ONLY_MAP_PURPOSE || target === MAP_DELETE_EDIT_PURPOSE || target === ADI_CD_CHANGE_PURPOSE) applyMapOnlyScope(target);
    else {
      applyLeaveMapOnlyScope(target);
      refetchJoOnLeaveStep1OnlyScope();
    }
    setOnlyMapConfirm(null);
  };

  const handleMapTypeSelect = (val: string) => {
    if (val === detail.map_type) return;
    // claude 수정 (2026-10-15): 사용자가 MAP 목적을 바꾸면 3번 자동 YES 판정을 시작한다
    interAutoArmedRef.current = true;
    // 이미 선택된 map_type이 있으면 "어느 값으로 바꾸든" 초기화 모달을 띄운다(R-13).
    // (기존엔 CLONE/EXISTING 전환만 초기화해 NEW로 바꿀 때 원본 등 StepMap 값이 잔존하던 버그 수정)
    if (detail.map_type) {
      setMapTypeChangeConfirm({ targetType: val });
      return;
    }
    // 첫 선택은 초기화할 것이 없으므로 바로 적용.
    // 잠기는 칸 중 리전별 지도편차는 map_type 이 기본값을 정한다 — CLONE/EXISTING 이면 '변경 없음',
    // 그 외에는 '변경 있음'. 예외구역은 map_type 과 무관하게 only_prodc 기준 300/500 그대로다.
    setDetail((prev) => ({
      ...prev,
      map_type: val,
      map_change_top: regionMapChangeDefault(val),
      map_change_bottom: regionMapChangeDefault(val),
      ...(prev.ea_change === EA_NO_CHANGE ? { ea_value: eaDefaultValue(prev.only_prodc) } : {}),
    }));
    if (errors['map_type']) setErrors((prev) => ({ ...prev, map_type: '' }));
  };

  const handleMapTypeChangeConfirm = () => {
    if (!mapTypeChangeConfirm) return;
    const newType = mapTypeChangeConfirm.targetType;
    // StepMap(원본·C가문·지도편차·예외구역·X표시·Map Option·Final) 필드만 초기화한다.
    // Step1/3/4/5 데이터(라인·뼈찜·partial_shot·tbvtlv 등)는 보존한다.
    // 리전별 지도편차의 기본값은 새 map_type 이 정한다(regionMapChangeDefault). 예외구역은
    // map_type 과 무관하게 only_prodc 기준(eaDefaultValue)으로 계산하며, only_prodc 도 함께
    // 초기화되므로 그 초기값(No) 기준인 300이 들어간다.
    setDetail((prev) => ({
      ...prev,
      ...mapInfoDefaults(),
      map_type: newType,
      map_change_top: regionMapChangeDefault(newType),
      map_change_bottom: regionMapChangeDefault(newType),
    }));
    setFinalGds('');
    setErrors({});
    setMapTypeChangeConfirm(null);
  };

  // C가문 리전별 조합법 변경 → 해당 리전 제품이름 fetch (해당 리전 라인 기준)
  // lineOverride: 복사(적용 위치) 경로에서 아직 state 반영 전 라인을 명시적으로 넘길 때 사용
  const handleProdcProcessChange = (region: CRegion, value: string, lineOverride?: string) => {
    const line = lineOverride ?? ((detail[`prodc_${region}_line` as keyof DetailFormState] as string) || '');
    const regionProcessOpts = region === 'top' ? topProcessOptions : region === 'middle' ? middleProcessOptions : bottomProcessOptions;
    const apply = (opts: string[]) => {
      if (region === 'top') setTopProductOptions(opts);
      else if (region === 'middle') setMiddleProductOptions(opts);
      else setBottomProductOptions(opts);
    };
    // 조합법 변경 시 해당 리전 제품 즉시 초기화
    setDetail((prev) => ({ ...prev, [`prodc_${region}_product`]: '' }));
    // 제품 조회는 (복사 경로거나) 조합법이 해당 리전 옵션에 존재할 때만(시퀀스 토큰으로 stale 무시)
    const canFetch = !!lineOverride || matchedOrLoading(regionProcessOpts, value);
    if (line && value && canFetch) {
      fetchOptions(`prodc-${region}`, () => formOptionsAPI.getProducts(line, value), apply);
    } else {
      apply([]);
    }
  };

  // C가문 리전별 라인 직접 변경 → 라인 설정 + 하위(조합법/제품) 초기화 (조합법 옵션은 effect가 재로드)
  const handleProdcLineChange = (region: CRegion, value: string) => {
    setDetail((prev) => ({
      ...prev,
      [`prodc_${region}_line`]: value,
      [`prodc_${region}_process`]: '',
      [`prodc_${region}_product`]: '',
    }));
    if (region === 'top') setTopProductOptions([]);
    else if (region === 'middle') setMiddleProductOptions([]);
    else setBottomProductOptions([]);
  };

  // ===== C가문 '제품 해당 위치'(prodc_scope) 선택 =====
  // 스코프별 주 리전(메인 라인·조합법·제품을 복사해 넣을 곳). ONLY 스코프는 그 리전 하나만 쓴다.
  const scopePrimaryRegion = (scope: ProdcScope): CRegion | null => {
    if (scope === 'only_top') return 'top';
    if (scope === 'only_bottom') return 'bottom';
    return scope === '' ? null : scope;
  };
  /** 그 스코프에서 '쓰지 않는' 리전 목록 — 값 초기화 대상 */
  const scopeOffRegions = (scope: ProdcScope): CRegion[] => {
    if (scope === 'only_top') return ['middle', 'bottom'];
    if (scope === 'only_bottom') return ['top', 'middle'];
    return [];
  };

  // claude 수정 (2026-12-29): 중간 지도 편차 추가 — 중간 사용 여부가 바뀔 때 함께 바뀌는 값
  /** 중간 사용 여부를 use 로 바꿀 때의 변경분. '사용'이 되면 편차 기본값을 넣고, 아니면 편차 값(다른 리전 변경이 없으면 공용 사유도)을 비운다. */
  const middleUsePatch = (prev: DetailFormState, use: string): Partial<DetailFormState> => {
    if (use === PRODC_MIDDLE_USED) {
      return prev.prodc_middle_use === PRODC_MIDDLE_USED
        ? {}
        : { prodc_middle_use: use, map_change_middle: regionMapChangeDefault(prev.map_type) };
    }
    const reasonUnused = regionHasMapChange('middle', prev)
      && !regionHasMapChange('top', prev) && !regionHasMapChange('bottom', prev);
    return {
      prodc_middle_use: use,
      map_change_middle: MAP_NO_CHANGE, map_value_x_middle: '', map_value_y_middle: '',
      ...(reasonUnused ? { map_reason: '' } : {}),
    };
  };

  /** 중간 사용 여부 선택 */
  const handleProdcMiddleUseChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    isLoadingEditRef.current = false;
    const use = e.target.value;
    setDetail((prev) => ({ ...prev, ...middleUsePatch(prev, use) }));
    setErrors((prev) => ({ ...prev, map_value_x_middle: '', map_value_y_middle: '', map_reason: '' }));
  };

  /** 스코프를 next 로 바꿀 때 지워질 사용자 입력이 실제로 존재하는가(확인 모달 노출 판단) */
  const prodcScopeWouldClear = (next: ProdcScope): boolean => {
    const prev = scopePrimaryRegion(detail.prodc_scope);
    const cleared = new Set<CRegion>(scopeOffRegions(next));
    // 주 리전이 바뀌면 이전 주 리전 값도 지워진다(기존 동작 계승)
    if (prev && prev !== scopePrimaryRegion(next)) cleared.add(prev);
    return Array.from(cleared).some((r) =>
      !!(detail[`prodc_${r}_line` as keyof DetailFormState]
        || detail[`prodc_${r}_process` as keyof DetailFormState]
        || detail[`prodc_${r}_product` as keyof DetailFormState]
        || detail[`map_value_x_${r}` as keyof DetailFormState]
        || detail[`map_value_y_${r}` as keyof DetailFormState]
        || (r !== 'middle' && detail[`mshot_image_copy_${r}` as keyof DetailFormState]))
    );
  };

  // claude 수정 (2026-12-29): 중간 지도 편차 값도 중간 사용 여부에 맞춰 함께 비우거나 기본값을 넣는다
  /** 스코프 실제 적용 — 초기화·복사를 단일 setDetail 로 원자 처리한다. */
  const applyProdcScope = (next: ProdcScope) => {
    isLoadingEditRef.current = false;
    const prevPrimary = scopePrimaryRegion(detail.prodc_scope);
    const nextPrimary = scopePrimaryRegion(next);
    const offRegions = scopeOffRegions(next);
    // 지울 리전 = ONLY 로 인해 죽는 리전 + (주 리전이 바뀐 경우) 이전 주 리전
    const clearRegions = new Set<CRegion>(offRegions);
    if (prevPrimary && prevPrimary !== nextPrimary) clearRegions.add(prevPrimary);

    setDetail((prev) => {
      const patch: Record<string, unknown> = { ...prev };
      patch.prodc_scope = next;
      clearRegions.forEach((r) => {
        patch[`prodc_${r}_line`] = '';
        patch[`prodc_${r}_process`] = '';
        patch[`prodc_${r}_product`] = '';
        if (r === 'middle') Object.assign(patch, middleUsePatch(prev, PRODC_MIDDLE_UNUSED));
        else {
          patch[`map_value_x_${r}`] = '';
          patch[`map_value_y_${r}`] = '';
          patch[`mshot_image_copy_${r}`] = '';
        }
      });
      if (nextPrimary) {
        // 주 리전에는 메인 라인·조합법을 복사한다(기존 '적용 위치' 동작).
        // 제품은 여기서 넣지 않는다 — 아래 handleProdcProcessChange 가 리전 제품을 ''로 비우므로
        // 그 뒤에 handleDetailSet 으로 넣어야 값이 살아남는다(기존 핸들러의 호출 순서와 동일).
        if (nextPrimary === 'middle') Object.assign(patch, middleUsePatch(prev, PRODC_MIDDLE_USED));
        patch[`prodc_${nextPrimary}_line`] = prev.line;
        patch[`prodc_${nextPrimary}_process`] = prev.process_selection;
      }
      return patch as unknown as DetailFormState;
    });

    // 옵션 캐시는 setDetail 밖에서 갱신(리전 라인 기준 제품 목록 재조회)
    clearRegions.forEach((r) => handleProdcProcessChange(r, ''));
    if (nextPrimary) {
      handleProdcProcessChange(nextPrimary, detail.process_selection, detail.line);
      handleDetailSet(`prodc_${nextPrimary}_product`, detail.partid_selection);
    }

    setErrors((prev) => {
      const nextErrors: Record<string, string> = { ...prev, prodc_scope: '' };
      clearRegions.forEach((r) => {
        nextErrors[`prodc_${r}_line`] = '';
        nextErrors[`prodc_${r}_process`] = '';
        nextErrors[`prodc_${r}_product`] = '';
        nextErrors[`map_value_x_${r}`] = '';
        nextErrors[`map_value_y_${r}`] = '';
        if (r !== 'middle') nextErrors[`mshot_image_copy_${r}`] = '';
      });
      return nextErrors;
    });
    setProdcScopeConfirm(null);
  };

  /** 라디오 클릭 진입점 — 지울 데이터가 있으면 확인 모달을 거친다. */
  const handleProdcScopeSelect = (next: ProdcScope) => {
    if (next === detail.prodc_scope) return;
    if (prodcScopeWouldClear(next)) setProdcScopeConfirm(next);
    else applyProdcScope(next);
  };

  // claude 수정 (2026-12-29): 중간 추가 — 나머지 리전이 모두 '변경 없음'일 때만 공용 사유를 비운다
  /** 리전별 지도 편차 변경 — '변경 없음' 전환 시 그 리전 X/Y 를 비운다. */
  const handleRegionMapChangeChange = (region: CRegion, value: string) => {
    isLoadingEditRef.current = false;
    setDetail((prev) => {
      if (value !== '변경 없음') return { ...prev, [`map_change_${region}`]: value };
      const next = { ...prev, [`map_change_${region}`]: value, [`map_value_x_${region}`]: '', [`map_value_y_${region}`]: '' };
      // 모든 리전이 '변경 없음'이 되면 공용 사유도 비운다(숨은 값이 저장되지 않도록).
      if (!C_REGIONS.some((r) => r !== region && regionHasMapChange(r, prev))) next.map_reason = '';
      return next;
    });
    if (value === '변경 없음') {
      setErrors((prev) => ({ ...prev, [`map_value_x_${region}`]: '', [`map_value_y_${region}`]: '', map_reason: '' }));
    }
  };

  // ===== 조건부 섹션 '해제' 시 하위 값 초기화 =====
  // 조건부 필드를 '변경 없음/미사용/없음'으로 되돌리면 숨겨진 하위 값까지 비운다.
  // (숨김 상태로 state 에 잔존해 backend 에 잘못 저장되는 것을 막기 위함 — 감사 R-2~R-5)

  // C가문(only_prodc) — No 로 전환 시 상/중/하판·지도편차(prodc)·X표시 값 전체 초기화.
  // Final(final_yn/final_entries) 값 자체는 C가문과 독립된 항목이므로 여기서 건드리지 않는다
  // (단 C가문이 Yes 일 때 최소 1건 등록은 validate(2) 에서 별도로 강제한다).
  const handleOnlyProdcChange = (value: string) => {
    isLoadingEditRef.current = false;
    if (value !== 'No') {
      // Yes 전환 시 X표시 변경 여부를 '수정'으로 자동 설정한다(C가문은 X표시 수정이 기본 전제).
      // 단, CLONE/EXISTING(isMapRegistered)은 MAP 입력칸이 전부 잠겨 실제로 값을 넣을 수 없으므로
      // mshot_change 를 건드리지 않는다 — 안 그러면 아무 것도 안 바꿨는데 '수정'으로 상신되는 문제가 생긴다.
      // 편집 로드·프리필 경로에는 걸지 않는다 — 저장된 mshot_change 가 덮어써지기 때문.
      // 예외 구역이 '변경 없음'이면 기본값도 C가문 기준(500)으로 함께 갱신한다.
      // '변경 있음'이면 사용자가 직접 넣은 값이므로 건드리지 않는다.
      // 잠기는 칸(리전별 지도편차·예외구역)의 값은 map_type 이 정하므로 CLONE/EXISTING 이면
      // C가문 기본값(500) 대신 '변경 없음'/빈 값이 들어간다.
      setDetail((prev) => ({
        ...prev,
        only_prodc: value,
        ...(isMapRegisteredType(prev.map_type) ? {} : { mshot_change: '수정' }),
        map_change_top: regionMapChangeDefault(prev.map_type),
        map_change_middle: MAP_NO_CHANGE,
        map_change_bottom: regionMapChangeDefault(prev.map_type),
        ...(prev.ea_change === EA_NO_CHANGE ? { ea_value: eaDefaultValue(value) } : {}),
      }));
      if (errors['only_prodc']) setErrors((prev) => ({ ...prev, only_prodc: '' }));
      return;
    }
    setDetail((prev) => ({
      ...prev,
      only_prodc: 'No',
      py_apply: '',
      prodc_scope: '',
      prodc_top_line: '', prodc_top_process: '', prodc_top_product: '',
      prodc_middle_use: '', prodc_middle_line: '', prodc_middle_process: '', prodc_middle_product: '',
      prodc_bottom_line: '', prodc_bottom_process: '', prodc_bottom_product: '',
      map_change_top: regionMapChangeDefault(prev.map_type),
      map_value_x_top: '', map_value_y_top: '',
      map_change_middle: MAP_NO_CHANGE, map_value_x_middle: '', map_value_y_middle: '',
      map_change_bottom: regionMapChangeDefault(prev.map_type),
      map_value_x_bottom: '', map_value_y_bottom: '',
      // Yes 전환 시 자동으로 넣었던 '수정'과 그때 붙여넣은 이미지를 함께 되돌린다
      // (C가문을 되돌린 뒤 원하지 않은 X표시 정보가 저장되는 것을 막기 위함).
      mshot_change: INITIAL_DETAIL.mshot_change,
      mshot_image_copy: '', mshot_image_copy_top: '', mshot_image_copy_bottom: '',
      // CC 적용 여부(mshot_change_cc)는 C가문 전용 필드라 Yes→No 전환 시 함께 비운다
      // (숨겨진 값이 그대로 남아 다음 상신에 실리는 것을 막기 위함).
      mshot_change_cc: INITIAL_DETAIL.mshot_change_cc,
      // 예외 구역이 '변경 없음'이면 기본값도 일반 기준(300)으로 되돌린다(Yes 전환의 반대 동작).
      ...(prev.ea_change === EA_NO_CHANGE ? { ea_value: eaDefaultValue('No') } : {}),
    }));
    setTopProductOptions([]); setMiddleProductOptions([]); setBottomProductOptions([]);
    setTopProcessOptions([]); setMiddleProcessOptions([]); setBottomProcessOptions([]);
    setErrors((prev) => ({
      ...prev,
      only_prodc: '', py_apply: '', prodc_scope: '', prodc_top_line: '', prodc_top_process: '', prodc_bottom_line: '', prodc_bottom_process: '',
      map_value_x_top: '', map_value_y_top: '', map_value_x_middle: '', map_value_y_middle: '',
      map_value_x_bottom: '', map_value_y_bottom: '', map_reason: '',
      mshot_image_copy: '', mshot_image_copy_top: '', mshot_image_copy_bottom: '', mshot_change_cc: '',
    }));
  };

  // 지도 편차(map_change) — '변경 없음' 전환 시 X/Y/사유 초기화
  const handleMapChangeChange = (value: string) => {
    isLoadingEditRef.current = false;
    setDetail((prev) => value === '변경 없음'
      ? { ...prev, map_change: value, map_value_x: '', map_value_y: '', map_reason: '' }
      : { ...prev, map_change: value });
    if (value === '변경 없음') {
      setErrors((prev) => ({ ...prev, map_value_x: '', map_value_y: '', map_reason: '' }));
    }
  };

  // 예외 구역(ea_change) — '변경 없음' 전환 시 C가문 여부에 맞는 기본값(300/500)을 되돌려 넣는다.
  // map_type 과 무관하다 — CLONE/EXISTING 도 입력칸만 잠길 뿐 기본값은 300/500 그대로 표시된다.
  const handleEaChangeChange = (value: string) => {
    isLoadingEditRef.current = false;
    setDetail((prev) => value === EA_NO_CHANGE
      ? { ...prev, ea_change: value, ea_value: eaDefaultValue(prev.only_prodc) }
      : { ...prev, ea_change: value });
    if (value === EA_NO_CHANGE && errors['ea_value']) setErrors((prev) => ({ ...prev, ea_value: '' }));
  };

  // X표시(mshot_change) — 추가/수정 이외(없음·삭제)로 전환 시 붙여넣은 이미지 경로 전체 초기화
  // (여러 번 붙여넣어도 마지막 것만 저장되며, 해제 시 잔상이 남지 않도록 비운다)
  const handleMshotChangeChange = (value: string) => {
    isLoadingEditRef.current = false;
    const keepImages = value === '추가' || value === '수정';
    setDetail((prev) => keepImages
      ? { ...prev, mshot_change: value }
      : { ...prev, mshot_change: value, mshot_image_copy: '', mshot_image_copy_top: '', mshot_image_copy_bottom: '' });
    if (!keepImages) {
      setErrors((prev) => ({ ...prev, mshot_image_copy: '', mshot_image_copy_top: '', mshot_image_copy_bottom: '' }));
    }
  };

  const handleRadioChange = (name: keyof DetailFormState, value: string) => {
    setDetail((prev) => ({ ...prev, [name]: value }));
  };

  // claude 수정 (2026-10-15): 위치(라인)를 바꾸면 같은 행의 하위 칸을 모두 비우고, 입력한 칸의 에러는 칸 종류와 관계없이 바로 지운다.
  //   Step 칸을 직접 타이핑하면 그 칸의 stepseq 도 비운다(목록에서 고르면 handleFlowStepSelect 가 다시 채운다).
  const handleFlowChange = (id: string, field: keyof Omit<FlowChartRow, 'id'>, value: string) => {
    const isLocation = field === 'location';
    setDetail((prev) => ({
      ...prev,
      flow_chart: prev.flow_chart.map((r) => {
        if (r.id !== id) return r;
        if (isLocation && r.location !== value) {
          return { ...r, location: value, ...FLOW_LOCATION_DEPENDENT_FIELDS.reduce((acc, f) => ({ ...acc, [f]: '' }), {}) };
        }
        if (field === 'step_from' || field === 'step_to') {
          return { ...r, [field]: value, [FLOW_STEP_SEQ_FIELD[field]]: '' };
        }
        return { ...r, [field]: value };
      }),
    }));
    const clearFields: (keyof Omit<FlowChartRow, 'id'>)[] = isLocation ? ['location', ...FLOW_LOCATION_DEPENDENT_FIELDS] : [field];
    const keys = clearFields.map((f) => `flow_step_${id}_${f}`).filter((k) => errors[k]);
    if (keys.length > 0) {
      setErrors((prev) => ({ ...prev, ...keys.reduce((acc, k) => ({ ...acc, [k]: '' }), {}) }));
    }
  };

  // claude 수정 (2026-10-15): 흐름도 제품 이름·조리법도 Step 처럼 목록에 없는 값이면 에러 표시 + 빨간 에러 토스트(목록이 비어 있으면 직접 입력 인정).
  const handleFlowOptionBlur = (rowId: string, field: 'product_name' | 'process_id') => {
    const row = detail.flow_chart.find((r) => r.id === rowId);
    const value = (row?.[field] || '').trim();
    const opts = (field === 'product_name' ? FlowProductOptions : FlowProcessIdOptions)[rowId] || [];
    const key = `flow_step_${rowId}_${field}`;
    const msgKey = FLOW_NOT_IN_LIST_MSG_KEY[field];
    if (value && opts.length > 0 && !opts.includes(value)) {
      setErrors((prev) => ({ ...prev, [key]: t(msgKey) }));
      addToast(t(msgKey), 'error');
    } else if (errors[key]) {
      setErrors((prev) => ({ ...prev, [key]: '' }));
    }
  };

  // claude 수정 (2026-10-15): Step 검증을 stepseq 기준으로 확장 — 목록 밖 값 / 같은 Layer 가 여러 stepseq 라 모호함 / stepseq 순서(행 내·행 사이) 위반.
  /** 화면 순서대로 각 행의 실효 stepseq(저장값이 목록과 맞지 않으면 layerid 로 다시 찾은 값)를 만든다. */
  const buildFlowSeqRows = (rows: FlowChartRow[]) =>
    rows.map((r) => {
      const opts = FlowLayerIdOptions[r.id] || [];
      const seqOf = (f: 'step_from' | 'step_to') => {
        const res = resolveFlowStepSeq(r[f], r[FLOW_STEP_SEQ_FIELD[f]], opts);
        return res.kind === 'ok' || res.kind === 'skip' ? res.seq : '';
      };
      return { id: r.id, fromSeq: seqOf('step_from'), toSeq: seqOf('step_to') };
    });
  const flowStepOrderMessage = (e: FlowStepOrderError): string =>
    t(FLOW_STEP_ORDER_MSG_KEY[e.kind], { row: e.refRowNo, range: e.refRange });

  // 흐름도 Step(step_from/step_to): 목록에 없는 값이면 해당 필드를 에러로 표시 + 빨간 에러 토스트
  const handleFlowStepBlur = (rowId: string, field: 'step_from' | 'step_to') => {
    const row = detail.flow_chart.find((r) => r.id === rowId);
    if (!row) return;
    const value = (row[field] || '').trim();
    const opts = FlowLayerIdOptions[rowId] || [];
    const key = `flow_step_${rowId}_${field}`;
    const seqField = FLOW_STEP_SEQ_FIELD[field];
    const res = resolveFlowStepSeq(value, row[seqField], opts);
    // 마스터 DB에 해당 조합의 Layer ID 정보가 없으면(목록이 비어 있으면) 목록 검증 없이 직접 입력값을 그대로 인정한다.
    if (res.kind === 'not_in_list' || res.kind === 'ambiguous') {
      const msg = res.kind === 'not_in_list' ? t('request.flow_step_not_in_list') : t(FLOW_STEP_ORDER_MSG_KEY.ambiguous);
      setErrors((prev) => ({ ...prev, [key]: msg }));
      addToast(msg, 'error');
      return;
    }
    if (res.seq !== (row[seqField] || '')) {
      setDetail((prev) => ({
        ...prev,
        flow_chart: prev.flow_chart.map((r) => (r.id === rowId ? { ...r, [seqField]: res.seq } : r)),
      }));
    }
    const rowsNow = detail.flow_chart.map((r) => (r.id === rowId ? { ...r, [seqField]: res.seq } : r));
    const orderErr = findFlowStepOrderErrors(buildFlowSeqRows(rowsNow)).find((e) => e.rowId === rowId && e.field === field);
    if (orderErr) {
      const msg = flowStepOrderMessage(orderErr);
      setErrors((prev) => ({ ...prev, [key]: msg }));
      addToast(msg, 'error');
    } else if (errors[key]) {
      setErrors((prev) => ({ ...prev, [key]: '' }));
    }
  };

  // claude 수정 (2026-10-15): Step 목록에서 고르면 layerid 와 그 항목의 stepseq 를 함께 저장한다(같은 layerid 가 여러 stepseq 에 있을 수 있다).
  const handleFlowStepSelect = (rowId: string, field: 'step_from' | 'step_to', index: number) => {
    const opt = (FlowLayerIdOptions[rowId] || [])[index];
    if (!opt) return;
    setDetail((prev) => ({
      ...prev,
      flow_chart: prev.flow_chart.map((r) => (
        r.id === rowId ? { ...r, [field]: opt.layerid, [FLOW_STEP_SEQ_FIELD[field]]: opt.stepseq } : r
      )),
    }));
    const key = `flow_step_${rowId}_${field}`;
    if (errors[key]) setErrors((prev) => ({ ...prev, [key]: '' }));
  };

  // 제품 이름(partid_selection): 목록에 없는 값이면 에러 표시(문구는 Step1에서 값 존재 시 숨김) + 빨간 에러 토스트
  const handlePartidSelectionBlur = () => {
    const value = detail.partid_selection.trim();
    // 존재 검증은 라인+조합법 전체 목록(productOptionsBroad) 기준이어야 한다 — productOptions는
    // 조리법 좁히기로 일시적으로 비거나 좁아질 수 있어(예: 조리법 타이핑 도중) 이 값으로 검사하면
    // 실제로는 유효한 제품에도 거짓 오류가 뜬다.
    if (value && !productOptionsBroad.includes(value)) {
      setErrors((prev) => ({ ...prev, partid_selection: t('request.partid_not_in_list') }));
      addToast(t('request.partid_not_in_list'), 'error');
    }
  };

  const handleFlowAddRow = () => {
    setDetail((prev) => ({ ...prev, flow_chart: [...prev.flow_chart, makeRow()] }));
  };

  const handleFlowDeleteRow = (id: string) => {
    setDetail((prev) => {
      if (prev.flow_chart.length <= 1) return prev;
      return { ...prev, flow_chart: prev.flow_chart.filter((r) => r.id !== id) };
    });
  };

  // ===== Jayer & Oayer Handlers =====

  // claude 수정 (2026-11-06): 참조 요청서 '없음' 표가 켜져 있는 동안 막는 J/O 편집 — st 변경 전체, 그리고 st 가 'O' 인 행의
  // 요청 기준을 기등록/layer삭제/미진행으로 바꾸는 것(표가 'O' 로 정한 layer 추가 행에 쓸 수 없는 값 — 입력 즉시 알린다). 막았으면 true.
  const blockRefDocStChange = (field: string, value: string, rowSt: string | undefined): boolean => {
    if (!refDocStLocked) return false;
    if (field === 'st') return true;
    if (field === 'new_or_copy' && isNocSpecial(value) && isStO(rowSt)) {
      addToast(t('request.ba_noc_special_conflict'), 'error');
      return true;
    }
    return false;
  };

  /**
   * claude 수정 (2026-10-20): 붙여넣기로 st 가 'O' 인 행의 요청 기준에 기등록/layer삭제/미진행이 들어왔으면 되돌린다
   * (useCellSelection 이 이미 반영했으므로 이전 값으로 복원). 되돌린 칸을 뺀 변경 목록을 돌려준다.
   */
  const revertRefDocNocPaste = <Row extends { id: string; st: string; new_or_copy: string }>(
    rows: Row[],
    setRows: React.Dispatch<React.SetStateAction<Row[]>>,
    changes: { rowId: string; values: Record<string, string> }[],
  ): { rowId: string; values: Record<string, string> }[] => {
    if (!refDocStLocked) return changes;
    const prevNoc = new Map<string, string>();
    changes.forEach(({ rowId, values }) => {
      const row = rows.find((r) => r.id === rowId);
      if (row && isNocSpecial(values.new_or_copy) && isStO(row.st)) prevNoc.set(rowId, row.new_or_copy);
    });
    if (prevNoc.size === 0) return changes;
    setRows((prev) => prev.map((r) => (prevNoc.has(r.id) ? { ...r, new_or_copy: prevNoc.get(r.id)! } : r)));
    addToast(t('request.ba_noc_special_conflict'), 'error');
    return changes
      .map(({ rowId, values }) => {
        if (!prevNoc.has(rowId)) return { rowId, values };
        const { new_or_copy: _reverted, ...rest } = values;
        return { rowId, values: rest };
      })
      .filter(({ values }) => Object.keys(values).length > 0);
  };

  // claude 수정 (2026-11-30): 조회 성공 여부를 돌려준다('최신값 다시 불러오기'가 성공했을 때만 bb 매핑을 푼다)
  const fetchJobFileLayerAndPopulateJayer = async (line: string, process: string): Promise<boolean> => {
    try {
      const jobFileData = await formOptionsAPI.getJobFileLayer(line, process);

      if (jobFileData && jobFileData.length > 0) {
        const newJayerRows: JayerRow[] = jobFileData.map((item) => {
          const row = {
            ...makeJayerRow(),
            updated: item.updated ? formatUpdatedDate(item.updated) : '',
            process_id: item.processid,
            sp: item.stepseq,
            sd: item.descript,
            pp: item.recipeid,
            layerid: item.layerid || '',
          };
          return { ...row, loaded: true };
        });
        setJayerRows(newJayerRows);
        addToast(t('request.toast_job_auto_fill', { count: jobFileData.length }), 'info');
      } else {
        setJayerRows([]);
        addToast(t('request.toast_job_no_data'), 'warning');
      }
      return true;
    } catch (e) {
      console.error('JOB FILE layer 정보 조회 실패:', e);
      addToast(t('request.toast_job_auto_fill_error'), 'error');
      return false;
    }
  };

  // claude 수정 (2026-11-30): 조회 성공 여부를 돌려준다(J 와 같은 형태 — '최신값 다시 불러오기' 공용)
  const fetchOvlLayerAndPopulateOayer = async (line: string, process: string): Promise<boolean> => {
    try {
      const ovlData = await formOptionsAPI.getOvlLayer(line, process);

      if (ovlData && ovlData.length > 0) {
        const newOayerRows: OayerRow[] = ovlData.map((item) => {
          const row = {
            ...makeOayerRow(),
            updated: item.updated ? formatUpdatedDate(item.updated) : '',
            process_id: item.processid,
            sp: item.stepseq,
            sd: item.descript,
            pp: item.recipeid,
            layerid: item.layerid || '',
          };
          return { ...row, loaded: true };
        });
        setOayerRows(newOayerRows);
        addToast(t('request.toast_ovl_auto_fill', { count: ovlData.length }), 'info');
      } else {
        setOayerRows([]);
        addToast(t('request.toast_ovl_no_data'), 'warning');
      }
      return true;
    } catch (e) {
      console.error('OVL layer 정보 조회 실패:', e);
      addToast(t('request.toast_ovl_auto_fill_error'), 'error');
      return false;
    }
  };

  // claude 수정 (2026-11-30): J/O '최신값 다시 불러오기' 신설 — 변경 감지 자동 반려 문서를 최신 마스터 값으로 고칠 수 있게
  /**
   * 확인 모달의 '확인' — 그 표만 마스터 DB 에서 다시 조회해 행을 통째로 바꾼다(ST·요청 기준·제품 이름·STEP·ID 는 빈칸).
   * J 는 조회에 성공하면 bb 매핑을 전부 푼다(행 id 가 모두 바뀌어 기존 매핑이 끊기므로). O 는 bb 와 무관하다.
   * 조회 실패면 표·bb 를 그대로 둔다(fetch 함수가 오류 토스트를 띄운다). 변경전/변경후 표는 건드리지 않으며,
   * 확정돼 있었다면 ST 가 확정 결과와 어긋나 기존 자동 해제(refDocStTargets effect)가 확정을 푼다.
   */
  const handleReloadLatestConfirm = async () => {
    const table = reloadLatestConfirm;
    setReloadLatestConfirm(null);
    if (!table || !detail.line || !detail.process_id) return;
    // claude 수정 (2026-12-01): 이번 표 교체로 참조 요청서 확정이 풀리면 STEP1 로 이동하도록 표시(조회 실패면 지운다)
    reloadReleasePendingRef.current = true;
    if (table === 'oayer') {
      const oayerOk = await fetchOvlLayerAndPopulateOayer(detail.line, detail.process_id);
      if (!oayerOk) reloadReleasePendingRef.current = false;
      oayerCellSel.clearCellSelection();
      return;
    }
    const ok = await fetchJobFileLayerAndPopulateJayer(detail.line, detail.process_id);
    if (!ok) {
      reloadReleasePendingRef.current = false;
      return;
    }
    jayerCellSel.clearCellSelection();
    setBbRows([]);
    setMappedJayerRowIds(new Set());
    setStagedMappings({});
    setSelectedJayerRowId(null);
  };
  // 버튼 활성 조건 — 조회 기준(라인·조리법)이 있어야 한다. 가이드 투어 미리보기에서는 버튼을 넘기지 않는다.
  const canReloadLatest = !!detail.line && !!detail.process_id;

  // 매핑된 J-layer 행이 수정/비활성화되면 매핑을 해제한다:
  // 해당 bb 행 제거 + mappedJayerRowIds/stagedMappings/선택 정리 → 원본 데이터 목록에 다시 노출.
  const unmapJayerRows = (ids: string[]) => {
    if (ids.length === 0) return;
    const idSet = new Set(ids);
    setBbRows((prev) => prev.filter((r) => !(r.sourceJayerRowId && idSet.has(r.sourceJayerRowId))));
    setMappedJayerRowIds((prev) => {
      const next = new Set(prev);
      ids.forEach((id) => next.delete(id));
      return next;
    });
    setStagedMappings((prev) => {
      const next = { ...prev };
      ids.forEach((id) => delete next[id]);
      return next;
    });
    setSelectedJayerRowId((prev) => (prev && idSet.has(prev) ? null : prev));
  };

  // 매핑된 행만 골라 unmap (편집/붙여넣기/Delete 공용)
  const unmapIfMapped = (ids: string[]) => unmapJayerRows(ids.filter((id) => mappedJayerRowIds.has(id)));

  /**
   * 붙여넣기·Delete 로 bb 반영 컬럼이 실제로 바뀐 행만 골라 unmap.
   * bb 행은 J-ayer 에서 process_id/sp/sd 만 복사해 가므로, 나머지 컬럼이 바뀌어도
   * bb 내용은 달라지지 않는다 — 그런 변경까지 매핑을 풀면 재선택만 강요된다.
   */
  const unmapIfBbValueChanged = (changes: { rowId: string; values: Record<string, string> }[]) => {
    const rowById = new Map(jayerRows.map((r) => [r.id, r]));
    const targets = changes
      .filter(({ rowId, values }) => {
        const row = rowById.get(rowId);
        return Object.entries(values).some(
          ([col, v]) => isBbMirroredCol(col) && row?.[col as keyof JayerRow] !== v,
        );
      })
      .map((c) => c.rowId);
    unmapIfMapped(targets);
  };

  // 바코드 후보 조회 + 적용. seq 토큰으로 최신 요청만 반영하고(out-of-order 무시),
  // 응답 시점에 행의 product_name이 그대로일 때만 item_id를 자동 채운다.
  const runBarcodeFetch = (id: string, productName: string, seq: number) => {
    formOptionsAPI.getBarcodeOptions(productName).then((options) => {
      if (barcodeReqSeq.current[id] !== seq) return; // 더 최신 요청이 있으면 무시
      setJayerBarcodeCache((prev) => ({ ...prev, [id]: options }));
      setJayerRows((rows) => rows.map((r) =>
        r.id === id && r.product_name === productName
          ? { ...r, item_id: autoMatchItemId(r, options) }
          : r));
    });
  };

  const handleJayerChange = (id: string, field: keyof Omit<JayerRow, 'id'>, value: string) => {
    const changedRow = jayerRows.find(r => r.id === id);
    // claude 수정 (2026-11-16): '자동 미진행' 키워드로 잠긴 행의 ST·요청 기준은 바꿀 수 없다(MASTER 제외)
    if ((field === 'st' || field === 'new_or_copy') && changedRow && isNpLocked('jayer', changedRow)) {
      addToast(t('request.np_keyword_locked'), 'error');
      return;
    }
    // claude 수정 (2026-11-27): 공유 필터로 X·미진행이 된 행의 ST·요청 기준은 바꿀 수 없다(MASTER 제외)
    if ((field === 'st' || field === 'new_or_copy') && changedRow && isSharedFilterLocked('jayer', changedRow)) {
      addToast(t('request.shared_filter_locked'), 'error');
      return;
    }
    if (blockRefDocStChange(field, value, changedRow?.st)) return;
    // bb 행이 J-ayer 에서 복사해 가는 값이 실제로 바뀐 경우에만 매핑을 해제한다.
    // (예전엔 컬럼을 가리지 않고 해제해, st 하나만 바꿔도 bb 재선택을 다시 해야 했다.)
    if (mappedJayerRowIds.has(id) && isBbMirroredCol(field) && changedRow?.[field] !== value) {
      unmapJayerRows([id]);
    }
    // 교차 동기화(J→O) 여부: 소스 행이 참여행(활성 && 기등록/layer삭제/미진행 아님)이고,
    // 전파할 값이 특수값(기등록/layer삭제/미진행)이 아닐 때만 O-layer로 전파를 검토한다.
    // (같은 J-layer 안에서는 layerid가 같아도 서로 다른 값을 가질 수 있어 더 이상 전파하지 않는다.)
    const layerid = changedRow?.layerid?.trim();
    const sourceParticipant = !!changedRow && !isRowInactive(changedRow.st) && !isNocSpecial(changedRow.new_or_copy);
    // claude 수정 (2026-11-06): ST 를 X 에서 되돌린 행도 O-layer 로 전파한다(변경 전이 X 라 참여행이 아니어서 전파되지 않던 문제).
    const stReactivated = field === 'st' && !!changedRow && isRowInactive(changedRow.st) && !isRowInactive(value);
    const propagate = (field === 'st' || field === 'new_or_copy' || field === 'product_name') && !!layerid && (sourceParticipant || stReactivated)
      && !(field === 'new_or_copy' && isNocSpecial(value));
    // st를 'X'로 바꾸면(기존 활성 행) new_or_copy/product_name/step/item_id를 초기화하고 bb 매핑을 해제한다.
    if (field === 'st' && value === ST_X && changedRow && !isRowInactive(changedRow.st)) {
      unmapIfMapped([id]);
    }
    const nextJayerRows = jayerRows.map((r) => {
      if (r.id !== id) return r;
      if (field === 'st' && value === ST_X) {
        return { ...r, st: ST_X, new_or_copy: '', product_name: '', step: '', item_id: '' };
      }
      // claude 수정 (2026-11-06): X→O·ST 공란처럼 새 ST 에서 고를 수 없는 요청 기준은 비운다(O↔O (D) 는 유지).
      if (field === 'st') return { ...r, st: value, ...stChangeExtra(r.st, value, r.new_or_copy, true) };
      if (field === 'product_name') {
        const next = { ...r, product_name: value, item_id: '' };
        // product_name을 채우면 step이 비어있을 때 layer 값으로 자동 채움(layer 없으면 무동작)
        if (value && !r.step?.trim() && r.layerid?.trim()) next.step = r.layerid;
        return next;
      }
      if (field === 'step') {
        // step 변경 시 캐시된 후보로 item_id 자동매칭 재실행
        const candidates = jayerBarcodeCache[id] ?? [];
        return { ...r, step: value, item_id: autoMatchItemId({ ...r, step: value }, candidates) };
      }
      return { ...r, [field]: value };
    });
    setJayerRows(nextJayerRows);
    // J→O 동기화: product_name은 참여 대상 전체에 무조건 전파(기존 방식 유지).
    // st/new_or_copy는 같은 layerid의 J 참여행 전원이 합의해야 하고, O 참여행이 정확히 1개일
    // 때만 그 행에 전파한다 — J쪽 값이 서로 다르거나 O쪽 대상이 모호하면 전파하지 않는다.
    if (propagate) {
      if (field === 'product_name') {
        setOayerRows(rows => rows.map(r => {
          if (r.layerid?.trim() !== layerid) return r;
          if (isRowInactive(r.st) || isNocSpecial(r.new_or_copy)) return r;
          const next = { ...r, product_name: value };
          if (value && !r.step?.trim() && r.layerid?.trim()) next.step = r.layerid;
          return next;
        }));
      } else {
        // claude 수정 (2026-11-06): X 에서 되돌린 행은 합의에 넣고 반대편 ST X 행까지 대상으로 본다. 전파된 ST 도
        // 직접 바꿀 때와 같이 요청 기준을 정리하고, ST 공란인 행(요청 기준 칸 비활성)에는 요청 기준을 넣지 않는다.
        const consensusValue = layeridFieldConsensus(jayerRows, nextJayerRows, layerid!, field as 'st' | 'new_or_copy', stReactivated ? [id] : []);
        if (consensusValue !== undefined) {
          const target = stReactivated ? soleStSyncRowByLayerid(oayerRows, layerid!) : soleParticipantByLayerid(oayerRows, layerid!);
          if (target && (field === 'st' || isNocEditable(target.st))) {
            setOayerRows(rows => rows.map(r => (r.id === target.id
              ? { ...r, [field]: consensusValue, ...(field === 'st' ? stChangeExtra(r.st, consensusValue, r.new_or_copy, false) : {}) }
              : r)));
          }
        }
      }
    }
    if (field === 'product_name') {
      // 진행 중 요청 무효화(seq +1) + 대기 중 디바운스 타이머 취소
      const seq = (barcodeReqSeq.current[id] ?? 0) + 1;
      barcodeReqSeq.current[id] = seq;
      if (barcodeDebounceTimers.current[id]) clearTimeout(barcodeDebounceTimers.current[id]);
      if (value) {
        // 타이핑 부하 감소: 행별 디바운스 후 최신 product로만 조회
        barcodeDebounceTimers.current[id] = setTimeout(() => runBarcodeFetch(id, value, seq), BARCODE_DEBOUNCE_MS);
      } else {
        setJayerBarcodeCache((prev) => ({ ...prev, [id]: [] }));
      }
    }
  };

  // 붙여넣기 후 J-layer 자동채움/바코드 조회 연동
  const handleJayerAfterPaste = (pastedChanges: { rowId: string; values: Record<string, string> }[]) => {
    const changes = revertRefDocNocPaste(jayerRows, setJayerRows, pastedChanges);
    // 붙여넣기로 bb 반영 컬럼이 바뀐 행만 매핑 해제(원본 목록 복귀)
    unmapIfBbValueChanged(changes);
    changes.forEach(({ rowId, values }) => {
      if ('product_name' in values) {
        const pn = values.product_name;
        if (pn) {
          // 붙여넣기는 단발 이벤트라 즉시 조회하되, seq 토큰으로 최신 요청만 반영(타이핑과 경합 방지)
          const seq = (barcodeReqSeq.current[rowId] ?? 0) + 1;
          barcodeReqSeq.current[rowId] = seq;
          if (barcodeDebounceTimers.current[rowId]) clearTimeout(barcodeDebounceTimers.current[rowId]);
          formOptionsAPI.getBarcodeOptions(pn).then((options) => {
            if (barcodeReqSeq.current[rowId] !== seq) return; // 더 최신 요청이 있으면 무시
            setJayerBarcodeCache((prev) => ({ ...prev, [rowId]: options }));
            setJayerRows((rows) => rows.map((r) => {
              if (r.id !== rowId || r.product_name !== pn) return r; // 현재 product 일치 시만
              let step = r.step;
              if (!step?.trim() && r.layerid?.trim()) step = r.layerid;
              return { ...r, step, item_id: autoMatchItemId({ ...r, step }, options) };
            }));
          });
        } else {
          barcodeReqSeq.current[rowId] = (barcodeReqSeq.current[rowId] ?? 0) + 1; // 진행 중 요청 무효화
          if (barcodeDebounceTimers.current[rowId]) clearTimeout(barcodeDebounceTimers.current[rowId]);
          setJayerBarcodeCache((prev) => ({ ...prev, [rowId]: [] }));
          setJayerRows((rows) => rows.map((r) => (r.id === rowId ? { ...r, item_id: '' } : r)));
        }
      } else if ('step' in values) {
        const candidates = jayerBarcodeCache[rowId] ?? [];
        setJayerRows((rows) => rows.map((r) => (r.id === rowId ? { ...r, item_id: autoMatchItemId(r, candidates) } : r)));
      }
    });
    // claude 수정 (2026-11-06): 요청 기준을 붙여넣어도 ST 는 바꾸지 않는다(ST 를 먼저 고르도록 순서를 강제했다).
    // ST 를 붙여넣어 바꾼 행은 직접 선택과 같이 정리한다(stPastePatches) — X 가 되면 요청 기준·제품 이름·STEP·ID을 비우고(bb 매핑 해제),
    // X 가 아니면 새 ST 에서 쓸 수 없는 요청 기준(예: X→O 의 기등록)을 비운다. 같이 붙여넣은 요청 기준이 새 ST 에 맞으면 남긴다.
    const stPatches = stPastePatches(jayerRows, changes, true);
    if (stPatches.size > 0) {
      setJayerRows(rows => rows.map(r => (stPatches.has(r.id) ? { ...r, ...stPatches.get(r.id) } : r)));
    }
    unmapIfMapped(changes.filter(({ rowId, values }) => 'st' in values && isRowInactive(values.st)
      && !isRowInactive(jayerRows.find(r => r.id === rowId)?.st)).map(c => c.rowId));
    // J-layer 내부 전파는 하지 않는다(같은 layerid라도 서로 다른 값을 가질 수 있음).
    // J→O 교차 동기화 판정에 쓸 붙여넣기 후 상태만 로컬로 재구성한다.
    const nextJayerRows = jayerRows.map(r => {
      const change = changes.find(c => c.rowId === r.id);
      if (!change) return r;
      return { ...r, ...change.values, ...(stPatches.get(r.id) ?? {}) };
    });
    // J→O 동기화: product_name은 참여 소스 행이 있으면 대상 참여행 전체에 무조건 전파(기존 방식 유지).
    const productNamePastedLayerids = new Map<string, string>();
    changes.forEach(({ rowId, values }) => {
      if (!('product_name' in values)) return;
      const jRow = jayerRows.find(r => r.id === rowId);
      if (!jRow?.layerid?.trim() || isRowInactive(jRow.st) || isNocSpecial(jRow.new_or_copy)) return;
      // claude 수정 (2026-11-06): 같이 붙여넣은 ST 로 X 가 된 행은 제품 이름이 비워지므로 전파하지 않는다(직접 선택에서는 X 행 제품 이름 칸이 비활성)
      if ('st' in values && isRowInactive(values.st)) return;
      productNamePastedLayerids.set(jRow.layerid.trim(), values.product_name);
    });
    if (productNamePastedLayerids.size > 0) {
      setOayerRows(rows => rows.map(r => {
        const layerid = r.layerid?.trim();
        if (!layerid || !productNamePastedLayerids.has(layerid)) return r;
        if (isRowInactive(r.st) || isNocSpecial(r.new_or_copy)) return r;
        const pn = productNamePastedLayerids.get(layerid)!;
        const next = { ...r, product_name: pn };
        if (pn && !r.step?.trim() && r.layerid?.trim()) next.step = r.layerid;
        return next;
      }));
    }
    // st/new_or_copy: 같은 layerid의 J 참여행 전원이 합의해야 하고, O 참여행이 정확히 1개일 때만 전파.
    const touchedLayerids = new Set<string>();
    changes.forEach(({ rowId, values }) => {
      if (!('st' in values) && !('new_or_copy' in values)) return;
      const jRow = jayerRows.find(r => r.id === rowId);
      if (jRow?.layerid?.trim()) touchedLayerids.add(jRow.layerid.trim());
    });
    // claude 수정 (2026-11-06): ST 를 X 에서 되돌린 행도 직접 선택과 같이 전파한다 — 합의에 넣고, 그 layerid 는 반대편 ST X 행까지 대상으로 본다.
    const reactivatedIds = stPasteReactivatedIds(jayerRows, changes);
    const reactivatedLayerids = new Set(jayerRows.filter(r => reactivatedIds.includes(r.id)).map(r => r.layerid?.trim()));
    (['st', 'new_or_copy'] as const).forEach(field => {
      touchedLayerids.forEach(layerid => {
        const reactivated = field === 'st' && reactivatedLayerids.has(layerid);
        const consensusValue = layeridFieldConsensus(jayerRows, nextJayerRows, layerid, field, reactivated ? reactivatedIds : []);
        if (consensusValue === undefined) return;
        if (field === 'new_or_copy' && isNocSpecial(consensusValue)) return; // 특수값 자체는 전파 제외
        const target = reactivated ? soleStSyncRowByLayerid(oayerRows, layerid) : soleParticipantByLayerid(oayerRows, layerid);
        // claude 수정 (2026-11-06): ST 공란인 행(요청 기준 칸 비활성)에는 요청 기준을 넣지 않고, 전파된 ST 는 직접 바꿀 때와 같이 요청 기준을 정리한다
        if (!target || (field === 'new_or_copy' && !isNocEditable(target.st))) return;
        setOayerRows(rows => rows.map(r => (r.id === target.id
          ? { ...r, [field]: consensusValue, ...(field === 'st' ? stChangeExtra(r.st, consensusValue, r.new_or_copy, false) : {}) }
          : r)));
      });
    });
  };

  // 붙여넣기 후 O-layer 자동채움(바코드 없음 — step=layer 자동만)
  const handleOayerAfterPaste = (pastedChanges: { rowId: string; values: Record<string, string> }[]) => {
    const changes = revertRefDocNocPaste(oayerRows, setOayerRows, pastedChanges);
    changes.forEach(({ rowId, values }) => {
      if ('product_name' in values && values.product_name) {
        setOayerRows((rows) => rows.map((r) => {
          if (r.id !== rowId) return r;
          if (!r.step?.trim() && r.layerid?.trim()) return { ...r, step: r.layerid };
          return r;
        }));
      }
    });
    // claude 수정 (2026-11-06): 요청 기준을 붙여넣어도 ST 는 바꾸지 않는다(ST 를 먼저 고르도록 순서를 강제했다).
    // ST 를 붙여넣어 바꾼 행은 직접 선택과 같이 정리한다(stPastePatches) — X 가 되면 요청 기준·제품 이름·STEP을 비우고,
    // X 가 아니면 새 ST 에서 쓸 수 없는 요청 기준(예: X→O 의 기등록)을 비운다. 같이 붙여넣은 요청 기준이 새 ST 에 맞으면 남긴다.
    const stPatches = stPastePatches(oayerRows, changes, false);
    if (stPatches.size > 0) {
      setOayerRows(rows => rows.map(r => (stPatches.has(r.id) ? { ...r, ...stPatches.get(r.id) } : r)));
    }
    // O-layer 내부 전파는 하지 않는다(같은 layerid라도 서로 다른 값을 가질 수 있음).
    // O→J 교차 동기화 판정에 쓸 붙여넣기 후 상태만 로컬로 재구성한다.
    const nextOayerRows = oayerRows.map(r => {
      const change = changes.find(c => c.rowId === r.id);
      if (!change) return r;
      return { ...r, ...change.values, ...(stPatches.get(r.id) ?? {}) };
    });
    // O→J 동기화: product_name은 참여 소스 행이 있으면 대상 참여행 전체에 무조건 전파(기존 방식 유지).
    const productNamePastedLayerids = new Map<string, string>();
    changes.forEach(({ rowId, values }) => {
      if (!('product_name' in values)) return;
      const oRow = oayerRows.find(r => r.id === rowId);
      if (!oRow?.layerid?.trim() || isRowInactive(oRow.st) || isNocSpecial(oRow.new_or_copy)) return;
      // claude 수정 (2026-11-06): 같이 붙여넣은 ST 로 X 가 된 행은 제품 이름이 비워지므로 전파하지 않는다(직접 선택에서는 X 행 제품 이름 칸이 비활성)
      if ('st' in values && isRowInactive(values.st)) return;
      productNamePastedLayerids.set(oRow.layerid.trim(), values.product_name);
    });
    if (productNamePastedLayerids.size > 0) {
      setJayerRows(rows => rows.map(r => {
        const layerid = r.layerid?.trim();
        if (!layerid || !productNamePastedLayerids.has(layerid)) return r;
        if (isRowInactive(r.st) || isNocSpecial(r.new_or_copy)) return r;
        const pn = productNamePastedLayerids.get(layerid)!;
        const next = { ...r, product_name: pn, item_id: '' };
        if (pn && !r.step?.trim() && r.layerid?.trim()) next.step = r.layerid;
        return next;
      }));
      // 대상 J-ayer 행에 product_name이 동기화됐다면 바코드(ID) 재조회
      jayerRows.forEach(r => {
        const layerid = r.layerid?.trim();
        if (!layerid || !productNamePastedLayerids.has(layerid)) return;
        if (isRowInactive(r.st) || isNocSpecial(r.new_or_copy)) return;
        const pn = productNamePastedLayerids.get(layerid)!;
        const rid = r.id;
        const seq = (barcodeReqSeq.current[rid] ?? 0) + 1;
        barcodeReqSeq.current[rid] = seq;
        if (barcodeDebounceTimers.current[rid]) clearTimeout(barcodeDebounceTimers.current[rid]);
        if (pn) {
          barcodeDebounceTimers.current[rid] = setTimeout(() => runBarcodeFetch(rid, pn, seq), BARCODE_DEBOUNCE_MS);
        } else {
          setJayerBarcodeCache((prev) => ({ ...prev, [rid]: [] }));
        }
      });
    }
    // st/new_or_copy: 같은 layerid의 O 참여행 전원이 합의해야 하고, J 참여행이 정확히 1개일 때만 전파.
    const touchedLayerids = new Set<string>();
    changes.forEach(({ rowId, values }) => {
      if (!('st' in values) && !('new_or_copy' in values)) return;
      const oRow = oayerRows.find(r => r.id === rowId);
      if (oRow?.layerid?.trim()) touchedLayerids.add(oRow.layerid.trim());
    });
    // claude 수정 (2026-11-06): ST 를 X 에서 되돌린 행도 직접 선택과 같이 전파한다 — 합의에 넣고, 그 layerid 는 반대편 ST X 행까지 대상으로 본다.
    const reactivatedIds = stPasteReactivatedIds(oayerRows, changes);
    const reactivatedLayerids = new Set(oayerRows.filter(r => reactivatedIds.includes(r.id)).map(r => r.layerid?.trim()));
    (['st', 'new_or_copy'] as const).forEach(field => {
      touchedLayerids.forEach(layerid => {
        const reactivated = field === 'st' && reactivatedLayerids.has(layerid);
        const consensusValue = layeridFieldConsensus(oayerRows, nextOayerRows, layerid, field, reactivated ? reactivatedIds : []);
        if (consensusValue === undefined) return;
        if (field === 'new_or_copy' && isNocSpecial(consensusValue)) return; // 특수값 자체는 전파 제외
        const target = reactivated ? soleStSyncRowByLayerid(jayerRows, layerid) : soleParticipantByLayerid(jayerRows, layerid);
        // claude 수정 (2026-11-06): ST 공란인 행(요청 기준 칸 비활성)에는 요청 기준을 넣지 않고, 전파된 ST 는 직접 바꿀 때와 같이 요청 기준을 정리한다
        if (!target || (field === 'new_or_copy' && !isNocEditable(target.st))) return;
        setJayerRows(rows => rows.map(r => (r.id === target.id
          ? { ...r, [field]: consensusValue, ...(field === 'st' ? stChangeExtra(r.st, consensusValue, r.new_or_copy, true) : {}) }
          : r)));
        // claude 수정 (2026-11-06): 전파로 J 행 ST 가 X 가 되면 직접 선택(handleOayerChange)과 같이 bb 매핑을 푼다
        if (field === 'st' && isRowInactive(consensusValue)) unmapIfMapped([target.id]);
      });
    });
  };

  // 엑셀식 셀 선택 + 붙여넣기 (J/O 표 공용 훅). 붙여넣기 후 자동채움/바코드 조회 연동.
  // 셀 단위 잠금: 비활성(st==='X')/기등록 행은 전체 잠금, 불러온(loaded) 행은 LOADED_LOCK_COLS만 잠금.
  // st 컬럼은 "비활성에서 되돌리는 유일한 수단"이라 항상 직접 편집 가능하다. new_or_copy 는
  // st==='X' 여부와 무관하게 항상 필수값이라 st 가 채워져 있으면 잠그지 않는다(사용자가 직접 X로 바꾼 행도 계속 입력 가능).
  // claude 수정 (2026-11-06): ST 를 먼저 고르도록 — ST 공란 행의 요청 기준은 붙여넣기·Delete 대상에서 뺀다(ST·요청 기준을
  // 함께 붙여넣으면 ST 만 들어간다). 기등록/layer삭제/미진행 행의 st 도 더 이상 'X' 로 잠그지 않는다.
  const isLayerCellLocked = (row: { st?: string; new_or_copy?: string; loaded?: boolean }, col: string): boolean => {
    if (col === 'new_or_copy') return !isNocEditable(row.st);
    // claude 수정 (2026-10-20): 참조 요청서 '없음' 표가 켜져 있으면 st 는 표가 정하므로 붙여넣기·Delete 로도 바꿀 수 없다.
    if (col === 'st') return refDocStLocked;
    return isRowInactive(row.st) || row.new_or_copy === '기등록'
      || (!!row.loaded && (LOADED_LOCK_COLS as readonly string[]).includes(col));
  };
  // claude 수정 (2026-11-06): Delete 로 ST 를 비운 행은 요청 기준도 비운다(ST 공란이면 요청 기준 칸이 비활성).
  const clearNocOfStCleared = <Row extends { id: string; new_or_copy: string }>(
    setRows: React.Dispatch<React.SetStateAction<Row[]>>,
    changes: { rowId: string; values: Record<string, string> }[],
  ) => {
    const ids = new Set(changes.filter((c) => 'st' in c.values).map((c) => c.rowId));
    if (ids.size > 0) setRows((prev) => prev.map((r) => (ids.has(r.id) ? { ...r, new_or_copy: '' } : r)));
  };
  const handleJayerAfterClear = (changes: { rowId: string; values: Record<string, string> }[]) => {
    unmapIfBbValueChanged(changes);
    clearNocOfStCleared(setJayerRows, changes);
  };
  const handleOayerAfterClear = (changes: { rowId: string; values: Record<string, string> }[]) => clearNocOfStCleared(setOayerRows, changes);
  // claude 수정 (2026-11-16): '자동 미진행' 키워드로 잠긴 행의 ST·요청 기준은 붙여넣기·Delete 로도 바꿀 수 없다
  const isNpCol = (col: string) => col === 'st' || col === 'new_or_copy';
  // claude 수정 (2026-11-27): 붙여넣기·Delete 도 공유 필터로 잠긴 ST·요청 기준 칸을 건너뛴다
  const isJayerCellLocked = (row: JayerRow, col: string) => isLayerCellLocked(row, col)
    || (isNpCol(col) && (isNpLocked('jayer', row) || isSharedFilterLocked('jayer', row)));
  const isOayerCellLocked = (row: OayerRow, col: string) => isLayerCellLocked(row, col)
    || (isNpCol(col) && (isNpLocked('oayer', row) || isSharedFilterLocked('oayer', row)));
  const jayerCellSel = useCellSelection<JayerRow>(jayerRows, setJayerRows, JAYER_EDITABLE_COLS, isJayerCellLocked, handleJayerAfterPaste, handleJayerAfterClear);
  const oayerCellSel = useCellSelection<OayerRow>(oayerRows, setOayerRows, OAYER_EDITABLE_COLS, isOayerCellLocked, handleOayerAfterPaste, handleOayerAfterClear);

  // 일괄 버튼이 값을 적용할 대상 행인가. st 필드 자체를 바꾸는 버튼은 st==='X'(비활성) 행도 대상이어야 한다 — 그렇지 않으면
  // '모두 X' 적용 직후 모든 행이 비활성이 되어 '모두 O'/'초기화'가 걸러낼 행이 없어 조용히 무동작하는 버그가 난다.
  // claude 수정 (2026-11-06): ST 버튼은 기등록/layer삭제/미진행 행까지 모든 행이 대상이다(사용자 결정 — ST 가 요청 기준에 잠기지 않는다).
  // claude 수정 (2026-11-10): 요청 기준 버튼은 그 값을 고를 수 있는 ST 의 행 전부가 대상이다(신규·차용 → ST O 계열, 기등록·layer삭제·미진행 → ST X,
  //   이미 다른 요청 기준이 있어도 덮어쓴다). 요청 기준 '초기화'(value '')는 요청 기준이 적힌 모든 행을 비운다(사용자 결정).
  //   ST 공란 행은 고를 수 있는 요청 기준이 없어(nocOptionsForSt → []) 값을 넣지 않는다.
  const isBulkStOrNocTarget = (r: { st: string; new_or_copy: string }, field: 'st' | 'new_or_copy', value: string): boolean => {
    if (field === 'st') return true;
    if (value === '') return (r.new_or_copy ?? '').trim() !== '';
    return nocOptionsForSt(r.st).includes(value);
  };
  // claude 수정 (2026-11-16): 일괄 버튼(ST·요청 기준 '전체 …'·'초기화')은 '자동 미진행' 키워드로 잠긴 행을 건너뛴다
  const isBulkTarget = (
    table: 'jayer' | 'oayer', r: { sp: string; sd: string; pp: string; st: string; new_or_copy: string }, field: 'st' | 'new_or_copy', value: string,
  ): boolean => !isNpLocked(table, r) && !isSharedFilterLocked(table, r) && isBulkStOrNocTarget(r, field, value); // claude 수정 (2026-11-27): 공유 필터 잠금 행 제외
  /** claude 수정 (2026-11-06): 일괄 버튼 값을 한 행에 적용 — ST 는 직접 바꿀 때와 같이 요청 기준 등을 정리한다(stChangeExtra). */
  const applyBulkValue = <Row extends { st: string; new_or_copy: string }>(
    r: Row, field: 'st' | 'new_or_copy', value: string, hasItemId: boolean,
  ): Row => (field === 'st'
    ? { ...r, st: value, ...stChangeExtra(r.st, value, r.new_or_copy, hasItemId) }
    : { ...r, new_or_copy: value });

  // claude 수정 (2026-10-27): ST 일괄 버튼('전체 O'·'전체 X'·'초기화')도 반대편 표로 전파 — '전체 X' 는 클릭 후 참여행이 0개라,
  // 반대편 행이 이미 X 면 '전체 O'·'초기화'는 대상에서 빠져 전파되지 않던 문제. ST 일괄 버튼은 이 표에서 값이 바뀐 행
  // (기등록/layer삭제/미진행 제외 전체)의 layerid 로, 반대편에서도 ST X 행까지 포함해 그 layerid 행이 정확히 1개일 때만 전파한다.
  // 요청 기준 일괄 버튼은 종전대로 클릭 후 참여행 기준 → 반대편 참여행 1개일 때만 전파한다.
  const bulkCrossTargetIds = (
    field: 'st' | 'new_or_copy',
    updatedRows: { layerid: string; st: string; new_or_copy: string }[],
    otherRows: { id: string; layerid: string; st: string; new_or_copy: string }[],
  ): Set<string> => {
    // claude 수정 (2026-11-06): ST 버튼 대상이 모든 행으로 넓어져도 전파 판정은 종전대로 기등록/layer삭제/미진행이 아닌 행 기준이다.
    // 요청 기준 버튼은 반대편 대상의 ST 가 공란이면(요청 기준 칸 비활성) 전파하지 않는다.
    const sourceRows = field === 'st'
      ? updatedRows.filter((r) => !isNocSpecial(r.new_or_copy))
      : updatedRows.filter((r) => !isRowInactive(r.st) && !isNocSpecial(r.new_or_copy));
    const layerids = new Set(sourceRows.map((r) => r.layerid?.trim()).filter((l): l is string => !!l));
    const soleTarget = (layerid: string) => {
      if (field === 'st') return soleStSyncRowByLayerid(otherRows, layerid);
      const target = soleParticipantByLayerid(otherRows, layerid);
      return target && isNocEditable(target.st) ? target : undefined;
    };
    return new Set(Array.from(layerids).map((l) => soleTarget(l)?.id).filter((id): id is string => !!id));
  };

  // 참여행(활성 && 기등록/layer삭제/미진행 아님) 전체에 같은 값을 일괄 적용한다. 일괄 적용은 J 참여행 전체를
  // 동일 값으로 맞추므로 layerid별 합의는 항상 성립하며, O 참여행이 정확히 1개인 layerid에만 전파한다.
  const handleJayerSetAll = (field: 'st' | 'new_or_copy', value: string) => {
    if (refDocStLocked && field === 'st') return; // claude 수정 (2026-10-20): 참조 요청서 표가 st 를 정한다
    // claude 수정 (2026-10-20): '전체 X' 도 한 행씩 X 로 바꿀 때와 같이, 활성이던 행의 요청 기준·제품 이름·STEP·ITEM_ID 를
    // 비우고 bb 매핑을 푼다(ST X 에는 신규/차용을 쓸 수 없으므로 X 용 요청 기준을 다시 고르게 한다).
    const clearedIds = jayerRows.filter((r) => isBulkTarget('jayer', r, field, value) && field === 'st' && value === ST_X && !isRowInactive(r.st)).map((r) => r.id);
    const updatedRows = jayerRows.map((r) => (isBulkTarget('jayer', r, field, value) ? applyBulkValue(r, field, value, true) : r));
    setJayerRows(updatedRows);
    unmapIfMapped(clearedIds);
    // claude 수정 (2026-10-27): 반대편 전파 대상은 bulkCrossTargetIds 로 고른다(ST 일괄 버튼은 ST X 행도 대상). 이미 X 였던 행은 값을 비우지 않는다.
    // claude 수정 (2026-11-10): '모두 기등록·layer삭제·미진행' 은 반대편 표로 전파하지 않는다(사용자 결정 — 단건 선택과 같이 동기화 제외 값).
    const targetIds = isNocSpecial(value) ? new Set<string>() : bulkCrossTargetIds(field, updatedRows, oayerRows);
    if (targetIds.size > 0) {
      setOayerRows(rows => rows.map(r => (targetIds.has(r.id) ? applyBulkValue(r, field, value, false) : r)));
    }
  };

  const handleJayerResetField = (field: 'st' | 'new_or_copy') => {
    if (refDocStLocked && field === 'st') return; // claude 수정 (2026-10-20): 참조 요청서 표가 st 를 정한다
    // claude 수정 (2026-11-06): ST '초기화' 로 ST 가 비는 행은 요청 기준도 비운다(applyBulkValue)
    const updatedRows = jayerRows.map((r) => (isBulkTarget('jayer', r, field, '') ? applyBulkValue(r, field, '', true) : r));
    setJayerRows(updatedRows);
    const targetIds = bulkCrossTargetIds(field, updatedRows, oayerRows); // claude 수정 (2026-10-27): ST '초기화' 도 반대편 ST X 행까지 전파
    if (targetIds.size > 0) setOayerRows(rows => rows.map(r => (targetIds.has(r.id) ? applyBulkValue(r, field, '', false) : r)));
  };

  // 필터 조건에 맞는(아직 활성인) 행의 st를 'X'로 실제 기록한다 — 일회성 적용(되돌리는 토글이 아님).
  // st='X' 전환과 동일하게 new_or_copy/product_name/step/item_id를 초기화하고 bb 매핑을 해제한다.
  const handleJayerApplyFilter = (filterId: string) => {
    if (refDocStLocked) return; // claude 수정 (2026-10-20): 필터 적용은 st 를 'X' 로 바꾸므로 참조 요청서 표가 켜져 있으면 막는다
    const filter = jayerFilterSets.find((f) => f.id === filterId);
    if (!filter) return;
    const matchedIds: string[] = [];
    setJayerRows((rows) => rows.map((r) => {
      if (isRowInactive(r.st) || !shouldDisableRow(filter.words, r)) return r;
      matchedIds.push(r.id);
      return { ...r, st: ST_X, new_or_copy: '', product_name: '', step: '', item_id: '' };
    }));
    if (matchedIds.length > 0) unmapIfMapped(matchedIds);
    addToast(t('request.toast_filter_applied', { label: filter.label, count: matchedIds.length }), matchedIds.length > 0 ? 'info' : 'warning');
  };

  // ===== Oayer Handlers =====
  const handleOayerChange = (id: string, field: keyof Omit<OayerRow, 'id'>, value: string) => {
    const changedRow = oayerRows.find(r => r.id === id);
    // claude 수정 (2026-11-16): '자동 미진행' 키워드로 잠긴 행의 ST·요청 기준은 바꿀 수 없다(MASTER 제외)
    if ((field === 'st' || field === 'new_or_copy') && changedRow && isNpLocked('oayer', changedRow)) {
      addToast(t('request.np_keyword_locked'), 'error');
      return;
    }
    // claude 수정 (2026-11-27): 공유 필터로 X·미진행이 된 행의 ST·요청 기준은 바꿀 수 없다(MASTER 제외)
    if ((field === 'st' || field === 'new_or_copy') && changedRow && isSharedFilterLocked('oayer', changedRow)) {
      addToast(t('request.shared_filter_locked'), 'error');
      return;
    }
    if (blockRefDocStChange(field, value, changedRow?.st)) return;
    // 교차 동기화(O→J) 여부: 소스 행이 참여행이고, 전파할 값이 특수값(기등록/layer삭제/미진행)이 아닐 때만
    // J-layer로 전파를 검토한다(같은 O-layer 안에서는 더 이상 전파하지 않는다).
    const layerid = changedRow?.layerid?.trim();
    const sourceParticipant = !!changedRow && !isRowInactive(changedRow.st) && !isNocSpecial(changedRow.new_or_copy);
    // claude 수정 (2026-11-06): ST 를 X 에서 되돌린 행도 J-layer 로 전파한다(변경 전이 X 라 참여행이 아니어서 전파되지 않던 문제).
    const stReactivated = field === 'st' && !!changedRow && isRowInactive(changedRow.st) && !isRowInactive(value);
    const propagate = (field === 'st' || field === 'new_or_copy' || field === 'product_name') && !!layerid && (sourceParticipant || stReactivated)
      && !(field === 'new_or_copy' && isNocSpecial(value));
    // st를 'X'로 바꾸면(기존 활성 행) new_or_copy/product_name/step을 초기화한다(O-ayer는 item_id 없음).
    const nextOayerRows = oayerRows.map((r) => {
      if (r.id !== id) return r;
      if (field === 'st' && value === ST_X) {
        return { ...r, st: ST_X, new_or_copy: '', product_name: '', step: '' };
      }
      // claude 수정 (2026-11-06): X→O·ST 공란처럼 새 ST 에서 고를 수 없는 요청 기준은 비운다(O↔O (D) 는 유지).
      if (field === 'st') return { ...r, st: value, ...stChangeExtra(r.st, value, r.new_or_copy, false) };
      if (field === 'product_name') {
        const next = { ...r, product_name: value };
        // product_name을 채우면 step이 비어있을 때 layer 값으로 자동 채움(layer 없으면 무동작)
        if (value && !r.step?.trim() && r.layerid?.trim()) next.step = r.layerid;
        return next;
      }
      return { ...r, [field]: value };
    });
    setOayerRows(nextOayerRows);
    // O→J 동기화: product_name은 참여 대상 전체(정확히는 1개일 필요 없음)에 무조건 전파(기존 방식 유지).
    // st/new_or_copy는 같은 layerid의 O 참여행 전원이 합의해야 하고, J 참여행이 정확히 1개일 때만 전파.
    if (propagate) {
      if (field === 'product_name') {
        setJayerRows(rows => rows.map(r => {
          if (r.layerid?.trim() !== layerid) return r;
          if (isRowInactive(r.st) || isNocSpecial(r.new_or_copy)) return r;
          const next = { ...r, product_name: value, item_id: '' };
          if (value && !r.step?.trim() && r.layerid?.trim()) next.step = r.layerid;
          return next;
        }));
        // 대상 J-ayer 행에 반영된 product_name으로 바코드(ID) 재조회
        jayerRows.forEach(r => {
          if (r.layerid?.trim() !== layerid) return;
          if (isRowInactive(r.st) || isNocSpecial(r.new_or_copy)) return;
          const rid = r.id;
          const seq = (barcodeReqSeq.current[rid] ?? 0) + 1;
          barcodeReqSeq.current[rid] = seq;
          if (barcodeDebounceTimers.current[rid]) clearTimeout(barcodeDebounceTimers.current[rid]);
          if (value) {
            barcodeDebounceTimers.current[rid] = setTimeout(() => runBarcodeFetch(rid, value, seq), BARCODE_DEBOUNCE_MS);
          } else {
            setJayerBarcodeCache((prev) => ({ ...prev, [rid]: [] }));
          }
        });
      } else {
        // claude 수정 (2026-11-06): X 에서 되돌린 행은 합의에 넣고 반대편 ST X 행까지 대상으로 본다. 전파된 ST 도
        // 직접 바꿀 때와 같이 요청 기준을 정리하고, ST 공란인 행(요청 기준 칸 비활성)에는 요청 기준을 넣지 않는다.
        const consensusValue = layeridFieldConsensus(oayerRows, nextOayerRows, layerid!, field as 'st' | 'new_or_copy', stReactivated ? [id] : []);
        if (consensusValue !== undefined) {
          const target = stReactivated ? soleStSyncRowByLayerid(jayerRows, layerid!) : soleParticipantByLayerid(jayerRows, layerid!);
          if (target && (field === 'st' || isNocEditable(target.st))) {
            setJayerRows(rows => rows.map(r => (r.id === target.id
              ? { ...r, [field]: consensusValue, ...(field === 'st' ? stChangeExtra(r.st, consensusValue, r.new_or_copy, true) : {}) }
              : r)));
            // claude 수정 (2026-10-27): O→J 전파로 J 행 ST 가 X 가 되면 J 에서 직접 X 로 바꿀 때와 같이 bb 매핑을 푼다
            if (field === 'st' && consensusValue === ST_X) unmapIfMapped([target.id]);
          }
        }
      }
    }
  };

  // 참여행(활성 && 기등록/layer삭제/미진행 아님) 전체에 같은 값을 일괄 적용한다. 일괄 적용은 O 참여행 전체를
  // 동일 값으로 맞추므로 layerid별 합의는 항상 성립하며, J 참여행이 정확히 1개인 layerid에만 전파한다.
  const handleOayerSetAll = (field: 'st' | 'new_or_copy', value: string) => {
    if (refDocStLocked && field === 'st') return; // claude 수정 (2026-10-20): 참조 요청서 표가 st 를 정한다
    // claude 수정 (2026-10-20): '전체 X' 도 한 행씩 X 로 바꿀 때와 같이, 활성이던 행의 요청 기준·제품 이름·STEP 를 비운다
    const updatedRows = oayerRows.map((r) => (isBulkTarget('oayer', r, field, value) ? applyBulkValue(r, field, value, false) : r));
    setOayerRows(updatedRows);
    // claude 수정 (2026-10-27): 반대편 전파 대상은 bulkCrossTargetIds 로 고른다(ST 일괄 버튼은 ST X 행도 대상). 이미 X 였던 행은 값을 비우지 않고,
    // 전파로 X 가 된 J 행은 J 에서 직접 X 로 바꿀 때와 같이 bb 매핑을 푼다.
    // claude 수정 (2026-11-10): '모두 기등록·layer삭제·미진행' 은 반대편 표로 전파하지 않는다(사용자 결정 — 단건 선택과 같이 동기화 제외 값).
    const targetIds = isNocSpecial(value) ? new Set<string>() : bulkCrossTargetIds(field, updatedRows, jayerRows);
    if (targetIds.size > 0) {
      setJayerRows(rows => rows.map(r => (targetIds.has(r.id) ? applyBulkValue(r, field, value, true) : r)));
      if (field === 'st' && value === ST_X) unmapIfMapped(Array.from(targetIds));
    }
  };

  const handleOayerResetField = (field: 'st' | 'new_or_copy') => {
    if (refDocStLocked && field === 'st') return; // claude 수정 (2026-10-20): 참조 요청서 표가 st 를 정한다
    // claude 수정 (2026-11-06): ST '초기화' 로 ST 가 비는 행은 요청 기준도 비운다(applyBulkValue)
    const updatedRows = oayerRows.map((r) => (isBulkTarget('oayer', r, field, '') ? applyBulkValue(r, field, '', false) : r));
    setOayerRows(updatedRows);
    const targetIds = bulkCrossTargetIds(field, updatedRows, jayerRows); // claude 수정 (2026-10-27): ST '초기화' 도 반대편 ST X 행까지 전파
    if (targetIds.size > 0) setJayerRows(rows => rows.map(r => (targetIds.has(r.id) ? applyBulkValue(r, field, '', true) : r)));
  };

  // 필터 조건에 맞는(아직 활성인) 행의 st를 'X'로 실제 기록한다 — 일회성 적용(되돌리는 토글이 아님).
  const handleOayerApplyFilter = (filterId: string) => {
    if (refDocStLocked) return; // claude 수정 (2026-10-20): 필터 적용은 st 를 'X' 로 바꾸므로 참조 요청서 표가 켜져 있으면 막는다
    const filter = oayerFilterSets.find((f) => f.id === filterId);
    if (!filter) return;
    let matchedCount = 0;
    setOayerRows((rows) => rows.map((r) => {
      if (isRowInactive(r.st) || !shouldDisableRow(filter.words, r)) return r;
      matchedCount += 1;
      return { ...r, st: ST_X, new_or_copy: '', product_name: '', step: '' };
    }));
    addToast(t('request.toast_filter_applied', { label: filter.label, count: matchedCount }), matchedCount > 0 ? 'info' : 'warning');
  };

  // ===== Layer 추가/삭제 Handlers =====
  const handleRefDocSelect = async (label: string) => {
    const doc = approvedDocs.find((d) => d.title === label);
    if (!doc) {
      setRefDocId(null);
      setRefJayerRows([]);
      setRefOayerRows([]);
      return;
    }
    setRefDocId(doc.id);
    try {
      const res = await documentsAPI.get(doc.id);
      const parsed = JSON.parse(res.data.additional_notes ?? '{}');
      setRefJayerRows(parsed.jayerRows ?? []);
      setRefOayerRows(parsed.oayerRows ?? []);
    } catch {
      setRefJayerRows([]);
      setRefOayerRows([]);
      addToast(t('request.merge_ref_load_fail'), 'error');
    }
  };

  // 미리보기·실제 반영을 같은 순수 함수(computeLayerMerge)로 계산해 모달 건수와 표 결과가 어긋날 수 없게 한다.
  // J-layer 와 O-layer 는 각각 독립 호출한다 — 한쪽 판정이 다른 쪽으로 전파되면 안 된다.
  const handleMergeClick = () => {
    // '없음' 은 3-way 로 반영할 참조가 없다 — 확인 모달 없이 바로 '없음' 으로 확정하고 표를 연다.
    if (detail.merge_ref_mode === 'none') {
      setDetail((prev) => ({
        ...prev,
        merge_ref_doc_id: null,
        merge_ref_doc_label: '',
        merge_applied: true,
        merge_pairs: prev.merge_pairs.length > 0 ? prev.merge_pairs : [emptyMergePair()],
        merge_unmatched_before: [],
        merge_unmatched_after: [],
      }));
      setBaSameCount(0);
      setBaSelBefore(null);
      setBaSelAfter(null);
      return;
    }
    setMergePreview({
      jayer: computeLayerMerge(jayerRows, refJayerRows).stats,
      oayer: computeLayerMerge(oayerRows, refOayerRows).stats,
    });
    setMergeConfirmOpen(true);
  };

  const handleMergeConfirm = () => {
    const jayer = computeLayerMerge(jayerRows, refJayerRows);
    const oayer = computeLayerMerge(oayerRows, refOayerRows);
    // BEFORE/AFTER 비교는 3-way 반영과 무관하게 '참조 원본 대 작성 원본'으로 계산한다
    // (반영 후 표로 계산하면 layer삭제로 추가된 행이 B 쪽에 섞여 비교가 왜곡된다).
    const ba = computeBeforeAfter(refJayerRows, refOayerRows, jayerRows, oayerRows);
    // 재선택 롤백용 스냅샷 — 반영 '직전' 상태를 남긴다.
    setMergeSnapshot({
      jayerRows,
      oayerRows,
      refDocId,
      savedAt: new Date().toISOString(),
    });
    setJayerRows(jayer.merged);
    setOayerRows(oayer.merged);
    // 참조 요청서는 의뢰서당 1건 — 문서에 기록해 임시저장 후 재진입해도 재Merge 를 막는다('재선택'으로만 해제).
    setDetail((prev) => ({
      ...prev,
      merge_ref_doc_id: refDocId,
      merge_ref_doc_label: refDocLabel,
      merge_ref_mode: 'ref',
      merge_applied: true,
      merge_pairs: ba.pairs,
      merge_unmatched_before: ba.unmatchedBefore,
      merge_unmatched_after: ba.unmatchedAfter,
    }));
    setBaSameCount(ba.sameCount);
    setBaSelBefore(null);
    setBaSelAfter(null);
    setMergeConfirmOpen(false);
    addToast(t('request.toast_merge_complete', {
      added: jayer.stats.added + oayer.stats.added,
      registered: jayer.stats.registered + oayer.stats.registered,
      deleted: jayer.stats.deleted + oayer.stats.deleted,
    }), 'success');
  };

  // ===== 참조 요청서 재선택 / BEFORE·AFTER 매핑 =====

  /**
   * 재선택 확정 — 저장된 스냅샷으로 J/O 표를 Merge 직전 상태로 되돌리고 참조·비교 상태를 비운다.
   * Merge 이후의 수동 편집도 함께 사라지므로 ConfirmModal 로 먼저 경고한다.
   */
  const rollbackMergeSnapshot = () => {
    if (!mergeSnapshot) return;
    setJayerRows(mergeSnapshot.jayerRows);
    setOayerRows(mergeSnapshot.oayerRows);
    // Merge 로 추가됐던 행에 걸린 bb 매핑은 롤백하면 고아가 되므로 함께 정리한다.
    const keepIds = new Set(mergeSnapshot.jayerRows.map((r) => r.id));
    setBbRows((prev) => prev.filter((r) => !r.sourceJayerRowId || keepIds.has(r.sourceJayerRowId)));
    setMappedJayerRowIds((prev) => new Set(Array.from(prev).filter((id) => keepIds.has(id))));
    setStagedMappings((prev) => Object.fromEntries(
      Object.entries(prev).filter(([id]) => keepIds.has(id))
    ));
    setSelectedJayerRowId((prev) => (prev && !keepIds.has(prev) ? null : prev));
  };

  const handleMergeReselectConfirm = () => {
    rollbackMergeSnapshot();
    setRefDocId(null);
    setRefDocLabel('');
    setRefJayerRows([]);
    setRefOayerRows([]);
    clearMergeComparison(detail.merge_ref_mode);
    addToast(t('request.toast_merge_reselect'), 'info');
  };

  /** BEFORE/AFTER 표에서 행 선택(같은 행을 다시 누르면 해제) */
  const handleBaSelect = (side: 'before' | 'after', id: string) => {
    if (side === 'before') setBaSelBefore((prev) => (prev === id ? null : id));
    else setBaSelAfter((prev) => (prev === id ? null : id));
  };

  /**
   * 선택한 BEFORE·AFTER 를 즉시 확정한다(스테이징 단계 없음).
   * BEFORE 행은 여러 짝에 재사용할 수 있어 목록에 남기고, AFTER 행만 목록에서 뺀다.
   */
  const handleBaApply = () => {
    if (baSelBefore === null || baSelAfter === null) return;
    const before = baSelBefore === MERGE_UNREGISTERED_ID
      ? undefined
      : detail.merge_unmatched_before.find((r) => r.id === baSelBefore);
    const after = baSelAfter === MERGE_UNREGISTERED_ID
      ? undefined
      : detail.merge_unmatched_after.find((r) => r.id === baSelAfter);
    if (!before && !after) return;                                   // 양쪽 미등록은 의미가 없다
    if (before && after && before.table !== after.table) return;     // J-ayer ↔ O-ayer 교차 금지
    const table = (before ?? after)!.table;
    const pair: MergePair = {
      id: genId(),
      table,
      beforeId: before ? before.id : null,
      before: before ? { process_id: before.process_id, sp: before.sp, sd: before.sd, pp: before.pp, layerid: before.layerid } : null,
      afterId: after ? after.id : null,
      after: after ? { process_id: after.process_id, sp: after.sp, sd: after.sd, pp: after.pp, layerid: after.layerid } : null,
      kind: !before ? 'added' : (!after ? 'deleted' : 'changed'),
    };
    setDetail((prev) => ({
      ...prev,
      merge_pairs: [...prev.merge_pairs, pair],
      merge_unmatched_after: after
        ? prev.merge_unmatched_after.filter((r) => r.id !== after.id)
        : prev.merge_unmatched_after,
    }));
    setBaSelBefore(null);
    setBaSelAfter(null);
  };

  /**
   * 확정된 짝을 해제한다. BEFORE·AFTER 행이 각자의 표로 되돌아가되,
   * 재사용 중이라 이미 목록에 있는 행은 중복으로 추가하지 않는다.
   */
  const handleBaUnpair = (index: number) => {
    setDetail((prev) => {
      const pair = prev.merge_pairs[index];
      if (!pair) return prev;
      const nextBefore = [...prev.merge_unmatched_before];
      const nextAfter = [...prev.merge_unmatched_after];
      if (pair.before && pair.beforeId && !nextBefore.some((r) => r.id === pair.beforeId)) {
        nextBefore.push({ id: pair.beforeId, table: pair.table, ...pair.before });
      }
      if (pair.after && pair.afterId && !nextAfter.some((r) => r.id === pair.afterId)) {
        nextAfter.push({ id: pair.afterId, table: pair.table, ...pair.after });
      }
      return {
        ...prev,
        merge_pairs: prev.merge_pairs.filter((_, i) => i !== index),
        merge_unmatched_before: nextBefore,
        merge_unmatched_after: nextAfter,
      };
    });
    setBaSelBefore(null);
    setBaSelAfter(null);
  };

  // ===== 변경전/변경후 표 직접 편집 =====

  /**
   * 한 행의 한쪽을 통째로 바꾼다 — 판정(kind)은 항상 미등록 여부에서 다시 계산한다.
   * claude 수정 (2026-10-16): '없음' 모드는 구분(J/O)을 PP 접두사로 다시 정한다.
   */
  const updateMergePair = (
    pairId: string,
    side: BaSide,
    next: (info: MergeRowInfo | null) => MergeRowInfo | null
  ) => {
    setDetail((prev) => ({
      ...prev,
      merge_pairs: prev.merge_pairs.map((pair) => {
        if (pair.id !== pairId) return pair;
        const updated = { ...pair, [side]: next(pair[side]) } as MergePair;
        const withKind = { ...updated, kind: deriveMergeKind(updated.before, updated.after) };
        return prev.merge_ref_mode === 'none' ? syncManualPairTable(withKind) : withKind;
      }),
    }));
  };

  const handleBaCellChange = (pairId: string, side: BaSide, field: BaField, value: string) => {
    updateMergePair(pairId, side, (info) => ({ ...(info ?? emptyMergeRowInfo()), [field]: value }));
  };

  /** 포커스를 벗어날 때 4칸이 모두 비었으면 '미등록'(null)으로 접는다. */
  const handleBaCellBlur = (pairId: string, side: BaSide) => {
    updateMergePair(pairId, side, normalizeMergeSide);
  };

  /**
   * 엑셀 붙여넣기 — 붙여넣은 행부터 아래로 채운다. 열은 항상 process_id 부터 고정이며,
   * 행이 모자라면 새 행을 만든다(반대쪽은 미등록이라 양쪽 행 수가 함께 늘어난다).
   */
  // claude 수정 (2026-10-16): '없음' 모드는 붙여넣은 행의 구분(J/O)도 PP 접두사로 다시 정한다.
  const handleBaPasteRaw = (pairId: string, side: BaSide, raw: string) => {
    const grid = parseMergePasteRows(raw);
    if (grid.length === 0) return;
    setDetail((prev) => {
      const pasted = applyMergePaste(prev.merge_pairs, pairId, side, grid);
      return {
        ...prev,
        merge_pairs: prev.merge_ref_mode === 'none' ? pasted.map(syncManualPairTable) : pasted,
      };
    });
  };

  const handleBaTableChange = (pairId: string, table: MergeTable) => {
    setDetail((prev) => ({
      ...prev,
      merge_pairs: prev.merge_pairs.map((pair) => (pair.id === pairId ? { ...pair, table } : pair)),
    }));
  };

  /** 새 행은 양쪽 미등록으로 시작한다. 구분은 마지막 행을 따라간다(연속 입력 편의). */
  const handleBaAddRow = () => {
    setDetail((prev) => ({
      ...prev,
      merge_pairs: [...prev.merge_pairs, emptyMergePair(prev.merge_pairs[prev.merge_pairs.length - 1]?.table)],
    }));
  };

  /** 그 행을 양쪽 미등록으로 되돌린다(행은 남는다 — 지우려면 ✕). */
  const handleBaResetRow = (pairId: string) => {
    setDetail((prev) => ({
      ...prev,
      merge_pairs: prev.merge_pairs.map((pair) => (
        pair.id === pairId
          ? { ...pair, before: null, after: null, kind: 'empty' as const }
          : pair
      )),
    }));
  };

  /**
   * 참조 요청서 있음/없음 전환 — 데이터가 무조건 초기화되므로 항상 확인 모달을 먼저 띄운다.
   * 확인 전에는 아무것도 바꾸지 않는다(취소하면 라디오도 원래 값 그대로 남는다).
   */
  const handleMergeModeSelect = (mode: MergeRefMode) => {
    if (mode === detail.merge_ref_mode) return;
    setMergeModeConfirm(mode);
  };

  /**
   * 확인 시: J/O 표를 Merge 직전으로 되돌리고(스냅샷이 있으면) 비교·참조 상태를 모두 비운 뒤 모드를 바꾼다.
   * '없음'은 짝지을 참조 문서가 없어 별도 Merge 클릭이 무의미하므로, 확인 즉시 확정하고
   * 변경전/변경후 표를 바로 연다(빈 행 1개로 시작). '있음'은 문서 선택 후 Merge 클릭이 여전히 필요하다.
   */
  const handleMergeModeConfirm = () => {
    const mode = mergeModeConfirm;
    if (mode === null) return;
    rollbackMergeSnapshot();
    setRefDocId(null);
    setRefDocLabel('');
    setRefJayerRows([]);
    setRefOayerRows([]);
    clearMergeComparison(mode);
    if (mode === 'none') {
      setDetail((prev) => ({
        ...prev,
        merge_applied: true,
        merge_pairs: prev.merge_pairs.length > 0 ? prev.merge_pairs : [emptyMergePair()],
      }));
    }
    setMergeModeConfirm(null);
  };

  // ===== ADI CD 변경 (요청 목적 — 진입/해제는 handleRequestPurposeSelect 가 담당) =====
  const adiCdSideKey = (side: 'before' | 'after'): 'adi_cd_before' | 'adi_cd_after' =>
    side === 'before' ? 'adi_cd_before' : 'adi_cd_after';

  const adiCdSideHasData = (side: 'before' | 'after') =>
    detail[adiCdSideKey(side)].some((r) => r.step_id.trim() || r.step_desc.trim());

  const adiCdTargetsHaveData = () =>
    detail.adi_cd_extra_targets.length > 0
    || adiCdTargetDraft.partid_selection.trim() !== ''
    || adiCdTargetDraft.process_id.trim() !== '';

  const adiCdHasData = () =>
    adiCdSideHasData('before') || adiCdSideHasData('after') || adiCdTargetsHaveData();

  // 표 안 행은 읽기 전용이다 — 입력칸(draft) 값은 여기서만 바뀐다.
  // 제품 이름·조리법 어느 쪽을 먼저 바꿔도 값 자체는 그대로 반영만 한다 — 반대쪽을 비울지는
  // (좁혀진 새 후보 목록에 이미 고른 값이 더는 없을 때만) 위의 draft 상호 좁힘 effect 가 판단한다.
  // claude 수정 (2026-12-02): 입력값을 바꾸면 '추가' 실패 문구를 지운다
  const handleAdiCdTargetDraftChange = (field: 'partid_selection' | 'process_id', value: string) => {
    setAdiCdTargetDraft((prev) => ({ ...prev, [field]: value }));
    setAdiCdTargetDraftError('');
  };

  // '추가' 클릭 — 입력칸 값을 검증(완전성·중복)해 통과해야 표에 반영한다. 실패하면 토스트로 막고
  // 표는 건드리지 않는다(입력칸 값도 그대로 남겨 사용자가 고쳐서 다시 시도할 수 있게 한다).
  // claude 수정 (2026-12-02): 실패 시 토스트만 뜨던 것을 입력칸 아래 빨간 문구 + 빨간 박스 깜빡임과 함께 알린다
  const failAdiCdTargetAdd = (msgKey: 'request.adi_cd_targets_incomplete' | 'request.adi_cd_targets_duplicate') => {
    const msg = t(msgKey);
    setAdiCdTargetDraftError(msg);
    addToast(msg, 'error');
    flashErrorBlock(errorBoxSelector(ERROR_BOX_ADI_CD_TARGET_DRAFT));
  };
  const handleAdiCdTargetAdd = () => {
    const draft = adiCdTargetDraft;
    if (!draft.partid_selection.trim() || !draft.process_id.trim()) {
      failAdiCdTargetAdd('request.adi_cd_targets_incomplete');
      return;
    }
    const check = validateAdiCdTargets(
      { partid_selection: detail.partid_selection, process_id: detail.process_id },
      [...detail.adi_cd_extra_targets, draft]
    );
    if (check.hasDuplicate) {
      failAdiCdTargetAdd('request.adi_cd_targets_duplicate');
      return;
    }
    setDetail((prev) => ({
      ...prev,
      adi_cd_extra_targets: [...prev.adi_cd_extra_targets, { ...makeAdiCdTarget(), ...draft }],
    }));
    setAdiCdTargetDraft({ partid_selection: '', process_id: '' });
  };

  const handleAdiCdTargetDelete = (id: string) => {
    setDetail((prev) => ({ ...prev, adi_cd_extra_targets: prev.adi_cd_extra_targets.filter((r) => r.id !== id) }));
  };

  /** '미등록' 체크든 실제 값이든, 지우면 잃어버릴 게 있는 행인가(행 삭제 확인 판정용). */
  const adiCdRowIsMeaningful = (row: AdiCdStep) =>
    row.unregistered || !!row.step_id.trim() || !!row.step_desc.trim();

  const handleAdiCdCellChange = (side: 'before' | 'after', id: string, field: 'step_id' | 'step_desc', value: string) => {
    const key = adiCdSideKey(side);
    setDetail((prev) => ({ ...prev, [key]: prev[key].map((r) => (r.id === id ? { ...r, [field]: value } : r)) }));
  };

  // 변경전/변경후는 같은 인덱스끼리 짝을 이루어야 하므로(§행 수 동일 규칙) 행 추가는
  // 항상 양쪽에 동시에 일어난다 — 버튼도 하나로 통합했다.
  const handleAdiCdAddRow = () => {
    setDetail((prev) => ({
      ...prev,
      adi_cd_before: [...prev.adi_cd_before, makeAdiCdStep()],
      adi_cd_after: [...prev.adi_cd_after, makeAdiCdStep()],
    }));
  };

  /** 실제로 행을 지운다 — index 는 두 표에서 공통이다(짝을 이루므로). */
  const removeAdiCdRowAt = (index: number) => {
    setDetail((prev) => ({
      ...prev,
      adi_cd_before: prev.adi_cd_before.filter((_, i) => i !== index),
      adi_cd_after: prev.adi_cd_after.filter((_, i) => i !== index),
    }));
  };

  // 삭제 요청: 반대쪽 같은 인덱스 행에 잃어버릴 값이 있으면 확인 모달, 없으면 바로 양쪽에서 지운다.
  const handleAdiCdRemoveRow = (side: 'before' | 'after', id: string) => {
    const index = detail[adiCdSideKey(side)].findIndex((r) => r.id === id);
    if (index === -1) return;
    const otherSide = side === 'before' ? 'after' : 'before';
    const otherRow = detail[adiCdSideKey(otherSide)][index];
    if (otherRow && adiCdRowIsMeaningful(otherRow)) {
      setAdiCdRemoveConfirm({ index });
      return;
    }
    removeAdiCdRowAt(index);
  };

  const handleAdiCdRemoveConfirm = () => {
    if (!adiCdRemoveConfirm) return;
    removeAdiCdRowAt(adiCdRemoveConfirm.index);
    setAdiCdRemoveConfirm(null);
  };

  // 행 단위 '미등록' 토글. 켜면 그 행의 STEP_ID/STEP_DESC 를 비운다 — 미등록은 값이 없는 것이
  // 정상 상태라 잔존 값이 저장되면 안 된다. 끄면 빈 입력칸으로 돌아온다(이전 값 복원 없음).
  const handleAdiCdToggleUnregistered = (side: 'before' | 'after', id: string, next: boolean) => {
    const key = adiCdSideKey(side);
    setDetail((prev) => ({
      ...prev,
      [key]: prev[key].map((r) => (
        r.id === id ? { ...r, unregistered: next, step_id: '', step_desc: '' } : r
      )),
    }));
  };

  // startIndex 부터 rows.length 개만 덮어쓴다(엑셀 붙여넣기와 동일) — 그 앞뒤 기존 행은 그대로 둔다.
  // 이 붙여넣기로 이 쪽 표가 반대쪽보다 길어지면, 반대쪽 끝에 빈 행을 채워 개수를 다시 맞춘다.
  const commitAdiCdRows = (side: 'before' | 'after', rows: AdiCdStep[], startIndex: number) => {
    const key = adiCdSideKey(side);
    setDetail((prev) => {
      const merged = [
        ...prev[key].slice(0, startIndex),
        ...rows,
        ...prev[key].slice(startIndex + rows.length),
      ];
      const balanced = balanceAdiCdRows(
        side === 'before' ? merged : prev.adi_cd_before,
        side === 'after' ? merged : prev.adi_cd_after
      );
      return { ...prev, adi_cd_before: balanced.before, adi_cd_after: balanced.after };
    });
  };

  // 파싱된 행을 실제로 적용 — 500행 초과·0행 거부, 붙여넣는 범위에 이미 값이 있으면 확인 모달 후 그 범위만 덮어쓴다.
  const requestAdiCdApply = (side: 'before' | 'after', rows: AdiCdStep[], startIndex: number) => {
    if (rows.length === 0) { addToast(t('request.adi_cd_paste_empty'), 'error'); return; }
    if (rows.length > ADI_CD_MAX_ROWS) { addToast(t('request.adi_cd_paste_too_many', { max: ADI_CD_MAX_ROWS }), 'error'); return; }
    const overwritten = detail[adiCdSideKey(side)].slice(startIndex, startIndex + rows.length);
    const overwritesData = overwritten.some((r) => r.step_id.trim() || r.step_desc.trim());
    if (overwritesData) setAdiCdPendingApply({ side, rows, startIndex });
    else commitAdiCdRows(side, rows, startIndex);
  };

  // 붙여넣기 시작 행(포커스돼 있던 셀의 행) id → 현재 표에서의 인덱스. 못 찾으면(표가 비었거나
  // 포커스 없이 붙여넣은 경우) 0부터(표 처음부터) 채운다.
  const adiCdStartIndex = (side: 'before' | 'after', startRowId: string | null): number => {
    if (!startRowId) return 0;
    const idx = detail[adiCdSideKey(side)].findIndex((r) => r.id === startRowId);
    return idx === -1 ? 0 : idx;
  };

  // 붙여넣기 원문 → 파싱 → 모달 필요 여부 판정(§5). 실제 적용은 requestAdiCdApply 로 위임.
  const handleAdiCdPasteRaw = (side: 'before' | 'after', raw: string, startRowId: string | null) => {
    const grid = parseClipboardTable(raw);
    if (grid.length === 0) { addToast(t('request.adi_cd_paste_empty'), 'error'); return; }
    const decision = decideAdiCdPaste(grid);
    const startIndex = adiCdStartIndex(side, startRowId);
    if (!decision.needsModal) {
      // 2열이면 헤더 인식 여부와 무관하게 즉시 적용한다 — 헤더가 있으면 그 행만 건너뛰고,
      // 없으면 1열=STEPSEQ·2열=STEP 설명으로 전체를 데이터로 본다.
      const mapping = decision.header ?? { stepIdCol: 0, stepDescCol: 1 };
      const dataStartRow = decision.header ? decision.header.headerRow + 1 : 0;
      const rows = buildAdiCdRows(grid, mapping, dataStartRow);
      requestAdiCdApply(side, rows, startIndex);
      return;
    }
    setAdiCdMapModal({ side, grid, header: decision.header, startIndex });
  };

  const handleAdiCdMapConfirm = (mapping: { stepIdCol: number; stepDescCol: number; skipFirstRow: boolean }) => {
    if (!adiCdMapModal) return;
    const rows = buildAdiCdRows(adiCdMapModal.grid, mapping, mapping.skipFirstRow ? 1 : 0);
    const { side, startIndex } = adiCdMapModal;
    setAdiCdMapModal(null);
    requestAdiCdApply(side, rows, startIndex);
  };

  // ===== Bb Entry Handlers (Step 1 - 뼈찜 조합 영역 다중 행) =====
  // 특정 bb_entry(id)에서 나온 결과표 행을 제거하고 그 원본 J행 매핑을 해제한다(재매핑 가능).
  // 항목 삭제/수정 시 stale 매핑이 남지 않도록 공용으로 사용.
  const clearMappedBbRowsForEntry = (entryId: string) => {
    if (!bbRows.some((r) => r.entryId === entryId)) return;
    const removedSourceJayerIds = bbRows
      .filter((r) => r.entryId === entryId && r.sourceJayerRowId)
      .map((r) => r.sourceJayerRowId as string);
    setBbRows((prev) => prev.filter((r) => r.entryId !== entryId));
    if (removedSourceJayerIds.length > 0) {
      setMappedJayerRowIds((prev) => {
        const next = new Set(prev);
        removedSourceJayerIds.forEach((id) => next.delete(id));
        return next;
      });
    }
  };

  const handleBbEntryChange = (idx: number, field: 'location' | 'product' | 'process_id', value: string) => {
    const target = detail.bb_entries[idx];
    if (!target || target[field] === value) return; // 값 변경 없음 → 무동작(매핑 보존)
    // 매핑된 출처(bb_entry)를 수정하면 그 항목의 결과표 행을 정리하고 원본 J행 매핑을 해제한다.
    // → 새 제품/조리법 데이터로 다시 매핑하도록 유도(stale 데이터 방지).
    clearMappedBbRowsForEntry(target.id);
    setDetail((prev) => ({
      ...prev,
      bb_entries: prev.bb_entries.map((e, i) => (i === idx ? { ...e, [field]: value } : e)),
    }));
    // 외부데이터 조회/토스트는 외부데이터 effect가 "조리법이 옵션에 정확히 일치"할 때 한 번만 처리한다.
    // (여기서 별도 조회하던 토스트 전용 fetch는 이중 조회라 제거 — R-04)
  };

  const handleBbEntryAdd = () => {
    setDetail((prev) => ({
      ...prev,
      bb_entries: [...prev.bb_entries, makeBbEntry()],
    }));
  };

  // bb_entry 삭제: 해당 항목(id)에서 나온 결과표 행 제거 + 원본 J행 매핑 해제(재노출).
  // entryId가 안정 id이므로 인덱스 시프트가 필요 없다(옵션/검색어 캐시의 잔여 키는 안 읽혀 무해,
  // bbExternalData·activeBbTab은 [bb_entries] effect가 재조회·탭0으로 재구성).
  const handleBbEntryDelete = (idx: number) => {
    if (detail.bb_entries.length <= 1) return;
    const delId = detail.bb_entries[idx].id;
    clearMappedBbRowsForEntry(delId);
    setDetail((prev) => ({ ...prev, bb_entries: prev.bb_entries.filter((_, i) => i !== idx) }));
    setBbAutoFillRanges((prev) => prev.filter((r) => r.entryId !== delId));
  };

  // ===== Bb Handlers =====
  const handleBbChange = (
    id: string,
    field: keyof Omit<BbTableRow, 'id'>,
    value: string
  ) => {
    setBbRows((rows) => rows.map((r) => (r.id === id ? { ...r, [field]: value } : r)));
  };

  const handleBbBulkDelete = () => {
    const rowsToRestore = bbRows.filter((r) =>
      bbChecked.has(r.id) && r.sourceJayerRowId
    );

    setBbRows((rows) => rows.filter((r) => !bbChecked.has(r.id)));

    setMappedJayerRowIds((prev) => {
      const next = new Set(prev);
      rowsToRestore.forEach((row) => {
        if (row.sourceJayerRowId) next.delete(row.sourceJayerRowId);
      });
      return next;
    });

    setBbChecked(new Set());
  };

  const handleBbCheckToggle = (id: string) => {
    setBbChecked((prev) => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  };

  const handleBbCheckAll = () => {
    if (bbChecked.size === bbRows.length) {
      setBbChecked(new Set());
    } else {
      setBbChecked(new Set(bbRows.map((r) => r.id)));
    }
  };

  // 오른쪽 외부 데이터 클릭 → 선택된 J-ayer 행에 스테이징 (즉시 적용 X)
  const handleStageMapping = (externalRow: ExternalBbDataItem) => {
    if (!selectedJayerRowId) return;
    setStagedMappings((prev) => ({ ...prev, [selectedJayerRowId]: externalRow }));
  };

  // 스테이징 취소
  const handleClearStaging = (jayerRowId: string) => {
    setStagedMappings((prev) => {
      const next = { ...prev };
      delete next[jayerRowId];
      return next;
    });
  };

  const handleApplyMappings = () => {
    const mappedRows: BbTableRow[] = jayerRows
      .filter((jr) => !isRowInactive(jr.st) && stagedMappings[jr.id])
      .map((jr) => {
        const ext = stagedMappings[jr.id];
        const newRow = makeBbRow();
        newRow.sourceJayerRowId = jr.id;
        newRow.process_id = jr.process_id;
        newRow.ss = jr.sp;
        newRow.sd = jr.sd;
        newRow.bb_process_id = ext.bb_process_id;
        newRow.bb_name = formatBbName(ext.location ?? '', ext.bb_name);
        newRow.entryId = ext.entryId;
        // 자동 채움(makeBbRowFromMatch)과 동일하게 layer 컬럼을 외부 데이터의 layerid로 채운다.
        newRow.bb_layer = ext.layerid ?? '';
        newRow.bb_ss = ext.bb_ss;
        newRow.bb_step = ext.bb_step;
        return newRow;
      });
    if (mappedRows.length === 0) return;

    setBbRows((prev) => [...prev, ...mappedRows]);
    setMappedJayerRowIds((prev) => {
      const next = new Set(prev);
      mappedRows.forEach((row) => {
        if (row.sourceJayerRowId) next.add(row.sourceJayerRowId);
      });
      return next;
    });
    setStagedMappings({});
    setSelectedJayerRowId(null);
  };

  const handleOpenAutoFillPanel = () => {
    // 원본 데이터 목록에 남은(미매핑) 행 기준으로 기본 범위를 시드한다.
    const layerIds = Array.from(new Set(jayerRows.filter(r => !isRowInactive(r.st) && !isNocSpecial(r.new_or_copy) && !mappedJayerRowIds.has(r.id)).map(r => r.layerid).filter(Boolean)))
      .sort((a, b) => parseFloat(a) - parseFloat(b));

    // 제품이 입력된 첫 bb_entries 항목을 기본 선택값(id)으로 시드한다.
    const firstProductEntry = detail.bb_entries.find(e => e.product);

    if (layerIds.length > 0 && firstProductEntry) {
      setBbAutoFillRanges([{
        id: String(Date.now()),
        layerFrom: layerIds[0],
        layerTo: layerIds[layerIds.length - 1],
        entryId: firstProductEntry.id,
      }]);
    } else {
      setBbAutoFillRanges([]);
    }
    setShowAutoFillPanel(true);
  };

  const handleAddRange = () => {
    const seedEntry = detail.bb_entries.find(e => e.product) ?? detail.bb_entries[0];
    setBbAutoFillRanges(prev => [
      ...prev,
      {
        id: String(Date.now()),
        layerFrom: '',
        layerTo: '',
        entryId: seedEntry?.id ?? '',
      },
    ]);
  };

  const handleRemoveRange = (id: string) => {
    setBbAutoFillRanges(prev => prev.filter(r => r.id !== id));
  };

  const handleRangeChange = (id: string, field: keyof BbAutoFillRange, value: string) => {
    setBbAutoFillRanges(prev => prev.map(r =>
      r.id === id ? { ...r, [field]: value } : r
    ));
  };

  // 매칭된 외부데이터 1건 + J-ayer 행 + bb_entry 로 bb 결과 행 하나를 만든다(자동채움/확인모달 선택 공용).
  const makeBbRowFromMatch = (
    jayerRow: JayerRow,
    entry: { id: string; location: string; product: string },
    matchedStep: PhotoStepOption,
  ): BbTableRow => ({
    id: genId(),
    sourceJayerRowId: jayerRow.id,
    sortOrder: jayerRow.sortOrder,
    disabled: isRowInactive(jayerRow.st),
    process_id: jayerRow.process_id,
    ss: jayerRow.sp,
    sd: jayerRow.sd,
    bb_process_id: matchedStep.processid,
    bb_name: formatBbName(entry.location, entry.product),
    bb_layer: matchedStep.layerid,
    bb_ss: matchedStep.stepseq,
    bb_step: matchedStep.descript,
    remark: '',
    entryId: entry.id,
  });

  /**
   * 자동채움 매칭 규칙: layerid 일치 ∪ (sp===stepseq, 둘 다 값이 있을 때만) 일치를 후보로 모은다.
   * 후보가 0개면 스킵(매칭 없음), 1개면 바로 확정, 2개 이상이면 확인모달 대상(ambiguous)으로 분류한다.
   */
  const buildAutoFillPlan = (): { resolved: BbTableRow[]; ambiguous: BbAutoFillAmbiguousRow[] } => {
    const resolved: BbTableRow[] = [];
    const ambiguous: BbAutoFillAmbiguousRow[] = [];
    bbAutoFillRanges.forEach(range => {
      if (!range.layerFrom || !range.layerTo || !range.entryId) return;
      const from = parseFloat(range.layerFrom);
      const to = parseFloat(range.layerTo);
      if (isNaN(from) || isNaN(to)) return;

      const jayerRowsInRange = jayerRows.filter(row => {
        const layer = parseFloat(row.layerid);
        // 원본 데이터 목록에 남은(미매핑) 행만 자동채움 대상으로 한다.
        // 이미 채워진 행은 목록에서 빠지므로 재채움/덮어쓰기가 발생하지 않는다.
        return !isRowInactive(row.st) && !isNocSpecial(row.new_or_copy) && !mappedJayerRowIds.has(row.id) && !isNaN(layer) && layer >= from && layer <= to;
      });

      // 선택 항목을 안정 id로 집어 라인+제품을 유일하게 식별한다.
      // (제품명만으로 찾으면 라인만 다른 동일 제품을 구분 못 함)
      const entryPos = detail.bb_entries.findIndex(e => e.id === range.entryId);
      const entry = detail.bb_entries[entryPos];
      if (!entry || !entry.product) return;

      // 외부데이터(bbExternalData)는 위치 배열이므로 현재 위치로 인덱싱한다(매번 effect가 재구성).
      const photoSteps = bbExternalData[entryPos] ?? [];
      jayerRowsInRange.forEach(jayerRow => {
        const layerMatches = photoSteps.filter(step => step.layerid === jayerRow.layerid);
        const seqMatches = jayerRow.sp
          ? photoSteps.filter(step => !!step.stepseq && step.stepseq === jayerRow.sp)
          : [];
        const candidates = Array.from(new Set([...layerMatches, ...seqMatches]));

        if (candidates.length === 0) return; // 매칭 없음 — 조용히 스킵
        if (candidates.length === 1) {
          resolved.push(makeBbRowFromMatch(jayerRow, entry, candidates[0]));
          return;
        }
        ambiguous.push({
          jayerRowId: jayerRow.id,
          process_id: jayerRow.process_id,
          sp: jayerRow.sp,
          sd: jayerRow.sd,
          layerid: jayerRow.layerid,
          entryId: entry.id,
          candidates,
        });
      });
    });
    return { resolved, ambiguous };
  };

  // 자동채움은 "원본 목록에 남은(미매핑) 행"만 대상으로 하므로 기존 bb 행과 겹칠 수 없다.
  // 따라서 덮어쓰기/충돌 없이 항상 결과 표에 추가(append)만 한다.
  const applyBbRowChanges = (rowsToAdd: BbTableRow[]) => {
    setBbRows(prev => [...prev, ...rowsToAdd]);
    setMappedJayerRowIds(prevMapped => {
      const next = new Set(prevMapped);
      rowsToAdd.forEach(r => {
        if (r.sourceJayerRowId) next.add(r.sourceJayerRowId);
      });
      return next;
    });
    setShowAutoFillPanel(false);
    setBbAutoFillRanges([]);
    addToast(t('request.toast_bb_autofill_apply', { count: rowsToAdd.length }), 'success');
  };

  const handleApplyAutoFill = () => {
    const { resolved, ambiguous } = buildAutoFillPlan();
    if (resolved.length === 0 && ambiguous.length === 0) {
      if (!isTourMode) addToast(t('request.toast_bb_autofill_apply_empty'), 'info');
      return;
    }
    if (ambiguous.length === 0) {
      applyBbRowChanges(resolved);
      return;
    }
    // 후보가 여러 개인 행이 있으면 바로 적용하지 않고 확인 모달에서 선택받는다.
    setBbAutoFillPendingResolved(resolved);
    setBbAutoFillAmbiguous(ambiguous);
    setBbAutoFillAmbiguousChoices({});
  };

  const handleBbAmbiguousChoice = (jayerRowId: string, choice: number | 'skip') => {
    setBbAutoFillAmbiguousChoices(prev => ({ ...prev, [jayerRowId]: choice }));
  };

  const handleCancelBbAmbiguous = () => {
    setBbAutoFillAmbiguous([]);
    setBbAutoFillPendingResolved([]);
    setBbAutoFillAmbiguousChoices({});
  };

  const handleResolveBbAmbiguous = () => {
    const extraRows: BbTableRow[] = [];
    bbAutoFillAmbiguous.forEach(item => {
      const choice = bbAutoFillAmbiguousChoices[item.jayerRowId];
      if (choice === undefined || choice === 'skip') return;
      const candidate = item.candidates[choice];
      const entry = detail.bb_entries.find(e => e.id === item.entryId);
      const jayerRow = jayerRows.find(r => r.id === item.jayerRowId);
      if (!candidate || !entry || !jayerRow) return;
      extraRows.push(makeBbRowFromMatch(jayerRow, entry, candidate));
    });
    const allRows = [...bbAutoFillPendingResolved, ...extraRows];
    setBbAutoFillAmbiguous([]);
    setBbAutoFillPendingResolved([]);
    setBbAutoFillAmbiguousChoices({});
    if (allRows.length === 0) {
      if (!isTourMode) addToast(t('request.toast_bb_autofill_apply_empty'), 'info');
      return;
    }
    applyBbRowChanges(allRows);
  };

  const handleResetBbRows = () => {
    setBbResetConfirm(true);
  };

  const proceedResetBbRows = () => {
    setBbRows([]);
    setMappedJayerRowIds(new Set());
    addToast(t('request.toast_bb_reset'), 'info');
  };

  // 가이드 BB 데모가 매 렌더의 최신 핸들러/상태를 참조하도록 갱신 (stale closure 방지)
  if (isTourMode) {
    tourRef.current = {
      jayerRows,
      bbExternalData,
      handleOpenAutoFillPanel,
      handleApplyAutoFill,
      handleStageMapping,
      handleApplyMappings,
    };
    // 되감기 스냅샷용 현재 상태 — 메시지 핸들러가 stale closure 없이 회신할 수 있도록 ref에 보관
    snapStateRef.current = {
      step,
      detail,
      jayerRows,
      bbRows,
      oayerInfoTab,
      showAutoFillPanel,
      bbAutoFillRanges,
      stagedMappings,
      mappedJayerRowIds: Array.from(mappedJayerRowIds),
      activeBbTab,
      confirmOpen,
      submitNote,
      designees,
    };
  }

  // 필터는 적용 시 행의 st 를 즉시 기록하는 일회성 동작이라, 필터 "정의"를 지워도
  // 이미 st='X' 로 기록된 행에는 영향이 없다.
  // claude 수정 (2026-11-28): 개인 필터 삭제·전체 삭제를 localStorage 대신 서버 API 로 처리한다(실패 시 목록 유지 + 에러 토스트)
  const handleFilterDeleteConfirm = async () => {
    if (!filterDeleteConfirm) return;
    const { type, filterId, label } = filterDeleteConfirm;
    try {
      await personalLayerFiltersAPI.delete(Number(filterId));
    } catch {
      addToast(t('request.personal_filter_delete_error'), 'error');
      return;
    }
    (type === 'jayer' ? setJayerFilterSets : setOayerFilterSets)((prev) => prev.filter((f) => f.id !== filterId));
    addToast(t('request.filter_delete_toast', { label }), 'info');
  };

  const handleFilterAllDeleteConfirm = async () => {
    if (!filterAllDeleteConfirm) return;
    const type = filterAllDeleteConfirm;
    try {
      await personalLayerFiltersAPI.clear('filter', type === 'jayer' ? 'J' : 'O');
    } catch {
      addToast(t('request.personal_filter_delete_error'), 'error');
      return;
    }
    (type === 'jayer' ? setJayerFilterSets : setOayerFilterSets)([]);
    addToast(t('request.filter_all_delete_toast'), 'info');
  };

  // claude 수정 (2026-11-28): 개인 필터 추가·수정을 서버에 저장한다 — false 를 돌려주면 FilterManageModal 이 입력을 유지한다
  const savePersonalFilter = async (
    type: 'jayer' | 'oayer', filterId: string | null, label: string, words: FilterSet['words'],
  ): Promise<boolean> => {
    const setter = type === 'jayer' ? setJayerFilterSets : setOayerFilterSets;
    try {
      if (filterId === null) {
        const created = toPersonalLayerSet(await personalLayerFiltersAPI.create('filter', type === 'jayer' ? 'J' : 'O', label, words));
        setter((prev) => [...prev, created]);
      } else {
        const updated = toPersonalLayerSet(await personalLayerFiltersAPI.update<'filter'>(Number(filterId), label, words));
        setter((prev) => prev.map((f) => (f.id === filterId ? updated : f)));
      }
      return true;
    } catch {
      addToast(t('request.personal_filter_save_error'), 'error');
      return false;
    }
  };

  // claude 수정 (2026-10-28): 수동 정렬(bb SP 헤더 클릭·J/O 'STEP 정렬' 토글)을 없애고 '다음'·'상신' 시 SP 자동 정렬로 대체.
  // J/O 는 화면이 sortOrder 순으로 보이므로 그 순서를, bb 는 배열 순서를 "기존 순서"로 삼아 SP(bb 는 ss) 기준으로 정렬한다.
  const sortJayerRowsBySp = () => setJayerRows((prev) => sortRowsBySp([...prev].sort((a, b) => a.sortOrder - b.sortOrder), (r) => r.sp));
  const sortOayerRowsBySp = () => setOayerRows((prev) => sortRowsBySp([...prev].sort((a, b) => a.sortOrder - b.sortOrder), (r) => r.sp));
  const sortBbRowsBySp = () => setBbRows((prev) => sortRowsBySp(prev, (r) => r.ss));

  // ===== Validation =====
  /**
   * Backbone 조합 영역(STEP1) 검증 — required 에 따라 판정 기준이 달라진다.
   *  · required=true  : 모든 항목이 완전히(위치·제품·조리법) 입력돼야 한다. 불필요한 항목은 삭제하도록 유도.
   *  · required=false : 빈 항목은 허용하고, 일부만 채운 항목만 막는다.
   * 판정 자체는 helpers 의 순수 함수(findBbEntryViolations)가 하고, 여기서는 메시지만 붙인다.
   */
  const addBbEntryError = (
    newErrors: Partial<Record<string, string>>,
    errorMessages: string[],
    required: boolean
  ) => {
    if (findBbEntryViolations(detail.bb_entries, required).length === 0) return;
    const msg = t(required ? 'request.bb_entries_required' : 'request.bb_entries_partial');
    newErrors['bb_entries'] = msg;
    errorMessages.push(msg);
  };

  /**
   * J/O-layer 표의 st·new_or_copy 공란 검증 — st==='X' 인 행도 포함해 모든 행이 두 값을 반드시 채워야 한다.
   * 오류 셀은 차용 행 검증(jayer_noc_*)과 같은 방식으로 표 안에서 강조한다.
   */
  const addStNocError = (
    newErrors: Partial<Record<string, string>>,
    errorMessages: string[],
    table: 'jayer' | 'oayer',
    rows: { id: string; st: string; new_or_copy: string }[]
  ) => {
    const violations = findEmptyStNocViolations(rows);
    if (violations.length > 0) {
      violations.forEach((id) => {
        newErrors[`${table}_stnoc_${id}_st`] = t('request.stnoc_field_error');
        newErrors[`${table}_stnoc_${id}_new_or_copy`] = t('request.stnoc_field_error');
      });
      const msg = t(`request.${table}_stnoc_required` as never, { count: violations.length }) as string;
      newErrors[`${table}_stnoc_required`] = msg;
      errorMessages.push(msg);
    }
    // claude 수정 (2026-10-20): ST 와 요청 기준이 맞지 않는 행(ST O 계열+기등록/layer삭제/미진행, ST X+신규/차용)도 막는다 —
    // 드롭다운은 ST 에 맞는 값만 보여주지만 타이핑·붙여넣기·예전 문서로 들어온 값을 잡는다.
    const mismatches = findStNocMismatchViolations(rows);
    if (mismatches.length > 0) {
      mismatches.forEach((id) => {
        newErrors[`${table}_stnoc_${id}_new_or_copy`] = t('request.stnoc_mismatch_field_error');
      });
      const msg = t(`request.${table}_stnoc_mismatch` as never, { count: mismatches.length }) as string;
      newErrors[`${table}_stnoc_mismatch`] = msg;
      errorMessages.push(msg);
    }
  };

  /**
   * BEFORE/AFTER 게이트 — AFTER 항목이 하나라도 짝 없이 남아 있으면 진행을 막는다.
   * (BEFORE 잔여는 허용한다. 임시저장은 이 검증을 타지 않는다)
   */
  // claude 수정 (2026-10-20): requireConfirmed — 최종 상신 검증에서는 '없음' 표 확정까지 요구한다
  // (STEP1 '다음'은 확정 모달로 처리하므로 요구하지 않는다).
  const addBaGateError = (
    newErrors: Partial<Record<string, string>>,
    errorMessages: string[],
    requireConfirmed: boolean = false,
  ) => {
    const pending = detail.merge_unmatched_after?.length ?? 0;
    if (pending > 0) {
      const msg = t('request.ba_gate_ng', { count: pending });
      newErrors['merge_unmatched_after'] = msg;
      errorMessages.push(msg);
    }
    // 표를 직접 채울 수 있으므로 확정한 짝도 검사한다 —
    // 미등록이 아닌 쪽은 4칸 필수, 양쪽 미등록인 빈 행은 남길 수 없다.
    // '없음' 으로 확정했으면 유효 행이 1건 이상이어야 한다.
    // claude 수정 (2026-10-19): 참조 요청서 필수 규칙을 'Overlay만 변경' 전용에서 Merge 사용 목적 전체
    // (Layer 추가/삭제·STEPSEQ 변경·Overlay만 변경)로 통일 — '있음'이면 참조 요청서를 골라 Merge 해야 하고,
    // '있음'·'없음' 모두 변경전/변경후 유효 행이 1건 이상이어야 한다.
    const mergeRequired = isMergePurposeSelected(detail.other_purpose);
    if (!detail.merge_applied && detail.merge_ref_doc_id === null) {
      if (mergeRequired) {
        const msg = t('request.ba_gate_merge_required');
        newErrors['merge_ref_doc'] = msg;
        errorMessages.push(msg);
      }
      return;
    }
    const { incompleteCells, blankRows, validCount } = validateMergePairs(detail.merge_pairs ?? []);
    if ((detail.merge_ref_mode === 'none' || mergeRequired) && validCount === 0) {
      const msg = t('request.ba_gate_manual_empty');
      newErrors['merge_pairs'] = msg;
      errorMessages.push(msg);
    }
    if (incompleteCells > 0) {
      const msg = t('request.ba_gate_manual_incomplete', { count: incompleteCells });
      newErrors['merge_pairs'] = msg;
      errorMessages.push(msg);
    }
    if (blankRows > 0) {
      const msg = t('request.ba_gate_manual_blank_row', { count: blankRows });
      newErrors['merge_pairs_blank'] = msg;
      errorMessages.push(msg);
    }
    // claude 수정 (2026-10-16): '없음' 모드는 입력값을 현재 J/O 표와 대조한다 — 구분은 PP 접두사로 정하고,
    // 변경전 값은 그 표에 없어야, 변경후 값은 그 표에 있어야 한다('있음' 모드는 Merge 가 정하므로 검사하지 않는다).
    if (detail.merge_ref_mode === 'none') {
      const check = checkManualPairsAgainstLayers(detail.merge_pairs ?? [], jayerRows, oayerRows);
      const manualErrors: [string, number, string][] = [
        ['merge_pairs_pp_unknown', check.unknownRows, 'request.ba_gate_none_pp_unknown'],
        ['merge_pairs_pp_mismatch', check.mismatchRows, 'request.ba_gate_none_pp_mismatch'],
        ['merge_pairs_before_exists', check.beforeExistsRows, 'request.ba_gate_none_before_exists'],
        ['merge_pairs_after_missing', check.afterMissingRows, 'request.ba_gate_none_after_missing'],
      ];
      manualErrors.forEach(([key, count, msgKey]) => {
        if (count === 0) return;
        const msg = t(msgKey as never, { count }) as string;
        newErrors[key] = msg;
        errorMessages.push(msg);
      });
      // claude 수정 (2026-10-20): 상신 전에는 '없음' 표를 확정해 J/O st 가 정해져 있어야 한다.
      // 확정한 뒤에도 'O' 행의 요청 기준이 기등록/layer삭제/미진행이면 막는다(안전망 — 화면에서는 바꿀 수 없다).
      if (requireConfirmed && refDocStLocked) {
        if (!detail.merge_confirmed) {
          const msg = t('request.ba_gate_unconfirmed');
          newErrors['merge_confirm'] = msg;
          errorMessages.push(msg);
        } else if ((refDocStTargets?.nocConflicts.length ?? 0) > 0) {
          const msg = t('request.ba_noc_special_conflict');
          newErrors['merge_noc_conflict'] = msg;
          errorMessages.push(msg);
        }
      }
    }
  };

  /**
   * claude 수정 (2026-10-20): 참조 요청서 '없음' 변경전/변경후 표 확정. 재확정 시 'O' 가 될 행의 기등록/layer삭제/미진행 요청 기준은
   * 충돌로 막지 않고 비운다(사용자 결정 — 이전 확정으로 X 가 된 행을 '추가' 대상으로 넣으면 확정이 막히던 문제).
   * 표 검사(1건 이상·4칸·PP 구분·J/O 표 대조)를 통과하면 변경후 값과 같은 J/O 행은 st='O'(요청 기준이 기등록/layer삭제/미진행이면
   * 비움), 나머지는 st='X' 로 바꾼다. 'X' 가 되는 활성 행은 st 를 'X' 로 바꿀 때와 같이
   * 요청 기준·제품 이름·STEP(·ITEM_ID)을 비우고 bb 매핑을 푼다. 확정했으면 true.
   */
  const runRefDocConfirm = (): boolean => {
    const gateErrors: Partial<Record<string, string>> = {};
    const gateMessages: string[] = [];
    addBaGateError(gateErrors, gateMessages);
    if (gateMessages.length > 0) {
      setErrors((prev) => ({ ...prev, ...gateErrors }));
      gateMessages.forEach((msg) => addToast(msg, 'error'));
      scrollToFirstError(1);
      return false;
    }
    const targets = computeRefDocStTargets(detail.merge_pairs ?? [], jayerRows, oayerRows);
    const nocClearIds = (table: MergeTable) =>
      new Set(targets.nocConflicts.filter((c) => c.table === table).map((c) => c.id));
    const jayerNocClear = nocClearIds('J');
    const oayerNocClear = nocClearIds('O');
    unmapIfMapped(jayerRows.filter((r) => targets.jayer[r.id] === ST_X && !isRowInactive(r.st)).map((r) => r.id));
    setJayerRows((rows) => rows.map((r) => {
      const target = targets.jayer[r.id];
      if (target === ST_O) {
        const next = jayerNocClear.has(r.id) ? { ...r, new_or_copy: '' } : r;
        return next.st === ST_O ? next : { ...next, st: ST_O };
      }
      if (target !== ST_X || isRowInactive(r.st)) return r;
      return { ...r, st: ST_X, ...stClearExtra('st', ST_X, true) };
    }));
    setOayerRows((rows) => rows.map((r) => {
      const target = targets.oayer[r.id];
      if (target === ST_O) {
        const next = oayerNocClear.has(r.id) ? { ...r, new_or_copy: '' } : r;
        return next.st === ST_O ? next : { ...next, st: ST_O };
      }
      if (target !== ST_X || isRowInactive(r.st)) return r;
      return { ...r, st: ST_X, ...stClearExtra('st', ST_X, false) };
    }));
    setDetail((prev) => ({ ...prev, merge_confirmed: true }));
    setErrors((prev) => ({ ...prev, merge_confirm: '', merge_noc_conflict: '' }));
    addToast(t('request.toast_ba_confirmed'), 'success');
    return true;
  };

  const handleBaConfirm = () => {
    runRefDocConfirm();
  };

  // claude 수정 (2026-10-20): '변경' — 확정을 풀어 표를 다시 편집한다. st 는 다시 확정할 때까지 그대로 두고 계속 잠근다.
  const handleBaEdit = () => {
    setDetail((prev) => ({ ...prev, merge_confirmed: false }));
  };

  /**
   * ADI CD 변경 게이트 — 켜져 있으면 항상 적용된다(다른 목적과 함께 선택해도).
   * BEFORE/AFTER 각각 독립 검사: 유효 행 1개 이상 / 불완전 행 0개 / STEP_ID 중복 0개.
   * 행 개수 동일 검사는 안전망이다 — 행 추가/삭제/붙여넣기가 항상 양쪽을 함께 맞추므로
   * (§helpers.ts balanceAdiCdRows) 정상 흐름에서는 걸릴 일이 없다.
   */
  const addAdiCdGateError = (
    newErrors: Partial<Record<string, string>>,
    errorMessages: string[]
  ) => {
    if (!isAdiCdSelected) return;
    const checkSide = (side: 'before' | 'after', rows: AdiCdStep[]) => {
      const result = validateAdiCdRows(rows);
      const key = side === 'before' ? 'adi_cd_before' : 'adi_cd_after';
      if (result.validCount === 0) {
        const msg = t(`request.adi_cd_gate_${side}_empty` as never) as string;
        newErrors[key] = msg;
        errorMessages.push(msg);
        return;
      }
      if (result.incompleteIds.length > 0 || result.duplicateIds.length > 0) {
        const msg = t(`request.adi_cd_gate_${side}_invalid` as never) as string;
        newErrors[key] = msg;
        errorMessages.push(msg);
      }
    };
    checkSide('before', detail.adi_cd_before);
    checkSide('after', detail.adi_cd_after);
    if (detail.adi_cd_before.length !== detail.adi_cd_after.length) {
      const msg = t('request.adi_cd_gate_length_mismatch') as string;
      newErrors['adi_cd_after'] = msg;
      errorMessages.push(msg);
    }
    // '동일 변경 적용 대상' 검사도 안전망이다 — "추가" 버튼(handleAdiCdTargetAdd)이 클릭 시점에
    // 이미 완전성·중복을 막으므로 정상 흐름에서는 걸릴 일이 없다.
    const targetsValidation = validateAdiCdTargets(
      { partid_selection: detail.partid_selection, process_id: detail.process_id },
      detail.adi_cd_extra_targets
    );
    if (targetsValidation.hasIncomplete || targetsValidation.hasDuplicate) {
      const msg = t(
        (targetsValidation.hasDuplicate ? 'request.adi_cd_targets_duplicate' : 'request.adi_cd_targets_incomplete') as never
      ) as string;
      newErrors['adi_cd_extra_targets'] = msg;
      errorMessages.push(msg);
    }
  };

  // redirectStep: 오류를 고칠 수 있는 단계가 currentStep 이 아닐 때만 채워진다(오류 키 → 단계는 constants.ts ERROR_KEY_STEPS).
  const validate = (currentStep: number): { valid: boolean; errors: string[]; redirectStep?: number } => {
    const newErrors: Partial<Record<string, string>> = {};
    const errorMessages: string[] = [];

    if (currentStep === 1) {
      // claude 수정 (2026-12-10): 오류 문구에 내부 필드명(line·partid_selection 등) 대신 화면 이름(라인·제품 이름 등)을 쓴다 — 사용자 결정
      DETAIL_REQUIRED.forEach((field) => {
        const val = detail[field] as string;
        if (!val?.trim()) {
          newErrors[field] = t('request.required');
          errorMessages.push(t('request.required_field', { label: t(`request.${field}` as never) as string }));
        }
      });
      // 제품 이름(partid_selection)은 목록에 있는 값만 허용 (값은 있으나 목록 밖이면 진행 차단)
      // productOptionsBroad(라인+조합법 전체) 기준으로 검사한다 — handlePartidSelectionBlur와 동일한 이유.
      const partidVal = detail.partid_selection.trim();
      if (partidVal && !productOptionsBroad.includes(partidVal)) {
        newErrors['partid_selection'] = t('request.partid_not_in_list');
        errorMessages.push(t('request.partid_not_in_list'));
      }
      // Backbone 조합 영역은 STEP1 에서 더 이상 무조건 필수가 아니다.
      // 필수 여부는 J-layer 표(st 가 'O 계열'인 활성 행의 존재)가 정하며, 그 검증은 STEP3→4 에서 한다.
      // 여기서는 '일부만 채운 항목'만 막는다 — 세 칸 중 일부만 채워진 항목은 어떤 경우에도 잘못된 값이다.
      // (Only MAP·ADI CD 단독 모드용 우회 분기는 필요 없다. 그 문서들은 J-layer 에 O 행이 생기지 않는다.)
      addBbEntryError(newErrors, errorMessages, requiresBbEntries(jayerRows));
      // 흐름도 Step(step_from/step_to)은 목록이 있으면 목록에 있는 값만 허용한다 (목록 밖 값이면 해당 필드를 표시하고 진행 차단).
      // 마스터 DB에 해당 조합의 정보 자체가 없어 목록이 비어 있는 경우는 직접 입력값을 그대로 인정한다.
      // claude 수정 (2026-10-15): 목록은 {layerid, stepseq} 쌍이 됐다 — layerid 기준 존재 검사 + 같은 Layer 가 여러 stepseq 라 모호한 경우 차단
      //   + stepseq 순서 검증(한 행: 같은 접두어·시작 ≤ 끝 / 행 사이: 같은 접두어면 아래 행 시작 > 위 행 끝).
      let flowStepInvalid = false;
      let flowStepAmbiguous = false;
      detail.flow_chart.forEach((row) => {
        const opts = FlowLayerIdOptions[row.id] || [];
        (['step_from', 'step_to'] as const).forEach((f) => {
          const res = resolveFlowStepSeq(row[f], row[FLOW_STEP_SEQ_FIELD[f]], opts);
          if (res.kind === 'not_in_list') {
            newErrors[`flow_step_${row.id}_${f}`] = t('request.flow_step_not_in_list');
            flowStepInvalid = true;
          } else if (res.kind === 'ambiguous') {
            newErrors[`flow_step_${row.id}_${f}`] = t(FLOW_STEP_ORDER_MSG_KEY.ambiguous);
            flowStepAmbiguous = true;
          }
        });
      });
      if (flowStepInvalid) {
        errorMessages.push(t('request.flow_step_not_in_list'));
      }
      if (flowStepAmbiguous) {
        errorMessages.push(t(FLOW_STEP_ORDER_MSG_KEY.ambiguous));
      }
      const flowOrderMessages = new Set<string>();
      findFlowStepOrderErrors(buildFlowSeqRows(detail.flow_chart)).forEach((e) => {
        const msg = flowStepOrderMessage(e);
        newErrors[`flow_step_${e.rowId}_${e.field}`] = msg;
        flowOrderMessages.add(msg);
      });
      flowOrderMessages.forEach((msg) => errorMessages.push(msg));
      // claude 수정 (2026-10-15): 흐름도 제품 이름·조리법도 목록이 있으면 목록에 있는 값만 허용한다(목록이 비어 있으면 직접 입력 인정 — Step 과 같은 규칙).
      (['product_name', 'process_id'] as const).forEach((f) => {
        let invalid = false;
        detail.flow_chart.forEach((row) => {
          const opts = (f === 'product_name' ? FlowProductOptions : FlowProcessIdOptions)[row.id] || [];
          const v = (row[f] || '').trim();
          if (v && opts.length > 0 && !opts.includes(v)) {
            newErrors[`flow_step_${row.id}_${f}`] = t(FLOW_NOT_IN_LIST_MSG_KEY[f]);
            invalid = true;
          }
        });
        if (invalid) errorMessages.push(t(FLOW_NOT_IN_LIST_MSG_KEY[f]));
      });
      // 흐름도 행 중 위치/제품이름/조리법/Step 중 하나라도 값이 있으면 나머지 전부를 채워야 상신 가능
      let flowRowIncomplete = false;
      detail.flow_chart.forEach((row) => {
        const fields: (keyof Omit<FlowChartRow, 'id'>)[] = ['location', 'product_name', 'process_id', 'step_from', 'step_to'];
        const values = fields.map((f) => (row[f] || '').trim());
        const anyFilled = values.some((v) => !!v);
        const allFilled = values.every((v) => !!v);
        if (anyFilled && !allFilled) {
          fields.forEach((f, i) => {
            if (!values[i]) {
              newErrors[`flow_step_${row.id}_${f}`] = t('request.flow_row_incomplete');
            }
          });
          flowRowIncomplete = true;
        }
      });
      if (flowRowIncomplete) {
        errorMessages.push(t('request.flow_row_incomplete'));
      }
      addBaGateError(newErrors, errorMessages, currentStep === lastStep);
      addAdiCdGateError(newErrors, errorMessages);
    }

    if (currentStep === 2) {
      if (!detail.map_type?.trim()) {
        newErrors['map_type'] = t('request.required');
        errorMessages.push('MAP 요청 목적: 필수 입력 항목입니다.');
      }
      // MAP 삭제('수정'·'삭제')은 이유 입력칸 하나만 화면에 남는다.
      // 나머지 MAP 블록은 렌더 자체를 하지 않으므로 검증도 전부 건너뛴다
      // — '숨김 = 검증 제외'를 여기서 명시적으로 끊어 두지 않으면, 나중에 INITIAL_DETAIL
      //   기본값이 바뀔 때 화면에 없는 항목 때문에 진행이 막히는 버그가 생긴다.
      if (isMapReasonMode) {
        // RichTextEditor 는 빈 내용도 '<p></p>' 같은 빈 태그를 남기므로 태그를 걷어내고 판정한다.
        const reasonText = (detail.map_change_reason || '')
          .replace(/<[^>]*>/g, '')
          .replace(/&nbsp;/g, ' ')
          .trim();
        const hasImage = /<img\b/i.test(detail.map_change_reason || '');
        if (!reasonText && !hasImage) {
          newErrors['map_change_reason'] = t('request.required');
          errorMessages.push('MAP 삭제 이유: 필수 입력 항목입니다.');
        }
        // 정식 종료와 동일한 판정 기준(newErrors 기준)을 쓴다.
        setErrors(newErrors);
        return { valid: Object.keys(newErrors).length === 0, errors: errorMessages };
      }
      // CLONE(차용)·EXISTING(기등록)은 원본 위치/Part ID가 필수(R-13). NEW는 해당 없음.
      if (isMapRegisteredType(detail.map_type)) {
        if (!detail.source_line?.trim()) {
          newErrors['source_line'] = t('request.required');
          errorMessages.push('원본 위치: 필수 입력 항목입니다.');
        }
        if (!detail.source_partid?.trim()) {
          newErrors['source_partid'] = t('request.required');
          errorMessages.push('원본 Part ID: 필수 입력 항목입니다.');
        }
      }
      // CC 적용/미적용(mshot_change_cc)은 Final/PY 적용 여부와 동일하게 C가문(only_prodc=Yes)
      // 일 때만 노출·필수다 — oc(참고용 자동매칭값)와 달리 사용자가 직접 골라야 상신 데이터에 남는다.
      if (detail.only_prodc === 'Yes' && !detail.mshot_change_cc?.trim()) {
        newErrors['mshot_change_cc'] = t('request.required');
        errorMessages.push('CC 적용 여부: 필수 선택 항목입니다.');
      }
      // Final 은 map_type 과 무관한 독립 항목이지만, C가문(only_prodc=YES) 일 때는
      // 최소 1건 등록을 강제한다(CLONE/EXISTING 잠금과도 무관 — Final 입력칸 자체가 잠기지 않는다).
      if (detail.only_prodc === 'Yes' && (detail.final_entries ?? []).length === 0) {
        newErrors['final_entries'] = t('request.final_entries_required');
        errorMessages.push('Final: C가문 Yes 일 때 1개 이상 등록해야 합니다.');
      }
      // PY 적용 여부도 Final 과 동일하게 CLONE/EXISTING 잠금과 무관한 독립 필수 항목이다.
      if (detail.only_prodc === 'Yes' && !detail.py_apply) {
        newErrors['py_apply'] = t('request.required');
        errorMessages.push('PY 적용 여부: 필수 선택 항목입니다.');
      }
      if (!isMapRegistered) {
      if (detail.only_prodc === 'Yes') {
        // 제품 해당 위치(prodc_scope)를 먼저 골라야 나머지 C가문 입력이 열린다.
        if (!prodcScopeSet) {
          newErrors['prodc_scope'] = t('request.required');
          errorMessages.push('제품 해당 위치: 필수 선택 항목입니다.');
        }
        // C가문 Yes: 살아있는(ONLY 로 죽지 않은) 리전 중 '변경 있음'인 곳만 X/Y 필수.
        // claude 수정 (2026-12-29): 중간 추가(필수·숫자 형식만 확인, 아래 북·남 상호검증 대상 아님) / 리전 이름은 i18n 사용
        // claude 수정 (2026-10-15): 값이 있어도 숫자로 읽히지 않으면('.'·'-' 등) 막는다
        C_REGIONS.forEach((region) => {
          if (!regionHasMapChange(region)) return;
          if (!detail[`map_value_x_${region}`]?.trim()) {
            newErrors[`map_value_x_${region}`] = t('request.required');
            errorMessages.push(`MAP 변경 X (${t(`request.prodc_${region}`)}): 필수 입력 항목입니다.`);
          } else if (!isNumericValue(detail[`map_value_x_${region}`])) {
            newErrors[`map_value_x_${region}`] = t('request.invalid_number');
            errorMessages.push(`${t('request.map_value_x')} (${t(`request.prodc_${region}`)}): ${t('request.invalid_number')}`);
          }
          if (!detail[`map_value_y_${region}`]?.trim()) {
            newErrors[`map_value_y_${region}`] = t('request.required');
            errorMessages.push(`MAP 변경 Y (${t(`request.prodc_${region}`)}): 필수 입력 항목입니다.`);
          } else if (!isNumericValue(detail[`map_value_y_${region}`])) {
            newErrors[`map_value_y_${region}`] = t('request.invalid_number');
            errorMessages.push(`${t('request.map_value_y')} (${t(`request.prodc_${region}`)}): ${t('request.invalid_number')}`);
          }
        });
        // 사유는 한 리전이라도 '변경 있음'일 때만 필수
        if (anyRegionMapChange && !detail.map_reason?.trim()) {
          newErrors['map_reason'] = t('request.required');
          errorMessages.push('MAP 변경 사유: 필수 입력 항목입니다.');
        }
        // 북·남 상호검증은 두 리전이 모두 살아있고 모두 '변경 있음'일 때만 성립한다
        // (ONLY 스코프이거나 한쪽이 '변경 없음'이면 비교 대상 자체가 없다).
        if (regionHasMapChange('top') && regionHasMapChange('bottom')) {
          // X값 부호 반대 + 절대값 동일 검증
          if (detail.map_value_x_top?.trim() && detail.map_value_x_bottom?.trim()) {
            const xTop = parseFloat(detail.map_value_x_top);
            const xBot = parseFloat(detail.map_value_x_bottom);
            if (!isNaN(xTop) && !isNaN(xBot)) {
              // 절대값은 항상 동일해야 하고, 0이 아닐 때만 부호가 서로 반대여야 한다
              // (0/0 은 부호 개념이 없으므로 Y처럼 허용).
              if (Math.abs(xTop) !== Math.abs(xBot) || (xTop !== 0 && Math.sign(xTop) === Math.sign(xBot))) {
                newErrors['map_value_x_bottom'] = t('request.map_x_sign_error');
                errorMessages.push(t('request.map_x_sign_error'));
              }
            }
          }
          // Y값 동일 검증
          if (detail.map_value_y_top?.trim() && detail.map_value_y_bottom?.trim()) {
            if (detail.map_value_y_top.trim() !== detail.map_value_y_bottom.trim()) {
              newErrors['map_value_y_bottom'] = t('request.map_y_equal_error');
              errorMessages.push(t('request.map_y_equal_error'));
            }
          }
        }
      } else if (detail.map_change === '변경 있음') {
        // claude 수정 (2026-10-15): 값이 있어도 숫자로 읽히지 않으면('.'·'-' 등) 막는다
        if (!detail.map_value_x?.trim()) {
          newErrors['map_value_x'] = t('request.required');
          errorMessages.push('MAP 변경 X: 필수 입력 항목입니다.');
        } else if (!isNumericValue(detail.map_value_x)) {
          newErrors['map_value_x'] = t('request.invalid_number');
          errorMessages.push(`${t('request.map_value_x')}: ${t('request.invalid_number')}`);
        }
        if (!detail.map_value_y?.trim()) {
          newErrors['map_value_y'] = t('request.required');
          errorMessages.push('MAP 변경 Y: 필수 입력 항목입니다.');
        } else if (!isNumericValue(detail.map_value_y)) {
          newErrors['map_value_y'] = t('request.invalid_number');
          errorMessages.push(`${t('request.map_value_y')}: ${t('request.invalid_number')}`);
        }
        if (!detail.map_reason?.trim()) {
          newErrors['map_reason'] = t('request.required');
          errorMessages.push('MAP 변경 사유: 필수 입력 항목입니다.');
        }
      }
      // claude 수정 (2026-10-15): 예외 구역 값도 숫자로 읽히지 않으면 막는다(기본값 비교보다 먼저)
      if (detail.ea_change === EA_HAS_CHANGE) {
        if (!detail.ea_value?.trim()) {
          newErrors['ea_value'] = t('request.required');
          errorMessages.push('예외 구역 값: 필수 입력 항목입니다.');
        } else if (!isNumericValue(detail.ea_value)) {
          newErrors['ea_value'] = t('request.invalid_number');
          errorMessages.push(`${t('request.ea_value')}: ${t('request.invalid_number')}`);
        } else if (isEaDefaultValue(detail.ea_value, detail.only_prodc)) {
          // '변경 있음'인데 값이 기본값과 같으면 혼란을 주므로 상신할 수 없다(백엔드도 같은 기준으로 막는다).
          const eaDefaultMessage = t('request.ea_value_same_as_default', { value: eaDefaultValue(detail.only_prodc) });
          newErrors['ea_value'] = eaDefaultMessage;
          errorMessages.push(eaDefaultMessage);
        }
      }
      if (detail.inter === 'YES') {
        if (!detail.in_apply?.trim()) {
          newErrors['in_apply'] = t('request.required');
          errorMessages.push('IN 적용 여부: 필수 선택 항목입니다.');
        }
        if (!detail.inter_select?.trim()) {
          newErrors['inter_select'] = t('request.required');
          errorMessages.push('IN 적용 대상: 필수 선택 항목입니다.');
        }
      }
      if (detail.only_prodc === 'Yes') {
        (['top', 'bottom'] as const).forEach((region) => {
          // ONLY 스코프로 죽은 리전은 값이 비워져 있으므로 필수 검증 대상이 아니다.
          if (prodcRegionOff(region)) return;
          if (!detail[`prodc_${region}_line` as keyof DetailFormState]?.toString().trim()) {
            newErrors[`prodc_${region}_line`] = t('request.required');
            errorMessages.push(`C가문 ${region === 'top' ? '북쪽' : '남쪽'} 위치: 필수 입력 항목입니다.`);
          }
          if (!detail[`prodc_${region}_process` as keyof DetailFormState]?.toString().trim()) {
            newErrors[`prodc_${region}_process`] = t('request.required');
            errorMessages.push(`C가문 ${region === 'top' ? '북쪽' : '남쪽'} 조합법: 필수 입력 항목입니다.`);
          }
          if (!detail[`prodc_${region}_product` as keyof DetailFormState]?.toString().trim()) {
            newErrors[`prodc_${region}_product`] = t('request.required');
            errorMessages.push(`C가문 ${region === 'top' ? '북쪽' : '남쪽'} 제품: 필수 입력 항목입니다.`);
          }
        });
      }
      if (detail.mshot_change === '추가' || detail.mshot_change === '수정') {
        if (detail.only_prodc === 'Yes') {
          // ONLY 스코프로 죽은 리전의 이미지는 필수가 아니다(값도 비워져 있다).
          if (!prodcRegionOff('top') && !detail.mshot_image_copy_top) {
            newErrors['mshot_image_copy_top'] = t('request.required');
            errorMessages.push('X표시 이미지 (북쪽): 필수 입력 항목입니다.');
          }
          if (!prodcRegionOff('bottom') && !detail.mshot_image_copy_bottom) {
            newErrors['mshot_image_copy_bottom'] = t('request.required');
            errorMessages.push('X표시 이미지 (남쪽): 필수 입력 항목입니다.');
          }
        } else {
          if (!detail.mshot_image_copy) {
            newErrors['mshot_image_copy'] = t('request.required');
            errorMessages.push('X표시 이미지: 필수 입력 항목입니다.');
          }
        }
      }
      } // end !isMapRegistered
      // claude 수정 (2026-11-11): '숫자 확인 필수' — '해당 있음'이면 이상/이하 선택 필수, '이상'이면 사진 최소 NUM_CHECK_MIN_IMAGES 장 필수
      if (detail.num_check === NUM_CHECK_APPLIES && !detail.num_check_value?.trim()) {
        newErrors['num_check_value'] = t('request.required');
        errorMessages.push(`${t('request.num_check_value')}: ${t('request.required')}`);
      }
      if (numCheckImageRequired && numCheckImages.length < NUM_CHECK_MIN_IMAGES) {
        const msg = t('request.num_check_required', { min: NUM_CHECK_MIN_IMAGES });
        newErrors['num_check_images'] = msg;
        errorMessages.push(`${t('request.num_check_title')}: ${msg}`);
      }
    }

    // claude 수정 (2026-10-27): 실제 검증(addStNocError 가 모든 행의 ST·요청 기준을 필수로 검사)과 맞지 않던 주석을 정정
    // step 3(J-layer)·step 4(O-layer) 행 검증: 모든 행의 ST·요청 기준은 필수이고 서로 짝이 맞아야 한다(addStNocError).
    // 그 밖의 칸은 new_or_copy='차용' 행만 product_name·step(J 는 item_id 도) 필수다(아래). 상신 시 step 5의
    // "활성 + process_id 있는 J-layer 행은 Bb 매핑 필수" 규칙으로도 간접 검증된다.

    if (currentStep === 3) {
      addStNocError(newErrors, errorMessages, 'jayer', jayerRows);
      const violations = findNocBorrowViolations(jayerRows);
      violations.forEach((id) => {
        newErrors[`jayer_noc_${id}_product_name`] = t('request.jayer_noc_field_error' as never);
        newErrors[`jayer_noc_${id}_step`] = t('request.jayer_noc_field_error' as never);
      });
      const itemIdViolations = findNocBorrowItemIdViolations(jayerRows);
      itemIdViolations.forEach((id) => {
        newErrors[`jayer_noc_${id}_item_id`] = t('request.jayer_noc_field_error' as never);
      });
      const nocRowCount = new Set([...violations, ...itemIdViolations]).size;
      if (nocRowCount > 0) {
        newErrors['jayer_noc_required'] = t('request.jayer_noc_required' as never, { count: nocRowCount });
        errorMessages.push(t('request.jayer_noc_required' as never, { count: nocRowCount }) as string);
      }
      // J-layer 에 st='O 계열' 활성 행이 있으면 Backbone 조합 영역(STEP1)이 필수가 된다.
      // 여기서 처음 판정되므로, 막히면 goToStep 이 STEP1 로 되돌려 보낸다.
      if (requiresBbEntries(jayerRows)) addBbEntryError(newErrors, errorMessages, true);
      // Validation System — 판정 키워드가 있으면 대상/비대상을 상신자가 직접 골라야 O-layer 로 넘어간다.
      // 키워드가 없으면 판정 자체가 성립하지 않아('해당없음') 검사 대상이 아니다.
      if (autoValidationSystem(jayerRows) !== VS_NA && !detail.validation_system) {
        const msg = t('request.validation_system_required') as string;
        newErrors['validation_system'] = msg;
        errorMessages.push(msg);
      }
    }

    if (currentStep === 4 && !isMapOnlyScope) {
      // claude 수정 (2026-10-27): 하드코딩 한글 오류 문구를 i18n 키로 교체(규칙 G)
      if (!detail.partial_shot?.trim()) {
        newErrors['partial_shot'] = t('request.required');
        errorMessages.push(t('request.partial_shot_required'));
      }
      addStNocError(newErrors, errorMessages, 'oayer', oayerRows);
      const oViolations = findNocBorrowViolations(oayerRows);
      oViolations.forEach((id) => {
        newErrors[`oayer_noc_${id}_product_name`] = t('request.oayer_noc_field_error' as never);
        newErrors[`oayer_noc_${id}_step`] = t('request.oayer_noc_field_error' as never);
      });
      if (oViolations.length > 0) {
        newErrors['oayer_noc_required'] = t('request.oayer_noc_required' as never, { count: oViolations.length });
        errorMessages.push(t('request.oayer_noc_required' as never, { count: oViolations.length }) as string);
      }
    }

    if (currentStep === 5) {
      const unmappedJayerRows = jayerRows.filter(
        (row) => !isRowInactive(row.st) && !isNocSpecial(row.new_or_copy) && row.process_id && !mappedJayerRowIds.has(row.id)
      );
      // claude 수정 (2026-10-27): 하드코딩 한글 오류 문구를 i18n 키로 교체(규칙 G)
      if (unmappedJayerRows.length > 0) {
        newErrors['jayer_mapping'] = t('request.jayer_mapping_required');
        errorMessages.push(t('request.jayer_mapping_required'));
      }
      // 초안 복원 등으로 step 3/4 검증을 건너뛰었을 경우를 대비한 최종 안전망
      const jViolations = findNocBorrowViolations(jayerRows);
      jViolations.forEach((id) => {
        newErrors[`jayer_noc_${id}_product_name`] = t('request.jayer_noc_field_error' as never);
        newErrors[`jayer_noc_${id}_step`] = t('request.jayer_noc_field_error' as never);
      });
      const jItemIdViolations = findNocBorrowItemIdViolations(jayerRows);
      jItemIdViolations.forEach((id) => {
        newErrors[`jayer_noc_${id}_item_id`] = t('request.jayer_noc_field_error' as never);
      });
      const jNocRowCount = new Set([...jViolations, ...jItemIdViolations]).size;
      if (jNocRowCount > 0) {
        newErrors['jayer_noc_required'] = t('request.jayer_noc_required' as never, { count: jNocRowCount });
        errorMessages.push(t('request.jayer_noc_required' as never, { count: jNocRowCount }) as string);
      }
      const oViolations = findNocBorrowViolations(oayerRows);
      oViolations.forEach((id) => {
        newErrors[`oayer_noc_${id}_product_name`] = t('request.oayer_noc_field_error' as never);
        newErrors[`oayer_noc_${id}_step`] = t('request.oayer_noc_field_error' as never);
      });
      if (oViolations.length > 0) {
        newErrors['oayer_noc_required'] = t('request.oayer_noc_required' as never, { count: oViolations.length });
        errorMessages.push(t('request.oayer_noc_required' as never, { count: oViolations.length }) as string);
      }
      // 초안 복원 등으로 STEP 1 검증을 건너뛴 경우를 대비한 최종 안전망
      addStNocError(newErrors, errorMessages, 'jayer', jayerRows);
      addStNocError(newErrors, errorMessages, 'oayer', oayerRows);
      addBbEntryError(newErrors, errorMessages, requiresBbEntries(jayerRows));
      addBaGateError(newErrors, errorMessages, true);
      addAdiCdGateError(newErrors, errorMessages);
      // Validation System 미선택도 여기서 한 번 더 막는다 — 상신 검증은 validate(lastStep) 하나만
      // 도는 탓에, STEP3 게이트를 거치지 않고 온 문서가 미선택 상태로 상신되면 안 된다.
      if (autoValidationSystem(jayerRows) !== VS_NA && !detail.validation_system) {
        const msg = t('request.validation_system_required') as string;
        newErrors['validation_system'] = msg;
        errorMessages.push(msg);
      }
    }

    setErrors(newErrors);
    // claude 수정 (2026-10-20): 현재 단계에 고칠 오류가 하나도 없으면(입력칸이 다른 단계에만 있으면) 오류가 있는
    // 가장 앞 단계로 돌려보낸다 — 그래야 그 칸으로 이동해 빨간 표시를 보여줄 수 있다. 기존의 Backbone 조합 영역·
    // 참조 요청서 미확정 → STEP1 이동도 이 규칙에 포함된다. 현재 단계 오류가 섞여 있으면 이동하지 않는다.
    return {
      valid: Object.keys(newErrors).length === 0,
      errors: errorMessages,
      redirectStep: errorRedirectStep(Object.keys(newErrors), currentStep),
    };
  };

  // ===== API =====
  // 제목 끝의 `_{Step 또는 요청서}_YYMMDD`. 기본은 오늘이지만, 이력 바로 등록은 직접 지정한 상신일을 넣는다.
  const titleDateStr = (isoDate?: string): string => {
    const d = isoDate ? new Date(`${isoDate}T12:00:00`) : new Date();
    return `${String(d.getFullYear()).slice(2)}${String(d.getMonth()+1).padStart(2,'0')}${String(d.getDate()).padStart(2,'0')}`;
  };

  const buildEnrichedForm = (
    note?: string, shouldAddHistory = false, isDraft = false, submittedDate?: string,
  ): CreateDocumentInput => {
    const dateStr = titleDateStr(submittedDate);
    const purposePart = detail.other_purpose.length
      ? `${detail.request_purpose}-${detail.other_purpose.map((o) => `[${o}]`).join('')}`
      : detail.request_purpose;
    // ADI CD 변경은 MAP 정보 자체가 없으므로(map_type 미사용) 제목에서 그 구간을 뺀다.
    // '동일 변경 적용 대상' 추가 행이 있으면 제품 이름/조리법 뒤에 (+N) 배지만 붙인다(전체 나열은 안 함).
    const adiCdTargetsBadge = detail.adi_cd_extra_targets.length > 0 ? `(+${detail.adi_cd_extra_targets.length})` : '';
    // 문서의 라인/제품 이름/조리법과 같은 흐름도 행의 Step 이 있으면 그 값(`[10~20][90~100]`)이 '요청서' 자리를 대신한다.
    const flowStepPart = buildFlowStepTitlePart(detail.flow_chart, detail.line, detail.partid_selection, detail.process_id)
      || TITLE_DEFAULT_LABEL;
    const title = isAdiCdChange
      ? `${detail.line}(${purposePart})_${detail.process_selection}_${detail.partid_selection}_${detail.process_id}${adiCdTargetsBadge}_${flowStepPart}_${dateStr}`
      : `${detail.line}(${purposePart})_MAP(${detail.map_type})_${detail.process_selection}_${detail.partid_selection}_${detail.process_id}_${flowStepPart}_${dateStr}`;

    // 반려된 문서 재상신 시 이전 스냅샷을 history 에 누적
    // claude 수정 (2026-11-22): 임시저장·자동저장 때 history 를 빈 배열로 보내 반려·중단·진행 중 문서의 변경 이력이 지워지던 문제 — 불러온 이력을 그대로 유지
    let history: HistorySnapshot[] = prevParsedRef.current?.history ?? [];
    // claude 수정 (2026-12-21): MASTER 결재 유지 수정이면 고치기 전 내용에 masterEdit(고친 MASTER)를 붙인다 — 회차 번호를 늘리지 않는 표시
    if (shouldAddHistory && prevParsedRef.current) {
      const prev = prevParsedRef.current;
      history = [
        ...prev.history,
        {
          timestamp: new Date().toISOString(),
          detail: prev.detail as DetailFormState,
          jayerRows: prev.jayerRows,
          oayerRows: prev.oayerRows,
          bbRows: prev.bbRows,
          extraRows: prev.extraRows,
          ...(isMasterEditMode ? { masterEdit: { name: currentUser.name, loginid: currentUser.username } } : {}),
        },
      ];
    }

    // 편집/지정PL 모드면 원본 의뢰자 유지, 신규 작성이면 현재 사용자
    const requester = (isEditMode || isPeerReviewMode) && originalRequesterRef.current
      ? originalRequesterRef.current
      : { name: currentUser.name, email: currentUser.email, department: currentUser.department };

    return {
      ...form,
      title,
      product_name: detail.partid_selection,
      requester_name: requester.name,
      requester_email: requester.email,
      requester_department: requester.department,
      production_date: productionDate || null,
      reference_materials: note ?? '',
      additional_notes: JSON.stringify({
        // C가문(only_prodc=YES) 추가 후결자를 detail 에 함께 저장(고정 후결자는 서버에서 추가)
        // claude 수정 (2026-11-10): '숫자 확인 필수' 도입 전 문서는 num_check 키들을 빼고 저장한다(다음에 열어도 도입 전 문서로 판별되도록)
        detail: {
          ...(numCheckLegacy
            ? Object.fromEntries(Object.entries(detail).filter(([key]) => !NUM_CHECK_DETAIL_KEYS.includes(key)))
            : detail),
          post_approvers: requiresPostApprover ? postApprovers : [],
          // 합의자는 필수 조건과 무관하게 지정한 그대로 저장한다(선택 지정도 실제 결재 단계가 된다).
          sales_agreers: salesAgreers,
          // 미지정 사유는 합의자가 필수인 경우(예외 구역 값이 기본값과 다를 때)에만 남긴다 —
          // 기본값으로 되돌렸는데 사유만 남아 오해를 부르지 않도록 그 외에는 비운다.
          sales_agreer_none_reason: requiresSalesAgreer && salesAgreers.length === 0 ? salesAgreerNoneReason.trim() : '',
          // 상신·재상신 시점의 상신자 판단을 고정 기록한다(임시저장에는 남기지 않는다).
          // 이후 MASK(E)가 detail.validation_system 을 바꿔도 이 값은 유지된다.
          // claude 수정 (2026-12-21): MASTER 결재 유지 수정은 상신이 아니므로 불러온 상신 당시 값을 그대로 둔다
          ...(isDraft || isMasterEditMode ? {} : { validation_system_submitted: detail.validation_system }),
        },
        // Only MAP·MAP 삭제·ADI CD 변경은 StepMap 정보까지만(또는 그보다 적게) 필요 → J/O/bb 표를 비워 저장한다.
        // 비활성(st==='X') 행도 임시저장과 동일하게 항상 포함해서 저장한다 — 반려·중단 후
        // 재상신 편집 화면에서 상신 전 상태(비활성 행 포함) 그대로 복원할 수 있어야 한다.
        // claude 수정 (2026-10-28): 'STEP 정렬' 토글 폐지 — 화면에 보이는 순서(sortOrder) 그대로 저장한다(SP 정렬은 '다음'·'상신' 시 자동 적용)
        jayerRows: isStep1OnlyScope ? [] : [...jayerRows].sort((a, b) => a.sortOrder - b.sortOrder),
        oayerRows: isStep1OnlyScope ? [] : [...oayerRows].sort((a, b) => a.sortOrder - b.sortOrder),
        bbRows: isStep1OnlyScope ? [] : bbRows,
        history,
        // 참조 요청서 '재선택'으로 J/O 를 Merge 이전으로 되돌리기 위한 스냅샷.
        // detail 형제 키라 상세 페이지의 변경 이력 diff(detail 기준)에는 잡히지 않는다.
        mergeSnapshot,
      }),
    };
  };

  // claude 수정 (2026-12-21): 임시저장·자동저장이 상신 의견을 빈 값으로 덮어쓰던 문제 — 불러온 상신 의견을 그대로 보낸다
  const handleSaveDraft = async () => {
    if (loadError) { addToast(t('request.edit_load_failed'), 'error'); return; } // 로드 실패 시 덮어쓰기 차단(R-10)
    if (isPersistingRef.current) return;
    isPersistingRef.current = true;
    setSaving(true);
    try {
      const enriched = buildEnrichedForm(loadedKeepRef.current.note, false, true);
      if (savedId) {
        await documentsAPI.update(savedId, enriched);
      } else {
        const res = await documentsAPI.create(enriched);
        setSavedId(res.data.id);
      }
      // claude 수정 (2026-11-22): 저장 완료 토스트에 임시저장 자동 삭제 규칙(마지막 저장 후 60일) 안내 추가
      addToast(`${t('request.save_success')} ${t('request.draft_retention_notice')}`, 'success');
      // claude 수정 (2026-11-10): 임시저장 실패 시 서버 거부 사유(예: MAP 정보 잠금 400)를 토스트에 표시 — 일반 문구만 보여 원인을 알 수 없었다
    } catch (err) {
      addToast(err instanceof Error ? err.message : t('common.error'), 'error');
    } finally {
      setSaving(false);
      isPersistingRef.current = false;
    }
  };

  const handleIdleAutoSave = async () => {
    // claude 수정 (2026-12-21): MASTER 결재 유지 수정 모드는 자동저장하지 않는다 — 검증·변경 이력 없이 진행 중 문서를 덮어쓰지 않게
    if (isMasterEditMode) return;
    if (!detail.line || !detail.partid_selection || !detail.process_selection || !detail.process_id) return;
    // 수동 저장/상신이 진행 중이면 중복 create 방지를 위해 자동저장을 건너뛴다
    if (isPersistingRef.current) return;
    isPersistingRef.current = true;
    try {
      const enriched = buildEnrichedForm(loadedKeepRef.current.note, false, true);
      if (savedId) {
        await documentsAPI.update(savedId, enriched);
      } else {
        const res = await documentsAPI.create(enriched);
        setSavedId(res.data.id);
      }
      // claude 수정 (2026-11-22): 토스트 대신 화면 가운데 안내 모달(자동 삭제 규칙 포함)
      setAutoSaveNoticeOpen(true);
    } catch {
      // 자동저장 실패는 조용히 무시
    } finally {
      isPersistingRef.current = false;
    }
  };

  useIdleTimer(handleIdleAutoSave, 20 * 60 * 1000);

  // 검증 실패 시 첫 번째 오류 필드로 스크롤·강조한다.
  // O-layer(step 4)의 partial_shot 오류는 'info' 탭에 있으므로 먼저 탭을 전환한다.
  // atStep: 오류가 발생한 단계. 탭 클릭으로 여러 단계를 건너뛸 때는 setStep 직후 호출되는데
  // 그 시점의 `step` state 는 아직 갱신 전이라 신뢰할 수 없어, 대상 단계를 인자로 받는다.
  // (기본값이 `step` 이므로 인자 없이 부르는 기존 호출부는 동작이 완전히 동일하다.)
  // claude 수정 (2026-12-02): 이동 대상에 문구 없이 테두리만 빨간 입력칸(.form-control.error — 흐름도 칸·목록 밖 제품 이름)을 더함
  // (2026-10-20: O-ayer 표 오류가 있으면 'table' 탭으로 되돌린다. 강조 상자는 가장 가까운 [data-error-box] 또는 .form-group 이다.)
  const scrollToFirstError = (atStep: number = step) => {
    // O-ayer 표(ST/요청 기준·차용 필수칸)는 'table' 탭, Partial Shot 은 'info' 탭 — 표 오류가 있으면 표 탭이 우선이다.
    // (validate()가 방금 setErrors 했더라도 이 시점의 `errors` state는 아직 갱신 전이라 신뢰할 수 없어,
    //  동일한 소스 값으로 직접 재계산한다.)
    if (atStep === 4) {
      // validate(4) 의 우회 조건과 반드시 같은 판정이어야 한다 — 어긋나면 없는 오류로 탭이 전환된다.
      const partialShotMissing = !isMapOnlyScope && !detail.partial_shot?.trim();
      if (hasOayerTableErrors(oayerRows)) setOayerInfoTab('table');
      else if (partialShotMissing) setOayerInfoTab('info');
    }
    // 탭 전환·에러 span 렌더가 끝난 뒤 DOM을 조회하도록 지연한다.
    setTimeout(() => {
      // J/O-ayer 차용 행 에러(.field-error-target)는 표 안의 정확한 셀로 조용히 스크롤만 한다(깜빡임 없음).
      const errorEl = document.querySelector(ERROR_SCROLL_TARGET_SELECTOR);
      if (!errorEl) {
        window.scrollTo({ top: 0, behavior: 'smooth' });
        return;
      }
      const isTableCellTarget = errorEl.classList.contains('field-error-target');
      const container = (errorEl.closest('[data-error-box], .form-group') ?? errorEl.parentElement ?? errorEl) as HTMLElement;
      container.scrollIntoView({ behavior: 'smooth', block: 'center' });
      if (!isTableCellTarget) {
        container.classList.add('field-error-flash');
        setTimeout(() => container.classList.remove('field-error-flash'), 1600);
      }
      const focusable = container.querySelector('input, select, textarea, button') as HTMLElement | null;
      focusable?.focus({ preventScroll: true });
    }, 60);
  };

  // 단계 이동의 단일 진입점 — '다음'/'이전' 버튼과 단계 인디케이터 탭 클릭이 모두 이 함수를 쓴다.
  //  · 뒤로(target < step): 검증 없이 즉시 이동. 이미 통과해서 지나온 단계이고, 되돌아가 값을 고치면
  //    다시 앞으로 나갈 때 아래 전진 규칙이 그 단계를 처음부터 재검증하므로 안전하다.
  //  · 앞으로(target > step): 현재 단계부터 target 직전까지를 순서대로 검증하고, 처음 막힌 단계에
  //    멈춰 오류를 보여준다. **통과 여부를 캐시하지 않는다** — 되돌아가 필수값을 지웠다면 그 즉시
  //    다시 막혀야 하기 때문이다(한 번 통과했다는 기록을 남기면 이 요구사항이 깨진다).
  // claude 수정 (2026-11-09): 중복 상신 차단을 STEP1 '다음'에서도 한다 — STEP2~5 를 다 쓴 뒤 상신 시점에야 막혀 작성 시간이 낭비되던 문제.
  // 최초 상신(신규·임시저장)일 때만 확인한다. 반려 재상신·중단 재개·의뢰자 재상신·지정 PL 수정 상신은 이미 결재 현황에 있는 문서라 확인하지 않는다.
  const isFirstSubmitDoc = !isPeerReviewMode && (editDocStatus === null || editDocStatus === 'draft');
  // 이번 이동에서 중복 확인을 이미 통과했는가 — 확인 뒤 이어지는 관문(참조 요청서 확정·특별 관리 사항)이 다시 goToStep 을 불러도 재확인하지 않는다.
  const duplicateClearedRef = useRef(false);
  // 중복 확인 응답을 기다리는 중 — '다음' 연타로 확인이 겹치지 않게 막는다.
  const duplicateCheckingRef = useRef(false);

  /** 같은 라인·제품·process_id 의 반려/진행 중 요청서가 있으면 안내 모달을 열고 true. 없거나 확인 실패(경고 토스트)면 false. */
  const showDuplicateIfAny = async (): Promise<boolean> => {
    try {
      const res = await documentsAPI.duplicateCheck({
        line: detail.line,
        partid_selection: detail.partid_selection,
        process_id: detail.process_id,
        request_purpose: detail.request_purpose,
        exclude_id: savedId,
      });
      if (res.data.duplicate) {
        setDuplicateDoc(res.data.duplicate);
        return true;
      }
    } catch {
      // 확인 실패로 진행 자체를 막지는 않는다 — 서버 submit 이 같은 규칙으로 다시 막는다(안전망).
      addToast(t('request.duplicate_check_failed'), 'warning');
    }
    return false;
  };

  /** STEP1 을 벗어나기 전 중복 확인 — 중복이면 STEP1 에 머물고(완전 차단), 아니면 원래 목적지로 이어서 이동한다. */
  const runStep1DuplicateGate = async (target: number) => {
    if (duplicateCheckingRef.current) return;
    duplicateCheckingRef.current = true;
    try {
      if (await showDuplicateIfAny()) return;
    } finally {
      duplicateCheckingRef.current = false;
    }
    duplicateClearedRef.current = true;
    goToStep(target);
  };

  // claude 수정 (2026-12-21): 제품 이름이 STEP1 제품 이름과 다르면 '차용', 같으면 '신규'로 J/O 행(ST O 계열)의 요청 기준을 바꾸고
  // 그 칸을 강조한 뒤 안내 토스트를 방향별로 띄운다. 바꾼 행 수(차용+신규)를 돌려준다(0 이면 아무것도 하지 않음). 가이드 투어 미리보기는 제외.
  const applyAutoBorrow = (table: 'jayer' | 'oayer'): number => {
    if (isTourMode) return 0;
    const rows = table === 'jayer' ? jayerRows : oayerRows;
    const borrowIds = findAutoBorrowRowIds(rows, detail.partid_selection);
    const newIds = findAutoNewRowIds(rows, detail.partid_selection);
    const total = borrowIds.length + newIds.length;
    if (total === 0) return 0;
    const borrowSet = new Set(borrowIds);
    const newSet = new Set(newIds);
    const applyNoc = <Row extends { id: string; new_or_copy: string }>(prev: Row[]): Row[] =>
      prev.map((r) => {
        if (borrowSet.has(r.id)) return { ...r, new_or_copy: NOC_BORROW };
        if (newSet.has(r.id)) return { ...r, new_or_copy: NOC_NEW };
        return r;
      });
    if (table === 'jayer') {
      setJayerRows(applyNoc);
      setAutoBorrowJayerIds(borrowSet);
      setAutoNewJayerIds(newSet);
    } else {
      setOayerRows(applyNoc);
      setAutoBorrowOayerIds(borrowSet);
      setAutoNewOayerIds(newSet);
    }
    flashAutoChangedRows(table, [...borrowIds, ...newIds]); // claude 수정 (2026-11-28): 바뀐 행 빨간 박스
    const tableLabel = t(table === 'jayer' ? 'request.jayer' : 'request.oayer');
    if (borrowIds.length > 0) addToast(t('request.toast_auto_borrow', { table: tableLabel, count: borrowIds.length }), 'warning');
    if (newIds.length > 0) addToast(t('request.toast_auto_new', { table: tableLabel, count: newIds.length }), 'warning');
    return total;
  };

  // claude 수정 (2026-11-28): '자동 미진행' 키워드와 공유 필터를 '다음'·'상신' 한 번에 함께 적용하도록 두 함수를 합침(토스트도 1개 — 사용자 결정)
  // SD·PP 가 '자동 미진행' 키워드를 포함하거나 공유 필터에 걸리는 J/O 행을 ST X + 요청 기준 미진행으로 바꾸고(잠금) 토스트로 알린다.
  // ST X 로 바꿀 때와 같이 제품 이름·STEP(·ID)을 비우고 J 는 bb 매핑을 푼다. 반대편 표로는 전파하지 않는다(표마다 자기 키워드·필터만).
  // 둘 다 걸리는 행은 키워드 쪽으로 한 번만 센다. 바꾼 행 수를 돌려준다(0 이면 아무것도 하지 않음). MASTER·가이드 투어 미리보기는 제외.
  const applyNpRules = (table: 'jayer' | 'oayer'): number => {
    if (npKeywordExempt) return 0;
    const tableRows = table === 'jayer' ? jayerRows : oayerRows;
    const npIds = findNpKeywordRowIds(tableRows, npKeywords[table]);
    const npIdSet = new Set(npIds);
    const sharedIds = findSharedFilterRowIds(tableRows, sharedFilterSets[table]).filter((id) => !npIdSet.has(id));
    const ids = [...npIds, ...sharedIds];
    if (ids.length === 0) return 0;
    const idSet = new Set(ids);
    if (table === 'jayer') {
      setJayerRows((rows) => rows.map((r) => (idSet.has(r.id)
        ? { ...r, st: ST_X, new_or_copy: NOC_NOT_PROCEEDING, product_name: '', step: '', item_id: '' }
        : r)));
      unmapIfMapped(ids);
    } else {
      setOayerRows((rows) => rows.map((r) => (idSet.has(r.id)
        ? { ...r, st: ST_X, new_or_copy: NOC_NOT_PROCEEDING, product_name: '', step: '' }
        : r)));
    }
    flashAutoChangedRows(table, ids);
    const tableLabel = t(table === 'jayer' ? 'request.jayer' : 'request.oayer');
    if (npIds.length > 0 && sharedIds.length > 0) {
      addToast(t('request.toast_np_shared_applied', { table: tableLabel, npCount: npIds.length, sharedCount: sharedIds.length }), 'warning');
    } else if (npIds.length > 0) {
      addToast(t('request.toast_np_keyword_applied', { table: tableLabel, count: npIds.length }), 'warning');
    } else {
      addToast(t('request.toast_shared_filter_applied', { table: tableLabel, count: sharedIds.length }), 'warning');
    }
    return ids.length;
  };

  // claude 수정 (2026-11-28): 자동 변경('자동 미진행'·공유 필터·'차용')으로 바뀐 행 id — 표에서 그 행을 빨간 박스로 잠깐 강조한다
  const [autoChangeFlashIds, setAutoChangeFlashIds] = useState<{ jayer: ReadonlySet<string>; oayer: ReadonlySet<string> }>(
    { jayer: new Set(), oayer: new Set() },
  );
  const autoChangeFlashTimers = useRef<{ jayer?: ReturnType<typeof setTimeout>; oayer?: ReturnType<typeof setTimeout> }>({});
  useEffect(() => () => {
    clearTimeout(autoChangeFlashTimers.current.jayer);
    clearTimeout(autoChangeFlashTimers.current.oayer);
  }, []);
  const flashAutoChangedRows = (table: 'jayer' | 'oayer', ids: string[]) => {
    clearTimeout(autoChangeFlashTimers.current[table]);
    setAutoChangeFlashIds((prev) => ({ ...prev, [table]: new Set(ids) }));
    autoChangeFlashTimers.current[table] = setTimeout(() => {
      setAutoChangeFlashIds((prev) => ({ ...prev, [table]: new Set<string>() }));
    }, AUTO_CHANGE_FLASH_MS);
  };

  // claude 수정 (2026-12-02): 참조 요청서 블록 전용(flashRefDocBlock)이던 것을 선택자를 받는 공용 함수로 — TBV/TLV 비고·상신 모달·ADI CD 대상도 쓴다.
  // 그 블록으로 스크롤해 기존 오류 강조(빨간 깜빡임)를 준다 — 단계·탭 전환 렌더 뒤에 DOM 을 찾는다.
  const flashErrorBlock = (selector: string) => {
    setTimeout(() => {
      const block = document.querySelector<HTMLElement>(selector);
      if (!block) return;
      block.scrollIntoView({ behavior: 'smooth', block: 'center' });
      block.classList.add(FIELD_ERROR_FLASH_CLASS);
      setTimeout(() => block.classList.remove(FIELD_ERROR_FLASH_CLASS), FIELD_ERROR_FLASH_MS);
    }, ERROR_FLASH_DELAY_MS);
  };

  // claude 수정 (2026-12-02): 자동 변경('자동 미진행'·공유 필터·'차용')으로 바뀐 행이 있으면 맨 위 대신 그 첫 행으로 스크롤한다.
  // O-ayer 는 'OVL 정보' 탭이면 표가 화면에 없으므로 '표' 탭으로 돌린다. 행을 못 찾으면 종전처럼 맨 위로 올라간다.
  const scrollToAutoChangedRow = (table: 'jayer' | 'oayer') => {
    if (table === 'oayer') setOayerInfoTab('table');
    setTimeout(() => {
      const row = document.querySelector<HTMLElement>(`.${AUTO_CHANGE_FLASH_CLASS}`);
      if (row) row.scrollIntoView({ behavior: 'smooth', block: 'center' });
      else window.scrollTo({ top: 0, behavior: 'smooth' });
    }, ERROR_FLASH_DELAY_MS);
  };

  // claude 수정 (2026-12-21): '신규' 자동 변경 강조도 함께 비운다
  const clearAutoBorrowHighlight = () => {
    setAutoBorrowJayerIds(new Set());
    setAutoBorrowOayerIds(new Set());
    setAutoNewJayerIds(new Set());
    setAutoNewOayerIds(new Set());
  };

  // claude 수정 (2026-12-01): 활성 O-ayer 행 중 SD 에 TBV/TLV 가 있는가(비고 입력칸 표시 조건 — Step3 과 같은 판정)
  const hasTbvtlvActiveRow = (): boolean => oayerRows.some(
    r => !isRowInactive(r.st) && (r.sd.toUpperCase().includes('TBV') || r.sd.toUpperCase().includes('TLV'))
  );
  // claude 수정 (2026-12-01): 아직 '+ 추가'하지 않은 활성 TBV/TLV SD 가 남아 있는가(Step3 의 SD 선택 버튼 목록과 같은 판정)
  const hasTbvtlvSdLeft = (): boolean => {
    const usedSds = new Set((detail.tbvtlv_entries ?? []).flatMap(e => e.sds));
    return oayerRows.some(
      r => !isRowInactive(r.st) && (r.sd.toUpperCase().includes('TBV') || r.sd.toUpperCase().includes('TLV')) && !usedSds.has(r.sd)
    );
  };
  // claude 수정 (2026-12-01): '+ 추가' 전 작성 중인 비고 데이터가 있는가 — X·Y·TARGET 중 하나라도 값(사용 여부·SD 선택만은 제외)
  const hasPendingTbvtlvInput = (): boolean =>
    tbvtlvTarget.trim() !== '' || tbvtlvNoteRows.some(r => r.x.trim() !== '' || r.y.trim() !== '');

  const goToStep = (target: number) => {
    if (target === step || target < 1 || target > lastStep) return;

    if (target < step) {
      clearAutoBorrowHighlight();
      setStep(target);
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }

    for (let s = step; s < target; s++) {
      // claude 수정 (2026-12-01): 비고(X·Y·TARGET)를 써 두고 '+ 추가'를 누르지 않았으면 O-ayer 단계에서 막는다 —
      // 비고 입력칸이 화면에 보일 때(정보 탭 잠금 아님 + 활성 TBV/TLV 행 있음)만 검사해, 안 보이는 값에 갇히지 않게 한다.
      if (s === STEP_OAYER && !isMapOnlyScope && hasTbvtlvActiveRow() && hasPendingTbvtlvInput()) {
        // claude 수정 (2026-12-01): 추가할 SD 가 남아 있지 않으면 '추가' 대신 '값을 지워 달라'고 안내한다
        addToast(t(hasTbvtlvSdLeft() ? 'request.tbvtlv_pending_add' : 'request.tbvtlv_pending_clear'), 'error');
        if (s !== step) setStep(s);
        setOayerInfoTab('info');
        flashErrorBlock(errorBoxSelector(ERROR_BOX_TBVTLV_NOTE)); // claude 수정 (2026-12-02): 비고 블록으로 이동 + 빨간 박스
        return;
      }
      // claude 수정 (2026-11-28): '자동 미진행' 키워드·공유 필터를 한 번에 확인한다('차용' 자동 변경보다 먼저) — 바꾼 행이 있으면 그 단계에 머문다.
      // claude 수정 (2026-12-02): 맨 위 대신 바뀐 첫 행으로 이동(scrollToAutoChangedRow)
      if ((s === STEP_JAYER || s === STEP_OAYER) && applyNpRules(s === STEP_JAYER ? 'jayer' : 'oayer') > 0) {
        if (s !== step) setStep(s);
        scrollToAutoChangedRow(s === STEP_JAYER ? 'jayer' : 'oayer');
        return;
      }
      // claude 수정 (2026-11-12): J-ayer·O-ayer 단계를 지날 때마다 요청 기준 '차용' 자동 변경을 먼저 확인한다 —
      // 바꾼 행이 있으면 강조된 그 단계에 머문다(다시 '다음'을 누르면 기존 검증·요청 목적 확인 관문으로 진행).
      if ((s === STEP_JAYER || s === STEP_OAYER) && applyAutoBorrow(s === STEP_JAYER ? 'jayer' : 'oayer') > 0) {
        if (s !== step) setStep(s);
        scrollToAutoChangedRow(s === STEP_JAYER ? 'jayer' : 'oayer');
        return;
      }
      const result = validate(s);
      if (!result.valid) {
        result.errors.forEach(msg => addToast(msg, 'error'));
        notifyPopyErrors(result.errors); // claude 수정 (2026-12-10): 포피바라가 오류 칸을 가리킨다
        // 현재 단계에 고칠 오류가 없으면 입력칸이 있는 단계로 되돌려 보낸다(확인 모달 없이 즉시).
        const errorStep = result.redirectStep ?? s;
        if (errorStep !== step) setStep(errorStep);
        scrollToFirstError(errorStep);
        return;
      }
      // claude 수정 (2026-10-28): J-ayer(STEP3)·O-ayer(STEP4) 단계를 통과하면 그 표를 SP 순서로 자동 정렬한다
      if (s === 3) sortJayerRowsBySp();
      if (s === 4) sortOayerRowsBySp();
      // 검증은 통과했으나 사용자 확인이 필요한 관문. 확인 후 원래 목적지까지 이어서 가야 하므로
      // 목적지를 보관하고, 관문이 있는 단계로 먼저 이동해 둔다(취소하면 그 단계에 머문다).
      // claude 수정 (2026-11-09): STEP1 검증 통과 직후, 다른 확인 모달보다 먼저 중복 확인 — 다른 모달에 답한 뒤 막히지 않게 한다.
      if (s === 1 && isFirstSubmitDoc && !duplicateClearedRef.current) {
        void runStep1DuplicateGate(target);
        return;
      }
      // claude 수정 (2026-10-20): 참조 요청서 '없음' 표를 확정하지 않았으면 확정 모달을 먼저 띄운다 — 확인하면 확정 후 이어서 이동한다.
      if (s === 1 && refDocStLocked && !detail.merge_confirmed) {
        if (s !== step) setStep(s);
        setPendingStepTarget(target);
        setRefDocConfirmOpen(true);
        return;
      }
      if (s === 1 && !ackedStepGatesRef.current.specialCare && !detail.customer_requirement.trim()) {
        setPendingStepTarget(target);
        setSpecialCareConfirm(true);
        return;
      }
      if (s === 4 && !ackedStepGatesRef.current.tbvtlv) {
        if (hasTbvtlvActiveRow()) {
          const thicknessEmpty = !detail.tbvtlv_thickness.trim();
          const entriesEmpty = (detail.tbvtlv_entries ?? []).length === 0;
          if (thicknessEmpty || entriesEmpty) {
            if (s !== step) setStep(s);
            setPendingStepTarget(target);
            setTbvtlvWarnModal(true);
            return;
          }
        }
      }
      // Jayer/Oayer '요청 기준'(new_or_copy)으로 계산한 요청 목적이 현재 값과 다르면 확인을 받는다.
      // 판정 불가(활성 행 없음)면 검사를 건너뛴다.
      if (s === 4 && !ackedStepGatesRef.current.purposeMismatch) {
        const expectedPurpose = computeExpectedRequestPurpose(jayerRows, oayerRows);
        if (expectedPurpose && expectedPurpose !== detail.request_purpose) {
          if (s !== step) setStep(s);
          setPendingStepTarget(target);
          setPurposeMismatchConfirm(expectedPurpose);
          return;
        }
      }
    }

    setPendingStepTarget(null);
    ackedStepGatesRef.current = { specialCare: false, tbvtlv: false, purposeMismatch: false };
    duplicateClearedRef.current = false;
    clearAutoBorrowHighlight();
    setStep(target);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // 사용자가 새로 시작하는 이동('다음'/'이전' 버튼·탭 클릭)의 진입점.
  // 관문 확인 기록을 여기서만 비운다 — ConfirmModal 이 onConfirm 직후 항상 onClose 를 부르므로
  // onClose 에서 비우면 방금 이어서 뜬 다음 관문의 기록까지 지워진다.
  // claude 수정 (2026-11-09): 새 이동마다 STEP1 중복 확인도 다시 하도록 통과 기록을 비운다.
  const startStepMove = (target: number) => {
    ackedStepGatesRef.current = { specialCare: false, tbvtlv: false, purposeMismatch: false };
    duplicateClearedRef.current = false;
    goToStep(target);
  };

  // 관문 모달의 '계속 진행' — 그 관문을 확인 처리하고 원래 목적지까지 이어서 이동한다.
  const resumePendingStep = (gate: 'specialCare' | 'tbvtlv' | 'purposeMismatch') => {
    ackedStepGatesRef.current = { ...ackedStepGatesRef.current, [gate]: true };
    goToStep(pendingStepTarget ?? step + 1);
  };

  // claude 수정 (2026-11-09): 요청 목적 확인 모달은 취소 없이 '확인'만 둔다 — 확인·닫기(✕) 모두 계산된 값으로 무조건 바꾸고 이어서 진행
  const handlePurposeMismatchConfirm = () => {
    if (purposeMismatchConfirm) handleDetailSet('request_purpose', purposeMismatchConfirm);
    setPurposeMismatchConfirm(null);
    resumePendingStep('purposeMismatch');
  };

  const handleNextStep = () => startStepMove(step + 1);

  // claude 수정 (2026-10-20): 확정 모달의 '확인' — 확정에 성공하면 바뀐 st·확정 값이 반영된 다음 렌더에서 원래 목적지로 이어서 이동한다
  // (같은 핸들러 안에서 이동하면 이전 렌더의 J/O 표로 뒤 단계를 검증하게 된다). 실패하면 STEP1 에 머물고 오류를 보여준다.
  const refDocResumeTargetRef = useRef<number | null>(null);
  const handleRefDocConfirmProceed = () => {
    if (runRefDocConfirm()) refDocResumeTargetRef.current = pendingStepTarget ?? step + 1;
  };
  useEffect(() => {
    if (!detail.merge_confirmed || refDocResumeTargetRef.current === null) return;
    const target = refDocResumeTargetRef.current;
    refDocResumeTargetRef.current = null;
    goToStep(target);
  }, [detail.merge_confirmed]); // eslint-disable-line react-hooks/exhaustive-deps

  const handlePrevStep = () => startStepMove(step - 1);

  const handleSubmitClick = async () => {
    setAdiCdTargetDraftError(''); // claude 수정 (2026-12-02): 지난 '추가' 실패 문구가 오류 이동 대상을 가로채지 않게 지운다
    // claude 수정 (2026-11-12): STEP5 에서 시작한 임시저장 문서 등 STEP3·4 '다음'을 거치지 않은 경우를 위해 상신 때도
    // 요청 기준 '차용' 자동 변경을 확인한다. 바꾼 행이 있으면 상신을 멈추고 먼저 바뀐 표의 단계로 이동한다.
    if (lastStep === STEP_LAST) {
      // claude 수정 (2026-11-28): 상신 때도 '자동 미진행' 키워드·공유 필터를 한 번에 먼저 확인한다 — 바꾼 행이 있으면 그 표의 단계로 이동해 멈춘다.
      const npJ = applyNpRules('jayer');
      const npO = applyNpRules('oayer');
      // claude 수정 (2026-12-02): 맨 위 대신 바뀐 첫 행으로 이동(scrollToAutoChangedRow)
      if (npJ + npO > 0) {
        setStep(npJ > 0 ? STEP_JAYER : STEP_OAYER);
        scrollToAutoChangedRow(npJ > 0 ? 'jayer' : 'oayer');
        return;
      }
      const changedJ = applyAutoBorrow('jayer');
      const changedO = applyAutoBorrow('oayer');
      if (changedJ + changedO > 0) {
        setStep(changedJ > 0 ? STEP_JAYER : STEP_OAYER);
        scrollToAutoChangedRow(changedJ > 0 ? 'jayer' : 'oayer');
        return;
      }
    }
    // 마지막 단계의 검증만 돌린다 — 앞 단계들은 전진할 때 이미 통과했다.
    // Only MAP·MAP 삭제 는 2단계가 마지막이므로 5단계(J-ayer↔Backbone 매핑) 검증을 돌리면 안 된다.
    const result = validate(lastStep);
    if (!result.valid) {
      result.errors.forEach(msg => addToast(msg, 'error'));
      notifyPopyErrors(result.errors); // claude 수정 (2026-12-10): 포피바라가 오류 칸을 가리킨다
      // 상신에서도 마지막 단계에 고칠 오류가 없으면 입력칸이 있는 단계로 이동시킨다.
      if (result.redirectStep) setStep(result.redirectStep);
      scrollToFirstError(result.redirectStep ?? 5);
      return;
    }
    // claude 수정 (2026-10-28): 상신 전에 J/O/bb 세 표를 SP 순서로 자동 정렬한다(이전 단계로 돌아가 고쳤거나 불러온 문서 대비)
    sortJayerRowsBySp();
    sortOayerRowsBySp();
    sortBbRowsBySp();
    // claude 수정 (2026-10-28): 일반 목적인데 J/O 중 하나라도 0행이면 실제 0건이 맞는지 확인받은 뒤 상신 모달을 연다(차단하지 않음)
    const emptyTables = isStep1OnlyScope ? [] : [
      ...(jayerRows.length === 0 ? [t('request.jayer')] : []),
      ...(oayerRows.length === 0 ? [t('request.oayer')] : []),
    ];
    if (emptyTables.length > 0) {
      setJoEmptyConfirm(emptyTables);
      return;
    }
    await openSubmitConfirm();
  };

  /** 상신 모달(지정 PL·통보처)을 연다 — 후보 목록을 불러온 뒤 입력 상태를 초기화한다. */
  const openSubmitConfirm = async () => {
    // claude 수정 (2026-12-21): MASTER 결재 유지 수정은 상신 모달(지정 PL·통보처) 대신 저장 확인 창을 연다 — 검증은 상신과 같다
    if (isMasterEditMode) {
      setMasterEditConfirmOpen(true);
      return;
    }
    // claude 수정 (2026-11-09): 중복 확인 로직을 showDuplicateIfAny 로 옮겨 STEP1 '다음'과 같이 쓴다(상신 시점 확인은 유지).
    if (isFirstSubmitDoc && await showDuplicateIfAny()) return;
    // peer review 모드가 아닐 때만 PL 목록 로드
    if (!isPeerReviewMode && plUserOptions.length === 0) {
      try {
        const res = await usersAPI.list(plCandidateRole());
        setPlUserOptions(res.data.filter(u => u.loginid !== currentUser.username));
      } catch {
        setPlUserOptions([]);
      }
    }
    // 통보자 후보(제품담당자 PL) 로드 — 검토자·후결자와 동일하게 PL 만 검색 대상
    // (해외 의뢰서는 해외 제품 담당자 PL_GL 이 대상이다 — plCandidateRole)
    if (!isPeerReviewMode && notifierUserOptions.length === 0) {
      try {
        const res = await usersAPI.list(plCandidateRole());
        setNotifierUserOptions(res.data.filter(u => u.loginid !== currentUser.username));
      } catch {
        setNotifierUserOptions([]);
      }
    }
    // 내 주소록 로드(통보처 불러오기/저장용)
    if (!isPeerReviewMode) {
      try {
        setAddressBooks(await addressBooksAPI.list());
      } catch {
        setAddressBooks([]);
      }
      // 내가 속한 나만의 그룹 로드(통보처 일괄 추가용)
      try {
        setUserGroups(await userGroupsAPI.list());
      } catch {
        setUserGroups([]);
      }
    }
    // 신규 작성(비편집)만 비운다 — 편집 모드(반려·의뢰자 재상신)는 이미 프리필된
    // 지정 PL(designees)을 모달 오픈 시점에 지워버리지 않는다(검토자 프리필 유지).
    if (!isEditMode) setDesignees([]);
    setDesigneeSearchQuery('');
    setDesigneeError('');
    setPostApproverError(''); // claude 수정 (2026-12-02): 모달을 열 때 지난 미지정 문구를 지운다
    setSalesAgreerError('');
    setNotifierSearchQuery('');
    setNotifierDropdownOpen(false);
    setNotifierDropdownRect(null);
    setAbLoadOpen(false);
    setAbSaveOpen(false);
    setConfirmOpen(true);
  };

  // 이력 바로 등록 — 상신과 동일한 문서 내용 검증을 통과해야 날짜 모달이 열린다.
  // (결재선 관련 입력인 지정 PL·후결자·통보자는 결재를 돌리지 않으므로 요구하지 않는다.)
  // claude 수정 (2026-10-20): 상신과 같이 마지막 단계(lastStep) 기준으로 검증하고(ADI CD 변경=STEP1, Only MAP·MAP 삭제=STEP2),
  // 입력칸이 있는 단계로 보낸 뒤 그 칸으로 이동한다.
  const handleDirectHistoryClick = () => {
    setAdiCdTargetDraftError(''); // claude 수정 (2026-12-02): 지난 '추가' 실패 문구가 오류 이동 대상을 가로채지 않게 지운다
    const result = validate(lastStep);
    if (!result.valid) {
      result.errors.forEach(msg => addToast(msg, 'error'));
      notifyPopyErrors(result.errors); // claude 수정 (2026-12-10): 포피바라가 오류 칸을 가리킨다
      if (result.redirectStep) setStep(result.redirectStep);
      scrollToFirstError(result.redirectStep ?? lastStep);
      return;
    }
    setDirectSubmittedAt(todayISO());
    setDirectApprovedAt(todayISO());
    setDirectHistoryError('');
    setDirectHistoryOpen(true);
  };

  const handleDirectHistoryRegister = async () => {
    if (loadError) { addToast(t('request.edit_load_failed'), 'error'); return; } // 로드 실패 시 덮어쓰기 차단(R-10)
    if (!directSubmittedAt || !directApprovedAt) {
      setDirectHistoryError(t('request.direct_history_date_required'));
      return;
    }
    if (directApprovedAt < directSubmittedAt) {
      setDirectHistoryError(t('request.direct_history_date_order'));
      return;
    }
    if (isPersistingRef.current) return;
    isPersistingRef.current = true;
    setSubmitting(true);
    try {
      // 제목의 `_{Step 또는 요청서}_YYMMDD` 도 입력한 상신일을 따른다.
      const enriched = buildEnrichedForm('', false, false, directSubmittedAt);
      let docId = savedId;
      if (!docId) {
        const res = await documentsAPI.create(enriched);
        docId = res.data.id;
        setSavedId(docId);
      } else {
        await documentsAPI.update(docId, enriched);
      }
      await documentsAPI.directApprove(docId!, directSubmittedAt, directApprovedAt);
      setDirectHistoryOpen(false);
      addToast(t('request.direct_history_success'), 'success');
      setTimeout(() => navigate('/history'), 1500);
      // claude 수정 (2026-11-10): 하드코딩된 '오류 발생:'/'알 수 없는 오류' 제거 — 상신 토스트와 같은 관례(서버 사유, 없으면 common.error)
    } catch (err) {
      addToast(err instanceof Error ? err.message : t('common.error'), 'error');
    } finally {
      setSubmitting(false);
      isPersistingRef.current = false;
    }
  };

  const handleSubmit = async () => {
    if (loadError) { addToast(t('request.edit_load_failed'), 'error'); return; } // 로드 실패 시 덮어쓰기 차단(R-10)
    // peer review·재개(resume) 모드 외 일반 상신: 지정자(1명 이상) 필수
    // (재개는 멈춘 단계부터 이어지므로 지정 PL 선택이 필요 없다)
    if (!isPeerReviewMode && !isResumeMode && designees.length === 0) {
      setDesigneeError(t('request.designee_required'));
      return;
    }
    // C가문(only_prodc=YES): 추가 후결자 1명 이상 필수
    // claude 수정 (2026-12-02): 후결자·합의자 미지정은 토스트와 함께 칸 아래 빨간 문구 + 그 칸으로 이동해 빨간 박스로 깜빡인다
    if (!isPeerReviewMode && !isResumeMode && requiresPostApprover && postApprovers.length === 0) {
      const msg = t('request.post_approver_required');
      setPostApproverError(msg);
      addToast(msg, 'error');
      flashErrorBlock(errorBoxSelector(ERROR_BOX_POST_APPROVER));
      return;
    }
    // 예외 구역 값을 기본값과 다르게 바꾼 의뢰서: 합의자 1명 이상 또는 미지정 사유 필수
    if (!isPeerReviewMode && !isResumeMode && requiresSalesAgreer
        && salesAgreers.length === 0 && !salesAgreerNoneReason.trim()) {
      const msg = t('request.sales_agreer_required');
      setSalesAgreerError(msg);
      addToast(msg, 'error');
      flashErrorBlock(errorBoxSelector(ERROR_BOX_SALES_AGREER));
      return;
    }
    if (isPersistingRef.current) return;
    isPersistingRef.current = true;
    setSubmitting(true);
    try {
      let docId = savedId;

      if (isPeerReviewMode) {
        // 지정 PL 수정 후 상신: history 포함본으로 1회만 저장(중복 update 제거 — R-09)
        const enriched = buildEnrichedForm(submitNote, true);
        if (!docId) {
          const res = await documentsAPI.create(enriched);
          docId = res.data.id;
          setSavedId(docId);
        } else {
          await documentsAPI.update(docId, enriched);
        }
        await documentsAPI.peerSubmit(docId!, submitNote || undefined);
        addToast('수정 후 상신되었습니다.', 'success');
      } else {
        // 기존 문서 상태 조회(신규는 draft). update는 경로당 1회.
        const currentStatus = docId ? (await documentsAPI.get(docId)).data.status : 'draft';
        const isRejected = currentStatus === 'rejected';
        const isPause = currentStatus === 'pause';
        const isUnderReview = currentStatus === 'under_review';
        // 재상신(반려)·재개(중단)·의뢰자 재상신(진행 중) 수정 시 모두 history 누적
        const enriched = buildEnrichedForm(submitNote, isRejected || isPause || isUnderReview);
        if (!docId) {
          const res = await documentsAPI.create(enriched);
          docId = res.data.id;
          setSavedId(docId);
        } else {
          await documentsAPI.update(docId, enriched);
        }
        if (isPause) {
          // 중단(PAUSE) 문서 재개: 멈춘 단계부터 이어진다(지정 PL 불필요).
          await documentsAPI.resume(docId!);
          addToast(t('request.resume_success'), 'success');
        } else if (isRejected) {
          // R-09: 위에서 enriched(history 포함)로 이미 1회 update했으므로 중복 update 없이 재상신
          await documentsAPI.resubmit(docId!, designees.map(d => d.loginid));
          addToast('재상신되었습니다.', 'success');
        } else if (isUnderReview) {
          // 의뢰자 재상신(중단요청 없이): PL 검토(+SA 합의) 단계에서만 진입 가능(can_requester_resubmit).
          await documentsAPI.requesterResubmit(docId!, designees.map(d => d.loginid));
          addToast(t('request.requester_resubmit_success'), 'success');
        } else {
          const submitRes = await documentsAPI.submit(docId!, designees.map(d => d.loginid));
          addToast(t('request.submit_success'), 'success');
          if (submitRes.data.email_sent) {
            setTimeout(() => addToast(t('request.messenger_sent_to_manager'), 'info'), 800);
          }
        }
      }
      setTimeout(() => navigate('/approval'), 1500);
      // claude 수정 (2026-11-10): 하드코딩된 '오류 발생:'/'알 수 없는 오류' 제거 — 임시저장과 같은 관례(서버 사유, 없으면 common.error)
    } catch (err) {
      addToast(err instanceof Error ? err.message : t('common.error'), 'error');
    } finally {
      setSubmitting(false);
      isPersistingRef.current = false;
    }
  };

  // claude 수정 (2026-12-21): MASTER 결재 유지 저장 — 상신·재상신·재개 API 를 부르지 않고 내용만 저장한다.
  // 고치기 전 내용은 masterEdit 표시와 함께 변경 이력에 쌓고, 상신 의견·제목 상신일은 그대로 둔다.
  const handleMasterEditSave = async () => {
    if (loadError) { addToast(t('request.edit_load_failed'), 'error'); return; } // 로드 실패 시 덮어쓰기 차단(R-10)
    if (!savedId || isPersistingRef.current) return;
    isPersistingRef.current = true;
    setSubmitting(true);
    try {
      const keep = loadedKeepRef.current;
      await documentsAPI.update(savedId, buildEnrichedForm(keep.note, true, false, keep.titleDate));
      addToast(t('request.master_edit_success'), 'success');
      setTimeout(() => navigate('/approval'), 1500);
    } catch (err) {
      addToast(err instanceof Error ? err.message : t('common.error'), 'error');
    } finally {
      setSubmitting(false);
      isPersistingRef.current = false;
    }
  };

  // ===== 스텝 하이라이트 가이드 투어 =====
  const stepTour = useStepGuideTour({
    detail,
    setDetail,
    jayerRows,
    setJayerRows,
    jayerCellSel,
    oayerInfoTab,
    setOayerInfoTab,
    showAutoFillPanel,
    setShowAutoFillPanel,
    bbRows,
    setBbRows,
  });

  // 스텝 제목 옆에 붙는 단일 "영상 가이드" 배지 — 누르면 그 스텝 전체를 훑는 하이라이트 투어가 열린다.
  const StepTourBadge = ({ step }: { step: number }) => {
    const open = (e: React.SyntheticEvent) => {
      e.preventDefault();
      e.stopPropagation();
      stepTour.openStep(step);
    };
    return (
      <span
        role="button"
        tabIndex={0}
        onClick={open}
        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') open(e); }}
        className={`guide-video-badge${stepTour.activeStep === step ? ' active' : ''}`}
      >
        {t('guide.video_btn')}
      </span>
    );
  };

  // ===== Guide helpers (필드별 글 가이드 배지) =====
  const toggleSlidePanel = (featureKey: GuideFeatureKey, title: string) => {
    setSlidePanel((prev) =>
      prev.open && prev.featureKey === featureKey
        ? { ...prev, open: false }
        : { open: true, featureKey, title }
    );
  };

  // 가이드 배지는 <label> 안에 위치하는 경우가 많다. <button> 으로 두면 label 의
  // "연결된 컨트롤"이 되어 label(행) 아무 곳이나 클릭해도 가이드가 열린다.
  // labelable 이 아닌 <span role="button"> 으로 렌더해 배지를 직접 클릭할 때만 열리게 한다.
  // 빌트인 데모가 있는 기능은 '영상 가이드' 배지로 구분한다.
  const GuideBadge = ({ fk, tk }: { fk: GuideFeatureKey; tk: string }) => {
    if (!featureGuideKeys.has(fk)) return null;
    const active = slidePanel.open && slidePanel.featureKey === fk;
    const open = (e: React.SyntheticEvent) => {
      e.preventDefault();
      e.stopPropagation();
      toggleSlidePanel(fk, tk);
    };
    return (
      <span
        role="button"
        tabIndex={0}
        onClick={open}
        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') open(e); }}
        className={`guide-badge${active ? ' active' : ''}`}
      >
        {t('guide.guide_btn')}
      </span>
    );
  };

  // claude 수정 (2026-12-10): 단계 이름을 인디케이터와 포피바라가 함께 쓰도록 한곳에 둔다
  const stepLabels = [
    t('request.section_detail'),
    t('request.section_map'),
    t('request.job_li'),
    t('request.ovl_li'),
    t('request.bb_li'),
  ];
  // claude 수정 (2026-12-13): 포피바라 답의 [#번호] 이동 — 앞 단계·지금 단계면 그 단계에서 칸·행을 찾아 빨간 박스로 보여 준다.
  // 뒤 단계면 '다음'과 같은 검증을 거쳐 이동만 한다(검증에 막히면 기존 오류 안내가 그대로 나온다). 못 찾으면 그 단계 맨 위.
  const goToPopybaraTarget = (target: PopybaraFormTarget) => {
    if (target.step > step) {
      goToStep(target.step);
      return;
    }
    if (target.step < step) goToStep(target.step);
    if (target.step === STEP_OAYER) setOayerInfoTab(target.kind === 'row' ? 'table' : 'info');
    setTimeout(() => {
      const el = findPopybaraFormTargetElement(target);
      if (!el) {
        window.scrollTo({ top: 0, behavior: 'smooth' });
        return;
      }
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      const flashClass = target.kind === 'row' ? AUTO_CHANGE_FLASH_CLASS : FIELD_ERROR_FLASH_CLASS;
      el.classList.add(flashClass);
      setTimeout(() => el.classList.remove(flashClass), FIELD_ERROR_FLASH_MS);
    }, ERROR_FLASH_DELAY_MS);
  };

  // claude 수정 (2026-12-10): 포피바라(앱 전역)에 이 화면의 단계·결재 경로·오류를 등록한다 — 화면을 떠나면 자동으로 지워진다
  // claude 수정 (2026-12-13): 질문할 때 쓸 입력값 글 만들기·[#번호] 이동 함수도 등록한다
  usePopybaraRequest(isTourMode ? null : {
    step,
    lastStep,
    stepLabels,
    requestPurpose: detail.request_purpose,
    missingRequired: popyMissingRequired,
    expectedPurpose: popyExpectedPurpose,
    route: popyRoute,
    errorEvent: popyErrorEvent,
    errorTargetSelector: ERROR_SCROLL_TARGET_SELECTOR,
    onOpenFeatureGuide: toggleSlidePanel,
    getFormSnapshot: () => buildPopybaraFormSnapshot({ detail, jayerRows, oayerRows, bbRows, stepLabels, lastStep }, t),
    goToFormTarget: goToPopybaraTarget,
  });

  // ===== Main Render =====
  return (
    <div className="container page">
      <div className="page-header">
        {/* claude 수정 (2026-11-23): 중단(PAUSE) 문서 편집은 '수정 후 재개' 제목·안내로 — 반려 재상신 문구가 나와 오해 소지. 하드코딩 문구는 i18n 키로 */}
        {/* claude 수정 (2026-12-21): MASTER 결재 유지 수정 모드 제목·안내 */}
        <h1>{isMasterEditMode ? t('request.master_edit_title') : isResumeMode ? t('request.resume_edit_title') : (isPeerReviewMode || isEditMode) ? t('request.edit_title') : t('request.title')}</h1>
        <p>{isMasterEditMode ? t('request.master_edit_subtitle') : isResumeMode ? t('request.resume_edit_subtitle') : (isPeerReviewMode || isEditMode) ? t('request.edit_subtitle') : t('request.subtitle')}</p>
      </div>
      {isPeerReviewMode && (
        <div style={{ background: 'var(--warning-light)', border: '1px solid var(--warning)', borderRadius: 'var(--radius-sm)', padding: '10px 16px', marginBottom: 16, color: 'var(--warning)', fontSize: '0.9rem', fontWeight: 500 }}>
          🟡 {t('request.peer_review_banner')}
        </div>
      )}

      <WizardIndicator
        currentStep={step}
        // 투어 모드는 URL 이 단계를 지정하는 읽기 전용 미리보기라 탭 이동을 막는다.
        onStepClick={isTourMode ? undefined : startStepMove}
        stepTitle={(label) => t('request.step_move' as never, { label }) as string}
        disabledSteps={disabledSteps}
        disabledStepTitle={(label) => t('request.step_locked_map_only' as never, { label }) as string}
        steps={stepLabels}
      />

      {step === 1 && (
        <Step1
          detail={detail}
          errors={errors}
          isOnlyMap={isStep1OnlyScope}
          bbEntriesRequired={requiresBbEntries(jayerRows)}
          isLabProductAllowed={isOnlyMap}
          // claude 수정 (2026-10-19): MAP 정보 잠금 시 Step1 의 요청 목적·라인~조리법도 함께 잠근다
          mapInfoLocked={mapInfoLocked}
          lineOptions={lineOptions}
          processOptions={processOptions}
          productOptions={productOptions}
          productOptionsBroad={productOptionsBroad}
          processIdOptions={processIdOptions}
          FlowProductOptions={FlowProductOptions}
          FlowProcessIdOptions={FlowProcessIdOptions}
          FlowLayerIdOptions={FlowLayerIdOptions}
          BbProductOptions={BbProductOptions}
          BbProductidOptions={BbProductidOptions}
          refDocLabel={refDocLabel}
          setRefDocLabel={setRefDocLabel}
          refDocId={refDocId}
          setRefDocId={setRefDocId}
          approvedDocs={approvedDocs}
          productionDate={productionDate}
          setProductionDate={setProductionDate}
          handleDetailChange={handleDetailChange}
          handleDetailSet={handleDetailSet}
          handlePartidSelectionBlur={handlePartidSelectionBlur}
          handleRequestPurposeSelect={handleRequestPurposeSelect}
          requestOverlayExclusive={(clicked, conflicts) => setOverlayExclusiveConfirm({ clicked, conflicts })}
          autoOtherPurpose={autoOtherPurpose}
          handleRefDocSelect={handleRefDocSelect}
          handleMergeClick={handleMergeClick}
          handleMergeReselect={() => setMergeReselectConfirm(true)}
          hasMergeSnapshot={mergeSnapshot !== null}
          jayerRows={jayerRows}
          oayerRows={oayerRows}
          baSameCount={baSameCount}
          baManualCheck={baManualCheck}
          baNocConflictPairIds={baNocConflictPairIds}
          baSelBefore={baSelBefore}
          baSelAfter={baSelAfter}
          handleBaSelect={handleBaSelect}
          handleBaApply={handleBaApply}
          handleBaUnpair={handleBaUnpair}
          handleMergeModeSelect={handleMergeModeSelect}
          handleBaCellChange={handleBaCellChange}
          handleBaCellBlur={handleBaCellBlur}
          handleBaPasteRaw={handleBaPasteRaw}
          handleBaTableChange={handleBaTableChange}
          handleBaAddRow={handleBaAddRow}
          handleBaResetRow={handleBaResetRow}
          handleBaConfirm={handleBaConfirm}
          handleBaEdit={handleBaEdit}
          handleFlowChange={handleFlowChange}
          handleFlowStepBlur={handleFlowStepBlur}
          handleFlowStepSelect={handleFlowStepSelect}
          handleFlowOptionBlur={handleFlowOptionBlur}
          handleFlowDeleteRow={handleFlowDeleteRow}
          handleFlowAddRow={handleFlowAddRow}
          handleBbEntryChange={handleBbEntryChange}
          handleBbEntryDelete={handleBbEntryDelete}
          handleBbEntryAdd={handleBbEntryAdd}
          isAdiCdSelected={isAdiCdSelected}
          handleAdiCdCellChange={handleAdiCdCellChange}
          handleAdiCdAddRow={handleAdiCdAddRow}
          handleAdiCdRemoveRow={handleAdiCdRemoveRow}
          handleAdiCdPasteRaw={handleAdiCdPasteRaw}
          handleAdiCdToggleUnregistered={handleAdiCdToggleUnregistered}
          adiCdTargetDraft={adiCdTargetDraft}
          adiCdTargetDraftError={adiCdTargetDraftError}
          adiCdTargetDraftProductOptions={adiCdTargetDraftProductOptions}
          adiCdTargetDraftProcessIdOptions={adiCdTargetDraftProcessIdOptions}
          handleAdiCdTargetDraftChange={handleAdiCdTargetDraftChange}
          handleAdiCdTargetAdd={handleAdiCdTargetAdd}
          handleAdiCdTargetDelete={handleAdiCdTargetDelete}
          GuideTourBadge={<StepTourBadge step={1} />}
          GuideBadge={GuideBadge}
        />
      )}
      {step === 2 && (
        <StepMap
          detail={detail}
          errors={errors}
          isMapDeleteEdit={isMapDeleteEdit}
          isMapReasonMode={isMapReasonMode}
          mapInfoLocked={mapInfoLocked}
          interAutoLocked={interAutoLocked}
          numCheckActive={numCheckActive}
          numCheckExcluded={numCheckExcluded}
          numCheckImageRequired={numCheckImageRequired}
          numCheckConfig={numCheckConfig}
          numCheckEmptySlots={numCheckEmptySlots}
          numCheckUnlocked={numCheckUnlocked}
          handleNumCheckPaste={handleNumCheckPaste}
          handleNumCheckAddSlot={handleNumCheckAddSlot}
          handleNumCheckRemoveImage={handleNumCheckRemoveImage}
          handleNumCheckRemoveEmptySlot={handleNumCheckRemoveEmptySlot}
          lineOptions={lineOptions}
          sourcePartIdOptions={sourcePartIdOptions}
          mapInfo={mapInfo}
          mapInfoLoading={mapInfoLoading}
          topProductOptions={topProductOptions}
          middleProductOptions={middleProductOptions}
          bottomProductOptions={bottomProductOptions}
          topProcessOptions={topProcessOptions}
          middleProcessOptions={middleProcessOptions}
          bottomProcessOptions={bottomProcessOptions}
          handleProdcLineChange={handleProdcLineChange}
          prodcScopeSet={prodcScopeSet}
          prodcLocked={prodcLocked}
          prodcRegionOff={prodcRegionOff}
          regionHasMapChange={regionHasMapChange}
          anyRegionMapChange={anyRegionMapChange}
          handleProdcScopeSelect={handleProdcScopeSelect}
          handleRegionMapChangeChange={handleRegionMapChangeChange}
          handleProdcMiddleUseChange={handleProdcMiddleUseChange}
          finalGds={finalGds}
          setFinalGds={setFinalGds}
          isProdc={isProdc}
          isMapRegistered={isMapRegistered}
          hasMapChange={hasMapChange}
          hasEaChange={hasEaChange}
          mshotDeleteMode={mshotDeleteMode}
          mshotEditAddMode={mshotEditAddMode}
          setDetail={setDetail}
          handleMapTypeSelect={handleMapTypeSelect}
          handleDetailChange={handleDetailChange}
          handleDetailSet={handleDetailSet}
          handleProdcProcessChange={handleProdcProcessChange}
          handleOnlyProdcChange={handleOnlyProdcChange}
          handleMapChangeChange={handleMapChangeChange}
          handleEaChangeChange={handleEaChangeChange}
          handleMshotChangeChange={handleMshotChangeChange}
          handleImagePaste={handleImagePaste}
          GuideTourBadge={<StepTourBadge step={2} />}
          GuideBadge={GuideBadge}
        />
      )}
      {step === 3 && (
        <Step2
          jayerRows={jayerRows}
          stLocked={refDocStLocked}
          jayerFilterSets={jayerFilterSets}
          setJayerFilterModalOpen={setJayerFilterModalOpen}
          mappedJayerRowIds={mappedJayerRowIds}
          jayerBarcodeCache={jayerBarcodeCache}
          errors={errors}
          handleJayerSetAll={handleJayerSetAll}
          handleJayerResetField={handleJayerResetField}
          handleJayerApplyFilter={handleJayerApplyFilter}
          handleJayerChange={handleJayerChange}
          cellSel={jayerCellSel}
          autoBorrowRowIds={autoBorrowJayerIds}
          autoNewRowIds={autoNewJayerIds}
          autoChangeFlashRowIds={autoChangeFlashIds.jayer}
          npLockedRowIds={new Set(jayerRows.filter((r) => isNpLocked('jayer', r)).map((r) => r.id))}
          sharedFilterLockedRowIds={new Set(jayerRows.filter((r) => isSharedFilterLocked('jayer', r)).map((r) => r.id))}
          GuideTourBadge={<StepTourBadge step={3} />}
          GuideBadge={GuideBadge}
          onReloadLatest={isTourMode ? undefined : () => setReloadLatestConfirm('jayer')}
          reloadLatestDisabled={!canReloadLatest}
          validationSystem={detail.validation_system}
          vsNotApplicable={autoValidationSystem(jayerRows) === VS_NA}
          onValidationSystemChange={(v) => {
            setVsManuallySet(true);
            setDetail((prev) => ({ ...prev, validation_system: v }));
          }}
        />
      )}
      {step === 4 && (
        <Step3
          oayerRows={oayerRows}
          stLocked={refDocStLocked}
          oayerFilterSets={oayerFilterSets}
          setOayerFilterModalOpen={setOayerFilterModalOpen}
          oayerInfoTab={oayerInfoTab}
          setOayerInfoTab={setOayerInfoTab}
          oayerInfoLocked={isMapOnlyScope}
          detail={detail}
          setDetail={setDetail}
          errors={errors}
          setErrors={setErrors}
          tbvtlvSdsSelected={tbvtlvSdsSelected}
          setTbvtlvSdsSelected={setTbvtlvSdsSelected}
          tbvtlvNoteRows={tbvtlvNoteRows}
          setTbvtlvNoteRows={setTbvtlvNoteRows}
          tbvtlvTarget={tbvtlvTarget}
          setTbvtlvTarget={setTbvtlvTarget}
          handleOayerSetAll={handleOayerSetAll}
          handleOayerResetField={handleOayerResetField}
          handleOayerApplyFilter={handleOayerApplyFilter}
          handleOayerChange={handleOayerChange}
          cellSel={oayerCellSel}
          autoBorrowRowIds={autoBorrowOayerIds}
          autoNewRowIds={autoNewOayerIds}
          autoChangeFlashRowIds={autoChangeFlashIds.oayer}
          npLockedRowIds={new Set(oayerRows.filter((r) => isNpLocked('oayer', r)).map((r) => r.id))}
          sharedFilterLockedRowIds={new Set(oayerRows.filter((r) => isSharedFilterLocked('oayer', r)).map((r) => r.id))}
          onReloadLatest={isTourMode ? undefined : () => setReloadLatestConfirm('oayer')}
          reloadLatestDisabled={!canReloadLatest}
          GuideTourBadge={<StepTourBadge step={4} />}
          GuideBadge={GuideBadge}
        />
      )}
      {step === 5 && (
        <Step4
          bbExternalData={bbExternalData}
          activeBbTab={activeBbTab}
          setActiveBbTab={setActiveBbTab}
          detail={detail}
          errors={errors}
          bbSearchQueries={bbSearchQueries}
          setBbSearchQueries={setBbSearchQueries}
          stagedMappings={stagedMappings}
          showAutoFillPanel={showAutoFillPanel}
          setShowAutoFillPanel={setShowAutoFillPanel}
          bbAutoFillRanges={bbAutoFillRanges}
          setBbAutoFillRanges={setBbAutoFillRanges}
          jayerRows={jayerRows}
          mappedJayerRowIds={mappedJayerRowIds}
          selectedJayerRowId={selectedJayerRowId}
          setSelectedJayerRowId={setSelectedJayerRowId}
          bbExternalLoading={bbExternalLoading}
          bbRows={bbRows}
          bbChecked={bbChecked}
          setDeleteConfirm={setDeleteConfirm}
          handleOpenAutoFillPanel={handleOpenAutoFillPanel}
          handleRangeChange={handleRangeChange}
          handleRemoveRange={handleRemoveRange}
          handleAddRange={handleAddRange}
          handleApplyAutoFill={handleApplyAutoFill}
          handleClearStaging={handleClearStaging}
          handleStageMapping={handleStageMapping}
          handleApplyMappings={handleApplyMappings}
          handleResetBbRows={handleResetBbRows}
          handleBbCheckAll={handleBbCheckAll}
          handleBbCheckToggle={handleBbCheckToggle}
          handleBbChange={handleBbChange}
          handleBbBulkDelete={handleBbBulkDelete}
          GuideTourBadge={<StepTourBadge step={5} />}
          GuideBadge={GuideBadge}
        />
      )}

      {/* claude 수정 (2026-10-15): 하드코딩된 '이전'/'다음' 문구를 i18n(common.prev/common.next)으로 교체. */}
      <div className="form-actions" style={step > 1 ? { justifyContent: 'space-between' } : {}}>
        {step > 1 && (
          <button className="btn btn-secondary" onClick={handlePrevStep}>
            ← {t('common.prev')}
          </button>
        )}
        <div style={{ display: 'flex', gap: '12px' }}>
          {/* claude 수정 (2026-12-21): MASTER 결재 유지 수정 모드에서는 검증 없는 임시저장을 숨긴다(저장은 마지막 단계의 '저장 (결재 유지)'로만) */}
          {!isMasterEditMode && (
            <button className="btn btn-secondary" onClick={handleSaveDraft} disabled={saving || loadError}>
              💾 {saving ? t('common.loading') : t('request.save_draft')}
            </button>
          )}
          {/* Only MAP·MAP 삭제 는 MAP 정보(2단계)가 마지막이라 여기서 바로 상신한다. */}
          {step < lastStep ? (
            <button className="btn btn-primary" onClick={() => handleNextStep()}>
              {t('common.next')} →
            </button>
          ) : (
            <>
              {canDirectHistory && (
                <button className="btn btn-secondary" onClick={handleDirectHistoryClick} disabled={submitting || loadError}>
                  📋 {t('request.direct_history')}
                </button>
              )}
              <button className="btn btn-primary" onClick={handleSubmitClick} disabled={submitting || loadError}>
                {isMasterEditMode
                  ? <>💾 {submitting ? t('common.loading') : t('request.master_edit_save')}</>
                  : <>📤 {submitting ? t('common.loading') : (isResumeMode ? t('approval.resume') : t('request.submit'))}</>}
              </button>
            </>
          )}
        </div>
      </div>

      <ConfirmModal
        isOpen={!!deleteConfirm}
        onClose={() => setDeleteConfirm(null)}
        onConfirm={() => deleteConfirm?.onConfirm()}
        title={t('common.confirm')}
        message={deleteConfirm?.message ?? ''}
        confirmLabel={t('common.restore')}
        danger
      />

      {/* 주소록 저장/불러오기/삭제 확인 (상신 모달 위에 표시) */}
      <ConfirmModal
        isOpen={!!abConfirm}
        onClose={() => setAbConfirm(null)}
        onConfirm={() => abConfirm?.onConfirm()}
        title={t('common.confirm')}
        message={abConfirm?.message ?? ''}
        topLevel
      />

      {/* J-ayer 필터 관리 모달 */}
      <FilterManageModal
        isOpen={jayerFilterModalOpen}
        onClose={() => { setJayerFilterModalOpen(false); setJayerNewFilter({ label: '', words: emptyDraftWords() }); }}
        title={t('request.jayer_filter_manage')}
        filterSets={jayerFilterSets}
        newFilter={jayerNewFilter}
        setNewFilter={setJayerNewFilter}
        onAllDelete={() => setFilterAllDeleteConfirm('jayer')}
        onRequestDelete={(fs) => setFilterDeleteConfirm({ type: 'jayer', filterId: fs.id, label: fs.label })}
        onAdd={(label, words) => savePersonalFilter('jayer', null, label, words)}
        onEdit={(filterId, label, words) => savePersonalFilter('jayer', filterId, label, words)}
      />

      {/* O-ayer 필터 관리 모달 */}
      <FilterManageModal
        isOpen={oayerFilterModalOpen}
        onClose={() => { setOayerFilterModalOpen(false); setOayerNewFilter({ label: '', words: emptyDraftWords() }); }}
        title={t('request.oayer_filter_manage')}
        filterSets={oayerFilterSets}
        newFilter={oayerNewFilter}
        setNewFilter={setOayerNewFilter}
        onAllDelete={() => setFilterAllDeleteConfirm('oayer')}
        onRequestDelete={(fs) => setFilterDeleteConfirm({ type: 'oayer', filterId: fs.id, label: fs.label })}
        onAdd={(label, words) => savePersonalFilter('oayer', null, label, words)}
        onEdit={(filterId, label, words) => savePersonalFilter('oayer', filterId, label, words)}
      />

      {/* claude 수정 (2026-11-22): 20분 무조작 자동저장 안내 모달(자동 삭제 규칙 포함) */}
      <Modal
        isOpen={autoSaveNoticeOpen}
        onClose={() => setAutoSaveNoticeOpen(false)}
        title={t('request.auto_save_notice_title')}
        size="sm"
        hideFullscreen
        footer={
          <button className="btn btn-primary" onClick={() => setAutoSaveNoticeOpen(false)}>
            {t('common.confirm')}
          </button>
        }
      >
        <div style={{ lineHeight: 1.8, wordBreak: 'keep-all' }}>
          <p>{t('request.auto_save_success')}</p>
          <p style={{ color: 'var(--text-secondary)' }}>{t('request.draft_retention_notice')}</p>
        </div>
      </Modal>

      <Modal
        isOpen={mergeConfirmOpen}
        onClose={() => setMergeConfirmOpen(false)}
        title={t('request.merge_confirm_title')}
        size="md"
        style={{ maxWidth: '420px' }}
        footer={
          <>
            <button className="btn btn-secondary" onClick={() => setMergeConfirmOpen(false)}>
              {t('common.cancel')}
            </button>
            <button className="btn btn-primary" onClick={handleMergeConfirm}>
              {t('common.confirm')}
            </button>
          </>
        }
      >
        <div style={{ color: 'var(--text-secondary)', lineHeight: 2 }}>
          {([
            [t('request.jayer'), mergePreview?.jayer],
            [t('request.oayer'), mergePreview?.oayer],
          ] as const).map(([label, s]) => (
            <div key={label} style={{ display: 'flex', justifyContent: 'space-between', gap: '16px', marginBottom: '4px' }}>
              <span>{label}</span>
              <span>
                <Trans
                  i18nKey="request.merge_confirm_counts"
                  values={{ added: s?.added ?? 0, registered: s?.registered ?? 0, deleted: s?.deleted ?? 0 }}
                  components={[<span />, <b />, <span />, <b />, <span />, <b />]}
                />
              </span>
            </div>
          ))}
          <p style={{ margin: '12px 0 0', color: 'var(--danger)' }}>{t('request.merge_confirm_once_warning')}</p>
          <p style={{ margin: 0 }}>{t('request.merge_confirm_proceed')}</p>
        </div>
      </Modal>

      <ConfirmModal
        isOpen={tbvtlvWarnModal}
        onClose={() => setTbvtlvWarnModal(false)}
        onConfirm={() => resumePendingStep('tbvtlv')}
        title={t('request.tbvtlv_warn_title')}
        message={t('request.tbvtlv_warn_body')}
        confirmLabel={t('request.tbvtlv_warn_proceed')}
      />

      {/* claude 수정 (2026-11-09): 취소 버튼 없는 '확인' 단일 모달 — 닫기(✕)도 확인과 같이 처리한다 */}
      <Modal
        isOpen={!!purposeMismatchConfirm}
        onClose={handlePurposeMismatchConfirm}
        title={t('request.purpose_mismatch_title')}
        size="sm"
        hideFullscreen
        style={{ maxWidth: '420px' }}
        footer={
          <button className="btn btn-primary" onClick={handlePurposeMismatchConfirm}>
            {t('common.confirm')}
          </button>
        }
      >
        <p style={{ color: 'var(--text-secondary)', lineHeight: 1.7 }}>
          {purposeMismatchConfirm ? t('request.purpose_mismatch_body', { purpose: purposeMismatchConfirm }) : ''}
        </p>
      </Modal>

      <Modal
        isOpen={directHistoryOpen}
        onClose={() => setDirectHistoryOpen(false)}
        title={t('request.direct_history')}
        size="sm"
        style={{ maxWidth: '420px' }}
        footer={
          <>
            <button className="btn btn-secondary" onClick={() => setDirectHistoryOpen(false)}>
              {t('common.cancel')}
            </button>
            <button className="btn btn-primary" onClick={handleDirectHistoryRegister} disabled={submitting}>
              📋 {submitting ? t('common.loading') : t('request.direct_history_register')}
            </button>
          </>
        }
      >
        <div className="form-group">
          <label className="form-label">{t('request.direct_history_submitted_at')}</label>
          <input
            type="date"
            className="form-control"
            value={directSubmittedAt}
            onChange={(e) => { setDirectSubmittedAt(e.target.value); setDirectHistoryError(''); }}
          />
        </div>
        <div className="form-group">
          <label className="form-label">{t('request.direct_history_approved_at')}</label>
          <input
            type="date"
            className="form-control"
            value={directApprovedAt}
            onChange={(e) => { setDirectApprovedAt(e.target.value); setDirectHistoryError(''); }}
          />
        </div>
        {directHistoryError && (
          <p style={{ margin: 0, color: 'var(--danger)', fontSize: '0.85rem' }}>{directHistoryError}</p>
        )}
      </Modal>

      <Modal
        isOpen={confirmOpen}
        onClose={() => setConfirmOpen(false)}
        title={isPeerReviewMode ? t('approval.peer_submit') : isResumeMode ? t('approval.resume') : t('request.submit')}
        size="md"
        // 상신 모달은 지정자·후결자·합의자·통보자를 한 번에 다루므로 가로/세로를 넓게 잡는다(2026-08).
        style={{ maxWidth: SUBMIT_MODAL_MAX_WIDTH }}
        bodyStyle={{ minHeight: SUBMIT_MODAL_MIN_BODY_HEIGHT }}
        footer={
          <>
            <button className="btn btn-secondary" onClick={() => setConfirmOpen(false)}>
              {t('common.cancel')}
            </button>
            <button
              className="btn btn-primary"
              onClick={handleSubmit}
              disabled={submitting || (!isPeerReviewMode && !isResumeMode && designees.length === 0)}
            >
              📤 {submitting ? t('common.loading') : (isPeerReviewMode ? t('approval.peer_submit') : isResumeMode ? t('approval.resume') : t('request.submit'))}
            </button>
          </>
        }
      >
        <div data-tour="submit-fields">
        <div className="form-group" data-tour="submit-note">
          <label className="form-label">{t('request.submit_note_label')}</label>
          <textarea
            className="form-control"
            rows={SUBMIT_NOTE_ROWS}
            style={{ resize: 'vertical' }}
            placeholder={t('request.submit_note_placeholder')}
            value={submitNote}
            onChange={(e) => setSubmitNote(e.target.value)}
          />
        </div>
        {isResumeMode && (
          <p style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', marginTop: 12 }}>
            {t('request.resume_hint')}
          </p>
        )}
        {!isPeerReviewMode && !isResumeMode && (
          <>
          <div className="form-group" data-tour="submit-designee" style={{ marginTop: 12 }}>
            <label className="form-label">
              {t('request.designee_label')} <span style={{ color: 'var(--danger)' }}>*</span>
            </label>
            <p style={{ fontSize: '0.78rem', color: 'var(--text-muted)', margin: '0 0 6px' }}>
              {t('request.designee_help')}
            </p>
            {designees.length > 0 && (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 6 }}>
                {designees.map((d) => (
                  <span
                    key={d.loginid}
                    style={{ display: 'inline-flex', alignItems: 'center', gap: 4, background: 'var(--bg-secondary)', border: '1px solid var(--border)', borderRadius: 'var(--radius-sm)', padding: '2px 8px', fontSize: '0.82rem' }}
                  >
                    {d.name}
                    <button
                      type="button"
                      onClick={() => removeDesignee(d.loginid)}
                      style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)', padding: '0 2px', fontSize: '0.85rem', lineHeight: 1 }}
                    >
                      ✕
                    </button>
                  </span>
                ))}
              </div>
            )}
            <div ref={designeeContainerRef} style={{ position: 'relative' }}>
              <input
                ref={designeeInputRef}
                className="form-control"
                placeholder={t('request.designee_placeholder')}
                value={designeeSearchQuery}
                onChange={(e) => {
                  setDesigneeSearchQuery(e.target.value);
                  setDesigneeError('');
                  setDesigneeDropdownOpen(true);
                  if (designeeInputRef.current) {
                    const r = designeeInputRef.current.getBoundingClientRect();
                    setDropdownRect({ top: r.bottom + 2, left: r.left, width: r.width });
                  }
                }}
                onFocus={() => {
                  setDesigneeDropdownOpen(true);
                  if (designeeInputRef.current) {
                    const r = designeeInputRef.current.getBoundingClientRect();
                    setDropdownRect({ top: r.bottom + 2, left: r.left, width: r.width });
                  }
                }}
                autoComplete="off"
              />
              {designeeDropdownOpen && dropdownRect && createPortal(
                <div style={{ position: 'fixed', top: dropdownRect.top, left: dropdownRect.left, width: dropdownRect.width, background: 'var(--bg-card)', border: '1px solid var(--border)', borderRadius: 'var(--radius-sm)', zIndex: 9999, maxHeight: 220, overflowY: 'auto', boxShadow: 'var(--shadow-md)' }}>
                  {(() => {
                    const q = designeeSearchQuery.toLowerCase();
                    const filtered = plUserOptions.filter(u =>
                      !designees.some(d => d.loginid === u.loginid) &&
                      (!q ||
                        u.name.toLowerCase().includes(q) ||
                        u.loginid.toLowerCase().includes(q) ||
                        (u.mail ?? '').toLowerCase().includes(q) ||
                        (u.deptname ?? '').toLowerCase().includes(q))
                    );
                    if (filtered.length === 0) {
                      return <div style={{ padding: '8px 12px', color: 'var(--text-muted)', fontSize: '0.875rem' }}>{t('request.search_no_result')}</div>;
                    }
                    return filtered.map(u => (
                      <div
                        key={u.loginid}
                        style={{ padding: '8px 12px', cursor: 'pointer', fontSize: '0.875rem', borderBottom: '1px solid var(--border)' }}
                        onMouseEnter={e => (e.currentTarget.style.background = 'var(--bg-secondary)')}
                        onMouseLeave={e => (e.currentTarget.style.background = '')}
                        onMouseDown={(e) => {
                          e.preventDefault();
                          addDesignee(u);
                          setDesigneeSearchQuery('');
                        }}
                      >
                        <span style={{ fontWeight: 600 }}>{u.name}</span>
                        <span style={{ color: 'var(--text-muted)', marginLeft: 8, fontSize: '0.75rem' }}>
                          {u.loginid}{u.mail ? ` · ${u.mail}` : ''}{u.deptname ? ` · ${u.deptname}` : ''}
                        </span>
                      </div>
                    ));
                  })()}
                </div>,
                document.body
              )}
            </div>
            {designeeError && (
              <p style={{ color: 'var(--danger)', fontSize: '0.8rem', marginTop: 4 }}>{designeeError}</p>
            )}
          </div>

          {/* 후결자: C가문(only_prodc=YES) 일 때만 — PL 중 1명 이상 지정(고정 후결자는 서버가 항상 포함) */}
          {/* claude 수정 (2026-12-02): 미지정 시 이 칸을 빨간 박스로 깜빡이고(data-error-box) 아래에 빨간 문구를 보여 준다 */}
          {requiresPostApprover && (
            <div className="form-group" data-error-box={ERROR_BOX_POST_APPROVER} style={{ marginTop: 12 }}>
              <label className="form-label">
                {t('request.post_approver_label')} <span style={{ color: 'var(--danger)' }}>*</span>
              </label>
              <p style={{ fontSize: '0.78rem', color: 'var(--text-muted)', margin: '0 0 6px' }}>
                {t('request.post_approver_help')}
              </p>
              {postApprovers.length > 0 && (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 6 }}>
                  {postApprovers.map((p) => (
                    <span key={p.loginid} style={{ display: 'inline-flex', alignItems: 'center', gap: 4, background: 'var(--bg-secondary)', border: '1px solid var(--border)', borderRadius: 'var(--radius-sm)', padding: '2px 8px', fontSize: '0.82rem' }}>
                      {p.name}
                      <button type="button" onClick={() => setPostApprovers((prev) => prev.filter((x) => x.loginid !== p.loginid))} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)', padding: '0 2px', fontSize: '0.85rem', lineHeight: 1 }}>✕</button>
                    </span>
                  ))}
                </div>
              )}
              <div ref={postApproverContainerRef} style={{ position: 'relative' }}>
                <input
                  ref={postApproverInputRef}
                  className="form-control"
                  placeholder={t('request.post_approver_placeholder')}
                  value={postApproverSearch}
                  onChange={(e) => {
                    setPostApproverSearch(e.target.value);
                    setPostApproverDropdownOpen(true);
                    if (postApproverInputRef.current) {
                      const r = postApproverInputRef.current.getBoundingClientRect();
                      setPostApproverDropdownRect({ top: r.bottom + 2, left: r.left, width: r.width });
                    }
                  }}
                  onFocus={() => {
                    setPostApproverDropdownOpen(true);
                    if (postApproverInputRef.current) {
                      const r = postApproverInputRef.current.getBoundingClientRect();
                      setPostApproverDropdownRect({ top: r.bottom + 2, left: r.left, width: r.width });
                    }
                  }}
                  autoComplete="off"
                />
                {postApproverDropdownOpen && postApproverDropdownRect && createPortal(
                  <div style={{ position: 'fixed', top: postApproverDropdownRect.top, left: postApproverDropdownRect.left, width: postApproverDropdownRect.width, background: 'var(--bg-card)', border: '1px solid var(--border)', borderRadius: 'var(--radius-sm)', zIndex: 9999, maxHeight: 220, overflowY: 'auto', boxShadow: 'var(--shadow-md)' }}>
                    {(() => {
                      const q = postApproverSearch.toLowerCase();
                      const filtered = plUserOptions.filter(u =>
                        !postApprovers.some(p => p.loginid === u.loginid) &&
                        (!q ||
                          u.name.toLowerCase().includes(q) ||
                          u.loginid.toLowerCase().includes(q) ||
                          (u.mail ?? '').toLowerCase().includes(q) ||
                          (u.deptname ?? '').toLowerCase().includes(q))
                      );
                      if (filtered.length === 0) {
                        return <div style={{ padding: '8px 12px', color: 'var(--text-muted)', fontSize: '0.875rem' }}>{t('request.search_no_result')}</div>;
                      }
                      return filtered.map(u => (
                        <div
                          key={u.loginid}
                          style={{ padding: '8px 12px', cursor: 'pointer', fontSize: '0.875rem', borderBottom: '1px solid var(--border)' }}
                          onMouseEnter={e => (e.currentTarget.style.background = 'var(--bg-secondary)')}
                          onMouseLeave={e => (e.currentTarget.style.background = '')}
                          onMouseDown={(e) => {
                            e.preventDefault();
                            setPostApprovers((prev) => [...prev, { loginid: u.loginid, name: u.name }]);
                            setPostApproverSearch('');
                          }}
                        >
                          <span style={{ fontWeight: 600 }}>{u.name}</span>
                          <span style={{ color: 'var(--text-muted)', marginLeft: 8, fontSize: '0.75rem' }}>
                            {u.loginid}{u.mail ? ` · ${u.mail}` : ''}{u.deptname ? ` · ${u.deptname}` : ''}
                          </span>
                        </div>
                      ));
                    })()}
                  </div>,
                  document.body
                )}
              </div>
              {postApproverError && <span className="form-error" style={{ display: 'block' }}>{postApproverError}</span>}
            </div>
          )}

          {/* 영업/기술지원 합의자: PL 검토와 병렬인 결재 단계. PL 중 지정(다중, 전원 합의).
              예외 구역 값을 기본값과 다르게 바꾼 의뢰서에서만 노출되며, 지정 또는 미지정 사유가 필수다. */}
          {/* claude 수정 (2026-12-02): 미지정 시 이 칸을 빨간 박스로 깜빡이고(data-error-box) 아래에 빨간 문구를 보여 준다 */}
          {requiresSalesAgreer && (
          <div className="form-group" data-tour="submit-agreer" data-error-box={ERROR_BOX_SALES_AGREER} style={{ marginTop: 12 }}>
            <label className="form-label">
              {t('request.sales_agreer_label')}
              <span style={{ color: 'var(--danger)' }}> *</span>
            </label>
            <p style={{ fontSize: '0.78rem', color: 'var(--text-muted)', margin: '0 0 6px' }}>
              {t('request.sales_agreer_help_required')}
            </p>
            <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: '0.85rem', marginBottom: 8 }}>
              <input
                type="checkbox"
                checked={salesAgreerNone}
                onChange={(e) => {
                  const none = e.target.checked;
                  setSalesAgreerNone(none);
                  if (none) {
                    setSalesAgreers([]);
                    setSalesAgreerSearch('');
                  } else {
                    setSalesAgreerNoneReason('');
                  }
                }}
              />
              {t('request.sales_agreer_none_toggle')}
            </label>
            {!salesAgreerNone && (<>
            {salesAgreers.length > 0 && (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 6 }}>
                {salesAgreers.map((p) => (
                  <span key={p.loginid} style={{ display: 'inline-flex', alignItems: 'center', gap: 4, background: 'var(--bg-secondary)', border: '1px solid var(--border)', borderRadius: 'var(--radius-sm)', padding: '2px 8px', fontSize: '0.82rem' }}>
                    {p.name}
                    <button type="button" onClick={() => setSalesAgreers((prev) => prev.filter((x) => x.loginid !== p.loginid))} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)', padding: '0 2px', fontSize: '0.85rem', lineHeight: 1 }}>✕</button>
                  </span>
                ))}
              </div>
            )}
            <div ref={salesAgreerContainerRef} style={{ position: 'relative' }}>
              <input
                ref={salesAgreerInputRef}
                className="form-control"
                placeholder={t('request.sales_agreer_placeholder')}
                value={salesAgreerSearch}
                onChange={(e) => {
                  setSalesAgreerSearch(e.target.value);
                  setSalesAgreerDropdownOpen(true);
                  if (salesAgreerInputRef.current) {
                    const r = salesAgreerInputRef.current.getBoundingClientRect();
                    setSalesAgreerDropdownRect({ top: r.bottom + 2, left: r.left, width: r.width });
                  }
                }}
                onFocus={() => {
                  setSalesAgreerDropdownOpen(true);
                  if (salesAgreerInputRef.current) {
                    const r = salesAgreerInputRef.current.getBoundingClientRect();
                    setSalesAgreerDropdownRect({ top: r.bottom + 2, left: r.left, width: r.width });
                  }
                }}
                autoComplete="off"
              />
              {salesAgreerDropdownOpen && salesAgreerDropdownRect && createPortal(
                <div style={{ position: 'fixed', top: salesAgreerDropdownRect.top, left: salesAgreerDropdownRect.left, width: salesAgreerDropdownRect.width, background: 'var(--bg-card)', border: '1px solid var(--border)', borderRadius: 'var(--radius-sm)', zIndex: 9999, maxHeight: 220, overflowY: 'auto', boxShadow: 'var(--shadow-md)' }}>
                  {(() => {
                    const q = salesAgreerSearch.toLowerCase();
                    const filtered = plUserOptions.filter(u =>
                      !salesAgreers.some(p => p.loginid === u.loginid) &&
                      (!q ||
                        u.name.toLowerCase().includes(q) ||
                        u.loginid.toLowerCase().includes(q) ||
                        (u.mail ?? '').toLowerCase().includes(q) ||
                        (u.deptname ?? '').toLowerCase().includes(q))
                    );
                    if (filtered.length === 0) {
                      return <div style={{ padding: '8px 12px', color: 'var(--text-muted)', fontSize: '0.875rem' }}>{t('request.search_no_result')}</div>;
                    }
                    return filtered.map(u => (
                      <div
                        key={u.loginid}
                        style={{ padding: '8px 12px', cursor: 'pointer', fontSize: '0.875rem', borderBottom: '1px solid var(--border)' }}
                        onMouseEnter={e => (e.currentTarget.style.background = 'var(--bg-secondary)')}
                        onMouseLeave={e => (e.currentTarget.style.background = '')}
                        onMouseDown={(e) => {
                          e.preventDefault();
                          setSalesAgreers((prev) => [...prev, { loginid: u.loginid, name: u.name }]);
                          setSalesAgreerSearch('');
                        }}
                      >
                        <span style={{ fontWeight: 600 }}>{u.name}</span>
                        <span style={{ color: 'var(--text-muted)', marginLeft: 8, fontSize: '0.75rem' }}>
                          {u.loginid}{u.mail ? ` · ${u.mail}` : ''}{u.deptname ? ` · ${u.deptname}` : ''}
                        </span>
                      </div>
                    ));
                  })()}
                </div>,
                document.body
              )}
            </div>
            </>)}
            {/* '없음'을 선택했을 때만 사유를 받는다 — 사유만 있으면 상신할 수 있다. */}
            {salesAgreerNone && (
              <div style={{ marginTop: 6 }}>
                <input
                  className="form-control"
                  placeholder={t('request.sales_agreer_none_reason_placeholder')}
                  value={salesAgreerNoneReason}
                  onChange={(e) => setSalesAgreerNoneReason(e.target.value)}
                />
              </div>
            )}
            {salesAgreerError && <span className="form-error" style={{ display: 'block' }}>{salesAgreerError}</span>}
          </div>
          )}

          {/* 통보자: 결재 권한 없이 상신·결재완료 메일만 받는 인원 (다중) */}
          <div className="form-group" data-tour="submit-notifier" style={{ marginTop: 12 }}>
            <label className="form-label">{t('request.notifier_label')}</label>
            <p style={{ fontSize: '0.78rem', color: 'var(--text-muted)', margin: '0 0 6px' }}>
              {t('request.notifier_help')}
            </p>

            {/* 주소록 툴바: 통보처 불러오기 / 통보처로 저장 */}
            <div style={{ display: 'flex', gap: 6, marginBottom: 8 }}>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => { setAbLoadOpen((v) => !v); setAbSaveOpen(false); setGroupLoadOpen(false); setAbLoadQuery(''); setAbLoadRect(null); }}
              >
                📁 {t('addressbook.load_btn')}
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => { setGroupLoadOpen((v) => !v); setAbLoadOpen(false); setAbSaveOpen(false); setGroupLoadQuery(''); setGroupLoadRect(null); }}
              >
                👥 {t('request.notifier_group_btn')}
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                style={{ marginLeft: 'auto' }}
                onClick={() => { setAbSaveOpen((v) => !v); setAbLoadOpen(false); setGroupLoadOpen(false); setAbSaveMode('new'); setAbSaveNewName(''); }}
              >
                💾 {t('addressbook.save_btn')}
              </button>
            </div>

            {/* 불러오기: 검색 입력 + 포털 드롭다운(주소록 이름 필터) */}
            {abLoadOpen && (
              <div style={{ position: 'relative', marginBottom: 8 }}>
                <input
                  ref={abLoadInputRef}
                  className="form-control"
                  placeholder={t('addressbook.search_placeholder')}
                  value={abLoadQuery}
                  autoFocus
                  autoComplete="off"
                  style={{ fontSize: '0.85rem' }}
                  onChange={(e) => {
                    setAbLoadQuery(e.target.value);
                    if (abLoadInputRef.current) {
                      const r = abLoadInputRef.current.getBoundingClientRect();
                      setAbLoadRect({ top: r.bottom + 2, left: r.left, width: r.width });
                    }
                  }}
                  onFocus={() => {
                    if (abLoadInputRef.current) {
                      const r = abLoadInputRef.current.getBoundingClientRect();
                      setAbLoadRect({ top: r.bottom + 2, left: r.left, width: r.width });
                    }
                  }}
                  onBlur={() => setTimeout(() => setAbLoadRect(null), 150)}
                />
                {abLoadRect && createPortal(
                  <div style={{ position: 'fixed', top: abLoadRect.top, left: abLoadRect.left, width: abLoadRect.width, background: 'var(--bg-card)', border: '1px solid var(--border)', borderRadius: 'var(--radius-sm)', zIndex: 9999, maxHeight: 280, overflowY: 'auto', boxShadow: 'var(--shadow-md)' }}>
                    {(() => {
                      const q = abLoadQuery.trim().toLowerCase();
                      const filtered = addressBooks.filter((b) => !q || b.name.toLowerCase().includes(q));
                      if (filtered.length === 0) {
                        return <div style={{ padding: '8px 12px', color: 'var(--text-muted)', fontSize: '0.85rem' }}>{addressBooks.length === 0 ? t('addressbook.empty_list') : t('request.search_no_result')}</div>;
                      }
                      return filtered.map((b) => (
                        <div
                          key={b.id}
                          style={{ padding: '8px 12px', cursor: 'pointer', fontSize: '0.85rem', borderBottom: '1px solid var(--border)' }}
                          onMouseEnter={(e) => (e.currentTarget.style.background = 'var(--bg-secondary)')}
                          onMouseLeave={(e) => (e.currentTarget.style.background = '')}
                          onMouseDown={(e) => { e.preventDefault(); loadAddressBook(b); }}
                        >
                          <span style={{ fontWeight: 600 }}>{b.name}</span>
                          <span style={{ color: 'var(--text-muted)', marginLeft: 8, fontSize: '0.75rem' }}>{t('addressbook.member_count', { count: b.member_count })}</span>
                        </div>
                      ));
                    })()}
                  </div>,
                  document.body
                )}
              </div>
            )}

            {/* 그룹 불러오기: 검색 입력 + 포털 드롭다운(내가 속한 나만의 그룹 이름 필터) */}
            {groupLoadOpen && (
              <div style={{ position: 'relative', marginBottom: 8 }}>
                <input
                  ref={groupLoadInputRef}
                  className="form-control"
                  placeholder={t('request.notifier_group_search_placeholder')}
                  value={groupLoadQuery}
                  autoFocus
                  autoComplete="off"
                  style={{ fontSize: '0.85rem' }}
                  onChange={(e) => {
                    setGroupLoadQuery(e.target.value);
                    if (groupLoadInputRef.current) {
                      const r = groupLoadInputRef.current.getBoundingClientRect();
                      setGroupLoadRect({ top: r.bottom + 2, left: r.left, width: r.width });
                    }
                  }}
                  onFocus={() => {
                    if (groupLoadInputRef.current) {
                      const r = groupLoadInputRef.current.getBoundingClientRect();
                      setGroupLoadRect({ top: r.bottom + 2, left: r.left, width: r.width });
                    }
                  }}
                  onBlur={() => setTimeout(() => setGroupLoadRect(null), 150)}
                />
                {groupLoadRect && createPortal(
                  <div style={{ position: 'fixed', top: groupLoadRect.top, left: groupLoadRect.left, width: groupLoadRect.width, background: 'var(--bg-card)', border: '1px solid var(--border)', borderRadius: 'var(--radius-sm)', zIndex: 9999, maxHeight: 280, overflowY: 'auto', boxShadow: 'var(--shadow-md)' }}>
                    {(() => {
                      const q = groupLoadQuery.trim().toLowerCase();
                      const filtered = userGroups.filter((g) => !q || g.name.toLowerCase().includes(q));
                      if (filtered.length === 0) {
                        return <div style={{ padding: '8px 12px', color: 'var(--text-muted)', fontSize: '0.85rem' }}>{userGroups.length === 0 ? t('request.notifier_group_empty_list') : t('request.search_no_result')}</div>;
                      }
                      return filtered.map((g) => (
                        <div
                          key={g.id}
                          style={{ padding: '8px 12px', cursor: 'pointer', fontSize: '0.85rem', borderBottom: '1px solid var(--border)' }}
                          onMouseEnter={(e) => (e.currentTarget.style.background = 'var(--bg-secondary)')}
                          onMouseLeave={(e) => (e.currentTarget.style.background = '')}
                          onMouseDown={(e) => { e.preventDefault(); loadNotifierGroup(g); }}
                        >
                          <span style={{ fontWeight: 600 }}>{g.name}</span>
                          <span style={{ color: 'var(--text-muted)', marginLeft: 8, fontSize: '0.75rem' }}>{t('addressbook.member_count', { count: g.members.length })}</span>
                        </div>
                      ));
                    })()}
                  </div>,
                  document.body
                )}
              </div>
            )}

            {/* 저장 패널: 기존 주소록 선택(덮어쓰기) 또는 새 이름(추가) */}
            {abSaveOpen && (
              <div style={{ border: '1px solid var(--border)', borderRadius: 'var(--radius-sm)', background: 'var(--bg-card)', padding: 10, marginBottom: 8, display: 'flex', flexDirection: 'column', gap: 8 }}>
                <select
                  className="form-control"
                  value={abSaveMode === 'new' ? 'new' : String(abSaveMode)}
                  onChange={(e) => setAbSaveMode(e.target.value === 'new' ? 'new' : Number(e.target.value))}
                  style={{ fontSize: '0.85rem' }}
                >
                  <option value="new">{t('addressbook.save_as_new')}</option>
                  {addressBooks.map((b) => (
                    <option key={b.id} value={b.id}>{t('addressbook.save_overwrite_option', { name: b.name })}</option>
                  ))}
                </select>
                {abSaveMode === 'new' && (
                  <input
                    className="form-control"
                    placeholder={t('addressbook.name_placeholder')}
                    value={abSaveNewName}
                    onChange={(e) => setAbSaveNewName(e.target.value)}
                    style={{ fontSize: '0.85rem' }}
                    autoComplete="off"
                  />
                )}
                <div style={{ display: 'flex', gap: 6, justifyContent: 'flex-end' }}>
                  <button type="button" className="btn btn-secondary btn-sm" onClick={() => setAbSaveOpen(false)}>{t('common.cancel')}</button>
                  <button type="button" className="btn btn-primary btn-sm" onClick={saveAddressBook}>{t('common.save')}</button>
                </div>
              </div>
            )}

            {(detail.notifiers ?? []).length > 0 && (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 6 }}>
                {(detail.notifiers ?? []).map((n) => (
                  <span
                    key={n.loginid}
                    style={{ display: 'inline-flex', alignItems: 'center', gap: 4, background: 'var(--bg-secondary)', border: '1px solid var(--border)', borderRadius: 'var(--radius-sm)', padding: '2px 8px', fontSize: '0.82rem' }}
                  >
                    {n.name}
                    <button
                      type="button"
                      onClick={() => removeNotifier(n.loginid)}
                      style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)', padding: '0 2px', fontSize: '0.85rem', lineHeight: 1 }}
                    >
                      ✕
                    </button>
                  </span>
                ))}
              </div>
            )}
            <div ref={notifierContainerRef} style={{ position: 'relative' }}>
              <input
                ref={notifierInputRef}
                className="form-control"
                placeholder={t('request.notifier_placeholder')}
                value={notifierSearchQuery}
                onChange={(e) => {
                  setNotifierSearchQuery(e.target.value);
                  setNotifierDropdownOpen(true);
                  if (notifierInputRef.current) {
                    const r = notifierInputRef.current.getBoundingClientRect();
                    setNotifierDropdownRect({ top: r.bottom + 2, left: r.left, width: r.width });
                  }
                }}
                onFocus={() => {
                  setNotifierDropdownOpen(true);
                  if (notifierInputRef.current) {
                    const r = notifierInputRef.current.getBoundingClientRect();
                    setNotifierDropdownRect({ top: r.bottom + 2, left: r.left, width: r.width });
                  }
                }}
                autoComplete="off"
              />
              {notifierDropdownOpen && notifierDropdownRect && createPortal(
                <div style={{ position: 'fixed', top: notifierDropdownRect.top, left: notifierDropdownRect.left, width: notifierDropdownRect.width, background: 'var(--bg-card)', border: '1px solid var(--border)', borderRadius: 'var(--radius-sm)', zIndex: 9999, maxHeight: 220, overflowY: 'auto', boxShadow: 'var(--shadow-md)' }}>
                  {(() => {
                    const q = notifierSearchQuery.toLowerCase();
                    const chosen = detail.notifiers ?? [];
                    const filtered = notifierUserOptions.filter(u =>
                      !chosen.some(n => n.loginid === u.loginid) &&
                      (!q ||
                        u.name.toLowerCase().includes(q) ||
                        u.loginid.toLowerCase().includes(q) ||
                        (u.mail ?? '').toLowerCase().includes(q) ||
                        (u.deptname ?? '').toLowerCase().includes(q))
                    );
                    if (filtered.length === 0) {
                      return <div style={{ padding: '8px 12px', color: 'var(--text-muted)', fontSize: '0.875rem' }}>{t('request.search_no_result')}</div>;
                    }
                    return filtered.map(u => (
                      <div
                        key={u.loginid}
                        style={{ padding: '8px 12px', cursor: 'pointer', fontSize: '0.875rem', borderBottom: '1px solid var(--border)' }}
                        onMouseEnter={e => (e.currentTarget.style.background = 'var(--bg-secondary)')}
                        onMouseLeave={e => (e.currentTarget.style.background = '')}
                        onMouseDown={(e) => {
                          e.preventDefault();
                          addNotifier(u);
                          setNotifierSearchQuery('');
                        }}
                      >
                        <span style={{ fontWeight: 600 }}>{u.name}</span>
                        <span style={{ color: 'var(--text-muted)', marginLeft: 8, fontSize: '0.75rem' }}>
                          {u.loginid}{u.mail ? ` · ${u.mail}` : ''}{u.deptname ? ` · ${u.deptname}` : ''}
                        </span>
                      </div>
                    ));
                  })()}
                </div>,
                document.body
              )}
            </div>
            {noMailNotifiers.length > 0 && (
              <p style={{ fontSize: '0.78rem', color: 'var(--warning, #b26a00)', margin: '6px 0 0', lineHeight: 1.5 }}>
                ⚠️ {t('addressbook.inline_no_mail', { count: noMailNotifiers.length, names: noMailNotifiers.map((n) => n.name).join(', ') })}
              </p>
            )}
          </div>
          </>
        )}
        </div>
      </Modal>

      <ConfirmModal
        isOpen={!!mapTypeChangeConfirm}
        onClose={() => setMapTypeChangeConfirm(null)}
        onConfirm={handleMapTypeChangeConfirm}
        title={t('request.map_type_change_confirm_title')}
        message={t('request.map_type_change_confirm_msg')}
        danger
      />

      <ConfirmModal
        isOpen={prodcScopeConfirm !== null}
        onClose={() => setProdcScopeConfirm(null)}
        onConfirm={() => { if (prodcScopeConfirm !== null) applyProdcScope(prodcScopeConfirm); }}
        title={t('request.prodc_scope_change_title')}
        message={t('request.prodc_scope_change_msg')}
        danger
      />

      {/* claude 수정 (2026-10-15): 'Overlay만 변경' 단독 선택 확인 모달 */}
      <ConfirmModal
        isOpen={overlayExclusiveConfirm !== null}
        onClose={() => setOverlayExclusiveConfirm(null)}
        onConfirm={handleOverlayExclusiveConfirm}
        title={t('request.overlay_exclusive_confirm_title')}
        message={
          overlayExclusiveConfirm && isOverlayPurpose(overlayExclusiveConfirm.clicked)
            ? t('request.overlay_exclusive_to_overlay_msg', { list: overlayExclusiveConfirm.conflicts.join(', ') })
            : t('request.overlay_exclusive_from_overlay_msg', { target: overlayExclusiveConfirm?.clicked ?? '' })
        }
        danger
      />

      <ConfirmModal
        isOpen={onlyMapConfirm !== null}
        onClose={() => setOnlyMapConfirm(null)}
        onConfirm={handleOnlyMapConfirm}
        title={
          onlyMapConfirm?.targetPurpose === MAP_DELETE_EDIT_PURPOSE
            ? t('request.map_delete_edit_confirm_title')
            : onlyMapConfirm?.targetPurpose === ONLY_MAP_PURPOSE
              ? t('request.only_map_confirm_title')
              : onlyMapConfirm?.targetPurpose === ADI_CD_CHANGE_PURPOSE
                ? t('request.adi_cd_request_purpose_confirm_title')
                : detail.request_purpose === MAP_DELETE_EDIT_PURPOSE
                  ? t('request.map_delete_leave_confirm_title')
                  : detail.request_purpose === ADI_CD_CHANGE_PURPOSE
                    ? t('request.adi_cd_leave_title')
                    : t('request.map_only_leave_confirm_title')
        }
        message={
          onlyMapConfirm?.targetPurpose === MAP_DELETE_EDIT_PURPOSE
            ? t('request.map_delete_edit_confirm_msg')
            : onlyMapConfirm?.targetPurpose === ONLY_MAP_PURPOSE
              ? t('request.only_map_confirm_msg')
              : onlyMapConfirm?.targetPurpose === ADI_CD_CHANGE_PURPOSE
                ? t('request.adi_cd_request_purpose_confirm_msg')
                : detail.request_purpose === MAP_DELETE_EDIT_PURPOSE
                  ? t('request.map_delete_leave_confirm_msg')
                  : detail.request_purpose === ADI_CD_CHANGE_PURPOSE
                    ? t('request.adi_cd_leave_msg')
                    : t('request.map_only_leave_confirm_msg')
        }
        danger
      />

      {/* claude 수정 (2026-10-28): 일반 목적 상신 시 J/O 0행 확인 — '상신 계속'이면 기존 상신 모달로 이어진다 */}
      <ConfirmModal
        isOpen={joEmptyConfirm !== null}
        onClose={() => setJoEmptyConfirm(null)}
        onConfirm={() => { openSubmitConfirm(); }}
        title={t('request.jo_empty_submit_title')}
        message={t('request.jo_empty_submit_msg', { tables: (joEmptyConfirm ?? []).join(', ') })}
        confirmLabel={t('request.jo_empty_submit_confirm')}
      />

      {/* claude 수정 (2026-12-21): MASTER 결재 유지 저장 확인 — 결재 단계·경로는 바뀌지 않고 내용만 저장된다 */}
      <ConfirmModal
        isOpen={masterEditConfirmOpen}
        onClose={() => setMasterEditConfirmOpen(false)}
        onConfirm={() => { handleMasterEditSave(); }}
        title={t('request.master_edit_confirm_title')}
        message={t('request.master_edit_confirm_msg')}
        confirmLabel={t('request.master_edit_save')}
        loading={submitting}
      />

      {/* claude 수정 (2026-11-04): 중복 상신 차단 — 같은 요청서가 있으면 상신 모달 대신 안내하고, 열 수 있으면 그 요청서로 이동시킨다 */}
      <Modal
        isOpen={duplicateDoc !== null}
        onClose={() => setDuplicateDoc(null)}
        title={t('request.duplicate_title')}
        size="sm"
        hideFullscreen
        style={{ maxWidth: '480px' }}
        footer={
          <>
            <button className="btn btn-secondary" onClick={() => setDuplicateDoc(null)}>
              {t('common.close')}
            </button>
            {duplicateDoc?.can_open && (
              <button
                className="btn btn-primary"
                onClick={() => navigate(`${APPROVAL_PATH}?id=${duplicateDoc.id}`)}
              >
                {t('request.duplicate_go')}
              </button>
            )}
          </>
        }
      >
        {duplicateDoc && (
          <div data-testid="duplicate-doc-modal">
            <p style={{ marginTop: 0 }}>
              {duplicateDoc.status === 'rejected'
                ? t('request.duplicate_rejected_msg')
                : t('request.duplicate_in_progress_msg')}
            </p>
            <div style={{ fontSize: '0.9em', lineHeight: 1.7, wordBreak: 'break-all' }}>
              <div><strong>{t('request.duplicate_doc_title')}</strong>: {duplicateDoc.title}</div>
              <div><strong>{t('request.duplicate_doc_status')}</strong>: {t(`common.status_${duplicateDoc.status}`)}</div>
              <div><strong>{t('request.duplicate_doc_requester')}</strong>: {duplicateDoc.requester_name}</div>
            </div>
            {!duplicateDoc.can_open && (
              <p style={{ marginBottom: 0 }}>
                {t('request.duplicate_contact_requester', { name: duplicateDoc.requester_name })}
              </p>
            )}
          </div>
        )}
      </Modal>

      {/* claude 수정 (2026-11-30): J/O '최신값 다시 불러오기' 확인 — 표에 입력한 값이 지워진다(J 는 bb 매핑도 해제) */}
      <ConfirmModal
        isOpen={reloadLatestConfirm !== null}
        onClose={() => setReloadLatestConfirm(null)}
        onConfirm={handleReloadLatestConfirm}
        title={t('request.reload_latest_confirm_title')}
        message={reloadLatestConfirm === 'jayer'
          ? t('request.reload_latest_confirm_msg_jayer')
          : t('request.reload_latest_confirm_msg_oayer')}
        danger
      />

      <ConfirmModal
        isOpen={mergeReselectConfirm}
        onClose={() => setMergeReselectConfirm(false)}
        onConfirm={handleMergeReselectConfirm}
        title={t('request.merge_reselect_confirm_title')}
        message={mergeSnapshot
          ? t('request.merge_reselect_confirm_msg')
          : t('request.merge_reselect_no_snapshot')}
        danger
      />

      {/* 참조 요청서 있음/없음 전환 — 확인해야 초기화와 함께 모드가 바뀐다 */}
      <ConfirmModal
        isOpen={mergeModeConfirm !== null}
        onClose={() => setMergeModeConfirm(null)}
        onConfirm={handleMergeModeConfirm}
        title={t('request.merge_mode_change_title')}
        message={t('request.merge_mode_change_confirm')}
        danger
      />

      <ConfirmModal
        isOpen={adiCdPendingApply !== null}
        onClose={() => setAdiCdPendingApply(null)}
        onConfirm={() => { if (adiCdPendingApply) commitAdiCdRows(adiCdPendingApply.side, adiCdPendingApply.rows, adiCdPendingApply.startIndex); }}
        title={t('request.adi_cd_replace_title')}
        message={t('request.adi_cd_replace_msg')}
        danger
      />

      <ConfirmModal
        isOpen={adiCdRemoveConfirm !== null}
        onClose={() => setAdiCdRemoveConfirm(null)}
        onConfirm={handleAdiCdRemoveConfirm}
        title={t('request.adi_cd_remove_row_title')}
        message={t('request.adi_cd_remove_row_msg')}
        danger
      />

      <AdiCdColumnMapModal
        isOpen={adiCdMapModal !== null}
        grid={adiCdMapModal?.grid ?? []}
        initialStepIdCol={adiCdMapModal?.header?.stepIdCol ?? null}
        initialStepDescCol={adiCdMapModal?.header?.stepDescCol ?? null}
        onCancel={() => setAdiCdMapModal(null)}
        onConfirm={handleAdiCdMapConfirm}
      />

      <ConfirmModal
        isOpen={bbResetConfirm}
        onClose={() => setBbResetConfirm(false)}
        onConfirm={proceedResetBbRows}
        title={t('common.confirm')}
        message={t('request.bb_reset_confirm')}
        danger
      />

      {bbAutoFillAmbiguous.length > 0 && (
        <Modal
          isOpen
          onClose={handleCancelBbAmbiguous}
          title={t('request.bb_ambiguous_modal_title')}
          size="lg"
          footer={
            <>
              <button type="button" className="btn btn-secondary" onClick={handleCancelBbAmbiguous}>
                {t('common.cancel')}
              </button>
              <button type="button" className="btn btn-primary" onClick={handleResolveBbAmbiguous}>
                {t('request.bb_ambiguous_apply_btn')}
              </button>
            </>
          }
        >
          <p style={{ color: 'var(--text-secondary)', marginBottom: 12, lineHeight: 1.6 }}>
            {t('request.bb_ambiguous_modal_desc')}
          </p>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {bbAutoFillAmbiguous.map((item) => (
              <div key={item.jayerRowId} style={{ border: '1px solid var(--border)', borderRadius: 8, padding: 10 }}>
                <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 6 }}>
                  {t('request.bb_ambiguous_src_label', {
                    process: item.process_id || '—',
                    sp: item.sp || '—',
                    layer: item.layerid || '—',
                  })}
                </div>
                <select
                  value={bbAutoFillAmbiguousChoices[item.jayerRowId] ?? 'skip'}
                  onChange={(e) =>
                    handleBbAmbiguousChoice(item.jayerRowId, e.target.value === 'skip' ? 'skip' : Number(e.target.value))
                  }
                  style={{ width: '100%', padding: '6px 8px', fontSize: 13 }}
                >
                  <option value="skip">{t('request.bb_ambiguous_skip_option')}</option>
                  {item.candidates.map((c, idx) => (
                    <option key={idx} value={idx}>
                      {`${c.processid} / ${c.stepseq} / ${c.descript} / Layer ${c.layerid}`}
                    </option>
                  ))}
                </select>
              </div>
            ))}
          </div>
        </Modal>
      )}

      {/* claude 수정 (2026-10-20): 참조 요청서 '없음' 표 미확정 상태로 STEP1 '다음' — 확인하면 확정하고 이어서 이동 */}
      <ConfirmModal
        isOpen={refDocConfirmOpen}
        onClose={() => setRefDocConfirmOpen(false)}
        onConfirm={handleRefDocConfirmProceed}
        title={t('request.ba_confirm_modal_title')}
        message={t('request.ba_confirm_modal_msg')}
        confirmLabel={t('request.ba_confirm')}
      />

      <ConfirmModal
        isOpen={specialCareConfirm}
        onClose={() => setSpecialCareConfirm(false)}
        onConfirm={() => resumePendingStep('specialCare')}
        title={t('request.tbvtlv_warn_title')}
        message={t('request.special_care_confirm')}
        confirmLabel={t('request.tbvtlv_warn_proceed')}
      />

      <ConfirmModal
        isOpen={!!filterDeleteConfirm}
        onClose={() => setFilterDeleteConfirm(null)}
        onConfirm={handleFilterDeleteConfirm}
        title={t('common.confirm')}
        message={t('request.filter_delete_confirm', { label: filterDeleteConfirm?.label ?? '' })}
        confirmLabel={t('common.delete')}
        danger
        topLevel
      />

      <ConfirmModal
        isOpen={!!filterAllDeleteConfirm}
        onClose={() => setFilterAllDeleteConfirm(null)}
        onConfirm={handleFilterAllDeleteConfirm}
        title={t('common.confirm')}
        message={t('request.filter_all_delete_confirm')}
        confirmLabel={t('common.delete')}
        danger
        topLevel
      />

      <StepGuideTour
        isOpen={stepTour.activeStep !== null}
        title={stepTour.activeStep !== null ? stepTour.stepTitle(stepTour.activeStep) : ''}
        groups={stepTour.activeStep !== null ? stepTour.groupsForStep(stepTour.activeStep) : []}
        onRestoreBase={stepTour.restoreBase}
        onClose={stepTour.close}
      />

      <GuideSlidePanel
        featureKey={slidePanel.featureKey}
        featureTitle={slidePanel.title}
        isOpen={slidePanel.open}
        onClose={() => setSlidePanel((prev) => ({ ...prev, open: false }))}
      />

      {/* 전체 가이드 데모: 실제 표/패널 위에 떠 있는 가짜 커서 + 복사/붙여넣기 칩 (J-ayer step3 · BB step5) */}
      {isTourMode && (step === 3 || step === 5) && tourJCursor && (
        <div className={`tour-jcursor${tourJClicking ? ' clicking' : ''}`} style={{ transform: `translate(${tourJCursor.x}px, ${tourJCursor.y}px)` }}>
          {tourJClicking && <span className="tour-jcursor-ripple" />}
          <svg width="22" height="22" viewBox="0 0 22 22">
            <path d="M2 2 L2 17 L6.2 13 L9 19 L11.4 18 L8.6 12 L14 12 Z" fill="#fff" stroke="#1a1a2e" strokeWidth="1.3" strokeLinejoin="round" />
          </svg>
        </div>
      )}
      {isTourMode && step === 3 && tourJChip && (
        <div className="tour-jchip" style={{ top: tourJChip.y, left: tourJChip.x }}>
          📋 Ctrl + {tourJChip.kind === 'copy' ? 'C' : 'V'}
        </div>
      )}
    </div>
  );
}
