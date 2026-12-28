/**
 * claude 수정 (2026-12-28): 결재 현황 상세 — P팀 합의와 XXXXXX '정규' 매칭 확인.
 * P 단계를 끝내는 합의만 막고(서버 `approve_step` 과 같은 규칙) '정규' 탭을 연다. 저장 안 한 매칭이 있으면 항상 막는다.
 */
import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import ApprovalPage from './ApprovalPage';
import i18n from '../i18n';
import { documentsAPI } from '../api/client';
import { ApprovalStepFrontend, ExtraLayerMatch, RequestDocument } from '../types';

jest.mock('../api/client', () => {
  const emptyResponse = () => Promise.resolve(Object.assign([], { data: [] }));
  const genericApi = new Proxy({}, { get: () => emptyResponse });
  const docsApi = { list: jest.fn(), get: jest.fn(), approveStep: jest.fn(), updateExtraMatch: jest.fn() };
  return new Proxy({}, {
    get: (_target, name) => {
      if (name === '__esModule') return true;
      if (name === 'documentsAPI') return docsApi;
      if (name === 'EXCLUDE_APPROVED_LIST_PARAMS') return { exclude_status: 'approved' };
      return genericApi;
    },
  });
});

const mockAuth = {
  currentUser: { id: 1, username: 'p1@company.com', name: '원이', role: 'TE_P', department: 'PHPSI', email: 'p1@company.com' },
};
jest.mock('../contexts/AuthContext', () => ({ useAuth: () => mockAuth }));
const mockToast = jest.fn();
jest.mock('../components/Toast', () => ({ useToast: () => mockToast }));

const mockedDocs = documentsAPI as unknown as Record<'list' | 'get' | 'approveStep' | 'updateExtraMatch', jest.Mock>;

const COMBO = 'EXTRA-MATCH-PROC';
const ACTED = '2026-12-01T00:00:00Z';
const step = (id: number, agent: ApprovalStepFrontend['agent'], action: ApprovalStepFrontend['action'], loginid?: string): ApprovalStepFrontend => ({
  id, agent, action, acted_at: action === 'approved' ? ACTED : null, round: 1, assignee_loginid: loginid, assignee_name: loginid,
});
const P_ONLY = [step(1, 'P', 'pending', 'p1@company.com')];
const REVIEWERS = [
  step(1, 'P', 'approved', 'p0@company.com'), step(2, 'PV', 'pending', 'p1@company.com'), step(3, 'PV', 'pending', 'p2@company.com'),
];
const LAST_REVIEWER = [REVIEWERS[0], REVIEWERS[1], step(3, 'PV', 'approved', 'p2@company.com')];

const NEED: ExtraLayerMatch = {
  enabled: true, keywords: ['ADI'], confirmed: false, can_edit: true,
  rows: [{ key: 'j2', layer: '20', sp: 'SP020', sd: 'GATE ADI', pp: 'PP', options: ['x2', 'x3'], pick: '', status: 'need', changed: false }],
  extras: [{ key: 'x2', layer: '20', sp: 'CD20', sd: 'A', pp: 'P' }, { key: 'x3', layer: '20', sp: 'CD21', sd: 'B', pp: 'P' }],
};
const DONE: ExtraLayerMatch = { ...NEED, rows: [{ ...NEED.rows[0], pick: 'x3', status: 'done' }] };

const openDetail = async (approval_steps: ApprovalStepFrontend[], extra_layer_match: ExtraLayerMatch) => {
  const doc = {
    id: 1, title: `${COMBO}-title`, requester_name: '이의뢰', requester_email: 'req@company.com', requester_department: 'dept',
    product_name: COMBO, reference_materials: '', status: 'under_review', production_date: null,
    additional_notes: JSON.stringify({ detail: { request_purpose: '신규', process_selection: COMBO } }),
    created_at: ACTED, updated_at: ACTED, submitted_at: ACTED, approval_steps, extra_layer_match,
  } as RequestDocument;
  mockedDocs.list.mockReset().mockResolvedValue({ data: [doc] });
  mockedDocs.get.mockReset().mockResolvedValue({ data: doc });
  render(<MemoryRouter initialEntries={['/approval']}><ApprovalPage /></MemoryRouter>);
  fireEvent.click(await screen.findByRole('button', { name: COMBO }));
  await screen.findAllByText(`${COMBO}-title`);
};

