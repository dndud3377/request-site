import {
  CreateDocumentInput,
  DetailFormState,
  FlowChartRow,
  JayerRow,
  OayerRow,
  LayerNpKeywords,
  BbTableRow,
  AdiCdStep,
  AdiCdTarget,
  MergeTable,
} from '../../types';

// ===== Option Constants =====
export const OPTION_REQUEST_PURPOSE = ['신규', '차용', '신규+차용', 'Only MAP', 'MAP 삭제', 'ADI CD 변경', 'P 변경', '기타'] as const;
export const OPTION_LINE = ['라인1', '라인2', '라인3', '라인4', '라인5', 'nv'] as const;
// claude 수정 (2026-10-15): 'Overlay 변경' → 'Overlay만 변경' 이름·저장값 변경(2026-10-14: 'FirstA 변경'을 첫 항목으로 이동)
export const OPTION_OTHER_PURPOSE = ['FirstA 변경', 'Layer 추가/삭제', 'STEPSEQ 변경', '공법 추가/변경', 'Overlay만 변경', 'B 변경', '연구소 제품'] as const;

// 의뢰서 자동 제목의 `_{라벨}_YYMMDD` 구간. 기준 키와 일치하는 흐름도 행이 없으면 이 라벨을 쓴다
// (일치 행이 있으면 그 행들의 Step 이 `[10~20][90~100]` 형태로 대신 들어간다 — buildFlowStepTitlePart).
// 백엔드 `backfill_title_flow_step` 커맨드의 TITLE_DEFAULT_LABEL 과 같은 값이어야 한다.
export const TITLE_DEFAULT_LABEL = '요청서';

// claude 수정 (2026-11-04): 중복 상신 차단 모달의 '요청서로 이동' 대상 — 결재 현황 경로(`?id=` 로 상세 모달 자동 오픈).
export const APPROVAL_PATH = '/approval';

// claude 수정 (2026-10-15): 흐름도 행에서 위치(라인)를 바꾸면 함께 비우는 칸 / 목록 밖 값일 때의 안내 i18n 키.
export const FLOW_LOCATION_DEPENDENT_FIELDS: readonly (keyof Omit<FlowChartRow, 'id' | 'location'>)[] = ['product_name', 'process_id', 'step_from', 'step_to', 'step_from_seq', 'step_to_seq'];
export const FLOW_NOT_IN_LIST_MSG_KEY = {
  product_name: 'request.flow_partid_not_in_list',
  process_id: 'request.flow_process_id_not_in_list',
} as const;

// claude 수정 (2026-10-19): stepseq 숫자 자릿수가 서로 달라도 앞 4자리부터 비교하기 위한 자릿수(백엔드 views.py STEPSEQ_LEAD_DIGITS 와 같은 값).
export const STEPSEQ_LEAD_DIGITS = 4;

// claude 수정 (2026-10-15): 흐름도 Step(layerid) 칸 ↔ 그 칸에서 고른 stepseq 를 담는 필드 / stepseq 순서 검증 오류 종류별 i18n 키.
export const FLOW_STEP_SEQ_FIELD = {
  step_from: 'step_from_seq',
  step_to: 'step_to_seq',
} as const;
export const FLOW_STEP_ORDER_MSG_KEY = {
  ambiguous: 'request.flow_step_ambiguous',
  prefix_mismatch: 'request.flow_step_prefix_mismatch',
  reversed: 'request.flow_step_reversed',
  overlap: 'request.flow_step_overlap',
} as const;

// 참조 요청서 Merge(+ BEFORE/AFTER 비교)를 쓸 수 있는 기타 목적.
// 여러 개를 함께 골라도 참조 요청서는 의뢰서당 1건이므로 블록은 하나만 노출한다.
// claude 수정 (2026-10-15): 'Overlay만 변경' 저장값 변경 — 구 값 'Overlay 변경'으로 저장된 임시저장·반려 문서도 Merge 상태가 비워지지 않도록 함께 둔다
export const MERGE_ENABLED_PURPOSES = ['Layer 추가/삭제', 'STEPSEQ 변경', 'Overlay만 변경', 'Overlay 변경'] as const;

/** 기타 목적에 Merge 사용 항목이 하나라도 포함됐는가 */
export const isMergePurposeSelected = (otherPurpose: string[]): boolean =>
  otherPurpose.some((o) => (MERGE_ENABLED_PURPOSES as readonly string[]).includes(o));

// claude 수정 (2026-10-19): 참조 요청서 '없음' 표의 판정으로 상세 목적을 자동 선택할 때 쓰는 값(OPTION_OTHER_PURPOSE 와 같은 문자열)
export const OTHER_PURPOSE_LAYER = 'Layer 추가/삭제';
export const OTHER_PURPOSE_STEPSEQ = 'STEPSEQ 변경';

// claude 수정 (2026-10-19): 참조 요청서 '있음'(Merge) 잠금 — 참조할 승인 요청서가 아직 적고 선택 단계가 번거로워
// 당분간 '없음'(변경전/변경후 직접 입력)만 쓴다. Merge 코드는 남겨 두었으므로 true 로 바꾸면 원래 동작으로 돌아간다.
export const MERGE_REF_MODE_ENABLED = false;

// BEFORE/AFTER 표의 '미등록' 행 선택 id — 실제 행 id 와 겹치지 않도록 예약어를 쓴다.
export const MERGE_UNREGISTERED_ID = '__merge_unregistered__';

// 변경전/변경후 표에서 직접 입력할 수 있는 컬럼. layerid 는 참조 요청서에서 온 값만 표시하고
// 수기로는 채우지 않는다(읽기 전용 '—').
export const MERGE_MANUAL_FIELDS = ['process_id', 'sp', 'sd', 'pp'] as const;

// 수기로 추가한 행의 기본 구분 — 사용자가 드롭다운으로 O-ayer 로 바꿀 수 있다.
export const MERGE_DEFAULT_TABLE: MergeTable = 'J';

// claude 수정 (2026-10-16): 참조 요청서 '없음' 모드 — PP 값이 어떤 단어로 시작하는지로 구분(J/O)을 정한다.
// 앞뒤 공백은 무시하고 대소문자는 구분하지 않는다(예: 'TEST1_TTT' → J, 'test2_eee' → O).
// 접두사는 여러 개 둘 수 있으며 운영 값으로 직접 관리한다. 양쪽에 모두 걸리면 J 를 먼저 본다.
export const MERGE_PP_PREFIXES: Record<MergeTable, readonly string[]> = {
  J: ['TEST1'],
  O: ['TEST2'],
};

