/**
 * 특이사항·변경 요청 목적(change_purpose_note) 도우미 — 옛 일반 글 저장분과 RichTextEditor HTML 저장분 공존.
 */
import { isRichHtml, plainTextToRichHtml, toRichEditorValue, hasRichNoteContent, richNoteToText } from './richNote';

describe('richNote — 특이사항 일반 글/HTML 공존', () => {
  it('편집기 HTML 과 옛 일반 글을 구분한다', () => {
    expect(isRichHtml('<p>메모</p>')).toBe(true);
    expect(isRichHtml('<img src="/media/a.png">')).toBe(true);
    expect(isRichHtml('A<B 조건 확인')).toBe(false);
    expect(isRichHtml('일반 메모')).toBe(false);
    expect(isRichHtml('')).toBe(false);
  });

  it('옛 일반 글은 줄바꿈을 지켜 문단 HTML 로 바꾸고 꺾쇠·& 를 이스케이프한다', () => {
    expect(plainTextToRichHtml('첫 줄\n\nA<B & C')).toBe('<p>첫 줄</p><p><br></p><p>A&lt;B &amp; C</p>');
    expect(toRichEditorValue('<p>그대로</p>')).toBe('<p>그대로</p>');
    expect(toRichEditorValue('')).toBe('');
  });

  it('빈 태그만 있으면 내용 없음, 이미지만 있어도 내용 있음', () => {
    expect(hasRichNoteContent('<p><br></p>')).toBe(false);
    expect(hasRichNoteContent('<p>&nbsp;</p>')).toBe(false);
    expect(hasRichNoteContent('<p></p><img src="/media/mshot_images/a.png">')).toBe(true);
    expect(hasRichNoteContent('<p>메모</p>')).toBe(true);
    expect(hasRichNoteContent('   ')).toBe(false);
    expect(hasRichNoteContent('일반 메모')).toBe(true);
    expect(hasRichNoteContent(undefined)).toBe(false);
  });

  it('이력·엑셀용 글자는 서식을 빼고 문단을 줄바꿈으로, 옛 일반 글은 그대로', () => {
    expect(richNoteToText('<p><strong>첫</strong> 줄</p><p>둘째 줄</p>')).toBe('첫 줄\n둘째 줄');
    expect(richNoteToText('<p>캡처</p><img src="/media/a.png">')).toBe('캡처');
    expect(richNoteToText('A<B 조건')).toBe('A<B 조건');
    expect(richNoteToText('')).toBe('');
  });
});
