// claude 수정 (2026-11-20): RichTextEditor 의 문서 스키마(extension 목록)를 분리 — 에디터와
// 렌더 시 HTML 정화(utils/sanitizeRichHtml)가 같은 화이트리스트를 쓰도록 한 곳에서 정의한다(B-26).
import { Node as TiptapNode, Extension, mergeAttributes, Extensions } from '@tiptap/core';
import type { ParseOptions } from '@tiptap/pm/model';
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

// claude 수정 (2026-12-18): 저장 HTML 을 다시 읽을 때(렌더 정화·에디터 불러오기) 여러 칸 공백·줄 앞 공백이
// 한 칸으로 합쳐지지 않게 한다(N-4). true = 공백 유지·줄바꿈 문자는 공백 1칸(블록 사이 공백만 있는 글자는 무시).
export const RICH_TEXT_PARSE_OPTIONS: ParseOptions = { preserveWhitespace: true };

// claude 수정 (2026-12-18): Tab/Shift+Tab 문단 들여쓰기(N-2, 사용자 결정) — 문단·제목에 indent 단계를 저장하고
// margin-left(단계 × INDENT_STEP_EM)로 그린다. 목록 안은 기존 하위 목록(ListItem), 표 안은 기존 다음 칸(Table)이
// 먼저 처리하도록 우선순위를 낮췄고, 처리하지 못한 Tab 도 소비해 포커스가 편집기 밖으로 나가지 않게 한다.
export const INDENT_STEP_EM = 2;
export const INDENT_MAX_LEVEL = 8;
const INDENT_NODE_TYPES = ['paragraph', 'heading'];
const INDENT_KEYMAP_PRIORITY = 50;
const INDENT_STYLE_RE = /^([\d.]+)em$/;

const clampIndent = (level: number): number => Math.min(INDENT_MAX_LEVEL, Math.max(0, level));

const Indent = Extension.create({
  name: 'indent',
  priority: INDENT_KEYMAP_PRIORITY,
  addGlobalAttributes() {
    return [
      {
        types: INDENT_NODE_TYPES,
        attributes: {
          indent: {
            default: 0,
            parseHTML: (element: HTMLElement) => {
              const match = INDENT_STYLE_RE.exec(element.style.marginLeft);
              return match ? clampIndent(Math.round(parseFloat(match[1]) / INDENT_STEP_EM)) : 0;
            },
            renderHTML: (attributes: Record<string, unknown>) => {
              const level = Number(attributes.indent) || 0;
              return level > 0 ? { style: `margin-left: ${level * INDENT_STEP_EM}em` } : {};
            },
          },
        },
      },
    ];
  },
  addKeyboardShortcuts() {
    const changeIndent = (delta: number) => () => {
      if (this.editor.isActive('listItem') || this.editor.isActive('table')) return true;
      return this.editor.commands.command(({ tr }) => {
        const { from, to } = tr.selection;
        tr.doc.nodesBetween(from, to, (node, pos) => {
          if (!INDENT_NODE_TYPES.includes(node.type.name)) return true;
          const current = Number(node.attrs.indent) || 0;
          const next = clampIndent(current + delta);
          if (next !== current) tr.setNodeMarkup(pos, undefined, { ...node.attrs, indent: next });
          return false;
        });
        return true;
      });
    };
    return {
      Tab: changeIndent(1),
      'Shift-Tab': changeIndent(-1),
    };
  },
});

// claude 수정 (2026-12-18): 줄 맨 앞 Backspace 로 들여쓰기 한 단계 내어쓰기(사용자 결정 — Enter 로 이어받은 들여쓰기를
// 지우는 방법). 기본 Backspace(윗줄과 합치기)보다 먼저 돌도록 우선순위를 높였고, 들여쓰기가 없거나 줄 맨 앞이 아니거나
// 목록 안(하위 목록 해제·입력 규칙 되돌리기)이면 처리하지 않아 기존 동작 그대로다.
const INDENT_BACKSPACE_PRIORITY = 110;

const IndentBackspace = Extension.create({
  name: 'indentBackspace',
  priority: INDENT_BACKSPACE_PRIORITY,
  addKeyboardShortcuts() {
    return {
      Backspace: () => {
        const { empty, $from } = this.editor.state.selection;
        if (!empty || $from.parentOffset !== 0 || this.editor.isActive('listItem')) return false;
        const node = $from.parent;
        const current = Number(node.attrs.indent) || 0;
        if (!INDENT_NODE_TYPES.includes(node.type.name) || current <= 0) return false;
        return this.editor.commands.command(({ tr }) => {
          tr.setNodeMarkup($from.before(), undefined, { ...node.attrs, indent: current - 1 });
          return true;
        });
      },
    };
  },
});

/**
 * 저장 HTML 의 스키마를 정하는 extension 목록. 여기 등록된 노드·마크·속성만 저장·렌더된다.
 * 에디터 전용 동작(Placeholder 등)은 넣지 않는다 — 스키마에 영향이 없고 렌더 정화에는 불필요하다.
 */
export const RICH_TEXT_SCHEMA_EXTENSIONS: Extensions = [
  // claude 수정 (2026-12-18): 편집 중 링크 클릭이 새 탭을 열지 않게 한다(N-3). 보기 화면의 링크는 그대로 새 탭으로 열린다.
  StarterKit.configure({ orderedList: false, link: { openOnClick: false } }),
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
  Indent,
  IndentBackspace,
];