// 'Only MAP' 요청 목적: StepMap 정보까지만 작성하고 결재 경로도 단축된다(backend RequestDocument.ONLY_MAP_PURPOSE 와 동일 값).
export const ONLY_MAP_PURPOSE = 'Only MAP';

// 'MAP 삭제' 요청 목적: Only MAP 과 동일하게 MAP 정보만 작성하되,
// StepMap 에서 map_type 이 '삭제'로 자동 고정되고 그 이유만 입력한다(나머지 MAP 항목은 숨김).
// (2026-08) 예전에는 '수정'/'삭제' 를 고르는 'MAP 삭제' 이었다. '수정'을 없애면서
// 저장값도 'MAP 삭제' 로 바꿨다 — 백엔드 RequestDocument.MAP_DELETE_EDIT_PURPOSE 와 같은 값이어야 한다.
export const MAP_DELETE_EDIT_PURPOSE = 'MAP 삭제';

// '기타 목적 > 연구소 제품': Only MAP 일 때만 선택 가능하며, 선택 시 상신에 후결자 지정이 필수가 된다
// (C가문 only_prodc='Yes' 와 동일한 기존 후결자 기능을 그대로 쓴다 — 결재 경로는 바뀌지 않는다).
export const OTHER_PURPOSE_LAB = '연구소 제품';

// '기타 목적 > Overlay만 변경': 이것 **하나만** 선택된 의뢰서는 일반 결재 경로에서 J 단계가 빠진다
// (backend RequestDocument.OTHER_PURPOSE_OVERLAY / skip_j_stage 와 동일 값·기준).
// claude 수정 (2026-10-15): 저장값을 'Overlay만 변경'으로 바꾸고 2026-10-15 이전 값('Overlay 변경')도 같은 항목으로 인정한다.
// 화면에서는 이 항목을 다른 상세 목적과 함께 고를 수 없다(Step1 → 확인 모달 후 반대쪽 해제).
export const OTHER_PURPOSE_OVERLAY = 'Overlay만 변경';
export const OTHER_PURPOSE_OVERLAY_LEGACY = 'Overlay 변경';

/** 상세 목적 값이 'Overlay만 변경'(구 값 'Overlay 변경' 포함)인가 */
export const isOverlayPurpose = (val: string): boolean =>
  val === OTHER_PURPOSE_OVERLAY || val === OTHER_PURPOSE_OVERLAY_LEGACY;

/** 상세 목적이 'Overlay만 변경' 하나뿐인가 — backend skip_j_stage 와 같은 기준(J 단계 제외) */
export const isOverlayOnlyPurpose = (otherPurpose: string[]): boolean =>
  otherPurpose.length === 1 && isOverlayPurpose(otherPurpose[0]);

/**
 * 상세 목적 버튼 `clicked` 를 새로 선택하면 'Overlay만 변경' 단독 규칙과 충돌하는가.
 * 충돌하면 해제될 기존 항목들을 돌려주고, 아니면 빈 배열을 돌려준다.
 * - Overlay만 변경을 누름 → 이미 선택된 다른 항목 전부
 * - 다른 항목을 누름 → 이미 선택된 Overlay만 변경(구 값 포함)
 */
export const overlayExclusiveConflicts = (current: string[], clicked: string): string[] =>
  isOverlayPurpose(clicked)
    ? current.filter((v) => !isOverlayPurpose(v))
    : current.filter((v) => isOverlayPurpose(v));

// MAP 삭제 전용 map_type 값. 한글 그대로 저장한다 — 다른 요청 목적 값들(신규/차용/기타 등)과
// 동일한 관례이고, 문서 제목(`MAP(${map_type})`)·상세 Chip 처럼 i18n 을 거치지 않고 원문이 그대로
// 노출되는 지점에서도 "삭제" 로 보이게 하기 위함이다.
// ⚠️ 과거 '완성된 MAP 변경' 기능이 쓰다 2026-08-05 에 삭제된 'EDIT' 는 재사용하지 않는다
//    (그때 저장된 레거시 문서와 구분되지 않는다).
// (2026-08) 짝이었던 '수정'(MAP_TYPE_EDIT_REQ)은 요청 목적에서 '수정'이 빠지면서 함께 삭제됐다.
export const MAP_TYPE_DELETE_REQ = '삭제';

/** map_type 이 MAP 삭제 전용 값인가 */
export const isMapDeleteEditType = (mapType?: string): boolean =>
  mapType === MAP_TYPE_DELETE_REQ;

// MAP 목적(map_type) 값 — StepMap 버튼 값이자 그대로 저장되는 값이다.
// claude 수정 (2026-10-15): 3번(inter) 자동 YES 판정이 NEW 에서만 동작하므로 NEW 값을 상수로 분리
export const MAP_TYPE_NEW = 'NEW';
export const MAP_TYPE_CLONE = 'CLONE';
export const MAP_TYPE_EXISTING = 'EXISTING';

/** 이미 등록된 MAP 을 그대로 쓰는 유형인가(차용·기등록).
 *
 * 이 유형은 StepMap 의 지도편차·예외구역·X표시·Map Option 입력칸이 전부 잠겨
 * 사용자가 값을 바꿀 수 없다. 따라서 그 칸들의 **기본값도 NEW 와 달라야 한다**
 * — 잠긴 채로 '변경 있음'·300 이 저장되면 "안 건드렸는데 바꾼 것"이 되기 때문이다.
 * 아래 regionMapChangeDefault·eaDefaultValue 가 그 규칙의 단일 출처다.
 */
export const isMapRegisteredType = (mapType?: string): boolean =>
  mapType === MAP_TYPE_CLONE || mapType === MAP_TYPE_EXISTING;

// claude 수정 (2026-12-09): CLONE/EXISTING 에서도 고를 수 있는 Map Option 에 1번(photo_backside)을 4번(TSV)과 같이 추가(사용자 요청)
/** CLONE/EXISTING 에서도 잠기지 않는 Map Option 필드 — StepMap 버튼 잠금과 상세 보기·export 의 잠금 항목 경고가 함께 본다.
 *  다른 옵션도 풀어야 하면 이 목록에 필드 이름을 추가한다. 백엔드 System R 의 AAA5 비교(system_r.MAP_OPTIONS_EDITABLE_WHEN_REGISTERED)는
 *  4번만 보며, 1번은 일부러 넣지 않았다(사용자 결정 2026-12-09). */
export const MAP_OPTIONS_EDITABLE_WHEN_REGISTERED: readonly (keyof DetailFormState)[] = ['photo_backside', 'tsv'];

/** 이 Map Option 이 CLONE/EXISTING 에서 잠기는가 */
export const isMapOptionLockedWhenRegistered = (name: keyof DetailFormState): boolean =>
  !MAP_OPTIONS_EDITABLE_WHEN_REGISTERED.includes(name);

