/**
 * claude 수정 (2026-11-28): 홈 '나의 의뢰 현황' — 제품 담당자가 홈에서 바로 수정·재상신/수정 후 재상신/수정 후 재개.
 * claude 수정 (2026-12-07): 홈이 결재 현황(ApprovalPage 홈 모드)과 같은 표·상세 창을 쓰게 되어 getHomeEditActions 판정 테스트를
 *   화면 테스트로 옮겼다. 노출 조건은 결재 현황과 같다(can_edit·withdraw_request·status / can_requester_resubmit / can_resume).
 *
 * 누르면 /request 편집 화면으로 editDocId 를 들고 이동한다.
 */
import React from 'react';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Routes, Route, useLocation } from 'react-router-dom';
import HomePage from './HomePage';
import i18n from '../i18n';
import { documentsAPI } from '../api/client';
import { RequestDocument } from '../types';

// documentsAPI 외 나머지 API(공지·통계·사용자 등)는 모두 빈 목록으로 응답한다(ApprovalPage.searchKeep.test.tsx 와 같은 방식).
jest.mock('../api/client', () => {
  const emptyResponse = () => Promise.resolve(Object.assign([], { data: [] }));
  const genericApi = new Proxy({}, { get: () => emptyResponse });
  const docsApi = { list: jest.fn(), get: jest.fn() };
  return new Proxy({}, {
    get: (_target, name) => {
      if (name === '__esModule') return true;
      if (name === 'documentsAPI') return docsApi;
      return genericApi;
    },
  });
});

// currentUser 는 렌더마다 같은 객체여야 한다 — 새 객체면 목록 로드 effect 가 반복된다.
jest.mock('../contexts/AuthContext', () => {
  const auth = {
    currentUser: { id: 1, username: 'pl@company.com', name: '피엘', role: 'PL', department: 'PL팀', email: 'pl@company.com' },
  };
  return { useAuth: () => auth };
});

jest.mock('../components/Toast', () => ({ useToast: () => jest.fn() }));

// 연간 차트는 이 테스트와 무관하다.
jest.mock('../components/AnnualDesignRuleChart', () => () => null);

const mockedDocs = documentsAPI as unknown as { list: jest.Mock; get: jest.Mock };

const makeDoc = (id: number, combo: string, patch: Partial<RequestDocument>): RequestDocument => ({
  id,
  title: `${combo}-title`,
  requester_name: '피엘',
  requester_loginid: 'pl@company.com',
  requester_email: 'pl@company.com',
  requester_department: 'PL팀',
  product_name: combo,
  reference_materials: '',
  additional_notes: JSON.stringify({ detail: { request_purpose: '신규', process_selection: combo } }),
  status: 'under_review',
  production_date: null,
  created_at: '2026-11-27T00:00:00Z',
  updated_at: '2026-11-27T00:00:00Z',
  submitted_at: `2026-11-27T00:00:0${id}Z`,
  approval_steps: [],
  ...patch,
});

const rejectedDoc = makeDoc(1, 'REJ-PROC', { status: 'rejected', can_edit: true });
const rejectedWithdrawDoc = makeDoc(2, 'WDR-PROC', {
  status: 'rejected',
  can_edit: true,
  withdraw_request: { id: 9 } as RequestDocument['withdraw_request'],
});
const plStageDoc = makeDoc(3, 'PLS-PROC', { status: 'under_review', can_edit: true, can_requester_resubmit: true });
const pausedDoc = makeDoc(4, 'PAU-PROC', { status: 'pause', can_edit: true, can_resume: true });
const otherDoc = makeDoc(5, 'OTH-PROC', { status: 'under_review', can_edit: false });
const ALL_DOCS = [rejectedDoc, rejectedWithdrawDoc, plStageDoc, pausedDoc, otherDoc];

