/**
 * claude 수정 (2026-12-07): 홈 '나의 의뢰 현황'과 결재 현황의 표·버튼·결재 액션이 같은지.
 *
 * 홈은 ApprovalPage 를 홈 모드(variant="home")로 그대로 쓴다. 같은 문서라면 두 화면의 표 행
 * (보이는 글자·버튼)이 완전히 같아야 하고, 홈에서도 그룹 지정·철회·철회 요청 취소와
 * 상세 창의 합의/반려 같은 결재 액션을 바로 쓸 수 있어야 한다.
 */
import React from 'react';
import { render, screen, fireEvent, within, cleanup } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import HomePage from './HomePage';
import ApprovalPage from './ApprovalPage';
import i18n from '../i18n';
import { documentsAPI } from '../api/client';
import { RequestDocument, ApprovalStepFrontend } from '../types';

// documentsAPI 외 나머지 API(공지·통계·사용자·그룹 등)는 모두 빈 목록으로 응답한다.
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
jest.mock('../components/AnnualDesignRuleChart', () => () => null);

const mockedDocs = documentsAPI as unknown as { list: jest.Mock; get: jest.Mock };

const ME = 'pl@company.com';

const makeDoc = (id: number, combo: string, patch: Partial<RequestDocument>): RequestDocument => ({
  id,
  title: `${combo}-title`,
  requester_name: '피엘',
  requester_loginid: ME,
  requester_email: ME,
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

// 진행 중 내 문서 — 그룹 지정·철회
const withdrawableDoc = makeDoc(1, 'WDB-PROC', { can_withdraw: true });
// 내가 철회 요청한 문서 — 철회 요청 취소 + 철회 요청중 칩
const withdrawRequestedDoc = makeDoc(2, 'WRQ-PROC', {
  can_withdraw: true,
  withdraw_request: { id: 7, requester_loginid: ME } as RequestDocument['withdraw_request'],
});
// 중단 문서 — [▶ 수정]
const pausedDoc = makeDoc(3, 'PAU-PROC', { status: 'pause', can_edit: true, can_resume: true });
// 남이 상신했고 내가 PL 검토 담당인 문서 — 상세 창에 합의/반려/수정 후 상신
const plStep: ApprovalStepFrontend = {
  id: 41, agent: 'PL', action: 'pending', acted_at: null, round: 1, assignee_loginid: ME,
};
const plReviewDoc = makeDoc(4, 'PLR-PROC', {
  requester_name: '다른사람',
  requester_loginid: 'other@company.com',
  approval_steps: [plStep],
});
const ALL_DOCS = [withdrawableDoc, withdrawRequestedDoc, pausedDoc, plReviewDoc];
const COMBOS = ALL_DOCS.map((d) => d.product_name);

const renderAt = (ui: React.ReactElement, path: string) => render(
  <MemoryRouter initialEntries={[path]}>{ui}</MemoryRouter>,
);

const rowOf = (combo: string): HTMLElement => {
  const row = screen.getByText(combo).closest('tr');
  if (!row) throw new Error(`row not found: ${combo}`);
  return row;
};

/** 표 행 한 줄의 화면 내용 — 보이는 글자 전체와 버튼 이름 목록 */
const snapshotRows = (): Record<string, { text: string; buttons: string[] }> =>
  Object.fromEntries(COMBOS.map((combo) => {
    const row = rowOf(combo);
    return [combo, {
      text: row.textContent ?? '',
      buttons: within(row).queryAllByRole('button').map((b) => b.textContent ?? ''),
    }];
  }));

const openModalOf = async (doc: RequestDocument): Promise<HTMLElement> => {
  fireEvent.click(await screen.findByText(doc.product_name));
  const modal = (await screen.findByText(doc.title)).closest('.modal');
  if (!(modal instanceof HTMLElement)) throw new Error('modal not found');
  return modal;
};

beforeAll(async () => {
  await i18n.changeLanguage('ko');
});

beforeEach(() => {
  mockedDocs.list.mockImplementation(() => Promise.resolve({ data: ALL_DOCS }));
  mockedDocs.get.mockImplementation((id: number) => Promise.resolve({ data: ALL_DOCS.find((d) => d.id === id) }));
});

describe('홈 나의 의뢰 현황 ↔ 결재 현황 — 같은 표', () => {
  test('같은 문서의 표 행(보이는 글자·버튼)이 두 화면에서 완전히 같다', async () => {
    renderAt(<HomePage />, '/');
    await screen.findByText(COMBOS[0]);
    const home = snapshotRows();
    cleanup();

    renderAt(<ApprovalPage />, '/approval');
    await screen.findByText(COMBOS[0]);
    const approval = snapshotRows();

    expect(home).toEqual(approval);
  });

  test('홈 표 행에 그룹 지정·철회·철회 요청 취소·철회 요청중 칩이 있다', async () => {
    renderAt(<HomePage />, '/');
    await screen.findByText(COMBOS[0]);

    const wdb = within(rowOf('WDB-PROC'));
    expect(wdb.getByRole('button', { name: new RegExp(i18n.t('approval.share_group_btn')) })).toBeTruthy();
    expect(wdb.getByRole('button', { name: i18n.t('approval.withdraw') })).toBeTruthy();

    const wrq = within(rowOf('WRQ-PROC'));
    expect(wrq.getByRole('button', { name: i18n.t('approval.withdraw_cancel') })).toBeTruthy();
    // 철회 요청 중에는 [철회] 를 다시 띄우지 않는다
    expect(wrq.queryByRole('button', { name: i18n.t('approval.withdraw') })).toBeNull();
    expect(wrq.getByText(new RegExp(i18n.t('approval.withdraw_requested_chip')))).toBeTruthy();
  });

  test('결재 현황 표 행에도 중단 문서 [▶ 수정] 이 있다', async () => {
    renderAt(<ApprovalPage />, '/approval');
    await screen.findByText(COMBOS[0]);
    expect(within(rowOf('PAU-PROC')).getByRole('button', { name: i18n.t('approval.resume_edit') })).toBeTruthy();
  });

  test('홈 [철회] → 결재 현황과 같은 철회 창이 열린다', async () => {
    renderAt(<HomePage />, '/');
    await screen.findByText(COMBOS[0]);
    fireEvent.click(within(rowOf('WDB-PROC')).getByRole('button', { name: i18n.t('approval.withdraw') }));
    expect(await screen.findByText(i18n.t('approval.withdraw_modal_title'))).toBeTruthy();
  });
});

describe('홈 나의 의뢰 현황 — 상세 창 결재 액션', () => {
  test('PL 검토 담당 문서는 홈 상세 창에서 합의/반려/수정 후 상신을 바로 쓸 수 있다', async () => {
    renderAt(<HomePage />, '/');
    const modal = await openModalOf(plReviewDoc);
    expect(within(modal).getByRole('button', { name: i18n.t('approval.agree') })).toBeTruthy();
    expect(within(modal).getByRole('button', { name: i18n.t('approval.reject') })).toBeTruthy();
    expect(within(modal).getByRole('button', { name: i18n.t('approval.peer_submit') })).toBeTruthy();
  });

  test('홈 상세 창과 결재 현황 상세 창의 버튼이 같다', async () => {
    const modalButtons = (modal: HTMLElement): string[] =>
      within(modal).queryAllByRole('button').map((b) => b.textContent ?? '');

    renderAt(<HomePage />, '/');
    const homeButtons = modalButtons(await openModalOf(plReviewDoc));
    cleanup();

    renderAt(<ApprovalPage />, '/approval');
    const approvalButtons = modalButtons(await openModalOf(plReviewDoc));

    expect(homeButtons).toEqual(approvalButtons);
  });
});
