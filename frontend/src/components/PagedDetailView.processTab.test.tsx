/**
 * claude 수정 (2026-12-07): P팀용 '공정' 탭 신설 회귀 테스트.
 * - 모든 역할에 '기타' 탭 바로 앞에 '공정' 탭이 보인다(B안: 전원 노출)
 * - 결재 경로 탭 번호가 결재 현황 투어(ApprovalPage TOUR_PAGE_IDX.route = 8)와 맞는다
 * - 공정 탭에 export·'모든 이력 확인' 버튼과 '없음' 문구가 있다
 * - 전체 export 캡처(captureAllScreenshots)가 공정 탭도 캡처해 process 로 돌려준다
 * claude 수정 (2026-12-07): 공정 탭 적용된 Map Option — '없음' 자리에 적용된 Map Option(현재 회차 기록·적용된 번호만 태그·0개면 없음·대기/해당 없음/행 없음)과
 *   '모든 이력 확인'의 회차별 적용된 Map Option 비교를 확인한다.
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

const baseDoc = {
  id: 1, title: 'process-tab-doc', requester_name: '이의뢰', requester_email: 'req@company.com',
  requester_department: 'dept', product_name: 'PROD-1', reference_materials: '',
  additional_notes: JSON.stringify({ detail: { request_purpose: '신규', map_type: 'NEW', only_prodc: 'No' }, history: [] }),
  status: 'under_review', production_date: null, created_at: '2026-12-07T00:00:00Z',
  updated_at: '2026-12-07T00:00:00Z', submitted_at: '2026-12-07T00:00:00Z', approval_steps: [],
} as unknown as RequestDocument;

let currentPageIdx = -1;

const Harness = React.forwardRef<PagedDetailViewHandle, { role: UserRole; startIdx?: number; doc?: RequestDocument }>(({ role, startIdx = 0, doc = baseDoc }, ref) => {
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

  it("공정 탭을 누르면 export·'모든 이력 확인' 버튼과 적용된 Map Option(기록 전이면 대기 문구)이 보인다", () => {
    const { container } = render(<Harness role="TE_P" />);
    openProcessTab(container);
    expect(screen.getByText(`📊 ${i18n.t('request.export_btn')}`)).toBeTruthy();
    expect(screen.getByText(`🕘 ${i18n.t('request.all_history_btn')}`)).toBeTruthy();
    expect(screen.getByText(i18n.t('request.applied_map_option_title'))).toBeTruthy();
    expect(screen.getByText(i18n.t('request.applied_map_option_pending'))).toBeTruthy();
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

// ===== 공정 탭 적용된 Map Option =====
// claude 수정 (2026-12-08): AAA8 원본(선택) 추가 — 생략하면 AAA8 이 없던 이전 기록과 같다
const snap = (options: number[], status = 'matched', aaa5 = 'XYZ|12', aaa8?: string) => ({
  status, aaa5, ...(aaa8 === undefined ? {} : { aaa8 }), options, partid: 'PROD-1_01', captured_at: '2026-12-07T01:00:00Z',
});
const withAppliedMapOption = (over: Record<string, unknown>, purpose = '신규'): RequestDocument => ({
  ...baseDoc,
  additional_notes: JSON.stringify({ detail: { request_purpose: purpose, map_type: 'CLONE', only_prodc: 'No' }, history: [] }),
  ...over,
} as unknown as RequestDocument);

function openProcessTab(container: HTMLElement): void {
  const processTab = Array.from(container.querySelectorAll(`${TAB_BAR_SELECTOR} > button`))
    .find((b) => b.textContent === i18n.t('request.section_process')) as HTMLElement;
  fireEvent.click(processTab);
}
/** 화면에 그려진 적용된 Map Option 번호 — 적용되지 않은 번호는 그리지 않는다 */
const shownOptions = (container: HTMLElement): string[] =>
  Array.from(container.querySelectorAll('[data-applied-map-option]')).map((el) => el.getAttribute('data-applied-map-option') ?? '');
const appliedBox = (container: HTMLElement): string =>
  container.querySelector('[data-testid="process-applied-map-option"]')?.textContent ?? '';
/** 공정 탭 안내 문구('<번호들> 옵션의 적용 여부를 보여줍니다') */
const scopeText = (container: HTMLElement): string =>
  container.querySelector('[data-testid="process-applied-map-option-scope"]')?.textContent ?? '';