const clickAgree = async () => fireEvent.click(await screen.findByRole('button', { name: i18n.t('approval.agree') }));
const commentBox = () => screen.queryByPlaceholderText(i18n.t('approval.comment_agree_placeholder'));
const matchTable = () => document.querySelector('.extra-match-table');
const requiredMsg = () => i18n.t('approval.extra_match_required', { layers: '20' });
const pickLast = () => fireEvent.change(
  screen.getByLabelText(i18n.t('request.extra_match_select_label', { sp: 'SP020' })), { target: { value: 'x3' } });

beforeEach(async () => {
  await i18n.changeLanguage('ko');
  mockToast.mockReset();
  mockedDocs.approveStep.mockReset().mockResolvedValue({ data: {} });
  mockedDocs.updateExtraMatch.mockReset();
  mockAuth.currentUser.role = 'TE_P';
});

describe("P팀 합의와 '정규' 매칭 확인", () => {
  it.each([['검토자 없는 담당자', P_ONLY], ['마지막 검토자', LAST_REVIEWER]])('%s: 확인이 남으면 막고 정규 탭을 연다', async (_name, steps) => {
    await openDetail(steps, NEED);
    await clickAgree();
    expect(mockToast).toHaveBeenCalledWith(requiredMsg(), 'error');
    expect(commentBox()).toBeNull();
    expect(matchTable()).not.toBeNull();
  });

  it('다른 검토자가 남은 검토자: 합의할 수 있고, 남은 Layer 를 안내한다', async () => {
    await openDetail(REVIEWERS, NEED);
    await clickAgree();
    expect(commentBox()).not.toBeNull();
    expect(screen.getByText(i18n.t('approval.extra_match_agree_hint', { layers: '20' }))).toBeTruthy();
  });

  it('확인이 끝났으면 안내 없이 합의 창이 열린다', async () => {
    await openDetail(P_ONLY, DONE);
    await clickAgree();
    expect(commentBox()).not.toBeNull();
    expect(document.querySelector('.extra-match-hint')).toBeNull();
  });

  it('저장하지 않은 매칭이 있으면 막고, 저장하면 합의할 수 있다', async () => {
    mockedDocs.updateExtraMatch.mockResolvedValue({ data: { message: '', extra_layer_match: DONE } });
    await openDetail(P_ONLY, NEED);
    await clickAgree();
    pickLast();
    await clickAgree();
    expect(mockToast).toHaveBeenLastCalledWith(i18n.t('approval.extra_match_unsaved_block'), 'error');
    fireEvent.click(screen.getByRole('button', { name: i18n.t('request.extra_match_save') }));
    await waitFor(() => expect(mockToast).toHaveBeenLastCalledWith(i18n.t('approval.extra_match_saved'), 'success'));
    expect(mockedDocs.updateExtraMatch).toHaveBeenCalledWith(1, { j2: 'x3' });
    await clickAgree();
    expect(commentBox()).not.toBeNull();
  });

  it('저장 실패 시 서버 사유를 보여주고 고른 값을 남긴다', async () => {
    mockedDocs.updateExtraMatch.mockRejectedValue(new Error('HTTP 400: 사유'));
    await openDetail(P_ONLY, NEED);
    await clickAgree();
    pickLast();
    fireEvent.click(screen.getByRole('button', { name: i18n.t('request.extra_match_save') }));
    await waitFor(() => expect(mockToast).toHaveBeenLastCalledWith('HTTP 400: 사유', 'error'));
    expect(screen.getByText(i18n.t('request.extra_match_unsaved', { count: 1 }))).toBeTruthy();
  });

  it('MASTER 가 대신 합의해도 막는다', async () => {
    mockAuth.currentUser.role = 'MASTER';
    await openDetail(P_ONLY, NEED);
    await clickAgree();
    await waitFor(() => expect(commentBox()).not.toBeNull());
    fireEvent.click(screen.getByRole('button', { name: i18n.t('approval.master_act_submit_agree') }));
    await waitFor(() => expect(mockToast).toHaveBeenCalledWith(requiredMsg(), 'error'));
    expect(mockedDocs.approveStep).not.toHaveBeenCalled();
    expect(matchTable()).not.toBeNull();
  });
});
