/**
 * 상세보기 — 특이사항·변경 요청 목적(change_purpose_note) 표시.
 *
 * (2026-12-18) 작성 화면이 RichTextEditor 가 되어 캡처 이미지를 넣을 수 있다.
 * HTML 은 정화 후 이미지까지 렌더하고, 빈 태그만 있으면 숨기며, 옛 일반 글은 글자 그대로 보여준다.
 */
import React, { useState } from 'react';
import { render, screen } from '@testing-library/react';
import PagedDetailView from './PagedDetailView';
import i18n from '../i18n';
import { RequestDocument } from '../types';

const LABEL = i18n.t('request.change_purpose_note');
const IMG_SRC = '/media/mshot_images/mshot_abc.png';

const makeDoc = (note: string): RequestDocument => ({
  id: 1,
  title: 'purpose-note-doc',
  requester_name: '이의뢰',
  requester_email: 'req@company.com',
  requester_department: 'dept',
  product_name: 'PROD-1',
  reference_materials: '',
  additional_notes: JSON.stringify({ detail: { request_purpose: '신규', change_purpose_note: note } }),
  status: 'under_review',
  production_date: null,
  created_at: '2026-12-18T00:00:00Z',
  updated_at: '2026-12-18T00:00:00Z',
  submitted_at: '2026-12-18T00:00:00Z',
  approval_steps: [],
});

const Harness: React.FC<{ doc: RequestDocument }> = ({ doc }) => {
  const [pageIdx, setPageIdx] = useState(0);
  return <PagedDetailView doc={doc} role="PL" pageIdx={pageIdx} setPageIdx={setPageIdx} />;
};

const noteChip = (): HTMLElement => screen.getByText(LABEL).parentElement as HTMLElement;

describe('상세보기 — 특이사항 이미지 표시', () => {
  it('HTML 특이사항은 글과 캡처 이미지를 함께 렌더한다', () => {
    const { container } = render(<Harness doc={makeDoc(`<p>캡처 참고</p><img src="${IMG_SRC}">`)} />);
    const chip = noteChip();
    expect(chip.textContent).toContain('캡처 참고');
    expect(chip.textContent).not.toContain('<p>');
    const img = container.querySelector(`img[src="${IMG_SRC}"]`);
    expect(img).not.toBeNull();
    expect(chip.contains(img)).toBe(true);
  });

  it('스키마에 없는 태그(script)·이벤트 속성은 걸러낸다', () => {
    const { container } = render(<Harness doc={makeDoc(`<p>메모</p><img src="${IMG_SRC}" onerror="alert(1)"><script>alert(2)</script>`)} />);
    expect(container.querySelector('script')).toBeNull();
    expect(container.querySelector('[onerror]')).toBeNull();
  });

  it('빈 태그만 있으면 특이사항 칩을 보여주지 않는다', () => {
    render(<Harness doc={makeDoc('<p><br></p>')} />);
    expect(screen.queryByText(LABEL)).toBeNull();
  });

  it('옛 일반 글은 줄바꿈 그대로 글자로 보여준다', () => {
    render(<Harness doc={makeDoc('첫 줄\n둘째 줄 A<B')} />);
    expect(noteChip().textContent).toContain('첫 줄\n둘째 줄 A<B');
  });
});
