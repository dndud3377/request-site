/**
 * claude 수정 (2026-11-30): J/O '최신값 다시 불러오기' 테스트.
 *
 * - J(STEP3)·O(STEP4) 페이지의 버튼 → 확인 모달. 취소하면 아무것도 바뀌지 않는다.
 * - 확인하면 그 표만 마스터 DB 에서 다시 조회해 행을 통째로 바꾼다(ST·요청 기준·제품 이름·STEP·ID 빈칸).
 * - J 는 조회 성공 시 bb 매핑을 전부 해제한다. O 는 bb 를 건드리지 않는다. 조회 실패면 표·bb 그대로.
 * - 참조 요청서(변경전/변경후) 표는 그대로 두고, 확정돼 있었다면 기존 자동 해제로 확정만 풀린다.
 *   (2026-12-01) 이때 STEP1 참조 요청서 블록으로 이동해 빨갛게 깜빡이고 전용 토스트를 띄운다.
 * - MAP 정보가 잠긴 문서: PP 판정 변화로 숫자 확인이 '해당 없음'이 되면 값·사진이 지워지고,
 *   '해당 있음'이 되면 숫자 확인 값·사진 칸만 잠금이 풀린다(원래부터 다 채워진 '해당 있음'은 계속 잠김).
 */
import React from 'react';
import { render, act, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import RequestPage from './index';
import { ToastProvider } from '../../components/Toast';
import i18n from '../../i18n';
import { INITIAL_DETAIL, NUM_CHECK_APPLIES, NUM_CHECK_NONE, MERGE_PP_PREFIXES } from './constants';

interface MasterRow { processid: string; stepseq: string; descript: string; recipeid: string; layerid: string; updated: string }

// jest.mock 팩토리는 호이스팅되어 `mock` 접두사 변수만 참조할 수 있다.
// ⚠️ CRA jest 설정은 resetMocks: true 라 jest.fn 의 구현이 매 테스트마다 지워진다 → 평범한 함수 + 호출 기록 배열을 쓴다.
const mockState: {
  captured: unknown | null;
  doc: unknown | null;
  jobRows: MasterRow[];
  ovlRows: MasterRow[];
  jobFail: boolean;
  calls: string[];
} = { captured: null, doc: null, jobRows: [], ovlRows: [], jobFail: false, calls: [] };

jest.mock('../../components/RichTextEditor', () => ({
  __esModule: true,
  default: ({ value }: { value: string }) => <div data-testid="rte">{value}</div>,
}));

jest.mock('../../contexts/AuthContext', () => ({
  useAuth: () => ({
    currentUser: { name: '홍길동', email: 'hong@example.com', department: '개발팀', username: 'hong', role: 'PL' },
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
    getJobFileLayer: (line: string, process: string) => {
      mockState.calls.push(`job:${line}:${process}`);
      return mockState.jobFail ? Promise.reject(new Error('조회 실패')) : Promise.resolve(mockState.jobRows);
    },
    getOvlLayer: (line: string, process: string) => {
      mockState.calls.push(`ovl:${line}:${process}`);
      return Promise.resolve(mockState.ovlRows);
    },
    getBbExternalData: () => Promise.resolve([]),
    getBarcodeCandidates: () => Promise.resolve([]),
    getNumCheckConfig: () => Promise.resolve({ image_threshold: 13, lower_threshold: 9 }),
  },
  uploadImageAPI: { upload: () => Promise.resolve({ path: 'x.png' }) },
  guidesAPI: { list: () => Promise.resolve({ data: { results: [], count: 0 } }) },
  usersAPI: { list: () => Promise.resolve({ data: [] }) },
  addressBooksAPI: { list: () => Promise.resolve([]) },
  userGroupsAPI: { list: () => Promise.resolve([]) },
}));

beforeAll(async () => {
  await i18n.changeLanguage('ko');
  Element.prototype.scrollIntoView = () => {};
  window.scrollTo = () => {};
});

beforeEach(() => {
  mockState.captured = null;
  mockState.jobRows = [];
  mockState.ovlRows = [];
  mockState.jobFail = false;
  mockState.calls = [];
});

async function flush(times = 20) {
  for (let i = 0; i < times; i += 1) {
    // eslint-disable-next-line no-await-in-loop
    await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
  }
}

const buttonWith = (c: HTMLElement | Document, text: string) =>
  Array.from(c.querySelectorAll('button')).find((b) => b.textContent?.includes(text)) as HTMLButtonElement | undefined;
const modalButton = (text: string) =>
  Array.from(document.querySelectorAll('.modal-footer button')).find((b) => b.textContent?.includes(text)) as HTMLButtonElement | undefined;
const toastsOf = (kind: string) =>
  Array.from(document.querySelectorAll(`.toast-${kind}`)).map((el) => el.textContent ?? '').join('\n');

async function click(el: HTMLElement | undefined | null) {
  if (!el) throw new Error('요소를 찾지 못했다');
  await act(async () => { el.click(); });
  await flush(8);
}

const J_ROW = {
  id: 'j1', updated: '26.11.01', sortOrder: 1, loaded: true, process_id: 'PROC_X1', sp: 'S10', sd: 'SD10',
  pp: 'ROLD', layerid: 'L10', st: 'X', new_or_copy: '미진행', product_name: '', step: '', item_id: '',
};
const O_ROW = {
  id: 'o1', updated: '26.11.01', sortOrder: 1, loaded: true, process_id: 'PROC_X1', sp: 'S20', sd: 'SD20',
  pp: 'OOLD', layerid: 'L20', st: 'X', new_or_copy: '미진행', product_name: '', step: '',
};
// j1 에 매핑된 bb 행 — J 를 다시 불러오면 함께 풀려야 한다.
const BB_ROW = {
  id: 'b1', sortOrder: 1, disabled: false, entryId: 'bbe1', sourceJayerRowId: 'j1', process_id: 'PROC_X1',
  ss: 'S10', sd: 'SD10', bb_process_id: 'BB_R1', bb_name: 'BB', bb_layer: 'L10', bb_ss: '110', bb_step: 'STEP', remark: '',
};
const master = (stepseq: string, recipeid: string, descript = 'SDNEW'): MasterRow => ({
  processid: 'PROC_X1', stepseq, descript, recipeid, layerid: 'LNEW', updated: '2026-11-30 10:00:00',
});

function makeDoc(opts: {
  detail?: Record<string, unknown>;
  jayerRows?: unknown[];
  oayerRows?: unknown[];
  bbRows?: unknown[];
  mapInfoLocked?: boolean;
  numCheckBaseline?: { num_check: string; num_check_value: string; num_check_images: string[] } | null;
} = {}) {
  return {
    id: 1,
    status: opts.mapInfoLocked ? 'rejected' : 'draft',
    map_info_locked: !!opts.mapInfoLocked,
    num_check_baseline: opts.numCheckBaseline ?? null,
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
        process_selection: '조합법A',
        partid_selection: '제품A',
        process_id: 'PROC_X1',
        customer_name: '고객사A',
        customer_requirement: '요구사항',
        map_type: 'NEW',
        ...opts.detail,
      },
      jayerRows: opts.jayerRows ?? [J_ROW],
      oayerRows: opts.oayerRows ?? [O_ROW],
      bbRows: opts.bbRows ?? [BB_ROW],
      history: [],
    }),
    approval_steps: [],
  };
}