// claude 수정 (2026-10-15): Step1 조합법에 따라 StepMap 3번(inter)을 YES 로 고정하는 기준 단어 목록 신설
// 3번(detail.inter) 선택값.
export const INTER_YES = 'YES';
export const INTER_NO = 'NO';

/**
 * Step1 조합법(process_selection)이 이 목록의 단어 중 하나로 **시작**하면(대소문자 무시)
 * StepMap 3번(inter)을 YES 로 고정한다. MAP 목적이 NEW 일 때만 적용된다(CLONE/EXISTING 은 손대지 않음).
 * 기준 단어를 추가하려면 이 배열에 문자열을 한 줄 추가하면 된다. 예: ['test', 'abc']
 */
export const INTER_AUTO_YES_PROCESS_PREFIXES: readonly string[] = ['test'];

// 지도 편차(map_change / map_change_top / map_change_bottom) 선택값.
export const MAP_NO_CHANGE = '변경 없음';
export const MAP_HAS_CHANGE = '변경 있음';

/** 리전별(C가문 상/하판) 지도 편차 기본값 — CLONE/EXISTING 은 잠기므로 '변경 없음'이다. */
export const regionMapChangeDefault = (mapType?: string): string =>
  isMapRegisteredType(mapType) ? MAP_NO_CHANGE : MAP_HAS_CHANGE;

// 예외 구역(ea_change) 선택값. detail.ea_change 에 이 한글 문자열이 그대로 저장된다.
export const EA_NO_CHANGE = '변경 없음';
export const EA_HAS_CHANGE = '변경 있음';

// 예외 구역 기본값 — C가문(only_prodc='Yes')이면 500, 아니면 300 (2026-08).
// '변경 없음'이면 이 값이 ea_value 에 그대로 채워지고 입력칸은 잠긴다.
// map_type 과는 무관하다 — 백엔드 RequestDocument.requires_sales_agreer() 가 only_prodc 만 보고
// 판정하므로(EA_DEFAULT_NORMAL/PRODC), 프론트도 같은 기준이어야 한다. CLONE/EXISTING 은 입력칸이
// disabled 로 잠기는 것과 별개로, 표시되는 기본값 자체는 300/500 을 그대로 따른다.
const EA_DEFAULT_NORMAL = '300';
const EA_DEFAULT_PRODC = '500';

/** only_prodc 값에 맞는 예외 구역 기본값(300/500). */
export const eaDefaultValue = (onlyProdc?: string): string =>
  onlyProdc === 'Yes' ? EA_DEFAULT_PRODC : EA_DEFAULT_NORMAL;

/**
 * 예외 구역 값이 기본값(300/500)과 숫자로 같은가 — `300`·`300.0`·`0300` 은 모두 같은 값이다.
 * 빈 값·숫자가 아닌 값은 false. 백엔드 `RequestDocument._ea_value_state` 와 같은 기준이어야 한다.
 */
export const isEaDefaultValue = (value: string | undefined, onlyProdc?: string): boolean => {
  const trimmed = (value ?? '').trim();
  if (!trimmed) return false;
  const parsed = Number(trimmed);
  return !Number.isNaN(parsed) && parsed === Number(eaDefaultValue(onlyProdc));
};

// 요청 목적 'ADI CD 변경': 특정 제품 ADI CD 스텝 개수 증감/전체삭제 요청.
// (2026-08) 기타 목적이었다가 단독 요청 목적으로 승격됐다 — 다른 요청 목적처럼 단독 선택이며,
// MAP 정보·J-layer·O-layer·Backbone 을 전부 작성하지 않고 이 표만 필수로 채워 바로 상신한다.
export const ADI_CD_CHANGE_PURPOSE = 'ADI CD 변경';
// 초기 빈 템플릿 행 수
export const ADI_CD_TEMPLATE_ROWS = 5;
// 붙여넣기 허용 최대 행 수(초과 시 거부)
export const ADI_CD_MAX_ROWS = 500;
// 헤더 탐색 시 위에서부터 볼 최대 행 수(제목 행·빈 행이 섞여 있을 수 있어 첫 행만 보지 않는다)
export const ADI_CD_HEADER_SCAN_ROWS = 5;
// 헤더 라벨 — 의뢰자가 엑셀 원본과 대조해야 하므로 번역하지 않는다.
// (2026-08-20) J-layer 필터 UI(FilterManageModal)가 이미 쓰는 용어로 통일했다 — 이전 값은 STEP_ID/STEP_DESC.
export const ADI_CD_STEP_ID_LABEL = 'STEPSEQ';
export const ADI_CD_STEP_DESC_LABEL = 'STEP 설명';

export { ST_CELL_COLOR } from '../../utils/stCellColor';

// ===== Validation System 대상 판정 =====
/** 판정 키워드 — J-layer 행의 pp 값에 포함되면 그 행은 대상 근거가 된다(대소문자 무관) */
export const VALIDATION_KEYWORD = 'plel';

// claude 수정 (2026-11-10): '숫자 확인 필수' 사진 증빙 판정 단어 신설
/** J/O-ayer 행의 pp 값에 이 단어가 포함되면(대소문자 무관, 활성·비활성 무관) NEW MAP 의뢰에서 '숫자 확인 필수' 사진이 필수다 */
export const NUM_CHECK_PP_KEYWORD = 'pppp';
/** detail.num_check 저장값 — PPPP 판정으로 자동 고정된다(사용자가 직접 바꾸지 않는다) */
export const NUM_CHECK_NONE = '해당 없음';
export const NUM_CHECK_APPLIES = '해당 있음';
// claude 수정 (2026-11-10): 기존 문서(이 키들 없이 저장된 문서)는 판정·검증하지 않고 저장 시에도 이 키들을 보내지 않는다
/** '숫자 확인 필수' 저장 키 — 저장본에 num_check 가 없으면 이 기능 도입 전 문서로 본다 */
export const NUM_CHECK_DETAIL_KEYS: readonly string[] = ['num_check', 'num_check_value', 'num_check_images'];
// claude 수정 (2026-11-11): 숫자 입력 → '<기준값> 이상' / '<기준값> 이하' 드롭다운으로 변경 — 기준값 2개·저장 단어·최소 사진 수
/** 기준값 기본값 — .env NUM_CHECK_IMAGE_THRESHOLD / NUM_CHECK_LOWER_THRESHOLD 조회 전·조회 실패 시 사용(백엔드 기본값과 같다) */
export const NUM_CHECK_IMAGE_THRESHOLD_DEFAULT = 13;
export const NUM_CHECK_LOWER_THRESHOLD_DEFAULT = 9;
/** detail.num_check_value 저장값의 단어 — 저장값은 '<기준값> <단어>'(예: '13 이상', '9 이하'), 화면 언어와 무관하게 한글로 저장한다 */
export const NUM_CHECK_OVER = '이상';
export const NUM_CHECK_UNDER = '이하';
/** num_check_value 가 '이상'일 때 첨부해야 하는 최소 사진 수 — 빈 붙여넣기 칸도 이 수만큼 처음부터 보인다 */
export const NUM_CHECK_MIN_IMAGES = 2;
/**
 * detail.validation_system 에 저장되는 값.
 * 판정 키워드가 아예 없는 문서는 판정 자체가 성립하지 않으므로 VS_NA('해당없음')이며,
 * 이때는 E(MASK) 단계도 결재 경로에 포함되지 않는다(백엔드 has_ppid_plel 과 동일 기준).
 */
