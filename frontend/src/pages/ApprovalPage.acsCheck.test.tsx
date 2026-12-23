/**
 * claude 수정 (2026-12-22): 결재 현황 상세 — XXXXXX 탭 ACS check 와 합의 버튼 잠금.
 * 담당자(P)는 고르거나 검토자를 지정해야, 검토자(PV)는 반드시 골라야 합의할 수 있고, 다른 팀에는 선택 버튼이 없다.
 */
import React from 'react';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import ApprovalPage from './ApprovalPage';
import i18n from '../i18n';
import { documentsAPI } from '../api/client';
import { RequestDocument, ApprovalStepFrontend, ExtraLayerSnapshotRow } from '../types';

jest.mock('../api/client', () => {
  const emptyResponse = () => Promise.resolve(Object.assign([], { data: [] }));
  const genericApi = new Proxy({}, { get: () => emptyResponse });
  const docsApi = { list: jest.fn(), get: jest.fn(), saveAcsCheck: jest.fn() };
  return new Proxy({}, {
    get: (_target, name) => {
      if (name === '__esModule') return true;
      if (name === 'documentsAPI') return docsApi;
      if (name === 'EXCLUDE_APPROVED_LIST_PARAMS') return { exclude_status: 'approved' };
      return genericApi;
    },
  });
});

const ME = 'p1@company.com';
const mockAuth = {
  currentUser: { id: 1, username: 'p1@company.com', name: '원이', role: 'TE_P', department: 'P', email: 'p1@company.com' },
};
jest.mock('../contexts/AuthContext', () => ({ useAuth: () => mockAuth }));
jest.mock('../components/Toast', () => ({ useToast: () => jest.fn() }));

const api = documentsAPI as unknown as { list: jest.Mock; get: jest.Mock; saveAcsCheck: jest.Mock };
const NAME = 'ACS-PROC';

const row = (stepseq: string, layerid: string): ExtraLayerSnapshotRow => ({
  line: 'line1', process: 'P', processid: 'P', stepseq, descript: `D${stepseq}`, recipeid: `R${stepseq}`, areaname: '', layerid, updated: '202612010900',
});
const ROWS = [row('01', '10'), row('02', '20'), row('03', '20'), row('04', '50'), row('05', '50')];
const SELECTIONS = { 20: 2, 50: 3 };
const step = (id: number, agent: string, action: string, assignee?: string): ApprovalStepFrontend =>
  ({ id, agent, action, acted_at: null, round: 1, assignee_loginid: assignee, assignee_name: assignee } as ApprovalStepFrontend);
const P_TURN = [step(11, 'P', 'pending', ME)];
const PV_TURN = [step(11, 'P', 'approved', 'other'), step(12, 'PV', 'pending', ME)];

const makeDoc = (over: Partial<RequestDocument> = {}): RequestDocument => ({
  id: 1, title: `${NAME}-title`, requester_name: '이의뢰', requester_email: 'req@company.com', requester_department: 'dept',
  product_name: NAME, reference_materials: '',
  additional_notes: JSON.stringify({ detail: { request_purpose: '신규', process_selection: NAME } }),
  status: 'under_review', production_date: null, created_at: '2026-12-01T00:00:00Z', updated_at: '2026-12-01T00:00:00Z',
  submitted_at: '2026-12-01T00:00:00Z', approval_steps: P_TURN, extra_layer_snapshot: ROWS, acs_check: {}, ...over,
});

const openDetail = async (doc: RequestDocument): Promise<void> => {
  api.list.mockReset().mockResolvedValue({ data: [doc] });
  api.get.mockReset().mockResolvedValue({ data: doc });
  api.saveAcsCheck.mockReset().mockResolvedValue({ data: { message: '', acs_check: {} } });
  render(<MemoryRouter initialEntries={['/approval']}><ApprovalPage /></MemoryRouter>);
  fireEvent.click(await screen.findByRole('button', { name: NAME }));
  await waitFor(() => expect(api.get).toHaveBeenCalled());
  await screen.findAllByText(`${NAME}-title`);
};
const button = (key: string): HTMLButtonElement => screen.getByRole('button', { name: i18n.t(key, '') }) as HTMLButtonElement;
const agree = (): HTMLButtonElement => button('approval.agree');
const openTab = (): void => { fireEvent.click(button('request.extra_li')); };
const pick = (layer: string, sp: string): void => { fireEvent.click(screen.getByLabelText(i18n.t('request.acs_pick_aria', { layer, sp }))); };
const rowOf = (sp: string): HTMLElement => screen.getByText(`D${sp}`).closest('tr') as HTMLElement;
const shownSps = (): string[] => screen.getAllByText(/^D0\d$/).map((el) => el.textContent ?? '');

beforeEach(async () => { await i18n.changeLanguage('ko'); mockAuth.currentUser.role = 'TE_P'; });