async function renderDoc(doc: unknown) {
  mockState.doc = doc;
  const view = render(
    <MemoryRouter initialEntries={[{ pathname: '/request', state: { editDocId: 1 } }]}>
      <ToastProvider>
        <RequestPage />
      </ToastProvider>
    </MemoryRouter>
  );
  await waitFor(() => expect(screen.getByDisplayValue('고객사A')).toBeDefined());
  await flush();
  return view;
}

/** '다음'으로 testid 버튼이 보이는 단계까지 이동한다(최대 4번). */
async function goTo(c: HTMLElement, testId: string) {
  for (let i = 0; i < 4 && !c.querySelector(`[data-testid="${testId}"]`); i += 1) {
    // eslint-disable-next-line no-await-in-loop
    await click(buttonWith(c, '다음'));
  }
  const btn = c.querySelector(`[data-testid="${testId}"]`) as HTMLButtonElement | null;
  if (!btn) throw new Error(`${testId} 버튼이 있는 단계로 가지 못했다: ${toastsOf('error')}`);
  return btn;
}

async function saveDraftNotes(): Promise<{ detail: Record<string, unknown>; jayerRows: Record<string, unknown>[]; oayerRows: Record<string, unknown>[]; bbRows: Record<string, unknown>[] }> {
  mockState.captured = null;
  await click(buttonWith(document, '💾'));
  const payload = mockState.captured as { additional_notes: string } | null;
  if (!payload) throw new Error('임시저장 payload 를 캡처하지 못했다');
  return JSON.parse(payload.additional_notes);
}

