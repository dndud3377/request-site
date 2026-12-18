// claude 수정 (2026-11-20): RichTextEditor 의 문서 스키마(extension 목록)를 분리 — 에디터와
// 렌더 시 HTML 정화(utils/sanitizeRichHtml)가 같은 화이트리스트를 쓰도록 한 곳에서 정의한다(B-26).
import { Node as TiptapNode, mergeAttributes, Extensions } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import Image from '@tiptap/extension-image';
import { TextStyle, Color, FontSize, BackgroundColor, FontFamily } from '@tiptap/extension-text-style';
import TextAlign from '@tiptap/extension-text-align';
import { TableKit } from '@tiptap/extension-table';
import Mention from '@tiptap/extension-mention';
import { OrderedList } from '@tiptap/extension-list';

// 가이드 동영상용 커스텀 노드 — <video controls> 로 렌더링
const Video = TiptapNode.create({
  name: 'video',
  group: 'block',
  atom: true,
  draggable: true,
  addAttributes() {
    return { src: { default: null } };
  },
  parseHTML() {
    return [{ tag: 'video' }];
  },
  renderHTML({ HTMLAttributes }) {
    return [
      'video',
      mergeAttributes(HTMLAttributes, {
        controls: 'controls',
        style: 'max-width:100%;border-radius:8px;',
      }),
    ];
  },
});

// claude 수정 (2026-11-23): VOC @멘션 노드를 스키마에 등록 — <span data-type="mention" data-id=".." data-label="..">
// 가 렌더 정화(sanitizeRichHtml)에서 지워지지 않게 한다. '@' 추천 목록은 여기서 끄고, 쓰는 화면(VOC)만
// RichTextEditor 의 mentionSuggestion 으로 켠다(공지·가이드 등 다른 에디터는 그대로).
export const MENTION_HTML_ATTRIBUTES = { class: 'mention' };
export const SchemaMention = Mention.configure({
  HTMLAttributes: MENTION_HTML_ATTRIBUTES,
  suggestion: { allow: () => false },
});

// claude 수정 (2026-12-18): 줄 맨 앞 "1. " 입력이 번호 목록으로 자동 변환되지 않게 입력 규칙만 끈다(사용자 결정).
// 노드 이름·HTML 형식은 StarterKit 의 orderedList 그대로라 저장된 <ol> 과 렌더 정화는 영향 없고, 툴바 '1. 목록' 버튼은 그대로 동작한다.
const OrderedListWithoutInputRule = OrderedList.extend({
  addInputRules() {
    return [];
  },
});

/**
 * 저장 HTML 의 스키마를 정하는 extension 목록. 여기 등록된 노드·마크·속성만 저장·렌더된다.
 * 에디터 전용 동작(Placeholder 등)은 넣지 않는다 — 스키마에 영향이 없고 렌더 정화에는 불필요하다.
 */
export const RICH_TEXT_SCHEMA_EXTENSIONS: Extensions = [
  StarterKit.configure({ orderedList: false }),
  OrderedListWithoutInputRule,
  TableKit.configure({ table: { resizable: false } }),
  Image.configure({ inline: false, allowBase64: false }),
  Video,
  TextStyle,
  Color,
  FontSize,
  BackgroundColor,
  FontFamily,
  TextAlign.configure({ types: ['heading', 'paragraph'] }),
  SchemaMention,
];
