/**
 * claude 수정 (2026-12-21): MASTER 결재 유지 수정 — 진행 중·중단 의뢰서를 상신·재상신·재개 없이 내용만 저장한다.
 *
 * 확인하는 것:
 *  1) 결재 현황 '✏️ 수정 (결재 유지)'(state.masterEdit)로 들어온 MASTER 는 마지막 단계에서 '저장 (결재 유지)' →
 *     확인 창 → update 만 부른다(requesterResubmit·resubmit·resume·submit 미호출).
 *  2) 고치기 전 내용이 masterEdit 표시와 함께 history 에 쌓인다.
 *  3) 상신 의견(reference_materials)·제목 끝 상신일·상신 당시 Validation System 값은 그대로 남는다.
 *  4) 이 모드에서는 임시저장 버튼이 없다. masterEdit 없이 들어오거나 MASTER 가 아니면 종전 화면이다.
 */
import React from 'react';
import { render, screen, waitFor, act, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import RequestPage from './index';
import { ToastProvider } from '../../components/Toast';
import i18n from '../../i18n';

beforeAll(async () => { await i18n.changeLanguage('ko'); });

const mockState: {
  role: string;
  captured: unknown | null;
  doc: unknown;
  approvalCalls: string[];
} = { role: 'MASTER', captured: null, doc: null, approvalCalls: [] };

jest.mock('../../components/RichTextEditor', () => ({
  __esModule: true,
  default: ({ value }: { value: string }) => <div data-testid="rte">{value}</div>,
}));

jest.mock('../../contexts/AuthContext', () => ({
  useAuth: () => ({
    currentUser: { name: '마스터', email: 'master@example.com', department: '관리팀', username: 'master1', role: mockState.role },
  }),
}));

// ⚠️ CRA jest 설정은 resetMocks: true 라 jest.fn 의 구현이 매 테스트마다 지워진다 → 평범한 함수로 둔다.
jest.mock('../../api/client', () => {
  const approvalCall = (name: string) => () => {
    mockState.approvalCalls.push(name);
    return Promise.resolve({ data: { message: 'ok', document: mockState.doc } });
  };
  const options = () => Promise.resolve(['RECIPE_A', 'PART_1000', 'PROC_X1']);
  return {
    documentsAPI: {
      get: () => Promise.resolve({ data: mockState.doc }),
      update: (_id: number, payload: unknown) => { mockState.captured = payload; return Promise.resolve({ data: { id: 1 } }); },
      create: (payload: unknown) => { mockState.captured = payload; return Promise.resolve({ data: { id: 1 } }); },
      requesterResubmit: approvalCall('requesterResubmit'),
      resubmit: approvalCall('resubmit'),
      resume: approvalCall('resume'),
      submit: approvalCall('submit'),
      peerSubmit: approvalCall('peerSubmit'),
      getApproved: () => Promise.resolve({ data: [] }),
    },
    linesAPI: { list: () => Promise.resolve([{ name: '라인1' }]) },
    formOptionsAPI: {
      getProcesses: options,
      getProducts: options,
      getProcessId: options,
      getLayerIds: () => Promise.resolve([]),
      getMapNames: options,
      getMapInfo: () => Promise.resolve({ AAA1: null, AAA2: null, AAA3: null }),
      getJobFileLayer: () => Promise.resolve([]),
      getOvlLayer: () => Promise.resolve([]),
      getBbExternalData: () => Promise.resolve([]),
      getBarcodeCandidates: () => Promise.resolve([]),
    },
    uploadImageAPI: { upload: () => Promise.resolve({}) },
    guidesAPI: { list: () => Promise.resolve({ data: { results: [], count: 0 } }) },
    usersAPI: { list: () => Promise.resolve({ data: [{ loginid: 'pl1', name: 'PL담당자', role: 'PL' }] }) },
    addressBooksAPI: { list: () => Promise.resolve([]) },
    userGroupsAPI: { list: () => Promise.resolve([]) },
  };
});

// 'MAP 삭제'는 STEP1 → STEP2(MAP 정보)가 마지막 단계라 5단계를 다 채우지 않고 저장까지 간다(requesterResubmitHistory 와 같은 전략).
const fixtureDetail = {
  request_purpose: 'MAP 삭제',
  other_purpose: [],
  line: '라인1',
  process_selection: 'RECIPE_A',
  partid_selection: 'PART_1000',
  process_id: 'PROC_X1',
  customer_name: '고객사A',
  customer_requirement: '요구사항 텍스트',
  flow_chart: [],
  map_type: 'NEW',
  mshot_change_cc: 'not_exists',
  map_change_reason: '<p>MAP 삭제 이유</p>',
  notifiers: [],
  post_approvers: [],
  sales_agreers: [],
  validation_system_submitted: 'SUBMITTED_SENTINEL',
};

const PRIOR_ROUND = {
  timestamp: '2026-11-01T10:00:00.000Z',
  detail: { ...fixtureDetail, customer_requirement: '1차 요구사항' },
  jayerRows: [], oayerRows: [], bbRows: [], extraRows: [],
};

const SUBMIT_NOTE = '상신 의견 원문';
const TITLE_DATE = '261105';

const fixtureDoc = {
  id: 1,
  status: 'under_review',
  title: `라인1(MAP 삭제)_MAP(NEW)_RECIPE_A_PART_1000_PROC_X1_요청서_${TITLE_DATE}`,
  requester_name: '원작성자',
  requester_email: 'orig@example.com',
  requester_department: '원부서',
  product_name: 'PART_1000',
  production_date: '2026-09-01',
  reference_materials: SUBMIT_NOTE,
  additional_notes: JSON.stringify({
    detail: fixtureDetail, jayerRows: [], oayerRows: [], bbRows: [], history: [PRIOR_ROUND], mergeSnapshot: null,
  }),
  extra_layer_snapshot: [],
  // 2회차, PL 합의 끝 → 다음 구역(P) 진행 중 — 의뢰자 재상신(can_requester_resubmit)이 닫힌 상태
  approval_steps: [
    { agent: 'PL', round: 2, action: 'approved', assignee_loginid: 'pl1', assignee_name: 'PL담당자' },
    { agent: 'P', round: 2, action: 'pending', assignee_loginid: null, assignee_name: null },
  ],
};

const flush = async () => {
  for (let i = 0; i < 20; i += 1) {
    // eslint-disable-next-line no-await-in-loop
    await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
  }
};

const renderPage = (state: Record<string, unknown>) => render(
  <MemoryRouter initialEntries={[{ pathname: '/request', state }]}>
    <ToastProvider>
      <RequestPage />
    </ToastProvider>
  </MemoryRouter>
);

const buttons = () => Array.from(document.querySelectorAll('button'));
const SAVE_LABEL = '저장 (결재 유지)';

const editAndGoToLastStep = async (value: string) => {
  await waitFor(() => expect(screen.getByDisplayValue('고객사A')).toBeDefined());
  await flush();
  const input = document.querySelector('input[name="customer_requirement"]') as HTMLInputElement;
  if (!input) throw new Error('customer_requirement 입력창을 찾지 못했다');
  await act(async () => { fireEvent.change(input, { target: { value } }); });
  const nextBtn = buttons().find((b) => b.textContent?.includes('다음'));
  if (!nextBtn) throw new Error('다음 버튼을 찾지 못했다');
  await act(async () => { nextBtn.click(); });
};

describe('MASTER 결재 유지 수정', () => {
  beforeEach(() => {
    mockState.role = 'MASTER';
    mockState.doc = fixtureDoc;
    mockState.captured = null;
    mockState.approvalCalls = [];
    localStorage.clear();
  });

  it.each(['under_review', 'pause'])('%s 문서: 저장하면 update 만 부르고 결재 API 는 부르지 않는다', async (status) => {
    mockState.doc = { ...fixtureDoc, status };
    renderPage({ editDocId: 1, masterEdit: true });
    await waitFor(() => expect(screen.getByText('의뢰서 수정 (MASTER · 결재 유지)')).toBeDefined());
    // 임시저장 버튼이 없다(검증 없는 저장 차단)
    expect(buttons().some((b) => b.textContent?.includes('임시저장'))).toBe(false);

    const EDITED = '요구사항 텍스트(MASTER 정정)';
    await editAndGoToLastStep(EDITED);

    await waitFor(() => expect(buttons().some((b) => b.textContent?.includes(`💾 ${SAVE_LABEL}`))).toBe(true));
    expect(buttons().some((b) => b.textContent?.includes('📤'))).toBe(false);
    const saveBtn = buttons().find((b) => b.textContent?.includes(`💾 ${SAVE_LABEL}`)) as HTMLButtonElement;
    await act(async () => { saveBtn.click(); });

    // 상신 모달(지정 PL) 대신 저장 확인 창
    await waitFor(() => expect(screen.getByText('결재 유지 저장')).toBeDefined());
    expect(screen.queryByText('PL담당자')).toBeNull();
    const confirmBtn = buttons().filter((b) => b.textContent?.trim() === SAVE_LABEL).pop();
    if (!confirmBtn) throw new Error('저장 확인 버튼을 찾지 못했다');
    await act(async () => { confirmBtn.click(); });

    await waitFor(() => expect(mockState.captured).not.toBeNull());
    await flush();
    expect(mockState.approvalCalls).toEqual([]);

    const payload = mockState.captured as { additional_notes: string; reference_materials: string; title: string };
    const saved = JSON.parse(payload.additional_notes);
    expect(saved.detail.customer_requirement).toBe(EDITED);
    // 지난 회차 + 고치기 전 내용(masterEdit 표시)
    expect(saved.history).toHaveLength(2);
    expect(saved.history[0].masterEdit).toBeUndefined();
    expect(saved.history[1].detail.customer_requirement).toBe('요구사항 텍스트');
    expect(saved.history[1].masterEdit).toEqual({ name: '마스터', loginid: 'master1' });
    // 상신 의견·제목 상신일·상신 당시 Validation System 값 유지
    expect(payload.reference_materials).toBe(SUBMIT_NOTE);
    expect(payload.title.endsWith(`_${TITLE_DATE}`)).toBe(true);
    expect(saved.detail.validation_system_submitted).toBe('SUBMITTED_SENTINEL');
  });

  it('masterEdit 없이 들어오면 종전 화면(임시저장 버튼 있음, 결재 유지 저장 없음)', async () => {
    renderPage({ editDocId: 1 });
    await waitFor(() => expect(screen.getByDisplayValue('고객사A')).toBeDefined());
    await flush();
    expect(screen.queryByText('의뢰서 수정 (MASTER · 결재 유지)')).toBeNull();
    expect(buttons().some((b) => b.textContent?.includes('임시저장'))).toBe(true);
  });

  it('MASTER 가 아니면 masterEdit 로 들어와도 결재 유지 수정 모드가 아니다', async () => {
    mockState.role = 'NONE';
    renderPage({ editDocId: 1, masterEdit: true });
    await waitFor(() => expect(screen.getByDisplayValue('고객사A')).toBeDefined());
    await flush();
    expect(screen.queryByText('의뢰서 수정 (MASTER · 결재 유지)')).toBeNull();
    expect(buttons().some((b) => b.textContent?.includes('임시저장'))).toBe(true);
  });
});
