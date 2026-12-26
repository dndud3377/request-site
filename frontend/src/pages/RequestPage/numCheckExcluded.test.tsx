/**
 * claude 수정 (2026-12-26): '숫자 확인 필수' 제외 분류(.env NUM_CHECK_EXCLUDED_NANO) 테스트 신설.
 *
 * 규칙: 서버가 준 제외 조합법이면 NEW + PPPP 여도 '해당 없음'이다. 단 결재가 이어지는 문서의 '해당 있음'은 유지한다
 * (R 이 합의해 MAP 정보가 잠긴 문서, MASTER 결재 유지 수정).
 */
import React from 'react';
import { render, act, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import RequestPage from './index';
import { ToastProvider } from '../../components/Toast';
import i18n from '../../i18n';
import { INITIAL_DETAIL, NUM_CHECK_APPLIES, NUM_CHECK_NONE, makeJayerRow } from './constants';
import { isNumCheckExcludedProcess } from './helpers';

beforeAll(async () => { await i18n.changeLanguage('ko'); });

const PPPP_PP = 'AB_PPPP_01';

jest.mock('../../components/RichTextEditor', () => ({
  __esModule: true,
  default: ({ value }: { value: string }) => <div data-testid="rte">{value}</div>,
}));

const mockState: {
  captured: unknown | null; doc: unknown | null; role: string; excluded: string[]; configFails: boolean;
} = { captured: null, doc: null, role: 'PL', excluded: [], configFails: false };

jest.mock('../../contexts/AuthContext', () => ({
  useAuth: () => ({
    currentUser: { name: '홍길동', email: 'hong@example.com', department: '개발팀', username: 'hong', role: mockState.role },
  }),
}));

jest.mock('../../api/client', () => ({
  documentsAPI: {
    get: () => Promise.resolve({ data: mockState.doc }),
    update: (_id: number, payload: unknown) => { mockState.captured = payload; return Promise.resolve({ data: { id: 1 } }); },
    create: (payload: unknown) => { mockState.captured = payload; return Promise.resolve({ data: { id: 1 } }); },
    getApproved: () => Promise.resolve({ data: [] }),
  },
  linesAPI: { list: () => Promise.resolve([{ name: '라인1' }]) },
  formOptionsAPI: {
    getProcesses: () => Promise.resolve(['조합법A']),
    getProducts: () => Promise.resolve(['제품A']),
    getProcessId: () => Promise.resolve(['PROC_X1']),
    getLayerIds: () => Promise.resolve([]),
    getMapNames: () => Promise.resolve([]),
    getMapInfo: () => Promise.resolve({ AAA1: null, AAA2: null, AAA3: null }),
    getJobFileLayer: () => Promise.resolve([]),
    getOvlLayer: () => Promise.resolve([]),
    getBbExternalData: () => Promise.resolve([]),
    getBarcodeCandidates: () => Promise.resolve([]),
    getNumCheckConfig: () => (mockState.configFails
      ? Promise.reject(new Error('HTTP 502'))
      : Promise.resolve({ image_threshold: 13, lower_threshold: 9, excluded_processes: mockState.excluded })),
  },
  uploadImageAPI: { upload: () => Promise.resolve({ path: 'mshot_images/n1.png' }) },
  guidesAPI: { list: () => Promise.resolve({ data: { results: [], count: 0 } }) },
  usersAPI: { list: () => Promise.resolve({ data: [] }) },
  addressBooksAPI: { list: () => Promise.resolve([]) },
  userGroupsAPI: { list: () => Promise.resolve([]) },
}));

async function flushEffects(times = 15) {
  for (let i = 0; i < times; i += 1) {
    // eslint-disable-next-line no-await-in-loop
    await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
  }
}

function buttonWith(container: HTMLElement, text: string): HTMLButtonElement {
  const btn = Array.from(container.querySelectorAll('button')).find((b) => b.textContent?.includes(text));
  if (!btn) throw new Error(`"${text}" 버튼을 찾지 못했다`);
  return btn as HTMLButtonElement;
}

const numCheckSelect = (c: HTMLElement) => c.querySelector('select[name="num_check"]') as HTMLSelectElement;
const numCheckValueSelect = (c: HTMLElement) => c.querySelector('select[name="num_check_value"]') as HTMLSelectElement;
const EXCLUDED_PROCESS = '조합법A';
const APPLIES_UNDER = { num_check: NUM_CHECK_APPLIES, num_check_value: '9 이하', num_check_images: [] };
const NONE_VALUES = { num_check: NUM_CHECK_NONE, num_check_value: '', num_check_images: [] };

interface OpenOptions {
  saved?: object;
  status?: string;
  locked?: boolean;
  baseline?: object | null;
  masterEdit?: boolean;
}

/** NEW + PPPP 문서를 열어 STEP2 로 이동한다. */
async function openDocAtMapStep({
  saved = {}, status = 'draft', locked = false, baseline = null, masterEdit = false,
}: OpenOptions = {}) {
  mockState.captured = null;
  mockState.doc = {
    id: 1,
    status,
    map_info_locked: locked,
    num_check_baseline: baseline,
    title: '기존 제목',
    requester_name: '원작성자',
    requester_email: 'orig@example.com',
    requester_department: '원부서',
    product_name: '제품A',
    production_date: '',
    reference_materials: '',
    additional_notes: JSON.stringify({
      detail: {
        ...INITIAL_DETAIL,
        request_purpose: '신규',
        line: '라인1',
        process_selection: EXCLUDED_PROCESS,
        partid_selection: '제품A',
        process_id: 'PROC_X1',
        customer_name: '고객사A',
        customer_requirement: '요구사항',
        map_type: 'NEW',
        ...saved,
      },
      // J 행은 ST=X — ST=O 행이 있으면 STEP1 이 뼈찜 조합 영역을 필수로 요구한다(PPPP 판정은 ST 무관).
      jayerRows: [{ ...makeJayerRow(), pp: PPPP_PP, st: 'X' }],
      oayerRows: [],
      bbRows: [],
      history: [],
    }),
    approval_steps: [],
  };
  const view = render(
    <MemoryRouter initialEntries={[{ pathname: '/request', state: { editDocId: 1, masterEdit } }]}>
      <ToastProvider>
        <RequestPage />
      </ToastProvider>
    </MemoryRouter>
  );
  await waitFor(() => expect(screen.getByDisplayValue('고객사A')).toBeDefined());
  await flushEffects(20);
  await act(async () => { buttonWith(view.container, '다음').click(); });
  await flushEffects();
  return view;
}

async function saveDraftAndCaptureDetail(): Promise<Record<string, unknown>> {
  await act(async () => { buttonWith(document.body, '💾').click(); });
  await flushEffects();
  const payload = mockState.captured as { additional_notes: string } | null;
  if (!payload) throw new Error('임시저장 payload 를 캡처하지 못했다');
  return JSON.parse(payload.additional_notes).detail;
}

const excludedHint = () => i18n.t('request.num_check_excluded_hint', { process: EXCLUDED_PROCESS });

describe('숫자 확인 필수 — 제외 분류의 조합법', () => {
  beforeEach(() => {
    mockState.role = 'PL';
    mockState.excluded = [EXCLUDED_PROCESS];
    mockState.configFails = false;
    localStorage.clear();
  });

  it('isNumCheckExcludedProcess: 앞뒤 공백 무시·정확히 일치, 빈 조합법은 거짓', () => {
    expect(isNumCheckExcludedProcess(' 조합법A ', ['조합법A'])).toBe(true);
    expect(isNumCheckExcludedProcess('조합법', ['조합법A'])).toBe(false);
    expect(isNumCheckExcludedProcess('', [''])).toBe(false);
    expect(isNumCheckExcludedProcess(undefined, ['조합법A'])).toBe(false);
  });

  it('NEW + PPPP 여도 해당 없음 + 이유 안내, 다음 단계로 넘어간다', async () => {
    const { container } = await openDocAtMapStep();
    expect(numCheckSelect(container).value).toBe(NUM_CHECK_NONE);
    expect(numCheckValueSelect(container).disabled).toBe(true);
    expect(container.textContent).toContain(excludedHint());
    await act(async () => { buttonWith(container, '다음').click(); });
    await flushEffects();
    expect(numCheckSelect(container)).toBeNull();
  });

  it("'해당 있음'으로 저장된 임시저장·반려 문서를 열면 해당 없음 + 값·사진이 비워진다", async () => {
    const { container } = await openDocAtMapStep({
      status: 'rejected',
      saved: { num_check: NUM_CHECK_APPLIES, num_check_value: '13 이상', num_check_images: ['a.png', 'b.png'] },
    });
    expect(numCheckSelect(container).value).toBe(NUM_CHECK_NONE);
    expect(await saveDraftAndCaptureDetail()).toMatchObject(NONE_VALUES);
  });

  it('제외 목록에 없는 조합법은 그대로 해당 있음', async () => {
    mockState.excluded = ['조합법B'];
    const { container } = await openDocAtMapStep();
    expect(numCheckSelect(container).value).toBe(NUM_CHECK_APPLIES);
    expect(container.textContent).not.toContain(excludedHint());
  });

  it('목록 조회에 실패하면 숫자 확인을 유지한다', async () => {
    mockState.configFails = true;
    const { container } = await openDocAtMapStep({ saved: APPLIES_UNDER });
    expect(numCheckSelect(container).value).toBe(NUM_CHECK_APPLIES);
    expect(numCheckValueSelect(container).value).toBe('9 이하');
  });

  it("MAP 잠금 문서 — R 이 '해당 있음'으로 합의했으면 값을 유지한다", async () => {
    const { container } = await openDocAtMapStep({
      status: 'rejected', locked: true, saved: APPLIES_UNDER, baseline: APPLIES_UNDER,
    });
    expect(numCheckSelect(container).value).toBe(NUM_CHECK_APPLIES);
    expect(await saveDraftAndCaptureDetail()).toMatchObject(APPLIES_UNDER);
  });

  it('MAP 잠금 문서 — 기준값이 없으면 다 채워진 저장본을 합의 값으로 보고 유지한다', async () => {
    const { container } = await openDocAtMapStep({ status: 'rejected', locked: true, saved: APPLIES_UNDER });
    expect(numCheckValueSelect(container).value).toBe('9 이하');
  });

  it("MAP 잠금 문서 — R 이 '해당 없음'으로 합의한 뒤 PPPP 가 생겼으면 해당 없음", async () => {
    const { container } = await openDocAtMapStep({
      status: 'rejected', locked: true, saved: APPLIES_UNDER, baseline: NONE_VALUES,
    });
    expect(numCheckSelect(container).value).toBe(NUM_CHECK_NONE);
    expect(await saveDraftAndCaptureDetail()).toMatchObject(NONE_VALUES);
  });

  it('MASTER 결재 유지 수정은 결재 중 문서의 저장된 값을 바꾸지 않는다', async () => {
    mockState.role = 'MASTER';
    const { container } = await openDocAtMapStep({ status: 'under_review', masterEdit: true, saved: APPLIES_UNDER });
    expect(numCheckSelect(container).value).toBe(NUM_CHECK_APPLIES);
    expect(numCheckValueSelect(container).value).toBe('9 이하');
  });
});
