/**
 * claude 수정 (2026-12-18): 결재 현황 로딩 속도 개선 — 목록 조회 횟수·파라미터 검증.
 *
 * - 목록은 완료(approved) 문서를 서버에서 빼고 받는다(exclude_status=approved).
 * - 탭 전환은 이미 받은 목록을 다시 거르기만 하고 서버에 다시 요청하지 않는다.
 * - 검색어는 입력이 멈춘 뒤 한 번만 서버에 요청한다(디바운스).
 * - 옛 서버(파라미터 무시)가 완료 문서를 보내도 화면에는 나오지 않는다(배포 전환 구간).
 */
import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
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

// currentUser 는 렌더마다 같은 객체여야 한다 — 새 객체면 applyClientFilter 가 매번 바뀐다.
jest.mock('../contexts/AuthContext', () => {
  const auth = {
    currentUser: { id: 1, username: 'tej@company.com', name: '제이', role: 'TE_J', department: 'J팀', email: 'tej@company.com' },
  };
  return { useAuth: () => auth };
});

jest.mock('../components/Toast', () => ({ useToast: () => jest.fn() }));

const mockedDocs = documentsAPI as unknown as { list: jest.Mock; get: jest.Mock };

const EXCLUDE_APPROVED = { exclude_status: 'approved' };
const ACTIVE_COMBO = 'ACTIVE-PROC';
const REJECTED_COMBO = 'REJECTED-PROC';
const APPROVED_COMBO = 'APPROVED-PROC';

const jStep: ApprovalStepFrontend = { id: 11, agent: 'J', action: 'pending', acted_at: null, round: 1 };

const makeDoc = (id: number, combo: string, status: RequestDocument['status']): RequestDocument => ({
  id,
  title: `${combo}-title`,
  requester_name: '이의뢰',
  requester_email: 'req@company.com',
  requester_department: 'dept',
  product_name: combo,
  reference_materials: '',
  additional_notes: JSON.stringify({ detail: { request_purpose: '신규', process_selection: combo } }),
  status,
  production_date: null,
  created_at: '2026-12-18T00:00:00Z',
  updated_at: '2026-12-18T00:00:00Z',
  submitted_at: '2026-12-18T00:00:00Z',
  approval_steps: [{ ...jStep, id: id * 10 }],
});

const activeDoc = makeDoc(1, ACTIVE_COMBO, 'under_review');
const rejectedDoc = makeDoc(2, REJECTED_COMBO, 'rejected');
// 옛 서버가 파라미터를 무시하고 보낸 완료 문서
const approvedDoc = makeDoc(3, APPROVED_COMBO, 'approved');

const renderPage = () => render(
  <MemoryRouter initialEntries={['/approval']}>
    <ApprovalPage />
  </MemoryRouter>,
);

const tabButton = (label: string) =>
  screen.getByRole('button', { name: (name: string) => name.startsWith(label) });

beforeEach(() => {
  mockedDocs.list.mockReset().mockImplementation(() => Promise.resolve({ data: [activeDoc, rejectedDoc, approvedDoc] }));
  mockedDocs.get.mockReset();
});

describe('결재 현황 — 목록 조회 속도 개선', () => {
  it('처음 들어오면 완료 제외 파라미터로 한 번만 받고, 완료 문서는 화면에 나오지 않는다', async () => {
    renderPage();
    await screen.findByText(ACTIVE_COMBO);
    expect(screen.getByText(REJECTED_COMBO)).toBeTruthy();
    expect(screen.queryByText(APPROVED_COMBO)).toBeNull();
    expect(mockedDocs.list).toHaveBeenCalledTimes(1);
    expect(mockedDocs.list).toHaveBeenCalledWith(EXCLUDE_APPROVED);
  });

  it('탭을 바꾸면 서버에 다시 요청하지 않고 받은 목록에서 거른다', async () => {
    renderPage();
    await screen.findByText(ACTIVE_COMBO);

    fireEvent.click(tabButton(i18n.t('approval.filter_rejected')));
    expect(screen.queryByText(ACTIVE_COMBO)).toBeNull();
    expect(screen.getByText(REJECTED_COMBO)).toBeTruthy();
    expect(screen.queryByText(i18n.t('common.loading'))).toBeNull();

    fireEvent.click(tabButton(i18n.t('approval.filter_all')));
    expect(screen.getByText(ACTIVE_COMBO)).toBeTruthy();
    expect(screen.getByText(REJECTED_COMBO)).toBeTruthy();
    expect(mockedDocs.list).toHaveBeenCalledTimes(1);
  });

  it('검색어를 연달아 입력하면 입력이 멈춘 뒤 마지막 검색어로 한 번만 요청한다', async () => {
    renderPage();
    await screen.findByText(ACTIVE_COMBO);
    const input = screen.getByPlaceholderText(i18n.t('approval.search_placeholder'));

    fireEvent.change(input, { target: { value: 'A' } });
    fireEvent.change(input, { target: { value: 'AC' } });
    fireEvent.change(input, { target: { value: 'ACT' } });
    expect(mockedDocs.list).toHaveBeenCalledTimes(1);

    await waitFor(() => expect(mockedDocs.list).toHaveBeenCalledTimes(2));
    expect(mockedDocs.list).toHaveBeenLastCalledWith({ ...EXCLUDE_APPROVED, search: 'ACT' });
  });

  it('입력했다가 원래 검색어로 되돌리면 다시 요청하지 않는다', async () => {
    renderPage();
    await screen.findByText(ACTIVE_COMBO);
    const input = screen.getByPlaceholderText(i18n.t('approval.search_placeholder'));

    fireEvent.change(input, { target: { value: 'A' } });
    fireEvent.change(input, { target: { value: '' } });
    // 디바운스 시간이 충분히 지나도 추가 요청이 없어야 한다.
    await new Promise((r) => setTimeout(r, 500));
    expect(mockedDocs.list).toHaveBeenCalledTimes(1);
  });
});