const tableValues = (c: HTMLElement, col: number) =>
  Array.from(c.querySelectorAll('table tbody tr')).map((tr) => (tr.querySelectorAll('td')[col]?.querySelector('input') as HTMLInputElement | null)?.value);

describe('J-ayer 최신값 다시 불러오기', () => {
  it('확인 모달 — 취소하면 조회하지 않고 표가 그대로다', async () => {
    mockState.jobRows = [master('S10', 'RNEW')];
    const { container } = await renderDoc(makeDoc());
    const btn = await goTo(container, 'reload-latest-jayer');
    mockState.calls = [];
    await click(btn);
    expect(document.body.textContent).toContain(i18n.t('request.reload_latest_confirm_msg_jayer'));
    await click(modalButton(i18n.t('common.cancel')));
    expect(mockState.calls).toEqual([]);
    const notes = await saveDraftNotes();
    expect(notes.jayerRows.map((r) => r.pp)).toEqual(['ROLD']);
    expect(notes.bbRows).toHaveLength(1);
  });

  it('확인하면 마스터 값으로 행을 바꾸고 입력 칸을 비우며 bb 매핑을 전부 푼다 — O 표는 그대로', async () => {
    mockState.jobRows = [master('S10', 'RNEW'), master('S30', 'RADD')];
    const { container } = await renderDoc(makeDoc());
    await click(await goTo(container, 'reload-latest-jayer'));
    mockState.calls = [];
    await click(modalButton(i18n.t('common.confirm')));
    expect(mockState.calls).toEqual(['job:라인1:PROC_X1']);
    expect(toastsOf('info')).toContain(i18n.t('request.toast_job_auto_fill', { count: 2 }));
    const notes = await saveDraftNotes();
    expect(notes.jayerRows.map((r) => [r.sp, r.pp, r.layerid, r.loaded])).toEqual([
      ['S10', 'RNEW', 'LNEW', true], ['S30', 'RADD', 'LNEW', true],
    ]);
    notes.jayerRows.forEach((r) => {
      expect(r.id).not.toBe('j1');
      expect([r.st, r.new_or_copy, r.product_name, r.step, r.item_id]).toEqual(['', '', '', '', '']);
    });
    expect(notes.bbRows).toEqual([]);
    expect(notes.oayerRows.map((r) => [r.id, r.pp, r.new_or_copy])).toEqual([['o1', 'OOLD', '미진행']]);
  });

  it('조회 실패면 표와 bb 매핑을 그대로 둔다', async () => {
    mockState.jobFail = true;
    const { container } = await renderDoc(makeDoc());
    await click(await goTo(container, 'reload-latest-jayer'));
    await click(modalButton(i18n.t('common.confirm')));
    expect(toastsOf('error')).toContain(i18n.t('request.toast_job_auto_fill_error'));
    const notes = await saveDraftNotes();
    expect(notes.jayerRows.map((r) => [r.id, r.pp])).toEqual([['j1', 'ROLD']]);
    expect(notes.bbRows).toHaveLength(1);
  });
});

describe('O-ayer 최신값 다시 불러오기', () => {
  it('확인하면 O 표만 바꾸고 bb 매핑·J 표는 그대로다', async () => {
    mockState.ovlRows = [master('S20', 'ONEW')];
    const { container } = await renderDoc(makeDoc());
    await click(await goTo(container, 'reload-latest-oayer'));
    expect(document.body.textContent).toContain(i18n.t('request.reload_latest_confirm_msg_oayer'));
    mockState.calls = [];
    await click(modalButton(i18n.t('common.confirm')));
    expect(mockState.calls).toEqual(['ovl:라인1:PROC_X1']);
    const notes = await saveDraftNotes();
    expect(notes.oayerRows.map((r) => [r.sp, r.pp, r.st, r.new_or_copy])).toEqual([['S20', 'ONEW', '', '']]);
    expect(notes.jayerRows.map((r) => [r.id, r.pp])).toEqual([['j1', 'ROLD']]);
    expect(notes.bbRows).toHaveLength(1);
  });
});