export const VS_TARGET = 'YES';
export const VS_NONTARGET = 'NO';
export const VS_NA = 'NA';
/** 판정 키워드는 있는데 상신자가 아직 대상/비대상을 고르지 않은 상태.
 *  (2026-08) 예전에는 키워드가 있으면 VS_TARGET 이 자동 선택됐지만, 판정 주체가 상신자 하나이므로
 *  자동 선택을 없애고 이 상태로 시작한다 — validate(3) 이 O-layer 단계 이동을 막는다. */
export const VS_UNSELECTED = '';
/** 판정 키워드를 포함한 pp 셀 배경색 */
export const VALIDATION_CELL_COLOR = '#fff9c4';

// claude 수정 (2026-10-22): 이 문구가 pp 에 든 J-ayer 행은 ID 바코드가 없을 수도 있어 차용이어도 item_id 필수에서 뺀다.
/** pp 에 이 문구 중 하나라도 포함되면(대소문자 무관·부분 일치) 차용 행이어도 item_id(ID) 필수 검사를 건너뛴다 */
export const ITEM_ID_OPTIONAL_PP_KEYWORDS: readonly string[] = ['PPTT'];

// 엑셀식 붙여넣기용 편집 가능 컬럼 순서(표 표시 순서와 동일). No/체크박스/Update(읽기전용) 제외.
export const JAYER_EDITABLE_COLS = ['process_id', 'sp', 'sd', 'layerid', 'pp', 'st', 'new_or_copy', 'product_name', 'step', 'item_id'] as const;
export const OAYER_EDITABLE_COLS = ['process_id', 'sp', 'sd', 'layerid', 'pp', 'st', 'new_or_copy', 'product_name', 'step'] as const;
// 자동채움/병합으로 "불러온" 행에서 읽기전용으로 잠그는 컬럼(수동 추가 행은 편집 허용)
export const LOADED_LOCK_COLS = ['process_id', 'sp', 'sd', 'layerid', 'pp'] as const;
/**
 * bb 행이 J-ayer 행에서 복사해 가는 컬럼(`handleApplyMappings`/`makeBbRowFromMatch` 기준).
 * bb 표의 나머지 값은 외부 데이터에서 오므로, 이 컬럼들이 바뀔 때만 매핑을 다시 잡을 이유가 있다.
 * 불러온 행에서는 셋 다 `LOADED_LOCK_COLS` 로 잠겨 있어 사실상 수동 추가 행에서만 바뀐다.
 */
export const BB_MIRRORED_COLS = ['process_id', 'sp', 'sd'] as const;
export const isBbMirroredCol = (col: string): boolean =>
  (BB_MIRRORED_COLS as readonly string[]).includes(col);
// J/O-layer 표의 col_new_or_copy · col_st 저장값(그대로 DB 에 들어간다).
export const NOC_NEW = '신규';
export const NOC_BORROW = '차용';
export const NOC_REGISTERED = '기등록';
export const NOC_LAYER_DELETE = 'layer삭제';
export const NOC_NOT_PROCEEDING = '미진행';
// claude 수정 (2026-11-16): J/O-ayer '자동 미진행' 키워드 기본값 — 조회 전·조회 실패 시 자동 변경 없음(서버 상신 검증은 그대로 적용)
export const EMPTY_NP_KEYWORDS: LayerNpKeywords = { jayer: { sd: [], pp: [] }, oayer: { sd: [], pp: [] } };
// claude 수정 (2026-11-12): '다음'·'상신' 때 요청 기준이 '차용'으로 자동 변경된 칸의 강조 테두리 색 (J/O-ayer 표 공용)
export const AUTO_BORROW_HIGHLIGHT_COLOR = '#ea580c';
// claude 수정 (2026-11-28): '다음'·'상신' 자동 변경('자동 미진행'·공유 필터·'차용')으로 바뀐 행을 빨간 박스로 잠깐 강조 —
// CSS(global.css .row-auto-change-flash)의 1.5초 애니메이션이 끝난 뒤 클래스를 뗀다.
export const AUTO_CHANGE_FLASH_CLASS = 'row-auto-change-flash';
export const AUTO_CHANGE_FLASH_MS = 1600;
// claude 수정 (2026-12-01): '최신값 다시 불러오기'로 참조 요청서 확정이 풀리면 STEP1 참조 요청서 블록으로 이동해
// 기존 오류 강조(global.css .field-error-flash — 1.5초 빨간 깜빡임)를 준다. 단계 전환 렌더가 끝난 뒤 DOM 을 찾도록 잠깐 늦춘다.
export const REF_DOC_BLOCK_SELECTOR = '[data-tour="ref-doc-merge"]';
export const FIELD_ERROR_FLASH_CLASS = 'field-error-flash';
export const FIELD_ERROR_FLASH_MS = 1600;
// claude 수정 (2026-12-02): 참조 요청서 외 TBV/TLV 비고·상신 모달·ADI CD 대상 입력칸·자동 변경 행에도 같이 쓰므로 공용 이름으로 바꿈
export const ERROR_FLASH_DELAY_MS = 60;
// claude 수정 (2026-12-02): 오류 시 이동할 대상 — 빨간 문구(.form-error)·표 칸(.field-error-target)에 더해, 문구를 숨긴 채
// 테두리만 빨간 입력칸(.form-control.error — 흐름도 칸·목록 밖 제품 이름)도 찾는다. 못 찾으면 맨 위로 올라간다.
export const ERROR_SCROLL_TARGET_SELECTOR = '.form-error, .field-error-target, .form-control.error';
// claude 수정 (2026-12-02): 토스트와 함께 빨간 박스로 깜빡일 블록 이름(data-error-box 값)
export const ERROR_BOX_TBVTLV_NOTE = 'tbvtlv-note';
export const ERROR_BOX_POST_APPROVER = 'post-approver';
export const ERROR_BOX_SALES_AGREER = 'sales-agreer';
export const ERROR_BOX_ADI_CD_TARGET_DRAFT = 'adi-cd-target-draft';
export const errorBoxSelector = (name: string): string => `[data-error-box="${name}"]`;
export const ST_O = 'O';
/** st 의 또 다른 'O 계열' 값 — 표의 선택지는 'O' / 'O (D)' / 'X' 셋뿐이다. */
export const ST_O_D = 'O (D)';
export const ST_X = 'X';

