/**
 * claude 수정 (2026-12-21): 결재 현황 상세 — MASTER '✏️ 수정 (결재 유지)' 버튼.
 *
 * 진행 중(PL 단계를 지난 문서 포함)·중단 문서에서만 MASTER 에게 보이고, 누르면 편집 화면을
 * state { editDocId, masterEdit: true } 로 연다. 반려 문서·철회 요청 확인 대기 문서·MASTER 가 아닌 사용자에게는 없다.
 */
import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter, Routes, Route, useLocation } from 'react-router-dom';
import ApprovalPage from './ApprovalPage';
import i18n from '../i18n';
import { documentsAPI } from '../api/client';
import { RequestDocument, ApprovalStepFrontend } from '../types';

// documentsAPI 외 나머지 API 는 빈 목록으로 응답한다(ApprovalPage.searchKeep.test.tsx 와 같은 방식).
jest.mock('../api/client', () => {
  const emptyResponse = () => Promise.resolve(Object.assign([], { data: [] }));
  const genericApi = new Proxy({}, { get: () => emptyResponse });
  const docsApi = { list: jest.fn(), get: jest.fn() };
  return new Proxy({}, {
    get: (_target, name) => {
      if (name === '__esModule') return true;
      if (name === 'documentsAPI') return docsApi;
      if (name === 'EXCLUDE_APPROVED_LIST_PARAMS') return { exclude_status: 'approved' };
      return genericApi;
    },
  });
});

// currentUser 는 렌더마다 같은 객체여야 한다(새 객체면 목록 조회가 반복된다) — 역할만 테스트마다 바꾼다.
const mockAuth = {
  currentUser: { id: 1, username: 'master@company.com', name: '마스터', role: 'MASTER', department: '관리팀', email: 'master@company.com' },
};
jest.mock('../contexts/AuthContext', () => ({ useAuth: () => mockAuth }));

jest.mock('../components/Toast', () => ({ useToast: () => jest.fn() }));

const mockedDocs = documentsAPI as unknown as { list: jest.Mock; get: jest.Mock };

const COMBO = 'MASTER-EDIT-PROC';
const steps: ApprovalStepFrontend[] = [
  { id: 11, agent: 'PL', action: 'approved', acted_at: '2026-12-01T00:00:00Z', round: 1 },
  { id: 12, agent: 'P', action: 'pending', acted_at: null, round: 1 },
];

const makeDoc = (overrides: Partial<RequestDocument>): RequestDocument => ({
  id: 1,
  title: `${COMBO}-title`,
  requester_name: '이의뢰',
  requester_email: 'req@company.com',
  requester_department: 'dept',
  product_name: COMBO,
  reference_materials: '',
  additional_notes: JSON.stringify({ detail: { request_purpose: '신규', process_selection: COMBO } }),
  status: 'under_review',
  production_date: null,
  created_at: '2026-12-01T00:00:00Z',
  updated_at: '2026-12-01T00:00:00Z',
  submitted_at: '2026-12-01T00:00:00Z',
  approval_steps: steps,
  ...overrides,
});

function StateProbe(): React.ReactElement {
  const location = useLocation();
  return <div data-testid="request-state">{JSON.stringify(location.state)}</div>;
}

const openDetail = async (doc: RequestDocument) => {
  mockedDocs.list.mockReset().mockResolvedValue({ data: [doc] });
  mockedDocs.get.mockReset().mockResolvedValue({ data: doc });
  render(
    <MemoryRouter initialEntries={['/approval']}>
      <Routes>
        <Route path="/approval" element={<ApprovalPage />} />
        <Route path="/request" element={<StateProbe />} />
      </Routes>
    </MemoryRouter>,
  );
  fireEvent.click(await screen.findByRole('button', { name: COMBO }));
  await waitFor(() => expect(mockedDocs.get).toHaveBeenCalled());
  // 상세 모달이 열렸는지 — 모든 상태에서 보이는 '결재 경로' 영역 대신 모달 안 문서 제목으로 확인한다
  await screen.findAllByText(`${COMBO}-title`);
};

const masterEditBtn = () => screen.queryByRole('button', { name: i18n.t('approval.master_edit') });

beforeEach(() => { mockAuth.currentUser.role = 'MASTER'; });

describe('결재 현황 — MASTER 결재 유지 수정 버튼', () => {
  it.each(['under_review', 'pause'] as const)('%s 문서: MASTER 에게 보이고, 누르면 masterEdit 상태로 편집 화면을 연다', async (status) => {
    await openDetail(makeDoc({ status }));
    const btn = await screen.findByRole('button', { name: i18n.t('approval.master_edit') });
    fireEvent.click(btn);
    const probe = await screen.findByTestId('request-state');
    expect(JSON.parse(probe.textContent ?? 'null')).toEqual({ editDocId: 1, masterEdit: true });
  });

  it('반려 문서에는 없다(종전 수정·재상신을 쓴다)', async () => {
    await openDetail(makeDoc({ status: 'rejected' }));
    expect(masterEditBtn()).toBeNull();
  });

  it('철회 요청 확인 대기 중이면 없다(서버도 수정 저장을 400 으로 막는다)', async () => {
    await openDetail(makeDoc({
      withdraw_request: {
        id: 1, state: 'requested', requester_loginid: 'req@company.com', requester_name: '이의뢰',
        reason: '', target_step_ids: [], confirmed_step_ids: [], created_at: '2026-12-01T00:00:00Z',
      } as unknown as RequestDocument['withdraw_request'],
    }));
    expect(masterEditBtn()).toBeNull();
  });

  it('MASTER 가 아니면 없다', async () => {
    mockAuth.currentUser.role = 'TE_J';
    await openDetail(makeDoc({}));
    expect(masterEditBtn()).toBeNull();
  });
});