describe('ACS check — 담당자(검토자 없음)', () => {
  it('고르기 전엔 합의가 잠기고, 안내를 누르면 XXXXXX 탭의 선택 모드가 열려 저장까지 된다', async () => {
    await openDetail(makeDoc());
    expect(agree().disabled).toBe(true);
    fireEvent.click(button('approval.acs_required_hint'));

    // 중복 행만 보인다
    expect(screen.queryByText('D01')).toBeNull();
    pick('20', '03');
    expect(within(rowOf('03')).getByText('ACS')).toBeTruthy();
    expect(rowOf('02').className).toContain('acs-row-off');
    expect(rowOf('03').className).not.toContain('acs-row-off');
    expect(button('common.save').disabled).toBe(true);
    fireEvent.click(rowOf('04'));
    expect(button('common.save').disabled).toBe(false);

    api.get.mockResolvedValue({ data: makeDoc({ acs_check: { selections: SELECTIONS, by_name: '원이' } }) });
    fireEvent.click(button('common.save'));
    await waitFor(() => expect(api.saveAcsCheck).toHaveBeenCalledWith(1, 1, SELECTIONS));
    await waitFor(() => expect(agree().disabled).toBe(false));
  });

  it('저장된 결과: 고른 행은 ACS 배지, 고르지 않은 중복 행은 문구 없이 회색, 중복 아닌 행은 그대로다', async () => {
    await openDetail(makeDoc({ acs_check: { selections: SELECTIONS, by_name: '원이' } }));
    expect(agree().disabled).toBe(false);
    openTab();
    expect(['01', '02', '03', '04', '05'].map((sp) => [
      within(rowOf(sp)).queryByText('ACS') !== null, rowOf(sp).className.includes('acs-row-off'),
    ])).toEqual([[false, false], [false, true], [true, false], [true, false], [false, true]]);
    expect(screen.queryByText(i18n.t('request.acs_need'))).toBeNull();
    // 고른 행(03, 04)이 묶음 맨 위로 올라가고 Layer 칸은 묶음마다 하나다
    expect(shownSps()).toEqual(['D01', 'D03', 'D02', 'D04', 'D05']);
    expect(Array.from(document.querySelectorAll('.extra-layer-cell')).map((td) => td.textContent)).toEqual(['10', '20', '50']);
  });

  it('고르기 전에는 묶음마다 선택 필요가 하나씩만 보인다', async () => {
    await openDetail(makeDoc());
    openTab();
    expect(screen.getAllByText(i18n.t('request.acs_need'))).toHaveLength(2);
  });

  it('고르는 동안에는 행 순서가 바뀌지 않고, 합친 Layer 칸을 눌러도 선택되지 않는다', async () => {
    await openDetail(makeDoc({ acs_check: { selections: SELECTIONS } }));
    openTab();
    fireEvent.click(button('request.acs_check_redo'));
    expect(shownSps()).toEqual(['D02', 'D03', 'D04', 'D05']);
    fireEvent.click(document.querySelector('.extra-layer-cell') as HTMLElement);
    expect(within(rowOf('03')).getByText('ACS')).toBeTruthy();
  });

  it('다시 고르는 중에는 저장·취소 전까지 합의가 잠긴다', async () => {
    await openDetail(makeDoc({ acs_check: { selections: SELECTIONS } }));
    openTab();
    fireEvent.click(button('request.acs_check_redo'));
    expect(agree().disabled).toBe(true);
    expect(button('approval.acs_editing_hint')).toBeTruthy();
    fireEvent.click(button('common.cancel'));
    expect(agree().disabled).toBe(false);
  });

  it('중복 Layer 가 없으면 지금처럼 바로 합의할 수 있다', async () => {
    await openDetail(makeDoc({ extra_layer_snapshot: [row('01', '10'), row('02', '')] }));
    expect(agree().disabled).toBe(false);
    openTab();
    expect(screen.queryByText(i18n.t('request.acs_check'))).toBeNull();
  });
});

describe('ACS check — 검토자·다른 팀·MASTER', () => {
  it('검토자는 고르기 전에 합의할 수 없다', async () => {
    await openDetail(makeDoc({ approval_steps: PV_TURN }));
    expect(agree().disabled).toBe(true);
    expect(button('approval.acs_required_hint_reviewer')).toBeTruthy();
    openTab();
    expect(button('request.acs_check')).toBeTruthy();
  });

  it('다른 팀에는 선택 버튼도 선택 필요 표시도 없다', async () => {
    mockAuth.currentUser.role = 'TE_J';
    await openDetail(makeDoc());
    openTab();
    expect(screen.getByText('D01')).toBeTruthy();
    expect(screen.queryByText(i18n.t('request.acs_check'))).toBeNull();
    expect(screen.queryByText(i18n.t('request.acs_need'))).toBeNull();
  });

  it('MASTER 가 P 를 대신 합의할 때도 막힌다', async () => {
    mockAuth.currentUser.role = 'MASTER';
    await openDetail(makeDoc());
    fireEvent.click(agree());
    const submit = await screen.findByRole('button', { name: i18n.t('approval.master_act_submit_agree') }) as HTMLButtonElement;
    await waitFor(() => expect(screen.getByText(i18n.t('approval.acs_required_hint'))).toBeTruthy());
    expect(submit.disabled).toBe(true);
  });
});