/** st 가 'O 계열'('O' 또는 'O (D)')인가 — Backbone 조합 영역 필수 판정의 근거. */
export const isStO = (st?: string): boolean => {
  const v = (st ?? '').trim();
  return v === ST_O || v === ST_O_D;
};

// new_or_copy가 이 값이면 J↔O 동기화(송신·수신)에서 제외하고 bb 원본 데이터 목록에서도 숨긴다.
export const isNocSpecial = (noc?: string): boolean =>
  noc === NOC_REGISTERED || noc === NOC_LAYER_DELETE || noc === NOC_NOT_PROCEEDING;

/**
 * 이 행이 "비활성"(구 disabled/manuallyDisabled 대체)인가 — st가 'X'인가로만 판정한다.
 * 셀 잠금·bb 매핑 해제·J↔O 동기화 제외·검증 제외·has_ppid_plel 제외 등에 공통으로 쓴다.
 * (구 기능과 달리 회색 표시·표 하단 정렬에는 쓰지 않는다 — Step2/Step3 는 이 값을 참조하지 않는다.)
 */
export const isRowInactive = (st?: string): boolean => (st ?? '').trim() === ST_X;


// ===== Shared Types =====
export type CRegion = 'top' | 'middle' | 'bottom';
// claude 수정 (2026-12-29): 지도 편차에 중간이 추가돼 리전 전체를 도는 곳에서 쓰는 목록(화면 순서)
export const C_REGIONS: readonly CRegion[] = ['top', 'middle', 'bottom'];
/** C가문 '제품 해당 위치'. '' = 미선택(게이트), 'only_*' = 그 리전 하나만 사용. */
export type ProdcScope = DetailFormState['prodc_scope'];
/** 라디오 표시 순서 — 기존 3개 뒤에 ONLY 2개를 이어붙인다. */
export const PRODC_SCOPE_OPTIONS: {
  value: Exclude<ProdcScope, ''>;
  labelKey: 'prodc_top' | 'prodc_middle' | 'prodc_bottom' | 'prodc_only_top' | 'prodc_only_bottom';
}[] = [
  { value: 'top', labelKey: 'prodc_top' },
  { value: 'middle', labelKey: 'prodc_middle' },
  { value: 'bottom', labelKey: 'prodc_bottom' },
  { value: 'only_top', labelKey: 'prodc_only_top' },
  { value: 'only_bottom', labelKey: 'prodc_only_bottom' },
];

/**
 * prodc_scope 가 없는 옛 문서를 저장값으로 역추론한다(편집 로드 백필).
 * 북·남 둘 다 있으면 'top'(북/중/남 셋은 잠금·필수 규칙이 동일해 어느 값이든 동작이 같다),
 * 한쪽만 있으면 그쪽 ONLY 스코프로 본다.
 */
export function inferProdcScope(d: Partial<DetailFormState>): ProdcScope {
  const hasTop = !!(d.prodc_top_line || d.prodc_top_process || d.prodc_top_product);
  const hasBottom = !!(d.prodc_bottom_line || d.prodc_bottom_process || d.prodc_bottom_product);
  if (hasTop && hasBottom) return 'top';
  if (hasTop) return 'only_top';
  if (hasBottom) return 'only_bottom';
  return '';
}

// ===== Row Factories =====
export const genId = () => `${Date.now()}_${Math.random().toString(36).slice(2)}`;

// Backbone 조합 영역 한 항목(bb_entries). React key·매핑 출처 식별을 위해 항목마다 고유 id를 둔다.
export const makeBbEntry = (): { id: string; location: string; product: string; process_id: string } => ({
  id: genId(),
  location: '',
  product: '',
  process_id: '',
});

export const makeRow = (): FlowChartRow => ({
  id: genId(),
  location: '',
  product_name: '',
  process_id: '',
  step_from: '',
  step_to: '',
  step_from_seq: '',
  step_to_seq: '',
});

export const makeJayerRow = (): JayerRow => ({
  id: genId(),
  updated: '',
  sortOrder: Date.now(),
  process_id: '',
  sp: '',
  sd: '',
  pp: '',
  layerid: '',
  st: '',
  new_or_copy: '',
  product_name: '',
  step: '',
  item_id: '',
});

export const makeOayerRow = (): OayerRow => ({
  id: genId(),
  updated: '',
  sortOrder: Date.now(),
  process_id: '',
  sp: '',
  sd: '',
  pp: '',
  layerid: '',
  st: '',
  new_or_copy: '',
  product_name: '',
  step: '',
});

export const makeBbRow = (): BbTableRow => ({
  id: genId(),
  sortOrder: Date.now(),
  disabled: false,
  process_id: '',
  ss: '',
  sd: '',
  bb_process_id: '',
  bb_name: '',
  bb_layer: '',
  bb_ss: '',
  bb_step: '',
  remark: '',
});

export const makeAdiCdStep = (): AdiCdStep => ({
  id: genId(),
  step_id: '',
  step_desc: '',
  unregistered: false,
});

export const makeAdiCdTarget = (): AdiCdTarget => ({
  id: genId(),
  partid_selection: '',
  process_id: '',
});

