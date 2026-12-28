/**
 * claude 수정 (2026-12-28): 결재 현황 상세 — TE_P·TE_Q 가 Q 단계를 함께 처리하고, 검토자 후보도 두 권한 팀원 모두다.
 */
import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import ApprovalPage from './ApprovalPage';
import i18n from '../i18n';
import { documentsAPI, usersAPI } from '../api/client';
import { ApprovalStepFrontend, RequestDocument, UserRole } from '../types';

jest.mock('../api/client', () => {
  const emptyResponse = () => Promise.resolve(Object.assign([], { data: [] }));
  const genericApi = new Proxy({}, { get: () => emptyResponse });
  const docsApi = { list: jest.fn(), get: jest.fn(), approveStep: jest.fn() };
  const users = { list: jest.fn() };
  return new Proxy({}, {
    get: (_target, name) => {
      if (name === '__esModule') return true;
      if (name === 'documentsAPI') return docsApi;
      if (name === 'usersAPI') return users;
      if (name === 'EXCLUDE_APPROVED_LIST_PARAMS') return { exclude_status: 'approved' };
      return genericApi;
    },
  });
});

const ME = 'me@company.com';
const mockAuth: { currentUser: Record<string, unknown> } = {
  currentUser: { id: 1, username: 'me@company.com', name: '카리나', role: 'TE_Q', department: 'PHPSI', email: 'me@company.com' },
};
jest.mock('../contexts/AuthContext', () => ({ useAuth: () => mockAuth }));
jest.mock('../components/Toast', () => ({ useToast: () => () => undefined }));

const mockedDocs = documentsAPI as unknown as Record<'list' | 'get' | 'approveStep', jest.Mock>;
const mockedUsers = usersAPI as unknown as Record<'list', jest.Mock>;

const COMBO = 'Q-STAGE-PROC';
const ACTED = '2026-12-01T00:00:00Z';
const step = (id: number, agent: ApprovalStepFrontend['agent'], action: ApprovalStepFrontend['action'], loginid?: string): ApprovalStepFrontend => ({
  id, agent, action, acted_at: action === 'approved' ? ACTED : null, round: 1, assignee_loginid: loginid, assignee_name: loginid,
});
const P_DONE = step(1, 'P', 'approved', 'p0@company.com');

const openDetail = async (role: UserRole, approval_steps: ApprovalStepFrontend[]) => {
  mockAuth.currentUser.role = role;
  const doc = {
    id: 1, title: `${COMBO}-title`, requester_name: '이의뢰', requester_email: 'req@company.com', requester_department: 'dept',
    product_name: COMBO, reference_materials: '', status: 'under_review', production_date: null,
    additional_notes: JSON.stringify({ detail: { request_purpose: '신규', process_selection: COMBO } }),
    created_at: ACTED, updated_at: ACTED, submitted_at: ACTED, approval_steps,
  } as RequestDocument;
  mockedDocs.list.mockReset().mockResolvedValue({ data: [doc] });
  mockedDocs.get.mockReset().mockResolvedValue({ data: doc });
  render(<MemoryRouter initialEntries={['/approval']}><ApprovalPage /></MemoryRouter>);
  fireEvent.click(await screen.findByRole('button', { name: COMBO }));
  await screen.findAllByText(`${COMBO}-title`);
};

beforeEach(async () => {
  await i18n.changeLanguage('ko');
  mockedDocs.approveStep.mockReset().mockResolvedValue({ data: {} });
  mockedUsers.list.mockReset().mockResolvedValue({ data: [] });
});

describe('Q 단계 처리', () => {
  it.each<[UserRole, string, ApprovalStepFrontend[]]>([
    ['TE_P', 'Q', [P_DONE, step(2, 'Q', 'pending')]],
    ['TE_Q', 'Q', [P_DONE, step(2, 'Q', 'pending')]],
    ['TE_Q', 'P', [step(1, 'P', 'pending')]],
  ])('%s 는 비어 있는 %s 단계에 검토중 버튼이 보인다', async (role, _agent, steps) => {
    await openDetail(role, steps);
    expect(await screen.findByRole('button', { name: i18n.t('approval.claim') })).toBeTruthy();
  });

  it('다른 팀(TE_J)에게는 Q 의 검토중 버튼이 보이지 않는다', async () => {
    await openDetail('TE_J', [P_DONE, step(2, 'Q', 'pending')]);
    expect(screen.queryByRole('button', { name: i18n.t('approval.claim') })).toBeNull();
  });

  it('Q 담당자가 합의하면 Q 로 보내고, 검토자 후보는 TE_P·TE_Q 모두에서 불러온다', async () => {
    await openDetail('TE_Q', [P_DONE, step(2, 'Q', 'pending', ME)]);
    fireEvent.focus(await screen.findByPlaceholderText(i18n.t('approval.assign_reviewer_select_placeholder')));
    await waitFor(() => expect(mockedUsers.list.mock.calls.map((c) => c[0])).toEqual(['TE_P', 'TE_Q']));
    fireEvent.click(await screen.findByRole('button', { name: i18n.t('approval.agree') }));
    fireEvent.click(await screen.findByRole('button', { name: i18n.t('common.confirm') }));
    await waitFor(() => expect(mockedDocs.approveStep).toHaveBeenCalled());
    expect(mockedDocs.approveStep.mock.calls[0].slice(0, 2)).toEqual([1, 'Q']);
  });
});
