/**
 * claude 수정 (2026-12-07): P팀용 '공정' 탭 신설 회귀 테스트.
 * - 모든 역할에 '기타' 탭 바로 앞에 '공정' 탭이 보인다(B안: 전원 노출)
 * - 결재 경로 탭 번호가 결재 현황 투어(ApprovalPage TOUR_PAGE_IDX.route = 8)와 맞는다
 * - 공정 탭에 export·'모든 이력 확인' 버튼과 '없음' 문구가 있다
 * - 전체 export 캡처(captureAllScreenshots)가 공정 탭도 캡처해 process 로 돌려준다
 */
import React, { createRef, useState } from 'react';
import { render, act, fireEvent, screen } from '@testing-library/react';
import html2canvas from 'html2canvas';
import i18n from '../i18n';
import PagedDetailView, { PagedDetailViewHandle } from './PagedDetailView';
import { RequestDocument, UserRole } from '../types';
import { ExportAllScreenshots } from '../utils/detailExport';

jest.mock('html2canvas', () => jest.fn());

/** ApprovalPage 의 TOUR_PAGE_IDX.route 와 같아야 한다(투어가 결재 경로 탭을 연다). */
const TOUR_ROUTE_PAGE_IDX = 8;
const TAB_BAR_SELECTOR = '[data-tour="detail-tabs"]';

const doc = {
  id: 1, title: 'process-tab-doc', requester_name: '이의뢰', requester_email: 'req@company.com',
  requester_department: 'dept', product_name: 'PROD-1', reference_materials: '',
  additional_notes: JSON.stringify({ detail: { request_purpose: '신규', map_type: 'NEW', only_prodc: 'No' }, history: [] }),
  status: 'under_review', production_date: null, created_at: '2026-12-07T00:00:00Z',
  updated_at: '2026-12-07T00:00:00Z', submitted_at: '2026-12-07T00:00:00Z', approval_steps: [],
} as unknown as RequestDocument;

let currentPageIdx = -1;

const Harness = React.forwardRef<PagedDetailViewHandle, { role: UserRole; startIdx?: number }>(({ role, startIdx = 0 }, ref) => {
  const [pageIdx, setPageIdx] = useState(startIdx);
  currentPageIdx = pageIdx;
  return <PagedDetailView ref={ref} doc={doc} role={role} pageIdx={pageIdx} setPageIdx={setPageIdx} />;
});
Harness.displayName = 'Harness';

const tabLabels = (container: HTMLElement): string[] =>
  Array.from(container.querySelectorAll(`${TAB_BAR_SELECTOR} > button`)).map((b) => b.textContent ?? '');

beforeEach(async () => { await i18n.changeLanguage('ko'); });

describe("상세 보기 — '공정' 탭", () => {
  it.each<UserRole>(['TE_P', 'MASTER', 'PL', 'TE_J'])('%s 역할에도 기타 탭 바로 앞에 공정 탭이 보인다', (role) => {
    const { container } = render(<Harness role={role} />);
    const labels = tabLabels(container);
    const processIdx = labels.indexOf(i18n.t('request.section_process'));
    expect(processIdx).toBeGreaterThan(0);
    expect(labels[processIdx + 1]).toBe(i18n.t('request.section_etc'));
    expect(labels.indexOf(i18n.t('approval.tab_route'))).toBe(TOUR_ROUTE_PAGE_IDX);
  });

  it("공정 탭을 누르면 export·'모든 이력 확인' 버튼과 '없음' 문구가 보인다", () => {
    const { container } = render(<Harness role="TE_P" />);
    const processTab = Array.from(container.querySelectorAll(`${TAB_BAR_SELECTOR} > button`))
      .find((b) => b.textContent === i18n.t('request.section_process')) as HTMLElement;
    fireEvent.click(processTab);
    expect(screen.getByText(`📊 ${i18n.t('request.export_btn')}`)).toBeTruthy();
    expect(screen.getByText(`🕘 ${i18n.t('request.all_history_btn')}`)).toBeTruthy();
    expect(screen.getByText(i18n.t('request.value_none'))).toBeTruthy();
  });

  it('전체 export 캡처가 공정 탭도 캡처하고 원래 탭으로 돌아온다', async () => {
    const capturedTexts: string[] = [];
    (html2canvas as jest.Mock).mockImplementation(async (el: HTMLElement) => {
      capturedTexts.push(el.textContent ?? '');
      return { width: 1, height: 1, toBlob: (cb: (b: Blob | null) => void) => cb(null) };
    });
    const ref = createRef<PagedDetailViewHandle>();
    render(<Harness ref={ref} role="TE_P" startIdx={2} />);

    let shots: ExportAllScreenshots | undefined;
    await act(async () => { shots = await ref.current?.captureAllScreenshots(); });

    expect(capturedTexts.some((txt) => txt.startsWith(i18n.t('request.section_process')))).toBe(true);
    expect(shots).toHaveProperty('process');
    expect(currentPageIdx).toBe(2);
  });
});
