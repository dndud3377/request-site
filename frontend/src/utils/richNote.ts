// claude 수정 (2026-12-18): 특이사항·변경 요청 목적(change_purpose_note)을 RichTextEditor(이미지 첨부)로 바꾸면서
// 옛 일반 글 저장분과 새 HTML 저장분을 함께 다루는 도우미를 추가했다.

/** RichTextEditor 가 만든 HTML 은 항상 블록 태그로 시작한다 — 이것으로 옛 일반 글과 구분한다. */
const RICH_HTML_START_RE = /^\s*<(p|h[1-6]|ul|ol|table|blockquote|pre|img|div|hr)[\s>/]/i;
const IMG_TAG_RE = /<img\b/i;
const HTML_TAG_RE = /<[^>]*>/g;
const NBSP_RE = /&nbsp;/g;
/** 빈 줄 문단 — RichTextEditor 의 저장 형식(toStoredHtml)과 같은 모양 */
const EMPTY_PARAGRAPH_HTML = '<p><br></p>';

/** 편집기 getHTML() 과 같은 이스케이프(&, <, >) — 따옴표는 글자 그대로 둔다 */
const HTML_ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;' };

/** 저장값이 RichTextEditor 가 만든 HTML 인가 (아니면 도입 전 일반 글) */
export const isRichHtml = (value: string | null | undefined): boolean => !!value && RICH_HTML_START_RE.test(value);

/** 옛 일반 글을 줄바꿈을 지킨 문단 HTML 로 바꾼다 — 편집기에 넣을 때만 쓰며 저장값은 바꾸지 않는다. */
export const plainTextToRichHtml = (text: string | null | undefined): string => {
  if (!text) return '';
  return text
    .split(/\r?\n/)
    .map((line) => (line ? `<p>${line.replace(/[&<>]/g, (c) => HTML_ESCAPES[c])}</p>` : EMPTY_PARAGRAPH_HTML))
    .join('');
};

/** 편집기에 넣을 값 — HTML 은 그대로, 옛 일반 글은 문단 HTML 로 */
export const toRichEditorValue = (value: string | null | undefined): string =>
  (isRichHtml(value) ? (value as string) : plainTextToRichHtml(value));

/**
 * 실제 내용(글자 또는 이미지)이 있는가.
 * RichTextEditor 는 내용을 다 지워도 '<p><br></p>' 같은 빈 태그를 남기므로 태그를 걷어내고 판정한다.
 */
export const hasRichNoteContent = (value: string | null | undefined): boolean => {
  if (!value) return false;
  if (!isRichHtml(value)) return !!value.trim();
  if (IMG_TAG_RE.test(value)) return true;
  return !!value.replace(HTML_TAG_RE, '').replace(NBSP_RE, ' ').trim();
};

/** 이력 비교·엑셀용 일반 글 — HTML 은 서식을 뺀 글자(문단은 줄바꿈), 옛 일반 글은 그대로 */
export const richNoteToText = (value: string | null | undefined): string => {
  if (!value) return '';
  if (!isRichHtml(value)) return value.trim();
  const normalized = value.replace(/<br\s*\/?>/gi, '\n').replace(/<\/p>/gi, '\n');
  return (new DOMParser().parseFromString(normalized, 'text/html').body.textContent ?? '').replace(/\n{3,}/g, '\n\n').trim();
};
