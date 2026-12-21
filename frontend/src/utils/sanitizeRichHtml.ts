// claude 수정 (2026-11-20): 저장형 XSS(B-26) 방어 — RichTextEditor 로 저장된 HTML 을 렌더 직전에
// 에디터와 같은 Tiptap(ProseMirror) 스키마로 재파싱해, 스키마에 없는 태그·속성(script, on*, iframe,
// javascript: 링크, 임의 style 속성 등)을 제거한다. 신규 의존성 없이 에디터가 만들 수 있는 것만 남긴다.
import { elementFromString, generateHTML, getSchema } from '@tiptap/core';
import { DOMParser as ProseMirrorDOMParser, type Schema } from '@tiptap/pm/model';
import { RICH_TEXT_PARSE_OPTIONS, RICH_TEXT_SCHEMA_EXTENSIONS } from '../components/richTextExtensions';

// claude 수정 (2026-12-18): generateJSON 은 파싱 옵션을 받지 않아 여러 칸 공백이 한 칸으로 합쳐졌다(N-4) —
// 같은 스키마로 직접 파싱하며 에디터와 같은 RICH_TEXT_PARSE_OPTIONS(공백 유지)를 준다. 스키마는 한 번만 만든다.
let cachedSchema: Schema | null = null;
const richTextSchema = (): Schema => {
  if (!cachedSchema) cachedSchema = getSchema(RICH_TEXT_SCHEMA_EXTENSIONS);
  return cachedSchema;
};

/**
 * dangerouslySetInnerHTML 에 넣기 전에 반드시 거친다.
 * 파싱에 실패하면 원문을 내보내지 않고 빈 문자열을 반환한다(fail-closed).
 */
export const sanitizeRichHtml = (html: string | null | undefined): string => {
  if (!html) return '';
  try {
    const doc = ProseMirrorDOMParser.fromSchema(richTextSchema()).parse(elementFromString(html), RICH_TEXT_PARSE_OPTIONS);
    return generateHTML(doc.toJSON(), RICH_TEXT_SCHEMA_EXTENSIONS);
  } catch {
    return '';
  }
};