// ===== Initial States =====
export const INITIAL_DETAIL: DetailFormState = {
  request_purpose: '',
  line: '',
  process_selection: '',
  partid_selection: '',
  customer_name: '',
  // claude 수정 (2026-11-30): 고객/업체명 옆 자유 입력 '모델명' 초기값
  model_name: '',
  customer_requirement: '',
  product_manager: '',
  other_purpose: [],
  source_line: '',
  source_partid: '',
  change_purpose_note: '',
  flow_chart: [makeRow()],
  process_id: '',
  map_type: '',
  map_change: MAP_NO_CHANGE,
  map_value_x: '',
  map_value_y: '',
  map_reason: '',
  // MAP 삭제 전용 이유(RichTextEditor 의 HTML). 수정↔삭제 전환 시에도 값은 유지되고 라벨만 바뀐다.
  // ⚠️ C가문 지도편차 사유인 위 map_reason 과는 완전히 다른 필드다.
  map_change_reason: '',
  // 리전별 지도 편차 기본값은 map_type 에 따라 달라진다(regionMapChangeDefault).
  // 여기 초기값은 map_type 이 아직 비어 있는(=NEW 계열) 상태의 값이다 —
  // CLONE/EXISTING 을 고르는 순간 각 핸들러가 위 함수로 다시 계산해 넣는다.
  // (예외 구역 기본값은 eaDefaultValue — map_type 과 무관하게 only_prodc 만 본다.)
  map_change_top: regionMapChangeDefault(),
  map_value_x_top: '',
  map_value_y_top: '',
  // claude 수정 (2026-12-29): 중간은 사용 여부가 '사용'이 될 때 regionMapChangeDefault 로 바뀐다 — 쓰지 않는 동안은 '변경 없음'
  map_change_middle: MAP_NO_CHANGE,
  map_value_x_middle: '',
  map_value_y_middle: '',
  map_change_bottom: regionMapChangeDefault(),
  map_value_x_bottom: '',
  map_value_y_bottom: '',
  ea_change: EA_NO_CHANGE,
  ea_value: eaDefaultValue(),
  bb_zone: '존재',
  bb_entries: [makeBbEntry()],
  only_prodc: 'No',
  py_apply: '',
  prodc_scope: '',
  prodc_top_line: '',
  prodc_top_process: '',
  prodc_top_product: '',
  prodc_middle_use: '',
  prodc_middle_line: '',
  prodc_middle_process: '',
  prodc_middle_product: '',
  prodc_bottom_line: '',
  prodc_bottom_process: '',
  prodc_bottom_product: '',
  mshot_change: '없음',
  mshot_change_cc: '',
  mshot_image_copy: '',
  mshot_image_copy_top: '',
  mshot_image_copy_bottom: '',
  num_check: NUM_CHECK_NONE,
  num_check_value: '',
  num_check_images: [],
  photo_backside: '미적용',
  eds_backside: '미적용',
  inter: 'NO',
  inter_xs: '미적용',
  inter_ys: '미적용',
  in_apply: '',
  inter_select: '',
  tsv: '미적용',
  rf: '미적용',
  fullchip: '미적용',
  split: '미적용',
  st: '미적용',
  ecc: '미적용',
  labelsideshot: '미적용',
  hpkglabelheight: '미적용',
  final_yn: '',
  final_entries: [],
  partial_shot: '',
  tbvtlv_thickness: '',
  tbvtlv_entries: [],
  notifiers: [],
  validation_system: VS_UNSELECTED,
  merge_ref_doc_id: null,
  merge_ref_doc_label: '',
  // claude 수정 (2026-10-19): 참조 요청서 '있음' 잠금 중에는 신규 문서도 '없음'으로 시작한다
  merge_ref_mode: MERGE_REF_MODE_ENABLED ? 'ref' : 'none',
  merge_applied: false,
  // claude 수정 (2026-10-20): 참조 요청서 '없음' 확정 여부 — 확정해야 J/O st 가 정해지고 다음 단계로 간다
  merge_confirmed: false,
  merge_pairs: [],
  merge_unmatched_before: [],
  merge_unmatched_after: [],
  adi_cd_before: [],
  adi_cd_after: [],
  adi_cd_extra_targets: [],
};

/**
 * StepMap(2단계)이 소유한 모든 DetailFormState 필드를 초기값으로 되돌린 객체.
 * '요청 목적 > ADI CD 변경'처럼 MAP 정보 자체가 필요 없는 목적에서 재사용한다
 * (StepMap 은 렌더되지 않으므로 사용자가 값을 채울 방법이 없다 — 진입 시 한 번만 초기화하면 된다).
 */
export const mapInfoDefaults = (): Partial<DetailFormState> => ({
  source_line: INITIAL_DETAIL.source_line,
  source_partid: INITIAL_DETAIL.source_partid,
  map_type: INITIAL_DETAIL.map_type,
  map_change: INITIAL_DETAIL.map_change,
  map_value_x: INITIAL_DETAIL.map_value_x,
  map_value_y: INITIAL_DETAIL.map_value_y,
  map_reason: INITIAL_DETAIL.map_reason,
  map_change_reason: INITIAL_DETAIL.map_change_reason,
  map_change_top: INITIAL_DETAIL.map_change_top,
  map_value_x_top: INITIAL_DETAIL.map_value_x_top,
  map_value_y_top: INITIAL_DETAIL.map_value_y_top,
  map_change_middle: INITIAL_DETAIL.map_change_middle,
  map_value_x_middle: INITIAL_DETAIL.map_value_x_middle,
  map_value_y_middle: INITIAL_DETAIL.map_value_y_middle,
  map_change_bottom: INITIAL_DETAIL.map_change_bottom,
  map_value_x_bottom: INITIAL_DETAIL.map_value_x_bottom,
  map_value_y_bottom: INITIAL_DETAIL.map_value_y_bottom,
  ea_change: INITIAL_DETAIL.ea_change,
  ea_value: INITIAL_DETAIL.ea_value,
  only_prodc: INITIAL_DETAIL.only_prodc,
  py_apply: INITIAL_DETAIL.py_apply,
  prodc_scope: INITIAL_DETAIL.prodc_scope,
  prodc_top_line: INITIAL_DETAIL.prodc_top_line,
  prodc_top_process: INITIAL_DETAIL.prodc_top_process,
  prodc_top_product: INITIAL_DETAIL.prodc_top_product,
  prodc_middle_use: INITIAL_DETAIL.prodc_middle_use,
  prodc_middle_line: INITIAL_DETAIL.prodc_middle_line,
  prodc_middle_process: INITIAL_DETAIL.prodc_middle_process,
  prodc_middle_product: INITIAL_DETAIL.prodc_middle_product,
  prodc_bottom_line: INITIAL_DETAIL.prodc_bottom_line,
  prodc_bottom_process: INITIAL_DETAIL.prodc_bottom_process,
  prodc_bottom_product: INITIAL_DETAIL.prodc_bottom_product,
  mshot_change: INITIAL_DETAIL.mshot_change,
  mshot_change_cc: INITIAL_DETAIL.mshot_change_cc,
  mshot_image_copy: INITIAL_DETAIL.mshot_image_copy,
  mshot_image_copy_top: INITIAL_DETAIL.mshot_image_copy_top,
  mshot_image_copy_bottom: INITIAL_DETAIL.mshot_image_copy_bottom,
  // claude 수정 (2026-11-10): '숫자 확인 필수'(해당 여부·숫자·사진)도 MAP 정보(StepMap 소유) 필드 — 백엔드 MAP_INFO_FIELDS 와 같이 둔다
  num_check: INITIAL_DETAIL.num_check,
  num_check_value: INITIAL_DETAIL.num_check_value,
  num_check_images: [],
  photo_backside: INITIAL_DETAIL.photo_backside,
  eds_backside: INITIAL_DETAIL.eds_backside,
  inter: INITIAL_DETAIL.inter,
  inter_xs: INITIAL_DETAIL.inter_xs,
  inter_ys: INITIAL_DETAIL.inter_ys,
  in_apply: INITIAL_DETAIL.in_apply,
  inter_select: INITIAL_DETAIL.inter_select,
  tsv: INITIAL_DETAIL.tsv,
  rf: INITIAL_DETAIL.rf,
  fullchip: INITIAL_DETAIL.fullchip,
  split: INITIAL_DETAIL.split,
  st: INITIAL_DETAIL.st,
  ecc: INITIAL_DETAIL.ecc,
  labelsideshot: INITIAL_DETAIL.labelsideshot,
  hpkglabelheight: INITIAL_DETAIL.hpkglabelheight,
  final_yn: INITIAL_DETAIL.final_yn,
  final_entries: INITIAL_DETAIL.final_entries,
});

