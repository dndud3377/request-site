// claude 수정 (2026-12-18): 워드 번호·글머리 목록 붙여넣기 → 실제 목록 변환(N-8) 고정
import { convertWordListsInHtml } from './wordListPaste';

const wordItem = (marker: string, text: string, list = 'l0', level = 1, cls = 'MsoListParagraph'): string =>
  `<p class=${cls} style='margin-left:20.0pt;mso-list:${list} level${level} lfo1'>`
  + `<![if !supportLists]><span style='mso-list:Ignore'>${marker}<span style='font:7.0pt "Times New Roman"'>&nbsp;&nbsp;&nbsp; </span></span><![endif]>`
  + `${text}<o:p></o:p></p>`;

const toDom = (html: string): HTMLDivElement => {
  const div = document.createElement('div');
  div.innerHTML = html;
  return div;
};

describe('convertWordListsInHtml', () => {
  it('워드 번호 목록이 <ol><li><p> 로 바뀌고 번호 글자·7pt 공백 서식은 사라진다', () => {
    const dom = toDom(convertWordListsInHtml(wordItem('1.', '하나') + '\n' + wordItem('2.', '둘')));
    const items = Array.from(dom.querySelectorAll('ol > li > p'));
    expect(items.map((p) => p.textContent)).toEqual(['하나', '둘']);
    expect(dom.innerHTML).not.toContain('7.0pt');
    expect(dom.innerHTML).not.toContain('mso-list');
  });

  it('번호가 아닌 표식(·, o, §)은 글머리 목록 <ul> 이 된다', () => {
    const dom = toDom(convertWordListsInHtml(wordItem('·', '가') + wordItem('·', '나')));
    expect(dom.querySelectorAll('ul > li').length).toBe(2);
    expect(dom.querySelector('ol')).toBeNull();
  });

  it('level2 항목은 바로 앞 항목 안의 하위 목록이 된다', () => {
    const dom = toDom(convertWordListsInHtml(wordItem('1.', '상위') + wordItem('a.', '하위', 'l0', 2) + wordItem('2.', '다음')));
    const top = dom.querySelector('ol') as HTMLElement;
    expect(Array.from(top.children).map((li) => li.querySelector(':scope > p')?.textContent)).toEqual(['상위', '다음']);
    expect(top.querySelector(':scope > li > ol > li > p')?.textContent).toBe('하위');
  });

  it('중간에 일반 문단이 있으면 목록이 둘로 나뉘고 일반 문단은 그대로 남는다', () => {
    const dom = toDom(convertWordListsInHtml(wordItem('1.', 'a') + '<p class=MsoNormal>본문</p>' + wordItem('1.', 'b')));
    expect(dom.querySelectorAll('ol').length).toBe(2);
    expect(Array.from(dom.children).map((el) => el.tagName)).toEqual(['OL', 'P', 'OL']);
  });

  it('워드 목록이 없는 HTML 은 그대로 돌려준다', () => {
    const html = '<p>일반 <b>글</b></p><ol><li>웹 목록</li></ol>';
    expect(convertWordListsInHtml(html)).toBe(html);
  });
});
