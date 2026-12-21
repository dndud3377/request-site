// claude 수정 (2026-12-18): 워드에서 복사한 번호·글머리 목록을 실제 목록(<ol>/<ul>)으로 바꾼다(N-8).
// 워드는 목록을 `<p style="mso-list:l0 level1 lfo1">` 문단 + 번호 글자 span(`mso-list:Ignore`)으로 내보내
// 그대로 붙여넣으면 '1.' 글자와 7pt 공백 서식이 남은 일반 문단이 된다. 붙여넣기 HTML 을 에디터가 읽기 전에 바꾼다.

const WORD_LIST_MARKER = 'mso-list';
const WORD_LIST_STYLE_RE = /mso-list\s*:\s*(l\d+)\s+level(\d+)/i;
const WORD_LIST_IGNORE_RE = /mso-list\s*:\s*ignore/i;
// '1.' '1)' '(1)' 'a.' 'iv.' 'A)' 처럼 숫자·영문 번호면 번호 목록, 그 외(·, o, §, ▪ 등)는 글머리 목록
const ORDERED_MARKER_RE = /^\(?[0-9a-zA-Z]{1,4}[.)]/;

type ListTag = 'ol' | 'ul';

interface WordListItem {
  paragraph: HTMLElement;
  listId: string;
  level: number;
  tag: ListTag;
}

/** 문단이 워드 목록 항목이면 정보를 돌려주고, 번호 글자 span 은 문단에서 제거한다. */
const readWordListItem = (paragraph: HTMLElement): WordListItem | null => {
  const match = WORD_LIST_STYLE_RE.exec(paragraph.getAttribute('style') || '');
  if (!match) return null;
  const markerSpan = Array.from(paragraph.querySelectorAll('span')).find((span) =>
    WORD_LIST_IGNORE_RE.test(span.getAttribute('style') || ''),
  );
  const markerText = (markerSpan?.textContent || '').replace(/\s+/g, '');
  markerSpan?.remove();
  return {
    paragraph,
    listId: match[1].toLowerCase(),
    level: Math.max(1, parseInt(match[2], 10)),
    tag: ORDERED_MARKER_RE.test(markerText) ? 'ol' : 'ul',
  };
};

/** 두 문단 사이에 공백 글자 말고 다른 것이 없으면 같은 목록으로 이어 붙인다. */
const isAdjacent = (prev: HTMLElement, next: HTMLElement): boolean => {
  let node = prev.nextSibling;
  while (node && node !== next) {
    if (node.nodeType !== Node.TEXT_NODE || (node.textContent || '').trim() !== '') return false;
    node = node.nextSibling;
  }
  return node === next;
};

/** 연속된 워드 목록 문단 한 묶음을 단계(level)에 맞춘 중첩 목록으로 만든다. */
const buildList = (doc: Document, items: WordListItem[]): HTMLElement => {
  const root = doc.createElement(items[0].tag);
  const stack: HTMLElement[] = [root];
  items.forEach((item) => {
    while (stack.length > item.level) stack.pop();
    while (stack.length < item.level) {
      const parentList = stack[stack.length - 1];
      let lastItem = parentList.lastElementChild as HTMLElement | null;
      if (!lastItem) {
        lastItem = doc.createElement('li');
        parentList.appendChild(lastItem);
      }
      const subList = doc.createElement(item.tag);
      lastItem.appendChild(subList);
      stack.push(subList);
    }
    const li = doc.createElement('li');
    const p = doc.createElement('p');
    while (item.paragraph.firstChild) p.appendChild(item.paragraph.firstChild);
    li.appendChild(p);
    stack[stack.length - 1].appendChild(li);
  });
  return root;
};

/**
 * 붙여넣기 HTML 안의 워드 목록 문단을 <ol>/<ul> 로 바꾼다. 워드 목록이 없으면 받은 문자열을 그대로 돌려준다.
 * RichTextEditor 의 editorProps.transformPastedHTML 로 쓴다.
 */
export const convertWordListsInHtml = (html: string): string => {
  if (!html.includes(WORD_LIST_MARKER)) return html;
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const items = Array.from(doc.body.querySelectorAll('p'))
    .map((p) => readWordListItem(p as HTMLElement))
    .filter((item): item is WordListItem => item !== null);
  if (items.length === 0) return html;

  const groups: WordListItem[][] = [];
  items.forEach((item, idx) => {
    const prev = items[idx - 1];
    const continues = prev && prev.listId === item.listId && isAdjacent(prev.paragraph, item.paragraph);
    if (continues) groups[groups.length - 1].push(item);
    else groups.push([item]);
  });

  groups.forEach((group) => {
    const list = buildList(doc, group);
    group[0].paragraph.before(list);
    group.forEach((item) => item.paragraph.remove());
  });
  return doc.body.innerHTML;
};
