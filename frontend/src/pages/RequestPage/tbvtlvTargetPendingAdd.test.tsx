/**
 * claude 수정 (2026-12-01): O팀 요청 — STEP4 'OVL 정보' 탭 TBV/TLV 비고 표 회귀 테스트.
 *
 * - 비고 표 첫 열 이름이 'No' → 'ILS', Y 옆에 TARGET 열(행 수와 무관하게 하나로 합친 칸, 필수).
 * - TARGET 이 비어 있으면 '+ 추가'가 막히고, 넣으면 SD 묶음 항목에 target 으로 저장된다.
 * - 비고(X·Y·TARGET)를 써 두고 '+ 추가'를 누르지 않은 채 '다음'을 누르면 STEP4 에 머물며 안내 토스트를 띄운다.
 *   작성 중인 값이 없으면(사용 여부·SD 선택만은 값이 아님) 그대로 넘어간다.
 * - (2026-12-01 추가) SD 를 고르지 않으면 비고 입력(X·Y·TARGET·사용 여부·행 추가/삭제)이 잠긴다.
 *   다른 SD 로 바꿔 누르면 작성 중 값이 유지되고, 선택된 SD 를 다시 눌러 끄거나 그 SD 행이 비활성이 돼 선택이 풀리면 비워진다.
 * 하네스(mock·픽스처·이동 헬퍼)는 spAutoSort.test.tsx 와 같다.
 */