// claude 수정 (2026-10-27): CLONE/EXISTING 잠금 항목이 실제로 기본값인지 판정 — 상세 보기·export 가
// 무조건 "없음"으로 가리지 않고, 기본값일 때만 "없음"·아니면 저장값을 보여주도록(오류로 들어간 값 노출)
// 이 판정 함수들을 쓴다. 3번(inter)·Map Option 은 저장값 그대로가 이미 "기본값이면 없음"이라 호출부에서 판정한다.
const isBlankValue = (v: unknown): boolean => typeof v !== 'string' || v.trim() === '';
/** C가문 중판 사용 여부(prodc_middle_use)의 저장값 */
export const PRODC_MIDDLE_USED = '사용';
export const PRODC_MIDDLE_UNUSED = '미사용';

// claude 수정 (2026-12-29): 중간 지도 편차 추가 — 상세 보기·내보내기가 중간 줄을 보여줄지 함께 쓰는 판정
/** 중간 지도 편차 줄을 보여줄 문서인가 — 중간을 쓰거나, 쓰지 않는데 값이 남아 있을 때(도입 전 의뢰서는 키가 없어 false). */
export const hasMiddleMapValue = (d: Partial<DetailFormState>): boolean =>
  !isBlankValue(d.map_change_middle)
  && (d.prodc_middle_use === PRODC_MIDDLE_USED || d.map_change_middle !== MAP_NO_CHANGE
    || ![d.map_value_x_middle, d.map_value_y_middle].every(isBlankValue));

// claude 수정 (2026-12-29): C가문 판정에 중간 값 추가
/** 지도 편차가 기본값인가 — 화면과 같이 C가문이면 북/중간/남 리전 값, 아니면 일반 값을 본다. 빈 선택값은 '변경 없음'으로 본다. */
export const isLockedMapDefault = (d: Partial<DetailFormState>): boolean => {
  const isNoChange = (v?: string): boolean => isBlankValue(v) || v === MAP_NO_CHANGE;
  if (d.only_prodc === 'Yes') {
    return isNoChange(d.map_change_top) && isNoChange(d.map_change_middle) && isNoChange(d.map_change_bottom)
      && [d.map_value_x_top, d.map_value_y_top, d.map_value_x_middle, d.map_value_y_middle,
        d.map_value_x_bottom, d.map_value_y_bottom, d.map_reason].every(isBlankValue);
  }
  return isNoChange(d.map_change) && [d.map_value_x, d.map_value_y, d.map_reason].every(isBlankValue);
};

/** 예외 구역이 기본값인가 — '변경 없음'이고 값이 비었거나 C가문 기준 기본값(300/500)과 숫자로 같다. */
export const isLockedEaDefault = (d: Partial<DetailFormState>): boolean =>
  (isBlankValue(d.ea_change) || d.ea_change === EA_NO_CHANGE)
  && (isBlankValue(d.ea_value) || isEaDefaultValue(d.ea_value, d.only_prodc));

/** X표시가 기본값인가 — '없음'이고 붙여넣은 이미지가 하나도 없다. */
export const isLockedMshotDefault = (d: Partial<DetailFormState>): boolean =>
  (isBlankValue(d.mshot_change) || d.mshot_change === INITIAL_DETAIL.mshot_change)
  && [d.mshot_image_copy, d.mshot_image_copy_top, d.mshot_image_copy_bottom].every(isBlankValue);

/** C가문 세부 정보(제품 위치·상/중/하판)가 기본값인가 — 전부 비어 있다(중판 사용 여부는 빈 값·'미사용'). */
export const isLockedProdcDetailDefault = (d: Partial<DetailFormState>): boolean =>
  [d.prodc_scope, d.prodc_top_line, d.prodc_top_process, d.prodc_top_product,
    d.prodc_middle_line, d.prodc_middle_process, d.prodc_middle_product,
    d.prodc_bottom_line, d.prodc_bottom_process, d.prodc_bottom_product].every(isBlankValue)
  && (isBlankValue(d.prodc_middle_use) || d.prodc_middle_use === PRODC_MIDDLE_UNUSED);

export const INITIAL_FORM: CreateDocumentInput = {
  title: '',
  requester_name: '',
  requester_email: '',
  requester_department: '',
  product_name: '',
  production_date: null,
  reference_materials: '',
  additional_notes: '',
};

export const DETAIL_REQUIRED: (keyof DetailFormState)[] = [
  'request_purpose',
  'line',
  'process_selection',
  'partid_selection',
  'process_id',
];

// claude 수정 (2026-10-20): 검증 오류 키 → 그 입력칸이 있는 단계. 현재 단계에 고칠 오류가 없으면 이 단계로 보낸다.
// 위에서부터 차례로 맞춰 본다(jayer_mapping 이 jayer_ 접두어보다 먼저). 어디에도 맞지 않으면 ERROR_KEY_DEFAULT_STEP.
export const ERROR_KEY_STEPS: { step: number; keys: string[]; prefixes: string[] }[] = [
  { step: 5, keys: ['jayer_mapping'], prefixes: [] },
  { step: 1, keys: [...DETAIL_REQUIRED, 'bb_entries'], prefixes: ['flow_step_', 'merge_', 'adi_cd_'] },
  { step: 3, keys: ['validation_system'], prefixes: ['jayer_'] },
  { step: 4, keys: ['partial_shot'], prefixes: ['oayer_'] },
];
export const ERROR_KEY_DEFAULT_STEP = 2;

