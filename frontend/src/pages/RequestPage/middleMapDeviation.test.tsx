/**
 * STEP2(MAP 정보) — C가문 지도 편차 '중간' 입력 (2026-12-29).
 *
 * 중간 사용 여부가 '사용'일 때만 열리고 기본값은 '변경 있음', X/Y 는 필수다. 북·남 상호검증(X 부호 반대·Y 동일)에는
 * 들어가지 않는다. 도입 전 의뢰서는 키가 없으며, 불러와 저장해도 키를 만들지 않는다(R·O 재합의 생략 비교가 깨지지 않게).
 */
import React from 'react';
import { render, act, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import RequestPage from './index';
import { ToastProvider } from '../../components/Toast';
import i18n from '../../i18n';
import { INITIAL_DETAIL } from './constants';

beforeAll(async () => {
  Element.prototype.scrollIntoView = jest.fn(); // jsdom 에 없는 함수
  await i18n.changeLanguage('ko');
});

const LINE = '라인1';
const PROCESS = '조합법A';
const PRODUCT = '제품A';
const PROCESS_ID = 'PROC_X1';

jest.mock('../../components/RichTextEditor', () => ({
  __esModule: true,
  default: ({ value }: { value: string }) => <div data-testid="rte">{value}</div>,
}));

jest.mock('../../contexts/AuthContext', () => ({
  useAuth: () => ({
    currentUser: { name: '홍길동', email: 'hong@example.com', department: '개발팀', username: 'hong', role: 'PL' },
  }),
}));

const mockState: { captured: unknown | null; doc: unknown } = { captured: null, doc: { data: null } };

jest.mock('../../api/client', () => ({
  documentsAPI: {
    get: () => Promise.resolve(mockState.doc),
    update: (_id: number, payload: unknown) => { mockState.captured = payload; return Promise.resolve({ data: { id: 1 } }); },
    create: (payload: unknown) => { mockState.captured = payload; return Promise.resolve({ data: { id: 1 } }); },
    getApproved: () => Promise.resolve({ data: [] }),
  },
  linesAPI: { list: () => Promise.resolve([{ name: LINE }]) },
  formOptionsAPI: {
    getProcesses: () => Promise.resolve([PROCESS]),
    getProducts: () => Promise.resolve([PRODUCT]),
    getProcessId: () => Promise.resolve([PROCESS_ID]),
    getLayerIds: () => Promise.resolve([]),
    getMapNames: () => Promise.resolve([]),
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

async function flushEffects(times = 15) {
  for (let i = 0; i < times; i += 1) {
    // eslint-disable-next-line no-await-in-loop
    // 마이크로태스크만 흘리면 waitFor(act 밖) 동안 React 스케줄러(매크로태스크)에 쌓인 렌더·effect 가
    // 남아 옵션 로드가 끝나기 전에 다음 단계로 넘어가는 간헐 실패가 난다 — setTimeout 0 으로 매크로태스크까지 양보한다.
    await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
  }
}

function getFieldInput(container: HTMLElement, labelText: string): HTMLInputElement {
  const labels = Array.from(container.querySelectorAll('label.form-label')) as HTMLElement[];
  const label = labels.find((l) => l.textContent?.trim().startsWith(labelText));
  if (!label) throw new Error(`label "${labelText}" 을 찾지 못했다`);
  const input = label.parentElement?.querySelector('input');
  if (!input) throw new Error(`label "${labelText}" 옆 input 을 찾지 못했다`);
  return input as HTMLInputElement;
}

function buttonWith(container: HTMLElement, text: string): HTMLButtonElement {
  const btn = Array.from(container.querySelectorAll('button')).find((b) => b.textContent?.includes(text));
  if (!btn) throw new Error(`"${text}" 버튼을 찾지 못했다`);
  return btn as HTMLButtonElement;
}

async function renderNewDoc() {
  mockState.captured = null;
  const view = render(
    <MemoryRouter initialEntries={['/request']}>
      <ToastProvider>
        <RequestPage />
      </ToastProvider>
    </MemoryRouter>
  );
  await flushEffects();
  return view;
}

/** Step1 필수값(요청 목적·라인·조합법·제품·조리법·특이사항)을 채우고 2단계(MAP 정보)로 이동한다. */
async function advanceToMapStep(container: HTMLElement) {
  // 요청 목적 버튼은 라인·조합법·제품 이름·조리법을 모두 채우기 전까지 disabled 이므로 먼저 채운다.
  const lineSelect = container.querySelector('select[name="line"]') as HTMLSelectElement;
  await act(async () => { fireEvent.change(lineSelect, { target: { value: LINE } }); });
  await flushEffects();

  const processInput = getFieldInput(container, '조합법');
  await act(async () => { fireEvent.change(processInput, { target: { value: PROCESS } }); });
  await flushEffects();

  const productInput = getFieldInput(container, '제품 이름');
  await act(async () => { fireEvent.change(productInput, { target: { value: PRODUCT } }); });
  await flushEffects();

  const processIdInput = getFieldInput(container, '조리법');
  await act(async () => { fireEvent.change(processIdInput, { target: { value: PROCESS_ID } }); });
  await flushEffects();

  await act(async () => { buttonWith(container, '차용').click(); });
  await flushEffects();

  // 특이사항(customer_requirement)을 채워 '고객 요구사항 없음' 확인 관문을 건너뛴다.
  const customerReqInput = container.querySelector('input[name="customer_requirement"]') as HTMLInputElement;
  await act(async () => { fireEvent.change(customerReqInput, { target: { value: '요구사항' } }); });
  await flushEffects();

  const nextBtn = buttonWith(container, '다음');
  await act(async () => { nextBtn.click(); });
  await flushEffects();
}

/** '임시저장'을 눌러 서버로 나간 payload 의 detail 을 읽는다. */
async function saveDraftAndCaptureDetail(): Promise<Record<string, unknown>> {
  mockState.captured = null;
  const saveBtn = Array.from(document.querySelectorAll('button')).find((b) => b.textContent?.includes('💾'));
  if (!saveBtn) throw new Error('임시저장 버튼을 찾지 못했다');
  await act(async () => { (saveBtn as HTMLButtonElement).click(); });
  await flushEffects();
  const payload = mockState.captured as { additional_notes: string } | null;
  if (!payload) throw new Error('임시저장 payload 를 캡처하지 못했다');
  const notes = JSON.parse(payload.additional_notes);
  return notes.detail;
}


const select = (c: HTMLElement, name: string) => c.querySelector(`select[name="${name}"]`) as HTMLSelectElement;
const input = (c: HTMLElement, name: string) => c.querySelector(`input[name="${name}"]`) as HTMLInputElement;
const errorOf = (c: HTMLElement, name: string) => input(c, name).parentElement?.querySelector('.form-error')?.textContent ?? '';

async function change(el: HTMLElement, value: string) {
  await act(async () => { fireEvent.change(el, { target: { value } }); });
  await flushEffects();
}

async function pickScope(container: HTMLElement, index: number) {
  const radio = container.querySelectorAll('input[name="prodc_scope"]')[index] as HTMLInputElement;
  await act(async () => { fireEvent.click(radio); });
  await flushEffects();
}

async function clickNext(container: HTMLElement) {
  await act(async () => { buttonWith(container, '다음').click(); });
  await flushEffects();
}

const SCOPE_TOP = 0;
const SCOPE_MIDDLE = 1;
const SCOPE_ONLY_TOP = 3;

async function toProdcNew(scope: number) {
  const { container } = await renderNewDoc();
  await advanceToMapStep(container);
  await act(async () => { buttonWith(container, 'NEW').click(); });
  await flushEffects();
  await change(select(container, 'only_prodc'), 'Yes');
  await pickScope(container, scope);
  return container;
}

describe("C가문 지도 편차 '중간'", () => {
  beforeEach(() => {
    mockState.captured = null;
    mockState.doc = { data: null };
    localStorage.clear();
  });

  it("중간을 쓰지 않으면 '변경 없음'으로 잠기고, '사용'을 고르면 '변경 있음'으로 열린다", async () => {
    const container = await toProdcNew(SCOPE_TOP);
    const names = Array.from(container.querySelectorAll('select[name^="map_change_"]')).map((s) => s.getAttribute('name'));
    expect(names).toEqual(['map_change_top', 'map_change_middle', 'map_change_bottom']);
    expect(select(container, 'map_change_middle').value).toBe('변경 없음');
    expect(select(container, 'map_change_middle').disabled).toBe(true);
    expect(input(container, 'map_value_x_middle').disabled).toBe(true);

    await change(select(container, 'prodc_middle_use'), '사용');
    expect(select(container, 'map_change_middle').value).toBe('변경 있음');
    expect(select(container, 'map_change_middle').disabled).toBe(false);
    expect(input(container, 'map_value_x_middle').disabled).toBe(false);
  });

  it("'미사용'으로 바꾸면 중간 값만 비우고, 중간만 변경이 있었으면 공용 사유도 비운다", async () => {
    const container = await toProdcNew(SCOPE_TOP);
    await change(select(container, 'prodc_middle_use'), '사용');
    await change(input(container, 'map_value_x_middle'), '7');
    await change(input(container, 'map_value_y_middle'), '8');
    await change(input(container, 'map_value_x_top'), '1');
    await change(input(container, 'map_reason'), '사유');
    let detail = await saveDraftAndCaptureDetail();
    expect(detail).toMatchObject({ map_change_middle: '변경 있음', map_value_x_middle: '7', map_value_y_middle: '8' });

    await change(select(container, 'prodc_middle_use'), '미사용');
    detail = await saveDraftAndCaptureDetail();
    expect(detail).toMatchObject({
      map_change_middle: '변경 없음', map_value_x_middle: '', map_value_y_middle: '', map_value_x_top: '1', map_reason: '사유',
    });

    await change(select(container, 'prodc_middle_use'), '사용');
    await change(select(container, 'map_change_top'), '변경 없음');
    await change(select(container, 'map_change_bottom'), '변경 없음');
    detail = await saveDraftAndCaptureDetail();
    expect(detail.map_reason).toBe('사유');
    await change(select(container, 'prodc_middle_use'), '미사용');
    detail = await saveDraftAndCaptureDetail();
    expect(detail.map_reason).toBe('');
  });

  it('제품 해당 위치를 중간으로 고르면 열리고, ONLY 북쪽으로 바꾸면 비워지고 잠긴다', async () => {
    const container = await toProdcNew(SCOPE_MIDDLE);
    expect(select(container, 'map_change_middle').value).toBe('변경 있음');
    await change(input(container, 'map_value_x_middle'), '7');
    await pickScope(container, SCOPE_ONLY_TOP);
    const confirmBtn = Array.from(document.querySelectorAll('.modal button')).find((b) => b.textContent?.trim() === i18n.t('common.confirm'));
    if (!confirmBtn) throw new Error('위치 변경 확인 모달을 찾지 못했다');
    await act(async () => { (confirmBtn as HTMLButtonElement).click(); });
    await flushEffects();
    expect(select(container, 'map_change_middle').disabled).toBe(true);
    const detail = await saveDraftAndCaptureDetail();
    expect(detail).toMatchObject({ prodc_middle_use: '미사용', map_change_middle: '변경 없음', map_value_x_middle: '' });
  });

  it('중간 X/Y 는 필수·숫자 형식만 확인하고 북·남과 비교하지 않는다', async () => {
    const container = await toProdcNew(SCOPE_TOP);
    await change(select(container, 'prodc_middle_use'), '사용');
    await change(input(container, 'map_value_x_top'), '1');
    await change(input(container, 'map_value_y_top'), '2');
    await change(input(container, 'map_value_x_bottom'), '-1');
    await change(input(container, 'map_value_y_bottom'), '2');
    await change(input(container, 'map_value_y_middle'), '.');
    await clickNext(container);
    expect(errorOf(container, 'map_value_x_middle')).toBe(i18n.t('request.required'));
    expect(errorOf(container, 'map_value_y_middle')).toBe(i18n.t('request.invalid_number'));

    await change(input(container, 'map_value_x_middle'), '99');
    await change(input(container, 'map_value_y_middle'), '77');
    await clickNext(container);
    ['top', 'middle', 'bottom'].forEach((r) => {
      expect(errorOf(container, `map_value_x_${r}`)).toBe('');
      expect(errorOf(container, `map_value_y_${r}`)).toBe('');
    });
  });

  describe('도입 전 의뢰서(중간 지도 편차 키 없음)', () => {
    const MIDDLE_KEYS = ['map_change_middle', 'map_value_x_middle', 'map_value_y_middle'];
    const legacyDetail = {
      ...Object.fromEntries(Object.entries(INITIAL_DETAIL).filter(([key]) => !MIDDLE_KEYS.includes(key))),
      request_purpose: '차용', line: LINE, process_selection: PROCESS, partid_selection: PRODUCT, process_id: PROCESS_ID,
      customer_requirement: '요구사항', map_type: 'NEW', only_prodc: 'Yes', prodc_scope: 'top', prodc_middle_use: '사용',
      map_value_x_top: '1', map_value_y_top: '2', map_value_x_bottom: '-1', map_value_y_bottom: '2', map_reason: '사유',
    };

    async function openLegacy() {
      mockState.captured = null;
      mockState.doc = {
        data: {
          id: 1, status: 'rejected', title: '기존 제목', requester_name: '작성자', requester_email: 'a@example.com',
          requester_department: '부서', product_name: PRODUCT, production_date: '', reference_materials: '', approval_steps: [],
          additional_notes: JSON.stringify({ detail: legacyDetail, jayerRows: [], oayerRows: [], bbRows: [], history: [] }),
        },
      };
      const { container } = render(
        <MemoryRouter initialEntries={[{ pathname: '/request', state: { editDocId: 1 } }]}>
          <ToastProvider>
            <RequestPage />
          </ToastProvider>
        </MemoryRouter>
      );
      await flushEffects(30);
      await clickNext(container);
      return container;
    }

    it("화면은 '변경 없음'이고, 그대로 저장하면 키를 만들지 않는다", async () => {
      const container = await openLegacy();
      expect(select(container, 'map_change_middle').value).toBe('변경 없음');
      expect(select(container, 'map_change_middle').disabled).toBe(false);
      const detail = await saveDraftAndCaptureDetail();
      expect(detail.map_value_x_top).toBe('1');
      MIDDLE_KEYS.forEach((key) => expect(detail).not.toHaveProperty(key));
    });

    it("'변경 있음'을 직접 고르면 중간 값을 입력해 저장할 수 있다", async () => {
      const container = await openLegacy();
      await change(select(container, 'map_change_middle'), '변경 있음');
      await change(input(container, 'map_value_x_middle'), '7');
      const detail = await saveDraftAndCaptureDetail();
      expect(detail).toMatchObject({ map_change_middle: '변경 있음', map_value_x_middle: '7' });
    });
  });
});