import React from 'react';
import { render, screen, waitFor, act, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import RequestPage from './index';
import { ToastProvider } from '../../components/Toast';
import i18n from '../../i18n';
import { MERGE_PP_PREFIXES } from './constants';

const mockState: {
  captured: unknown | null;
  doc: unknown;
  optionsFor: (line: string) => string[];
} = { captured: null, doc: null, optionsFor: () => [] };

jest.mock('../../components/RichTextEditor', () => ({
  __esModule: true,
  default: ({ value }: { value: string }) => <div data-testid="rte">{value}</div>,
}));

jest.mock('../../contexts/AuthContext', () => ({
  useAuth: () => ({
    currentUser: { name: '홍길동', email: 'hong@example.com', department: '개발팀', username: 'hong', role: 'PL' },
  }),
}));

// ⚠️ CRA jest 설정은 resetMocks: true 라 jest.fn 의 구현이 매 테스트마다 지워진다 → 평범한 함수로 둔다.
jest.mock('../../api/client', () => ({
  documentsAPI: {
    get: () => Promise.resolve({ data: mockState.doc }),
    update: (_id: number, payload: unknown) => { mockState.captured = payload; return Promise.resolve({ data: { id: 1 } }); },
    create: (payload: unknown) => { mockState.captured = payload; return Promise.resolve({ data: { id: 1 } }); },
    getApproved: () => Promise.resolve({ data: [] }),
  },
  linesAPI: { list: () => Promise.resolve([{ name: '라인1' }, { name: '라인2' }, { name: '라인3' }, { name: '라인4' }]) },
  formOptionsAPI: {
    getProcesses: (line: string) => Promise.resolve(mockState.optionsFor(line)),
    getProducts: (line: string) => Promise.resolve(mockState.optionsFor(line)),
    getProcessId: (line: string) => Promise.resolve(mockState.optionsFor(line)),
    getLayerIds: () => Promise.resolve(['10', '20', 'L01', 'L02'].map((layerid, i) => ({ layerid, stepseq: `S${i + 1}` }))),
    getMapNames: (line: string) => Promise.resolve(mockState.optionsFor(line)),
    getMapInfo: () => Promise.resolve({ AAA1: null, AAA2: null, AAA3: null }),
    getJobFileLayer: () => Promise.resolve([]),
    getOvlLayer: () => Promise.resolve([]),
    getBbExternalData: () => Promise.resolve([]),
    getBarcodeCandidates: () => Promise.resolve([]),
  },
  uploadImageAPI: { upload: () => Promise.resolve({}) },
  guidesAPI: { list: () => Promise.resolve({ data: { results: [], count: 0 } }) },
  usersAPI: { list: () => Promise.resolve({ data: [] }) },
  addressBooksAPI: { list: () => Promise.resolve([]) },
  userGroupsAPI: { list: () => Promise.resolve([]) },
}));

// ---- 픽스처 (spAutoSort.test.tsx 와 같은 값 — STEP4 → STEP5 까지 다른 관문에 걸리지 않는 문서) ----
const LINE = '라인1';
const PROCESS = 'RECIPE_A';
const PRODUCT = 'PART_1000';
const PROCESS_ID = 'PROC_X1';
const BB_LOCATION = '라인3';
const BB_PRODUCT = 'BB제품1';
const BB_PROCESS_ID = 'BB_R1';
const FLOW_LOCATION = '라인4';
const FLOW_PRODUCT = 'FLOW제품1';
const FLOW_PROCESS_ID = 'FLOW_R1';
const TBV_SD = 'TBV_SD';
const TLV_SD = 'TLV_SD2';

const fixtureDetail = {
  request_purpose: '신규',
  line: LINE,
  process_selection: PROCESS,
  partid_selection: PRODUCT,
  process_id: PROCESS_ID,
  customer_name: '고객사A',
  customer_requirement: '요구사항 텍스트',
  other_purpose: ['FirstA 변경'],
  source_line: '라인2',
  source_partid: 'SRC_PART_9',
  change_purpose_note: '<p>특이사항 메모</p>',
  flow_chart: [{ id: 'flow1', location: FLOW_LOCATION, product_name: FLOW_PRODUCT, process_id: FLOW_PROCESS_ID, step_from: '10', step_to: '20' }],
  map_type: 'CLONE',
  map_change: '변경 있음',
  map_value_x: '1.5',
  map_value_y: '-2.5',
  map_reason: '지도편차 사유',
  map_change_reason: '<p>MAP 변경 이유</p>',
  map_change_top: '변경 있음',
  map_value_x_top: '3.1',
  map_value_y_top: '3.2',
  map_change_bottom: '변경 있음',
  map_value_x_bottom: '4.1',
  map_value_y_bottom: '4.2',
  ea_change: '변경 있음',
  ea_value: 'EA-42',
  bb_zone: '존재',
  bb_entries: [{ id: 'bbe1', location: BB_LOCATION, product: BB_PRODUCT, process_id: BB_PROCESS_ID }],
  only_prodc: 'Yes',
  py_apply: '적용',
  mshot_change_cc: '적용',
  prodc_scope: 'top',
  prodc_top_line: LINE,
  prodc_top_process: PROCESS,
  prodc_top_product: PRODUCT,
  prodc_middle_use: 'Yes',
  prodc_middle_line: LINE,
  prodc_middle_process: PROCESS,
  prodc_middle_product: PRODUCT,
  prodc_bottom_line: LINE,
  prodc_bottom_process: PROCESS,
  prodc_bottom_product: PRODUCT,
  mshot_change: '추가',
  mshot_image_copy: 'https://example.com/img.png',
  mshot_image_copy_top: 'https://example.com/top.png',
  mshot_image_copy_bottom: 'https://example.com/bottom.png',
  photo_backside: '적용',
  eds_backside: '적용',
  inter: 'YES',
  inter_xs: '적용',
  inter_ys: '적용',
  in_apply: '적용값',
  inter_select: '선택값',
  tsv: '적용',
  rf: '적용',
  fullchip: '적용',
  split: '적용',
  st: '적용',
  ecc: '적용',
  labelsideshot: '적용',
  hpkglabelheight: '적용',
  final_yn: 'YES',
  final_entries: ['v1.2'],
  partial_shot: '계측 필요',
  tbvtlv_thickness: '12.5',
  tbvtlv_entries: [] as unknown[],
  notifiers: [{ loginid: 'noti1', name: '통보자1' }],
  post_approvers: [{ loginid: 'pa1', name: '후결자1' }],
  validation_system: 'NO',
  merge_ref_doc_id: null,
  merge_ref_doc_label: '',
  merge_ref_mode: 'none',
  merge_applied: true,
  merge_pairs: [{
    id: 'pair_manual_1',
    table: 'J',
    beforeId: null,
    before: { process_id: PROCESS_ID, sp: 'SP09', sd: 'SD09', pp: `${MERGE_PP_PREFIXES.J[0]}_09`, layerid: '' },
    afterId: null,
    after: null,
    kind: 'deleted',
  }],
  merge_unmatched_before: [],
  merge_unmatched_after: [],
  adi_cd_before: [{ id: 'adi1', step_id: 'S1', step_desc: 'D1' }],
  adi_cd_after: [{ id: 'adi2', step_id: 'S2', step_desc: 'D2' }],
};

const J_ROWS = [
  { id: 'j1', updated: '20260801', sortOrder: 1, loaded: true, process_id: PROCESS_ID, sp: 'SP01', sd: 'SD01', pp: 'PLEL01', layerid: 'L01', st: 'O', new_or_copy: '신규', product_name: PRODUCT, step: '10', item_id: 'ITEM_1' },
  { id: 'j2', updated: '', sortOrder: 2, process_id: PROCESS_ID, sp: 'SP02', sd: 'SD02', pp: 'PP02', layerid: 'L02', st: 'O', new_or_copy: '신규', product_name: PRODUCT, step: '20', item_id: '' },
];
const O_ROWS = [
  { id: 'o1', updated: '20260801', sortOrder: 1, loaded: true, process_id: PROCESS_ID, sp: 'SP01', sd: TBV_SD, pp: 'PP01', layerid: 'L01', st: 'O', new_or_copy: '신규', product_name: PRODUCT, step: '10' },
  { id: 'o2', updated: '', sortOrder: 2, process_id: PROCESS_ID, sp: 'SP02', sd: 'SD02', pp: 'PP02', layerid: 'L02', st: 'O', new_or_copy: '신규', product_name: PRODUCT, step: '20' },
  // 두 번째 TBV/TLV SD — SD 를 바꿔 누를 때 작성 중 값이 유지되는지 보기 위한 행
  { id: 'o3', updated: '20260801', sortOrder: 3, loaded: true, process_id: PROCESS_ID, sp: 'SP03', sd: TLV_SD, pp: 'PP03', layerid: 'L03', st: 'O', new_or_copy: '신규', product_name: PRODUCT, step: '30' },
];
const BB_ROWS = [
  { id: 'b1', sortOrder: 1, disabled: false, entryId: 'bbe1', sourceJayerRowId: 'j1', process_id: PROCESS_ID, ss: 'SP01', sd: 'SD01', bb_process_id: BB_PROCESS_ID, bb_name: `[${BB_LOCATION}] ${BB_PRODUCT}`, bb_layer: 'L01', bb_ss: '110', bb_step: 'STEP', remark: '' },
  { id: 'b2', sortOrder: 2, disabled: false, entryId: 'bbe1', sourceJayerRowId: 'j2', process_id: PROCESS_ID, ss: 'SP02', sd: 'SD02', bb_process_id: BB_PROCESS_ID, bb_name: `[${BB_LOCATION}] ${BB_PRODUCT}`, bb_layer: 'L02', bb_ss: '120', bb_step: 'STEP', remark: '' },
];

const SAVED_ENTRY = { sds: [TBV_SD], noteRows: [{ id: 'n1', x: '1', y: '2', used: 'O' }], target: 'T-OLD' };

const makeDoc = (tbvtlvEntries: unknown[]) => ({
  id: 1,
  status: 'draft',
  title: '기존 제목',
  requester_name: '원작성자',
  requester_email: 'orig@example.com',
  requester_department: '원부서',
  product_name: PRODUCT,
  production_date: '2026-09-01',
  reference_materials: '',
  additional_notes: JSON.stringify({
    detail: { ...fixtureDetail, tbvtlv_entries: tbvtlvEntries },
    jayerRows: J_ROWS,
    oayerRows: O_ROWS,
    bbRows: BB_ROWS,
    history: [],
  }),
  approval_steps: [],
});

beforeAll(async () => {
  await i18n.changeLanguage('ko');
  Element.prototype.scrollIntoView = () => {};
  window.scrollTo = () => {};
});

const optionsFor = (): string[] => [PROCESS, PRODUCT, PROCESS_ID, BB_PRODUCT, BB_PROCESS_ID, FLOW_PRODUCT, FLOW_PROCESS_ID];

async function flush(times = 20) {
  for (let i = 0; i < times; i += 1) {
    // eslint-disable-next-line no-await-in-loop
    await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
  }
}

const buttonWith = (c: HTMLElement | Document, text: string) =>
  Array.from(c.querySelectorAll('button')).find((b) => b.textContent?.includes(text)) as HTMLButtonElement | undefined;
const buttonExact = (text: string) =>
  Array.from(document.querySelectorAll('button')).find((b) => b.textContent?.trim() === text) as HTMLButtonElement | undefined;

const O_TABLE = '[data-tour="oayer-table"]';
const TBVTLV_SECTION = '[data-tour="oayer-info-tbvtlv"]';
const TARGET_INPUT = '[data-testid="tbvtlv-target-input"]';
const PENDING_MSG = "작성 중인 TBV/TLV 비고가 아직 추가되지 않았습니다. SD를 선택하고 '+ 추가'를 눌러 주세요.";
const TARGET_REQUIRED_MSG = 'TARGET을 입력해 주세요.';
const SELECT_SD_FIRST = '[data-testid="tbvtlv-select-sd-first"]';

const toastsOf = (kind: string) =>
  Array.from(document.querySelectorAll(`.toast-${kind}`)).map((el) => el.textContent ?? '').join('\n');

const click = async (btn: HTMLButtonElement | undefined, name: string) => {
  if (!btn) throw new Error(`"${name}" 버튼을 찾지 못했다`);
  await act(async () => { btn.click(); });
  await flush(5);
};
const setValue = async (input: Element | null, value: string) => {
  if (!input) throw new Error('입력칸을 찾지 못했다');
  await act(async () => { fireEvent.change(input, { target: { value } }); });
  await flush(3);
};

/** 편집 모드로 띄운 뒤 '다음'으로 STEP4(O-ayer)까지 이동하고 'OVL 정보' 탭을 연다. */
async function renderAtOvlInfo() {
  const view = render(
    <MemoryRouter initialEntries={[{ pathname: '/request', state: { editDocId: 1 } }]}>
      <ToastProvider>
        <RequestPage />
      </ToastProvider>
    </MemoryRouter>
  );
  await waitFor(() => expect(screen.getByDisplayValue('고객사A')).toBeDefined());
  await flush();
  for (let i = 0; i < 4 && !view.container.querySelector(O_TABLE); i += 1) {
    // eslint-disable-next-line no-await-in-loop
    await click(buttonWith(view.container, '다음'), '다음');
  }
  if (!view.container.querySelector(O_TABLE)) throw new Error(`STEP4 로 이동하지 못했다 — ${toastsOf('error')}`);
  await click(buttonExact('OVL 정보'), 'OVL 정보');
  const section = view.container.querySelector(TBVTLV_SECTION) as HTMLElement;
  if (!section) throw new Error('TBV/TLV 영역을 찾지 못했다');
  return { view, section };
}

/** 비고 입력 표(첫 번째 표)의 헤더 텍스트 */
const noteHeaders = (section: HTMLElement) =>
  Array.from(section.querySelectorAll('table')[0].querySelectorAll('thead th')).map((th) => (th.textContent ?? '').replace('*', '').trim());
const noteXInputs = (section: HTMLElement) =>
  Array.from(section.querySelectorAll('table')[0].querySelectorAll('tbody tr')).map((tr) => tr.querySelectorAll('td')[1].querySelector('input') as HTMLInputElement);

const noteControls = (section: HTMLElement) => {
  const table = section.querySelectorAll('table')[0];
  return [
    ...Array.from(table.querySelectorAll('tbody input, tbody select, tbody button')),
    buttonWith(section, '행 추가') as HTMLButtonElement,
  ] as (HTMLInputElement | HTMLSelectElement | HTMLButtonElement)[];
};

describe('STEP4 TBV/TLV 비고 표 — ILS·TARGET·추가 누락 방지', () => {
  beforeEach(() => {
    mockState.optionsFor = optionsFor;
    mockState.captured = null;
    localStorage.clear();
  });

  it("헤더가 ILS / X / Y / TARGET / 사용 여부 순이고, TARGET 은 행이 늘어도 한 칸(rowSpan)이다", async () => {
    mockState.doc = makeDoc([]);
    const { section } = await renderAtOvlInfo();
    expect(noteHeaders(section)).toEqual(['ILS', 'X', 'Y', 'TARGET', '사용 여부', '']);

    await click(buttonExact(TBV_SD), TBV_SD);
    await click(buttonWith(section, '행 추가'), '행 추가');
    await click(buttonWith(section, '행 추가'), '행 추가');
    await click(buttonWith(section, '행 추가'), '행 추가');
    const targets = section.querySelectorAll(TARGET_INPUT);
    expect(targets).toHaveLength(1);
    expect((targets[0].closest('td') as HTMLTableCellElement).rowSpan).toBe(4);
  });

  // claude 수정 (2026-12-02): 사용자 피드백 — 작성 표 TARGET 헤더에 '*' 가 없고, 입력칸에 예시 문구가 보인다
  it("작성 표 TARGET 헤더에 '*' 가 없고, 입력칸 예시 문구가 'ex) A타겟' 이다", async () => {
    mockState.doc = makeDoc([]);
    const { section } = await renderAtOvlInfo();
    const headerTexts = Array.from(section.querySelectorAll('table')[0].querySelectorAll('thead th')).map((th) => th.textContent ?? '');
    expect(headerTexts.some((h) => h.includes('*'))).toBe(false);
    expect((section.querySelector(TARGET_INPUT) as HTMLInputElement).placeholder).toBe('ex) A타겟');
  });

  it('SD 를 고르지 않으면 비고 입력이 모두 잠기고 안내가 보이며, SD 를 고르면 풀린다', async () => {
    mockState.doc = makeDoc([]);
    const { section } = await renderAtOvlInfo();
    expect(section.querySelector(SELECT_SD_FIRST)).not.toBeNull();
    const locked = noteControls(section);
    expect(locked.length).toBe(6); // X·Y·TARGET·사용 여부·삭제·행 추가
    locked.forEach((el) => expect(el.disabled).toBe(true));

    await click(buttonExact(TBV_SD), TBV_SD);
    expect(section.querySelector(SELECT_SD_FIRST)).toBeNull();
    // 행이 1개라 삭제 버튼은 눌러도 지워지지 않을 뿐 잠기지는 않는다
    noteControls(section).forEach((el) => expect(el.disabled).toBe(false));
  });

  it('다른 SD 로 바꿔 누르면 작성 중 값이 유지되고, 선택된 SD 를 다시 눌러 끄면 비워진다', async () => {
    mockState.doc = makeDoc([]);
    const { section } = await renderAtOvlInfo();
    await click(buttonExact(TBV_SD), TBV_SD);
    await setValue(noteXInputs(section)[0], '7');
    await setValue(section.querySelector(TARGET_INPUT), 'T-7');

    await click(buttonExact(TLV_SD), TLV_SD);
    expect(noteXInputs(section)[0].value).toBe('7');
    expect((section.querySelector(TARGET_INPUT) as HTMLInputElement).value).toBe('T-7');

    await click(buttonExact(TLV_SD), TLV_SD); // 선택 끄기
    expect(noteXInputs(section)[0].value).toBe('');
    expect((section.querySelector(TARGET_INPUT) as HTMLInputElement).value).toBe('');
    expect(noteXInputs(section)[0].disabled).toBe(true);
  });

  it('선택 중이던 SD 의 행이 비활성(ST X)이 되어 선택이 풀리면 작성 중 값도 비워진다', async () => {
    mockState.doc = makeDoc([]);
    const { view, section } = await renderAtOvlInfo();
    await click(buttonExact(TBV_SD), TBV_SD);
    await setValue(noteXInputs(section)[0], '9');
    await setValue(section.querySelector(TARGET_INPUT), 'T-9');

    await click(buttonExact('OVL Layer 목록'), 'OVL Layer 목록');
    const o1 = Array.from(view.container.querySelector(O_TABLE)!.querySelectorAll('tbody tr'))
      .find((tr) => Array.from(tr.querySelectorAll('input')).some((i) => (i as HTMLInputElement).value === 'SP01')) as HTMLTableRowElement;
    await setValue(o1.querySelectorAll('td')[7].querySelector('input'), 'X');
    await click(buttonExact('OVL 정보'), 'OVL 정보');

    const sec = view.container.querySelector(TBVTLV_SECTION) as HTMLElement;
    expect(buttonExact(TBV_SD)).toBeUndefined();
    expect(noteXInputs(sec)[0].value).toBe('');
    expect((sec.querySelector(TARGET_INPUT) as HTMLInputElement).value).toBe('');
    expect(noteXInputs(sec)[0].disabled).toBe(true);
  });

  it("TARGET 이 비면 '+ 추가'가 막히고, 넣으면 항목에 target 으로 저장된다", async () => {
    mockState.doc = makeDoc([]);
    const { view, section } = await renderAtOvlInfo();
    await click(buttonExact(TBV_SD), TBV_SD);
    await setValue(noteXInputs(section)[0], '10');

    await click(buttonExact('+ 추가'), '+ 추가');
    expect(section.textContent).toContain(TARGET_REQUIRED_MSG);
    expect(section.textContent).not.toContain('추가된 항목');

    await setValue(section.querySelector(TARGET_INPUT), 'T-100');
    expect(section.textContent).not.toContain(TARGET_REQUIRED_MSG);
    await click(buttonExact('+ 추가'), '+ 추가');
    expect(section.textContent).toContain('추가된 항목');
    // 추가 후 입력칸은 비워지고 다시 잠긴다(SD 선택이 풀린다)
    expect((section.querySelector(TARGET_INPUT) as HTMLInputElement).value).toBe('');
    expect((section.querySelector(TARGET_INPUT) as HTMLInputElement).disabled).toBe(true);

    mockState.captured = null;
    await click(buttonWith(view.container, '💾'), '임시저장');
    await waitFor(() => expect(mockState.captured).not.toBeNull());
    const saved = JSON.parse((mockState.captured as { additional_notes: string }).additional_notes);
    expect(saved.detail.tbvtlv_entries).toHaveLength(1);
    expect(saved.detail.tbvtlv_entries[0].sds).toEqual([TBV_SD]);
    expect(saved.detail.tbvtlv_entries[0].target).toBe('T-100');
    expect(saved.detail.tbvtlv_entries[0].noteRows[0].x).toBe('10');
  });

  it("비고를 써 두고 추가하지 않은 채 '다음'을 누르면 STEP4 에 머물고 안내 토스트를 띄운다", async () => {
    mockState.doc = makeDoc([]);
    const { view, section } = await renderAtOvlInfo();
    await click(buttonExact(TBV_SD), TBV_SD);
    await setValue(noteXInputs(section)[0], '5');
    // 표 탭에서 눌러도 막히고 정보 탭으로 돌아오는지 본다
    await click(buttonExact('OVL Layer 목록'), 'OVL Layer 목록');
    expect(view.container.querySelector(TBVTLV_SECTION)).toBeNull();

    await click(buttonWith(view.container, '다음'), '다음');
    expect(toastsOf('error')).toContain(PENDING_MSG);
    expect(view.container.querySelector(TBVTLV_SECTION)).not.toBeNull();
  });

  it('TARGET 만 써 두어도 막는다', async () => {
    mockState.doc = makeDoc([]);
    const { view, section } = await renderAtOvlInfo();
    await click(buttonExact(TBV_SD), TBV_SD);
    await setValue(section.querySelector(TARGET_INPUT), 'T-ONLY');
    await click(buttonWith(view.container, '다음'), '다음');
    expect(toastsOf('error')).toContain(PENDING_MSG);
    expect(view.container.querySelector(TBVTLV_SECTION)).not.toBeNull();
  });

  it("작성 중인 값이 없으면(SD 만 선택하고 사용 여부만 바꿈) '다음'으로 넘어간다", async () => {
    mockState.doc = makeDoc([SAVED_ENTRY]);
    const { view, section } = await renderAtOvlInfo();
    await click(buttonExact(TLV_SD), TLV_SD);
    const usedSelect = section.querySelector('table tbody select') as HTMLSelectElement;
    await act(async () => { fireEvent.change(usedSelect, { target: { value: 'X' } }); });
    await flush(3);

    await click(buttonWith(view.container, '다음'), '다음');
    expect(toastsOf('error')).not.toContain(PENDING_MSG);
    expect(view.container.querySelector(O_TABLE)).toBeNull();
    expect(view.container.querySelector(TBVTLV_SECTION)).toBeNull();
  });
});