// claude 수정 (2026-10-20): 참조 요청서 변경전/변경후 표 아래에 문구로 보여 줄 오류 키 — 표 칸에 표시되지 않는 오류들이다
// (PP 판정 불가·구분 불일치·J/O 표 대조 오류는 해당 칸에 빨간 테두리로 표시된다).
export const MERGE_PANEL_ERROR_KEYS = [
  'merge_unmatched_after',
  'merge_pairs',
  'merge_pairs_blank',
  'merge_confirm',
  'merge_noc_conflict',
] as const;

// ===== 전체 가이드(투어) 샘플 시드 =====
// /request?embed=tour 진입 시, 위저드 각 단계를 "값이 채워진" 상태로 보여주기 위한 샘플 데이터.
export const makeTourDetail = (): DetailFormState => ({
  ...INITIAL_DETAIL,
  request_purpose: '신규',
  line: '라인1',
  process_selection: 'RECIPE_A',
  partid_selection: 'PART_1000',
  process_id: 'PROC_X1',
  customer_name: '샘플 고객사',
  // claude 수정 (2026-11-30): 투어에서도 새 '모델명' 칸·칩이 채워져 보이도록 샘플 값 추가
  model_name: '샘플 모델',
  customer_requirement: '신규 라인 제품 소개 지도 제작 요청',
  product_manager: '샘플 담당자',
  map_type: 'NEW',
  // BB 자동채움/매핑 데모용 — 외부 데이터 탭 2개와 1:1로 대응한다.
  bb_entries: [
    { ...makeBbEntry(), product: 'BB제품1', process_id: 'BB_R1' },
    { ...makeBbEntry(), product: 'BB제품2', process_id: 'BB_R2' },
  ],
});

// J-ayer 행의 Layer 값 — BB 자동채움이 실제로 매칭되도록 외부 데이터 layerid와 맞춘다.
export const TOUR_JAYER_LAYERS = ['10', '20', '30', '40', '50'];

// Validation System 시연용 — 판정 키워드(plel)를 가진 행이 있어야 '해당없음'으로 잠기지 않고
// 상신자가 대상/비대상을 직접 고르는 화면(2026-08 필수 선택)을 보여줄 수 있다.
export const TOUR_JAYER_VS_ROW_INDEX = 2;

export const makeTourJayerRows = (): JayerRow[] =>
  TOUR_JAYER_LAYERS.map((layer, i) => ({
    ...makeJayerRow(),
    sortOrder: i,
    process_id: 'PROC_X1',
    sp: `SP0${i + 1}`,
    sd: `SD0${i + 1}`,
    pp: i === TOUR_JAYER_VS_ROW_INDEX ? `PP0${i + 1}_${VALIDATION_KEYWORD}` : `PP0${i + 1}`,
    layerid: layer,
    st: 'O',
    new_or_copy: '신규',
    product_name: '',
    step: '',
    item_id: '',
  }));

export const makeTourOayerRows = (): OayerRow[] => [
  { ...makeOayerRow(), sortOrder: 0, process_id: 'PROC_X1', sp: 'SP01', sd: 'SD01', pp: 'PP01', layerid: 'L01', st: 'ST1', new_or_copy: '신규', product_name: '샘플제품A', step: '10' },
  { ...makeOayerRow(), sortOrder: 1, process_id: 'PROC_X1', sp: 'SP02', sd: 'SD02', pp: 'PP02', layerid: 'L02', st: 'ST1', new_or_copy: '신규', product_name: '샘플제품A', step: '20' },
  // TBV/TLV는 O-ayer에 TBV/TLV 항목이 있어야 '정보' 탭에 노출된다 — 데모용 시드 1행.
  { ...makeOayerRow(), sortOrder: 2, process_id: 'PROC_X1', sp: 'SP03', sd: 'TBV', pp: 'PP03', layerid: 'L03', st: 'ST1', new_or_copy: '신규', product_name: '샘플제품A', step: '30' },
];

export const makeTourBbRows = (): BbTableRow[] => [
  { ...makeBbRow(), process_id: 'PROC_X1', ss: 'SP01', sd: 'SD01', bb_process_id: 'BB_R1', bb_name: 'BB제품1', bb_layer: '10', bb_ss: '110', bb_step: 'BB제품1 STEP', remark: '' },
  { ...makeBbRow(), process_id: 'PROC_X1', ss: 'SP02', sd: 'SD02', bb_process_id: 'BB_R1', bb_name: 'BB제품1', bb_layer: '20', bb_ss: '120', bb_step: 'BB제품1 STEP', remark: '' },
];

// BB 자동채움·매핑 데모용 외부 데이터 (PhotoStepOption[][]) — 탭은 bb_entries와 1:1 대응.
// 탭1(BB제품1)은 Layer 10/20/30, 탭2(BB제품2)는 Layer 40/50을 담당한다.
export const makeTourBbExternalData = () => [
  [
    { processid: 'BB_R1', stepseq: '110', descript: 'BB제품1 STEP', layerid: '10' },
    { processid: 'BB_R1', stepseq: '120', descript: 'BB제품1 STEP', layerid: '20' },
    { processid: 'BB_R1', stepseq: '130', descript: 'BB제품1 STEP', layerid: '30' },
  ],
  [
    { processid: 'BB_R2', stepseq: '240', descript: 'BB제품2 STEP', layerid: '40' },
    { processid: 'BB_R2', stepseq: '250', descript: 'BB제품2 STEP', layerid: '50' },
  ],
];

// J-ayer 데모에서 채워 넣을 샘플 값
// ADI CD 변경 시연용 — 변경전 1행을 '미등록'(새로 생기는 STEP)으로 둬 행 단위 미등록 표기를 보여준다.
export const makeTourAdiCdBefore = (): AdiCdStep[] => [
  { ...makeAdiCdStep(), step_id: 'STEP_1000', step_desc: 'ADI CD 변경전 STEP' },
  { ...makeAdiCdStep(), step_id: '', step_desc: '', unregistered: true },
];

export const makeTourAdiCdAfter = (): AdiCdStep[] => [
  { ...makeAdiCdStep(), step_id: 'STEP_1000', step_desc: 'ADI CD 변경후 STEP' },
  { ...makeAdiCdStep(), step_id: 'STEP_2000', step_desc: '신규 추가 STEP' },
];

// 참조 요청서 Merge 블록을 여는 기타 목적 — 시연에서만 쓰는 대표값.
export const TOUR_MERGE_PURPOSE = 'Layer 추가/삭제';

export const TOUR_JAYER_PRODUCT = '샘플제품A';
export const TOUR_JAYER_STEPS = ['10', '20', '30', '40', '50'];
export const TOUR_JAYER_ITEMS = ['ITEM_1', 'ITEM_2', 'ITEM_3', 'ITEM_4', 'ITEM_5'];