describe("상세 보기 — '공정' 탭 적용된 Map Option", () => {
  it('현재 회차 기록이 있으면 적용된 번호만 태그로 보이고, 적용되지 않은 번호는 그리지 않는다', () => {
    const doc = withAppliedMapOption({ approval_steps: [{ agent: 'P', round: 1 }], applied_map_option_snapshots: { 1: snap([3, 9]) } });
    const { container } = render(<Harness role="TE_P" doc={doc} />);
    openProcessTab(container);
    expect(shownOptions(container)).toEqual(['3', '9']);
    expect(appliedBox(container)).toContain('3번');
    expect(appliedBox(container)).not.toContain('1번');
    expect(appliedBox(container)).not.toContain(i18n.t('request.value_none'));
  });

  // claude 수정 (2026-12-09): 기록 시각·AAA5·AAA8 원본 줄 삭제 + 지금 등록된 번호 안내 문구(모든 상태에서 표시) 검증으로 교체
  it('기록 시각·AAA5·AAA8 원본은 보이지 않는다', () => {
    const doc = withAppliedMapOption({ approval_steps: [{ agent: 'P', round: 1 }], applied_map_option_snapshots: { 1: snap([3, 9], 'matched', 'XYZ|12', '03') } });
    const { container } = render(<Harness role="TE_P" doc={doc} />);
    openProcessTab(container);
    expect(shownOptions(container)).toEqual(['3', '9']);
    expect(appliedBox(container)).not.toContain('AAA5');
    expect(appliedBox(container)).not.toContain('AAA8');
    expect(appliedBox(container)).not.toContain('XYZ');
  });

  it('기록은 있지만 매칭된 번호가 없으면 MAP 정보 탭처럼 없음', () => {
    const doc = withAppliedMapOption({ approval_steps: [{ agent: 'P', round: 1 }], applied_map_option_snapshots: { 1: snap([]) } });
    const { container } = render(<Harness role="TE_P" doc={doc} />);
    openProcessTab(container);
    expect(shownOptions(container)).toEqual([]);
    expect(appliedBox(container)).toContain(i18n.t('request.value_none'));
  });

  it('현재 회차(가장 큰 결재 회차)의 기록이 아직 없으면 지난 회차 기록이 있어도 대기 문구', () => {
    const doc = withAppliedMapOption({ approval_steps: [{ agent: 'P', round: 1 }, { agent: 'PL', round: 2 }], applied_map_option_snapshots: { 1: snap([3]) } });
    const { container } = render(<Harness role="TE_P" doc={doc} />);
    openProcessTab(container);
    expect(shownOptions(container)).toEqual([]);
    expect(screen.getByText(i18n.t('request.applied_map_option_pending'))).toBeTruthy();
  });

  it('3구역 진입 시 행이 없었으면 MAP 정보 없음, 번호 버튼은 그리지 않는다', () => {
    const doc = withAppliedMapOption({ approval_steps: [{ agent: 'P', round: 1 }], applied_map_option_snapshots: { 1: snap([], 'no_entry', '') } });
    const { container } = render(<Harness role="TE_P" doc={doc} />);
    openProcessTab(container);
    expect(container.querySelectorAll('[data-applied-map-option]')).toHaveLength(0);
    expect(screen.getByText(i18n.t('request.applied_map_option_no_entry'))).toBeTruthy();
  });

  it.each(['MAP 삭제', 'ADI CD 변경'])('%s 문서는 해당 없음', (purpose) => {
    const { container } = render(<Harness role="TE_P" doc={withAppliedMapOption({}, purpose)} />);
    openProcessTab(container);
    expect(screen.getByText(i18n.t('request.applied_map_option_not_applicable'))).toBeTruthy();
  });

  it.each<[string, Record<string, unknown>, string]>([
    ['기록 있음', { approval_steps: [{ agent: 'P', round: 1 }], applied_map_option_snapshots: { 1: snap([3]) } }, '신규'],
    ['대기', { approval_steps: [{ agent: 'P', round: 1 }] }, '신규'],
    ['MAP 정보 없음', { approval_steps: [{ agent: 'P', round: 1 }], applied_map_option_snapshots: { 1: snap([], 'no_entry', '') } }, '신규'],
    ['해당 없음', {}, 'MAP 삭제'],
  ])('안내 문구는 상태와 관계없이 지금 등록된 번호를 나열한다 (%s)', (_label, over, purpose) => {
    const doc = withAppliedMapOption({ ...over, applied_map_option_registered: [9, 4, 6] }, purpose);
    const { container } = render(<Harness role="TE_P" doc={doc} />);
    openProcessTab(container);
    expect(scopeText(container)).toBe(i18n.t('request.applied_map_option_scope', { options: '4번, 6번, 9번' }));
  });

  it.each([undefined, []])('등록된 번호가 없으면 등록되지 않았다는 안내 (%p)', (registered) => {
    const doc = withAppliedMapOption({ approval_steps: [{ agent: 'P', round: 1 }], applied_map_option_registered: registered });
    const { container } = render(<Harness role="TE_P" doc={doc} />);
    openProcessTab(container);
    expect(scopeText(container)).toBe(i18n.t('request.applied_map_option_scope_empty'));
  });

  it("'모든 이력 확인'은 기록이 있는 회차끼리 적용된 Map Option 을 비교한다", () => {
    const doc = withAppliedMapOption({
      approval_steps: [{ agent: 'P', round: 1 }, { agent: 'P', round: 2 }],
      applied_map_option_snapshots: { 2: snap([1, 3]), 1: snap([3]) },
    });
    const { container } = render(<Harness role="TE_P" doc={doc} />);
    openProcessTab(container);
    fireEvent.click(screen.getByText(`🕘 ${i18n.t('request.all_history_btn')}`));
    const modalText = document.body.textContent ?? '';
    expect(modalText).toContain(i18n.t('request.round_submit_label', { n: 1 }));
    expect(modalText).toContain(i18n.t('request.round_submit_label', { n: 2 }));
    expect(modalText).toContain('3번');
    expect(modalText).toContain('1번, 3번');
  });
});
