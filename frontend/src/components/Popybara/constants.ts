// claude 수정 (2026-12-10): 포피바라 상수 — 전역 표시(화면 키)·드래그 값을 더하고, 칸 따라가기용 값(넓은 화면 기준·머리 기준점·오류 칸 찾기 지연)은 뺐다

/** 숨김 여부를 기억하는 localStorage 키(브라우저별). 값이 '1' 이면 숨김. */
export const POPYBARA_HIDDEN_STORAGE_KEY = 'popybara_hidden';
export const POPYBARA_HIDDEN_VALUE = '1';

// claude 수정 (2026-12-11): 홈 첫 인사를 하루 한 번만 하려고 인사한 날짜를 사용자별로 기억한다
/** 홈 인사를 한 날짜(YYYY-MM-DD, 브라우저 기준 날짜)를 기억하는 localStorage 키 앞부분. 뒤에 사용자 id 를 붙인다. */
export const POPYBARA_GREETED_STORAGE_KEY_PREFIX = 'popybara_greeted_';

// claude 수정 (2026-12-11): 홈 첫 인사 때 포피바라가 나타날 기준점 — 홈의 '제품 소개 지도' 제목 바로 오른쪽
/** 홈 제목 글자(span)에 다는 data-popy-anchor 값. */
export const POPYBARA_HOME_ANCHOR = 'home-title';
export const POPYBARA_HOME_ANCHOR_SELECTOR = `[data-popy-anchor="${POPYBARA_HOME_ANCHOR}"]`;
/** 홈 제목 오른쪽 끝과 포피바라 사이 간격. */
export const POPYBARA_HOME_ANCHOR_GAP_PX = 24;

/** 결재 경로 미리보기 재계산 지연(입력이 멈춘 뒤). */
export const ROUTE_PREVIEW_DEBOUNCE_MS = 500;
/** 말풍선 '입력 중' 점 표시 시간. */
export const TYPING_DELAY_MS = 350;
/** 웃는 표정을 유지하는 시간. */
export const CHEER_DURATION_MS = 1600;
// claude 수정 (2026-12-11): X 에이전트 분석 결과 확인 간격(분석 중 표시의 경과 초도 이때 갱신)
/** X 에이전트 작업 결과를 확인하는 간격. */
export const POPYBARA_JOB_POLL_MS = 2000;
export const MS_PER_SECOND = 1000;

// claude 수정 (2026-12-11): 답을 오래 기다리면 사과 안내를 띄운다
/** 질문한 뒤 이만큼 지나도 답이 없으면 '오래 걸려서 죄송해요' 안내를 띄운다. */
export const POPYBARA_SLOW_NOTICE_MS = 10000;

// claude 수정 (2026-12-11): 채팅창 크기 조절 — 기본 크기(global.css .popy-buddy 폭·.popy-msgs 최대 높이와 같은 값)가 가장 작은 크기
/** 채팅창(위젯 전체) 기본 폭이자 가장 작은 폭. */
export const POPYBARA_MIN_WIDTH_PX = 380;
/** 대화 영역 기본 최대 높이(px)·화면 높이 비율 — 둘 중 작은 값이 가장 작은 높이. */
export const POPYBARA_MIN_MSGS_HEIGHT_PX = 360;
export const POPYBARA_MIN_MSGS_HEIGHT_VH_RATIO = 0.44;
/** 키운 채팅창 크기를 기억하는 localStorage 키(브라우저별, JSON {width, height}). */
export const POPYBARA_SIZE_STORAGE_KEY = 'popybara_size';

/** 이만큼 넘게 끌어야 드래그로 본다(그보다 짧으면 클릭 — 말풍선 펼치기). */
export const DRAG_THRESHOLD_PX = 4;
/** 옮긴 포피바라가 화면 가장자리에서 떨어지는 최소 간격. */
export const VIEWPORT_MARGIN_PX = 8;

// claude 수정 (2026-12-13): 화면별 인사말(page_intro_*)을 없애 화면 키는 질문 API 의 화면 이름(nav.<키>)에만 쓴다
/** 질문 API 에 보내는 화면 이름(nav.<키>)의 키. */
export const POPYBARA_PAGE_KEYS = [
  'home', 'request', 'approval', 'change_status', 'history', 'voc', 'permissions', 'guide', 'address_book',
] as const;
export type PopybaraPageKey = (typeof POPYBARA_PAGE_KEYS)[number];

/** 경로 → 화면 키. 목록에 없는 경로는 홈으로 본다. */
export const POPYBARA_PAGE_BY_PATH: Record<string, PopybaraPageKey> = {
  '/': 'home',
  '/request': 'request',
  '/approval': 'approval',
  '/change-status': 'change_status',
  '/history': 'history',
  '/voc': 'voc',
  '/permissions': 'permissions',
  '/guide': 'guide',
  '/address-book': 'address_book',
};
export const POPYBARA_DEFAULT_PAGE: PopybaraPageKey = 'home';

/** 기능 가이드가 없는 글 가이드를 열 때 이동하는 가이드 페이지 경로. */
export const GUIDE_PAGE_PATH = '/guide';

/** 결재 경로 미리보기에 쓰이는 의뢰 상세 필드 — 이 값이 바뀔 때만 다시 계산한다. */
export const ROUTE_PREVIEW_DETAIL_FIELDS = [
  'request_purpose',
  'other_purpose',
  'map_type',
  'ea_change',
  'ea_value',
  'only_prodc',
] as const;

export type PopybaraMood = 'idle' | 'happy' | 'warn' | 'think' | 'look';
export type PopybaraTone = 'info' | 'ok' | 'warn' | 'err' | 'me' | 'event';

// claude 수정 (2026-12-13): 상신 전 검토·[#번호] 이동
/**
 * 의뢰서 화면에서 검토를 맡기는 문장 — '검토'(+ '좀') 뒤에 해 줘·부탁·맡겨·봐 줘·요청·시작 같은 부탁 말이 오면 검토로 본다.
 * '검토자'·'검토중' 같은 말은 걸리지 않는다.
 */
export const POPYBARA_REVIEW_REQUEST_PATTERN = /검토\s*(?:좀\s*)?(?:해\s*(?:줘|주|봐|볼)|부탁|맡|봐\s*(?:줘|주)|요청|시작)/;
/** 답에서 의뢰서 칸·행을 가리키는 [#번호]. 첫 묶음이 번호다. */
export const POPYBARA_TARGET_REF_PATTERN = /\[#(\d+)\]/;
