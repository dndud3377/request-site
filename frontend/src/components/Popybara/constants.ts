// claude 수정 (2026-12-10): 포피바라(의뢰서 작성 도우미) 상수 — 매직 스트링·숫자를 한곳에 모은다

/** 숨김 여부를 기억하는 localStorage 키(브라우저별). 값이 '1' 이면 숨김. */
export const POPYBARA_HIDDEN_STORAGE_KEY = 'popybara_hidden';
export const POPYBARA_HIDDEN_VALUE = '1';

/** 결재 경로 미리보기 재계산 지연(입력이 멈춘 뒤). */
export const ROUTE_PREVIEW_DEBOUNCE_MS = 500;
/** 말풍선 '입력 중' 점 표시 시간. */
export const TYPING_DELAY_MS = 350;
/** 오류 칸을 찾기 전 기다리는 시간 — 의뢰서 화면의 scrollToFirstError(60ms 지연)가 끝난 뒤에 찾는다. */
export const ERROR_TARGET_LOOKUP_DELAY_MS = 150;
/** 웃는 표정을 유지하는 시간. */
export const CHEER_DURATION_MS = 1600;
/** 자유 질문 답변에 싣는 가이드 글 수와 미리보기 글자 수. */
export const GUIDE_ANSWER_LIMIT = 3;
export const GUIDE_SNIPPET_LENGTH = 120;

/** 캐릭터가 오른쪽 기둥에 서는 넓은 화면 기준(이보다 좁으면 오른쪽 아래에 떠 있다). */
export const POPYBARA_WIDE_QUERY = '(min-width: 1280px)';
/** 캐릭터 머리 기준점 — 가리키는 칸의 세로 중앙에 캐릭터의 이 높이를 맞춘다. */
export const CHARACTER_ANCHOR_PX = 48;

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