// claude 수정 (2026-12-01): 불러오기로 확정이 풀리면 STEP1 참조 요청서 블록으로 이동 + 빨간 깜빡임 + 전용 토스트 — 공용 문서 빌더로 정리
const REF_J_PP = `${MERGE_PP_PREFIXES.J[0]}_02`;
const REF_PAIR = {
  id: 'pair_j', table: 'J', beforeId: null, before: null, afterId: null,
  after: { process_id: 'PROC_X1', sp: 'S10', sd: 'SD10', pp: REF_J_PP, layerid: '' }, kind: 'added',
};
/** 참조 요청서 '없음' 표(J 변경후 1행)를 쓰는 문서. confirmed=false 면 확정 전 상태로 불러온다. */
const makeRefDoc = (confirmed = true) => makeDoc({
  detail: {
    other_purpose: ['Layer 추가/삭제'], merge_ref_mode: 'none', merge_applied: true, merge_confirmed: confirmed,
    merge_pairs: [REF_PAIR],
    bb_entries: [{ id: 'bbe1', location: '라인1', product: '제품A', process_id: 'PROC_X1' }],
  },
  // 확정 결과와 맞는 ST — 변경후와 같은 행은 O. ST=O 행이 있으면 STEP1 Backbone 항목이 필수라 함께 채운다.
  jayerRows: [{ ...J_ROW, pp: REF_J_PP, st: 'O', new_or_copy: '신규', product_name: '제품A', step: '10' }],
  bbRows: [],
});
const refDocBlock = (c: HTMLElement) => c.querySelector('[data-tour="ref-doc-merge"]') as HTMLElement | null;
const FLASH_CLASS = 'field-error-flash';

describe('참조 요청서(변경전/변경후) 확정 상태에서 다시 불러오기', () => {
  it('J — 표 내용은 남고 확정이 풀리며, STEP1 참조 요청서 블록으로 이동해 빨갛게 깜빡인다', async () => {
    mockState.jobRows = [master('S10', 'RNEW')];
    const { container } = await renderDoc(makeRefDoc());
    // 확정 상태로 불러왔으므로 STEP1 '다음'에서 확정 모달 없이 넘어간다(로드 직후 확정이 풀리지 않음을 함께 확인).
    expect(toastsOf('warning')).not.toContain(i18n.t('request.toast_ba_confirm_released'));
    await click(await goTo(container, 'reload-latest-jayer'));
    await click(modalButton(i18n.t('common.confirm')));
    expect(toastsOf('warning')).toContain(i18n.t('request.toast_ba_confirm_released_reload'));
    expect(toastsOf('warning')).not.toContain(i18n.t('request.toast_ba_confirm_released'));
    expect(container.querySelector('[data-testid="reload-latest-jayer"]')).toBeNull();
    const block = refDocBlock(container);
    expect(block).not.toBeNull();
    await waitFor(() => expect(block?.classList.contains(FLASH_CLASS)).toBe(true));
    expect(buttonWith(container, i18n.t('request.ba_confirm'))).toBeDefined();
    const notes = await saveDraftNotes();
    expect(notes.detail.merge_confirmed).toBe(false);
    expect(notes.detail.merge_pairs).toEqual([REF_PAIR]);
    expect(notes.jayerRows.map((r) => r.pp)).toEqual(['RNEW']);
  });

  it('O — 확정이 풀리면 STEP4 에서도 STEP1 참조 요청서 블록으로 이동한다', async () => {
    mockState.ovlRows = [master('S20', 'ONEW')];
    const { container } = await renderDoc(makeRefDoc());
    await click(await goTo(container, 'reload-latest-oayer'));
    await click(modalButton(i18n.t('common.confirm')));
    expect(toastsOf('warning')).toContain(i18n.t('request.toast_ba_confirm_released_reload'));
    expect(container.querySelector('[data-testid="reload-latest-oayer"]')).toBeNull();
    const block = refDocBlock(container);
    expect(block).not.toBeNull();
    await waitFor(() => expect(block?.classList.contains(FLASH_CLASS)).toBe(true));
    const notes = await saveDraftNotes();
    expect(notes.detail.merge_confirmed).toBe(false);
  });

  it('참조 요청서 표를 쓰지 않는 문서 — 풀릴 확정이 없어 STEP3 에 그대로 머문다(확정 해제 토스트 없음)', async () => {
    mockState.jobRows = [master('S10', 'RNEW')];
    const { container } = await renderDoc(makeDoc());
    await click(await goTo(container, 'reload-latest-jayer'));
    await click(modalButton(i18n.t('common.confirm')));
    expect(toastsOf('warning')).not.toContain(i18n.t('request.toast_ba_confirm_released_reload'));
    expect(toastsOf('warning')).not.toContain(i18n.t('request.toast_ba_confirm_released'));
    expect(container.querySelector('[data-testid="reload-latest-jayer"]')).not.toBeNull();
  });

  it('조회 실패 — 표·확정이 그대로라 이동하지 않는다', async () => {
    mockState.jobFail = true;
    const { container } = await renderDoc(makeRefDoc());
    await click(await goTo(container, 'reload-latest-jayer'));
    await click(modalButton(i18n.t('common.confirm')));
    expect(toastsOf('warning')).not.toContain(i18n.t('request.toast_ba_confirm_released_reload'));
    expect(container.querySelector('[data-testid="reload-latest-jayer"]')).not.toBeNull();
    const notes = await saveDraftNotes();
    expect(notes.detail.merge_confirmed).toBe(true);
  });
});