/** /request 로 이동했을 때 넘어온 editDocId 를 보여주는 자리 */
function RequestProbe(): React.ReactElement {
  const location = useLocation();
  const state = location.state as { editDocId?: number } | null;
  return <div data-testid="request-probe">{String(state?.editDocId)}</div>;
}

const renderHome = () => render(
  <MemoryRouter initialEntries={['/']}>
    <Routes>
      <Route path="/" element={<HomePage />} />
      <Route path="/request" element={<RequestProbe />} />
    </Routes>
  </MemoryRouter>,
);

/** 제품 칸 버튼(조합법 텍스트)이 있는 표 행 */
const rowOf = (combo: string): HTMLElement => {
  const row = screen.getByText(combo).closest('tr');
  if (!row) throw new Error(`row not found: ${combo}`);
  return row;
};

const EDIT_KEYS = ['approval.edit_resubmit', 'approval.requester_resubmit', 'approval.resume_edit'] as const;

/** 행·모달 안에 있는 수정 계열 버튼 이름 목록 */
const editButtonsIn = (el: HTMLElement): string[] =>
  EDIT_KEYS.filter((key) => within(el).queryByRole('button', { name: i18n.t(key) }) !== null);

describe('HomePage 나의 의뢰 현황 — 수정 계열 버튼', () => {
  beforeAll(async () => {
    await i18n.changeLanguage('ko');
  });

  beforeEach(() => {
    mockedDocs.list.mockImplementation(() => Promise.resolve({ data: ALL_DOCS }));
    mockedDocs.get.mockImplementation((id: number) => Promise.resolve({
      data: ALL_DOCS.find((d) => d.id === id),
    }));
  });

  test('표 행마다 조건에 맞는 버튼만 보인다', async () => {
    renderHome();
    await screen.findByText('REJ-PROC');

    expect(editButtonsIn(rowOf('REJ-PROC'))).toEqual(['approval.edit_resubmit']);
    // 진행 중 문서는 [수정·재상신] 없이 [수정 후 재상신] 만
    expect(editButtonsIn(rowOf('PLS-PROC'))).toEqual(['approval.requester_resubmit']);
    expect(editButtonsIn(rowOf('PAU-PROC'))).toEqual(['approval.resume_edit']);
    // 철회 요청 확인 대기 중인 반려 문서는 수정·재상신을 숨긴다(서버도 400)
    expect(editButtonsIn(rowOf('WDR-PROC'))).toEqual([]);
    expect(editButtonsIn(rowOf('OTH-PROC'))).toEqual([]);
  });

  test('표 행 [수정·재상신] → /request 로 editDocId 를 들고 이동', async () => {
    renderHome();
    await screen.findByText('REJ-PROC');
    fireEvent.click(within(rowOf('REJ-PROC')).getByRole('button', { name: i18n.t('approval.edit_resubmit') }));
    expect((await screen.findByTestId('request-probe')).textContent).toBe(String(rejectedDoc.id));
  });

  test('상세 모달 footer [▶ 수정] → 모달 닫고 /request 로 이동', async () => {
    renderHome();
    fireEvent.click(await screen.findByText('PAU-PROC'));
    const modalTitle = await screen.findByText(pausedDoc.title);
    const modal = modalTitle.closest('.modal');
    if (!(modal instanceof HTMLElement)) throw new Error('modal not found');
    fireEvent.click(within(modal).getByRole('button', { name: i18n.t('approval.resume_edit') }));
    await waitFor(() => expect(screen.getByTestId('request-probe').textContent).toBe(String(pausedDoc.id)));
  });

  test('상세 모달 — 권한 없는 문서는 수정 계열 버튼이 없다', async () => {
    renderHome();
    fireEvent.click(await screen.findByText('OTH-PROC'));
    const modalTitle = await screen.findByText(otherDoc.title);
    const modal = modalTitle.closest('.modal');
    if (!(modal instanceof HTMLElement)) throw new Error('modal not found');
    expect(editButtonsIn(modal)).toEqual([]);
  });
});