describe('MAP 정보가 잠긴 문서의 숫자 확인 필수', () => {
  const numCheckSelect = (c: HTMLElement) => c.querySelector('select[name="num_check"]') as HTMLSelectElement;
  const numCheckValue = (c: HTMLElement) => c.querySelector('select[name="num_check_value"]') as HTMLSelectElement;
  const backToMap = async (c: HTMLElement) => {
    for (let i = 0; i < 3 && !numCheckSelect(c); i += 1) {
      // eslint-disable-next-line no-await-in-loop
      await click(buttonWith(c, '이전'));
    }
  };
  /** fieldset disabled 까지 포함해 실제로 입력할 수 없는가 */
  const isLocked = (el: HTMLElement) => (el as HTMLSelectElement).disabled || !!el.closest('fieldset[disabled]');

  it("PPPP 가 생기면 '해당 있음'이 되고 숫자 확인 값을 고를 수 있다(잠금 해제 안내)", async () => {
    mockState.jobRows = [master('S10', 'X_PPPP_1')];
    const { container } = await renderDoc(makeDoc({
      mapInfoLocked: true,
      detail: { num_check: NUM_CHECK_NONE, num_check_value: '', num_check_images: [] },
    }));
    await click(await goTo(container, 'reload-latest-jayer'));
    await click(modalButton(i18n.t('common.confirm')));
    await backToMap(container);
    expect(numCheckSelect(container).value).toBe(NUM_CHECK_APPLIES);
    expect(isLocked(numCheckValue(container))).toBe(false);
    expect(document.body.textContent).toContain(i18n.t('request.num_check_reopened_notice'));
    // 다른 MAP 정보 칸은 계속 잠겨 있다
    expect(isLocked(container.querySelector('select[name="map_change"]') as HTMLElement)).toBe(true);
  });

  it("PPPP 가 빠지면 '해당 없음'이 되고 값·사진이 지워진다", async () => {
    mockState.jobRows = [master('S10', 'RNEW')];
    const { container } = await renderDoc(makeDoc({
      mapInfoLocked: true,
      jayerRows: [{ ...J_ROW, pp: 'X_PPPP_1' }],
      detail: { num_check: NUM_CHECK_APPLIES, num_check_value: '9 이하', num_check_images: [] },
    }));
    await click(await goTo(container, 'reload-latest-jayer'));
    await click(modalButton(i18n.t('common.confirm')));
    const notes = await saveDraftNotes();
    expect([notes.detail.num_check, notes.detail.num_check_value, notes.detail.num_check_images])
      .toEqual([NUM_CHECK_NONE, '', []]);
  });

  it('대조군 — 원래부터 다 채워진 해당 있음이고 PPPP 가 그대로면 숫자 확인 값은 계속 잠긴다', async () => {
    const { container } = await renderDoc(makeDoc({
      mapInfoLocked: true,
      jayerRows: [{ ...J_ROW, pp: 'X_PPPP_1' }],
      detail: { num_check: NUM_CHECK_APPLIES, num_check_value: '9 이하', num_check_images: [] },
    }));
    await click(buttonWith(container, '다음'));
    expect(numCheckSelect(container).value).toBe(NUM_CHECK_APPLIES);
    expect(isLocked(numCheckValue(container))).toBe(true);
    expect(document.body.textContent).not.toContain(i18n.t('request.num_check_reopened_notice'));
  });

  // claude 수정 (2026-11-30): 기준 = R 이 마지막으로 합의한 회차의 값(num_check_baseline)
  it("기준값 '해당 없음' — 다 채워 저장된 '해당 있음'이어도 다시 열면 값을 고칠 수 있다", async () => {
    const { container } = await renderDoc(makeDoc({
      mapInfoLocked: true,
      numCheckBaseline: { num_check: NUM_CHECK_NONE, num_check_value: '', num_check_images: [] },
      jayerRows: [{ ...J_ROW, pp: 'X_PPPP_1' }],
      detail: { num_check: NUM_CHECK_APPLIES, num_check_value: '9 이하', num_check_images: [] },
    }));
    await click(buttonWith(container, '다음'));
    expect(numCheckValue(container).value).toBe('9 이하');
    expect(isLocked(numCheckValue(container))).toBe(false);
    expect(document.body.textContent).toContain(i18n.t('request.num_check_reopened_notice'));
  });

  it("기준값 '해당 있음'(R 이 PPPP 상태로 합의) — PPPP 가 그대로면 숫자 확인 값이 잠긴다", async () => {
    const { container } = await renderDoc(makeDoc({
      mapInfoLocked: true,
      numCheckBaseline: { num_check: NUM_CHECK_APPLIES, num_check_value: '9 이하', num_check_images: [] },
      jayerRows: [{ ...J_ROW, pp: 'X_PPPP_1' }],
      detail: { num_check: NUM_CHECK_APPLIES, num_check_value: '9 이하', num_check_images: [] },
    }));
    await click(buttonWith(container, '다음'));
    expect(isLocked(numCheckValue(container))).toBe(true);
  });

  it("기준값 '해당 있음' — PPPP 가 빠졌다가 다시 생기면 R 합의 값을 되살리고 잠근다", async () => {
    mockState.jobRows = [master('S10', 'Y_PPPP_2')];
    const { container } = await renderDoc(makeDoc({
      mapInfoLocked: true,
      numCheckBaseline: { num_check: NUM_CHECK_APPLIES, num_check_value: '9 이하', num_check_images: [] },
      jayerRows: [{ ...J_ROW, pp: 'RNEW' }],   // PPPP 가 빠져 '해당 없음'·값 삭제로 저장된 상태
      detail: { num_check: NUM_CHECK_NONE, num_check_value: '', num_check_images: [] },
    }));
    await click(await goTo(container, 'reload-latest-jayer'));
    await click(modalButton(i18n.t('common.confirm')));
    await backToMap(container);
    expect(numCheckSelect(container).value).toBe(NUM_CHECK_APPLIES);
    expect(numCheckValue(container).value).toBe('9 이하');
    expect(isLocked(numCheckValue(container))).toBe(true);
    const notes = await saveDraftNotes();
    expect([notes.detail.num_check, notes.detail.num_check_value]).toEqual([NUM_CHECK_APPLIES, '9 이하']);
  });

  it('해당 있음인데 값이 비어 있는 저장본(값 선택 전 임시저장)은 값을 고를 수 있다', async () => {
    const { container } = await renderDoc(makeDoc({
      mapInfoLocked: true,
      jayerRows: [{ ...J_ROW, pp: 'X_PPPP_1' }],
      detail: { num_check: NUM_CHECK_APPLIES, num_check_value: '', num_check_images: [] },
    }));
    await click(buttonWith(container, '다음'));
    expect(isLocked(numCheckValue(container))).toBe(false);
  });
});
